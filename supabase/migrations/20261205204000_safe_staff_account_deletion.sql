-- Permanently remove an unused tenant staff account, not its work history.
-- This is a service-only transaction. Any failed guard or delete rolls back all changes.
create or replace function public.delete_unused_staff_account(p_actor uuid, p_target uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  actor public.profiles%rowtype;
  target public.profiles%rowtype;
  auth_last_login timestamptz;
  has_history boolean;
  ref record;
  staff_roles constant text[] := array[
    'driver', 'waiter', 'kitchen_manager', 'kitchen_staff',
    'shopping_manager', 'shopping_staff', 'cleaning_manager', 'cleaning_staff'
  ];
begin
  if p_actor is null or p_target is null or p_actor = p_target then
    raise exception using errcode = '42501', message = 'You cannot delete your own account.';
  end if;

  select * into actor from public.profiles where id = p_actor for share;
  if not found or actor.is_active is not true or actor.deleted_at is not null
     or coalesce(nullif(actor.active_role::text, ''), actor.role::text, '') not in ('super_admin','company_admin','admin','owner') then
    raise exception using errcode = '42501', message = 'Only an active administrator can delete a staff account.';
  end if;
  select last_sign_in_at into auth_last_login from auth.users where id = p_target for update;
  select * into target from public.profiles where id = p_target for update;
  if not found or actor.company_id is null or target.company_id is distinct from actor.company_id then
    raise exception using errcode = '42501', message = 'This staff account is not in your company.';
  end if;
  if not coalesce(target.role::text = any(staff_roles), false)
     or (target.active_role is not null and not (target.active_role::text = any(staff_roles)))
     or exists (
       select 1 from public.user_departments d
       where d.user_id = p_target and coalesce(d.department::text, '') not in (
         'driver','waiter','kitchen','kitchen_manager','kitchen_staff','shopping','shopper','buyer',
         'shopping_manager','shopping_staff','cleaning','cleaner','cleaning_manager','cleaning_staff'
       )
     ) then
    raise exception using errcode = '42501', message = 'This account has a protected role and cannot be permanently deleted here.';
  end if;
  if target.is_active is distinct from false then
    raise exception using errcode = '55000', message = 'Deactivate this user before permanently deleting the account.';
  end if;
  if target.last_sign_in_at is not null or auth_last_login is not null then
    raise exception using errcode = '55000', message = 'This user has signed in before. Keep the account deactivated to preserve its history.';
  end if;

  -- Walk all app foreign keys targeting either account identity, including
  -- cascading and set-null links. A reference makes permanent removal unsafe.
  for ref in
    select n.nspname as schema_name, c.relname as table_name, a.attname as column_name, a.atttypid = 'uuid[]'::regtype as is_array
    from pg_constraint fk
    join pg_class c on c.oid = fk.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    cross join lateral unnest(fk.conkey, fk.confkey) as keys(source_key, target_key)
    join pg_attribute a on a.attrelid = c.oid and a.attnum = keys.source_key
    join pg_attribute dest on dest.attrelid = fk.confrelid and dest.attnum = keys.target_key
    where fk.contype = 'f' and n.nspname not in ('auth','pg_catalog','information_schema')
      and fk.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass) and dest.attname = 'id'
      and not (n.nspname = 'public' and (c.relname, a.attname) in (('profiles','id'),('user_departments','user_id')))
    union
    -- Some older tables store staff ids without a foreign key.
    select n.nspname, c.relname, a.attname, a.atttypid = 'uuid[]'::regtype
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where n.nspname = 'public' and c.relkind in ('r','p') and not c.relispartition
      and a.atttypid in ('uuid'::regtype, 'uuid[]'::regtype)
      and a.attname ~ '(^|_)(user|profile|staff|driver|waiter|chef|cleaner|shopper|assignee|employee|actor|recipient|manager|owner|customer)(_|$)|_by($|_)'
      and not (c.relname = 'user_departments' and a.attname = 'user_id')
  loop
    execute format('select exists (select 1 from %I.%I where %I %s)',
      ref.schema_name, ref.table_name, ref.column_name,
      case when ref.is_array then '@> array[$1]' else '= $1' end
    ) into has_history using p_target;
    if has_history then
      raise exception using errcode = '55000', message = 'This account is linked to existing work or records. Keep it deactivated to preserve that history.';
    end if;
  end loop;

  delete from public.user_departments where user_id = p_target;
  delete from public.profiles where id = p_target;
  delete from auth.users where id = p_target;
  insert into public.audit_logs (company_id, user_id, action, entity_type, entity_id, details)
  values (actor.company_id, p_actor, 'unused_staff_account_deleted', 'user', p_target,
    jsonb_build_object('target_role', target.role::text));
end;
$$;

revoke all on function public.delete_unused_staff_account(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_unused_staff_account(uuid, uuid) to service_role;
