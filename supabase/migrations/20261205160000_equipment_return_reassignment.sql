-- Schedule a waiter or client return without leaving a live driver trip.
alter table public.orders add column if not exists equipment_return_scheduled_for timestamptz,
  add column if not exists equipment_return_waiter_id uuid references public.profiles(id) on delete set null;
alter table public.collection_schedule_requests add column if not exists suggested_return_method text
  check (suggested_return_method in ('waiter','client')),
  add column if not exists suggested_waiter_id uuid references public.profiles(id) on delete set null;

create or replace function public.clear_changed_equipment_return_schedule()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.equipment_return_method is distinct from old.equipment_return_method
    and new.equipment_return_scheduled_for is not distinct from old.equipment_return_scheduled_for then
    new.equipment_return_scheduled_for := null;
    new.equipment_return_waiter_id := null;
  end if;
  return new;
end;
$$;
drop trigger if exists clear_changed_equipment_return_schedule on public.orders;
create trigger clear_changed_equipment_return_schedule before update of equipment_return_method on public.orders
  for each row execute function public.clear_changed_equipment_return_schedule();

create or replace function public.schedule_catering_equipment_return(
  p_company uuid, p_actor uuid, p_assignment uuid, p_when timestamptz, p_method text, p_waiter uuid,
  p_reason text, p_request uuid
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  trip public.driver_assignments%rowtype;
  ord public.orders%rowtype;
  request public.collection_schedule_requests%rowtype;
  zone text;
begin
  if not exists (select 1 from public.profiles p where p.id = p_actor and p.company_id = p_company
    and coalesce(p.active_role::text, p.role::text) in ('admin','owner','company_admin','super_admin'))
  then raise exception using errcode='42501', message='Company admin access required.'; end if;
  select o.* into ord from public.orders o join public.driver_assignments d
    on d.order_id = o.id and d.company_id = o.company_id
    where d.id = p_assignment and o.company_id = p_company and o.deleted_at is null for update of o;
  if not found or ord.status::text in ('cancelled','canceled','archived','refunded','rejected')
    then raise exception using errcode='22023', message='This order cannot be rescheduled.'; end if;
  select * into trip from public.driver_assignments where id=p_assignment and company_id=p_company
    and assignment_type='collection' for update;
  if not found or trip.status::text not in ('assigned','accepted') or trip.en_route_at is not null
    or trip.picked_up_at is not null or trip.completed_at is not null
    then raise exception using errcode='22023', message='Only a collection that has not started can be moved.'; end if;
  if p_request is not null then
    select * into request from public.collection_schedule_requests
      where id=p_request and assignment_id=trip.id and company_id=p_company and status='pending' for update;
    if not found or request.requested_by is distinct from trip.driver_id
      then raise exception using errcode='22023', message='The request is no longer pending for the assigned driver.'; end if;
    p_when := request.scheduled_for;
    p_method := request.suggested_return_method;
    p_waiter := request.suggested_waiter_id;
  end if;
  if p_method is null or p_method not in ('waiter','client') or nullif(trim(p_reason),'') is null
    then raise exception using errcode='22023', message='Choose a return method and enter a reason.'; end if;
  select c.timezone into zone from public.companies c where c.id=p_company;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name=zone) then zone := 'Africa/Johannesburg'; end if;
  if p_when is null or p_when <= now() or (ord.event_date is not null and
    (p_when at time zone zone) < (ord.event_date::date + coalesce(ord.event_time::time,'00:00'::time)))
    then raise exception using errcode='22023', message='Choose a future return time no earlier than the event.'; end if;
  if exists (select 1 from public.driver_assignments d where d.company_id=p_company and d.order_id=ord.id
    and d.assignment_type='collection' and d.id<>trip.id and d.status::text not in ('cancelled','rejected'))
    then raise exception using errcode='22023', message='This order has multiple pickups. Keep the driver scheduled or manage the sittings separately.'; end if;
  if p_method='waiter' and not exists (
    select 1 from public.profiles p where p.id=p_waiter and p.company_id=p_company
      and p.deleted_at is null and coalesce(p.is_active,true)
      and (p.role::text='waiter' or p.active_role::text='waiter'
        or exists (select 1 from public.event_attendance a where a.order_id=ord.id and a.waiter_id=p.id)
        or (p.role::text is distinct from 'client' and exists (
          select 1 from public.user_departments d where d.user_id=p.id and d.department::text in ('waiter','waitering','server')))))
    then raise exception using errcode='22023', message='Choose an active waiter from your company.'; end if;
  if p_method='client' then p_waiter := null; end if;
  update public.orders set equipment_return_method=case when p_method='waiter' then 'waiter' else 'none' end,
    collection_next_day=false, equipment_return_scheduled_for=p_when, equipment_return_waiter_id=p_waiter where id=ord.id;
  if trip.service_sitting_id is not null then
    update public.service_sittings set return_date=(p_when at time zone zone)::date,
      return_time=(p_when at time zone zone)::time
      where id=trip.service_sitting_id and order_id=ord.id and company_id=p_company;
  end if;
  update public.driver_assignments set status='cancelled',updated_at=now() where id=trip.id;
  update public.cleaning_event_handovers set expected_at=p_when,updated_at=now()
    where company_id=p_company and order_id=ord.id and status::text='expected' and deleted_at is null;
  update public.collection_schedule_requests set status=case when id=p_request then 'approved' else 'closed' end
    where assignment_id=trip.id and company_id=p_company and status='pending';
  insert into public.audit_logs(company_id,user_id,action,entity_type,entity_id,details)
    values(p_company,p_actor,'collection_rescheduled','order',ord.id,
    jsonb_build_object('assignment_id',trip.id,'previous_at',trip.scheduled_for,'scheduled_for',p_when,
    'previous_driver_id',trip.driver_id,'return_method',p_method,'waiter_id',p_waiter,'reason',left(p_reason,500),'request_id',p_request));
  return jsonb_build_object('orderId',ord.id,'orderNumber',ord.order_number,'regionId',ord.region_id,
    'previousDriverId',trip.driver_id,'returnMethod',p_method,'waiterId',p_waiter,'scheduledFor',p_when,'timezone',zone);
end;
$$;
revoke all on function public.schedule_catering_equipment_return(uuid,uuid,uuid,timestamptz,text,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.schedule_catering_equipment_return(uuid,uuid,uuid,timestamptz,text,uuid,text,uuid) to service_role;
