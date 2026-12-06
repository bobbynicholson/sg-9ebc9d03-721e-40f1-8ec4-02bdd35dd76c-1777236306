-- Apply locally/staging first. No existing collections are rewritten.
alter table public.driver_assignments
  add column if not exists collection_schedule_overridden_at timestamptz;

create table if not exists public.collection_schedule_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  assignment_id uuid not null references public.driver_assignments(id) on delete cascade,
  requested_by uuid not null references public.profiles(id),
  scheduled_for timestamptz not null,
  reason text,
  status text not null default 'pending' check (status in ('pending','approved','closed')),
  created_at timestamptz not null default now()
);
alter table public.collection_schedule_requests enable row level security;
revoke all on public.collection_schedule_requests from anon, authenticated;
grant select, insert, update on public.collection_schedule_requests to service_role;
create unique index if not exists collection_schedule_one_pending
  on public.collection_schedule_requests (assignment_id) where status = 'pending';
create index if not exists collection_schedule_requests_company
  on public.collection_schedule_requests (company_id, status);

create or replace function public.move_catering_collection(
  p_company uuid, p_actor uuid, p_assignment uuid, p_when timestamptz, p_driver uuid, p_reason text,
  p_request uuid default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  trip public.driver_assignments%rowtype;
  ord public.orders%rowtype;
  request public.collection_schedule_requests%rowtype;
  zone text;
  destination_driver uuid;
  cleaning_due timestamptz;
begin
  if not exists (
    select 1 from public.profiles p where p.id = p_actor and p.company_id = p_company
      and coalesce(p.active_role::text, p.role::text) in ('admin','owner','company_admin','super_admin')
  ) then raise exception using errcode='42501', message='Company admin access required.'; end if;

  -- Lock the order first so two trips for the same order cannot race the cleaning estimate.
  select o.* into ord from public.orders o
    join public.driver_assignments d on d.order_id = o.id and d.company_id = o.company_id
    where d.id = p_assignment and d.company_id = p_company and o.deleted_at is null
    for update of o;
  if not found or ord.status::text in ('cancelled','canceled','archived','refunded','rejected') then
    raise exception using errcode='22023', message='This order does not have a schedulable collection.';
  end if;
  select * into trip from public.driver_assignments
    where id = p_assignment and company_id = p_company and assignment_type = 'collection'
    for update;
  if not found or trip.status::text not in ('assigned','accepted') or trip.en_route_at is not null
      or trip.picked_up_at is not null or trip.completed_at is not null then
    raise exception using errcode='22023', message='Only a collection that has not started can be moved.';
  end if;

  if p_request is not null then
    select * into request from public.collection_schedule_requests
      where id = p_request and assignment_id = trip.id and company_id = p_company and status = 'pending' for update;
    if not found or request.requested_by <> trip.driver_id then
      raise exception using errcode='22023', message='The request is no longer pending for the assigned driver.';
    end if;
    p_when := request.scheduled_for;
  end if;
  select c.timezone into zone from public.companies c where c.id = p_company;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = zone) then zone := 'Africa/Johannesburg'; end if;
  if p_when is null or p_when <= now() or (ord.event_date is not null and
     (p_when at time zone zone) < (ord.event_date::date + coalesce(ord.event_time::time, '00:00'::time))) then
    raise exception using errcode='22023', message='Choose a future pickup time no earlier than the event.';
  end if;

  destination_driver := coalesce(p_driver, trip.driver_id);
  if destination_driver is distinct from trip.driver_id and not exists (
    select 1 from public.profiles p where p.id = destination_driver and p.company_id = p_company
      and (p.role::text = 'driver' or p.active_role::text = 'driver')
  ) then raise exception using errcode='22023', message='Choose a driver from your company.'; end if;
  if trip.scheduled_for = p_when and trip.driver_id = destination_driver and p_request is null then
    raise exception using errcode='22023', message='Choose a new time or a different driver.';
  end if;

  update public.driver_assignments set
    scheduled_for = p_when, driver_id = destination_driver,
    status = case when destination_driver is distinct from trip.driver_id then 'assigned' else trip.status end,
    accepted_at = case when destination_driver is distinct from trip.driver_id then null else trip.accepted_at end,
    assigned_at = case when destination_driver is distinct from trip.driver_id then now() else trip.assigned_at end,
    collection_schedule_overridden_at = now(), updated_at = now()
    where id = trip.id;
  select greatest(p_when, max(d.scheduled_for)) + interval '1 hour' into cleaning_due
    from public.driver_assignments d where d.order_id = ord.id and d.company_id = p_company and d.assignment_type = 'collection'
      and d.status::text in ('assigned','accepted','en_route','picked_up');
  update public.cleaning_event_handovers set expected_at = cleaning_due, updated_at = now()
    where company_id = p_company and order_id = ord.id and status::text = 'expected' and deleted_at is null;
  update public.collection_schedule_requests
    set status = case when id = p_request then 'approved' else 'closed' end
    where assignment_id = trip.id and company_id = p_company and status = 'pending';
  insert into public.audit_logs(company_id,user_id,action,entity_type,entity_id,details)
  values(p_company,p_actor,'collection_rescheduled','order',ord.id,
    jsonb_build_object('assignment_id',trip.id,'previous_at',trip.scheduled_for,'scheduled_for',p_when,
    'previous_driver_id',trip.driver_id,'driver_id',destination_driver,'reason',left(p_reason,500),'request_id',p_request));
  return jsonb_build_object('orderId',ord.id,'orderNumber',ord.order_number,'regionId',ord.region_id,
    'previousDriverId',trip.driver_id,'driverId',destination_driver,'scheduledFor',p_when,'timezone',zone);
end;
$$;
revoke all on function public.move_catering_collection(uuid,uuid,uuid,timestamptz,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.move_catering_collection(uuid,uuid,uuid,timestamptz,uuid,text,uuid) to service_role;

-- A later edit to the event must not silently undo an explicitly agreed pickup.
create or replace function public.keep_manual_catering_collection_time()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if old.assignment_type = 'collection' and new.assignment_type = 'collection'
     and old.collection_schedule_overridden_at is not null
     and new.collection_schedule_overridden_at is not distinct from old.collection_schedule_overridden_at then
    new.scheduled_for := old.scheduled_for;
  end if;
  return new;
end;
$$;
drop trigger if exists keep_manual_catering_collection_time on public.driver_assignments;
create trigger keep_manual_catering_collection_time before update of scheduled_for on public.driver_assignments
  for each row execute function public.keep_manual_catering_collection_time();

-- Legacy quote / order edits can recompute an expected handover from event time.
-- While a manual collection is open, keep it based on the last open pickup.
create or replace function public.keep_manual_collection_handover_time()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare latest_pickup timestamptz;
begin
  if new.status::text <> 'expected' or new.deleted_at is not null then return new; end if;
  select max(d.scheduled_for) into latest_pickup from public.driver_assignments d
    where d.company_id = new.company_id and d.order_id = new.order_id and d.assignment_type = 'collection'
      and d.status::text in ('assigned','accepted','en_route','picked_up')
    having bool_or(d.collection_schedule_overridden_at is not null);
  if latest_pickup is not null then new.expected_at := latest_pickup + interval '1 hour'; end if;
  return new;
end;
$$;
drop trigger if exists keep_manual_collection_handover_time on public.cleaning_event_handovers;
create trigger keep_manual_collection_handover_time before insert or update of expected_at on public.cleaning_event_handovers
  for each row execute function public.keep_manual_collection_handover_time();
