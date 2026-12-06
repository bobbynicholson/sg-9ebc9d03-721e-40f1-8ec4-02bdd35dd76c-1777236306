-- A return-only assignment is not a driver trip or an event-service shift.
alter table public.orders add column if not exists equipment_return_started_at timestamptz;

create or replace function public.reset_equipment_return_start_on_reschedule()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if old.equipment_return_waiter_id is distinct from new.equipment_return_waiter_id
    or old.equipment_return_method is distinct from new.equipment_return_method
    or old.equipment_return_scheduled_for is distinct from new.equipment_return_scheduled_for then
    new.equipment_return_started_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists reset_equipment_return_start_on_reschedule on public.orders;
create trigger reset_equipment_return_start_on_reschedule
  before update on public.orders for each row
  execute function public.reset_equipment_return_start_on_reschedule();
notify pgrst, 'reload schema';
