-- Retire login accounts without cascading through historical profile links.
alter table public.profiles
  add column if not exists account_removal_started_at timestamptz,
  add column if not exists account_removed_at timestamptz;

create or replace function public.manage_tenant_account_removal(p_actor uuid, p_target uuid, p_step text)
returns text
language plpgsql security definer
set search_path = pg_catalog
as $$
declare
  actor public.profiles%rowtype;
  target public.profiles%rowtype;
  target_roles text[];
  actor_role text;
  admin_roles constant text[] := array['super_admin','owner','company_admin','admin'];
  management_roles constant text[] := array['super_admin','owner','company_admin','admin','region_admin','sales_admin','administrator','business_admin','operations_admin'];
begin
  if p_actor is null or p_target is null or p_actor = p_target then
    raise exception using errcode='42501', message='You cannot delete your own account.';
  end if;
  if p_step is null or p_step not in ('begin','finish') then
    raise exception using errcode='22023', message='Invalid removal step.';
  end if;
  select * into actor from public.profiles where id=p_actor;
  if not found or actor.company_id is null then
    raise exception using errcode='42501', message='Only a company administrator can delete accounts here.';
  end if;
  -- Serialize removals within the company so simultaneous requests cannot
  -- both pass the last-admin/owner checks against the same roster.
  perform pg_advisory_xact_lock(hashtextextended(actor.company_id::text, 47829));
  select * into actor from public.profiles where id=p_actor for update;
  actor_role := coalesce(nullif(actor.active_role::text,''),actor.role::text,'');
  if not found or actor.is_active is not true or actor.deleted_at is not null
     or actor.account_removal_started_at is not null or actor_role <> all(admin_roles)
     or coalesce(actor.role::text,'') <> all(admin_roles) then
    raise exception using errcode='42501', message='Only an active company administrator can delete accounts.';
  end if;
  select * into target from public.profiles where id=p_target for update;
  if not found or target.company_id is null or target.company_id is distinct from actor.company_id then
    raise exception using errcode='42501', message='This account is not in your company.';
  end if;
  target_roles := array_remove(array[target.role::text,target.active_role::text],null) ||
    coalesce((select array_agg(d.department::text) from public.user_departments d where d.user_id=p_target),array[]::text[]);
  if 'super_admin'=any(target_roles) or target.role::text='client' then
    raise exception using errcode='42501', message='Platform administrators and client accounts are managed separately.';
  end if;
  if 'owner'=any(target_roles) and actor.role::text not in ('owner','super_admin') then
    raise exception using errcode='42501', message='Only another company owner can delete an owner account.';
  end if;
  if target_roles && management_roles and actor.role::text not in ('owner','company_admin','super_admin') then
    raise exception using errcode='42501', message='A company owner or business administrator must delete this administrator account.';
  end if;
  if target.account_removed_at is not null then return 'removed'; end if;

  if p_step='begin' then
    if target.account_removal_started_at is not null then return 'pending'; end if;
    if 'owner'=any(target_roles) and not exists (
      select 1 from public.profiles p where p.company_id=actor.company_id and p.id<>p_target
        and p.role::text='owner' and p.is_active=true and p.deleted_at is null
        and p.account_removal_started_at is null
    ) then
      raise exception using errcode='55000', message='Add another active company owner before deleting this account.';
    end if;
    if target_roles && admin_roles and not exists (
      select 1 from public.profiles p where p.company_id=actor.company_id and p.id<>p_target
        and p.role::text=any(admin_roles) and p.is_active=true and p.deleted_at is null
        and p.account_removal_started_at is null
    ) then
      raise exception using errcode='55000', message='The last active company administrator cannot be deleted.';
    end if;
    update public.profiles set is_active=false, deleted_at=coalesce(deleted_at,clock_timestamp()),
      account_removal_started_at=clock_timestamp() where id=p_target;
    insert into public.audit_logs(company_id,user_id,action,entity_type,entity_id,details)
      values (actor.company_id,p_actor,'user_permanent_removal_started','user',p_target,
        jsonb_build_object('role',target.role::text));
    return 'pending';
  end if;

  if target.account_removal_started_at is null or exists (
    select 1 from auth.users u where u.id=p_target and u.deleted_at is null
  ) then
    raise exception using errcode='55000', message='The sign-in account has not been removed yet. Retry permanent deletion.';
  end if;
  update public.profiles set account_removed_at=clock_timestamp(),
    email='removed+' || p_target::text || '@accounts.invalid'
    where id=p_target;
  insert into public.audit_logs(company_id,user_id,action,entity_type,entity_id,details)
    values (actor.company_id,p_actor,'user_permanently_removed','user',p_target,
      jsonb_build_object('role',target.role::text,'work_history_retained',true));
  return 'removed';
end;
$$;
revoke all on function public.manage_tenant_account_removal(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.manage_tenant_account_removal(uuid,uuid,text) to service_role;

-- Only the privileged routine may set or clear removal timestamps. Other
-- app surfaces (including legacy Reactivate) cannot restore a pending/deleted login.
create or replace function public.guard_removed_staff_account()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin
  if (old.account_removal_started_at is distinct from new.account_removal_started_at
      or old.account_removed_at is distinct from new.account_removed_at)
     and current_user <> pg_get_userbyid((
       select proowner from pg_proc where oid='public.manage_tenant_account_removal(uuid,uuid,text)'::regprocedure
     )) then
    raise exception using errcode='42501', message='Account removal status can only be changed by the deletion workflow.';
  end if;
  if old.account_removal_started_at is not null and (
    new.is_active is distinct from false or new.deleted_at is null or new.company_id is distinct from old.company_id
  ) then
    raise exception using errcode='55000', message='A permanently removed account cannot be reactivated.';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_removed_staff_account on public.profiles;
create trigger guard_removed_staff_account before update on public.profiles
  for each row execute function public.guard_removed_staff_account();
