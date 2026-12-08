-- A removed login must not leave a linked kitchen / waiter roster entry active.
-- Keep the roster row and past shifts for wage and audit history.
create or replace function public.archive_roster_for_removed_profile()
returns trigger
language plpgsql security definer
set search_path = pg_catalog
as $$
begin
  if new.deleted_at is not null or new.is_active is false then
    update public.kitchen_staff_members
       set is_active = false
     where company_id = new.company_id
       and linked_profile_id = new.id
       and is_active is distinct from false;
  end if;
  return new;
end;
$$;

drop trigger if exists archive_roster_for_removed_profile on public.profiles;
create trigger archive_roster_for_removed_profile
after update of deleted_at, is_active on public.profiles
for each row
when (new.deleted_at is not null or new.is_active is false)
execute function public.archive_roster_for_removed_profile();

-- Repair accounts removed before this trigger was installed.
update public.kitchen_staff_members staff
   set is_active = false
  from public.profiles profile
 where staff.company_id = profile.company_id
   and staff.linked_profile_id = profile.id
   and (profile.deleted_at is not null or profile.is_active is false)
   and staff.is_active is distinct from false;
