-- Keep the saved driver trip and the order/sitting summary in one transaction.
-- Existing orders are not rewritten. Read views should prefer the actual trip.
alter table public.collection_schedule_requests add column if not exists suggested_driver_id uuid references public.profiles(id) on delete set null;
create or replace function public.sync_order_collection_schedule()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  zone text;
  local_pickup timestamp;
  earliest_pickup date;
  next_day boolean;
begin
  if new.assignment_type <> 'collection' or new.scheduled_for is null
    or new.collection_schedule_overridden_at is null
    or new.collection_schedule_overridden_at is not distinct from old.collection_schedule_overridden_at then
    return new;
  end if;
  select c.timezone into zone from public.companies c where c.id = new.company_id;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = zone) then zone := 'Africa/Johannesburg'; end if;
  local_pickup := new.scheduled_for at time zone zone;
  if new.service_sitting_id is not null then
    update public.service_sittings set return_date = local_pickup::date, return_time = local_pickup::time
    where id = new.service_sitting_id and order_id = new.order_id and company_id = new.company_id;
  end if;
  select min((d.scheduled_for at time zone zone)::date) into earliest_pickup
    from public.driver_assignments d where d.order_id = new.order_id and d.company_id = new.company_id
      and d.assignment_type = 'collection' and d.status::text not in ('cancelled','rejected');
  select earliest_pickup > o.event_date::date into next_day from public.orders o
    where o.id = new.order_id and o.company_id = new.company_id;
  if next_day is not null then
    update public.orders
      set equipment_return_method = case when next_day then 'driver_next_day' else 'driver_same_day' end,
          collection_next_day = next_day
      where id = new.order_id and company_id = new.company_id
      and (equipment_return_method is null or equipment_return_method in ('driver_same_day','driver_next_day','collect','deliver_and_collect'))
      and (equipment_return_method is distinct from (case when next_day then 'driver_next_day' else 'driver_same_day' end)
           or collection_next_day is distinct from next_day);
  end if;
  return new;
end;
$$;
drop trigger if exists sync_order_collection_schedule on public.driver_assignments;
create trigger sync_order_collection_schedule
  after update of collection_schedule_overridden_at on public.driver_assignments
  for each row execute function public.sync_order_collection_schedule();
