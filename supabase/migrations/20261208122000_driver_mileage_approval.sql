-- Keep the administrator's payable mileage decision separate from raw GPS.
alter table public.driver_assignments
  add column if not exists gps_approved_distance_km numeric(10,2),
  add column if not exists gps_distance_approved_at timestamptz,
  add column if not exists gps_distance_approved_by uuid references auth.users(id) on delete set null,
  add column if not exists gps_distance_approval_reason text;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint c
    where c.conrelid = 'public.driver_assignments'::pg_catalog.regclass
      and c.conname = 'driver_mileage_approval_nonnegative'
  ) then
    alter table public.driver_assignments
      add constraint driver_mileage_approval_nonnegative
      check (gps_approved_distance_km is null or gps_approved_distance_km >= 0);
  end if;
end;
$$;
