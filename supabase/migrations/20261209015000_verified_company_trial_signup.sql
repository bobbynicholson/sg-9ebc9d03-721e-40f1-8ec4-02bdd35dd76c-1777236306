-- Public trial identities acquire no app profile or privileges before their
-- email is verified. Leave the existing trigger function and all non-trial
-- user creation paths unchanged.
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  when ((new.raw_user_meta_data ->> 'cateringms_signup') is distinct from 'trial_v1')
  execute function public.handle_new_user();

create or replace function public.provision_verified_company_trial(p_user_id uuid, p_trial_days integer)
returns table (company_slug text, trial_end timestamptz, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user auth.users%rowtype;
  v_profile public.profiles%rowtype;
  v_company public.companies%rowtype;
  v_name text;
  v_owner text;
  v_phone text;
  v_slug_base text;
  v_slug text;
  v_start timestamptz := now();
begin
  -- The server resolves this ID from a verified browser session. An auth
  -- row lock serializes duplicate submissions, including concurrent tabs.
  select u.* into v_user from auth.users u where u.id = p_user_id for update;
  if not found or v_user.email_confirmed_at is null or coalesce(v_user.email, '') = ''
    or (v_user.raw_user_meta_data ->> 'cateringms_signup') is distinct from 'trial_v1'
    or v_user.invited_at is not null then
    raise exception 'Verified trial signup required' using errcode = '42501';
  end if;

  select p.* into v_profile from public.profiles p where p.id = p_user_id for update;
  if found then
    select c.* into v_company from public.companies c
    where c.id = v_profile.company_id and c.owner_id = p_user_id
      and c.id::text = v_user.raw_app_meta_data ->> 'cateringms_trial_workspace'
      and c.deleted_at is null and c.is_active is not false;
    if found and v_profile.deleted_at is null and v_profile.is_active is not false then
      return query select v_company.slug, v_company.trial_ends_at, false;
      return;
    end if;
    raise exception 'Account is already registered' using errcode = '23505';
  end if;
  if (v_user.raw_app_meta_data ->> 'cateringms_trial_workspace') is not null
    or exists (select 1 from public.companies c where c.owner_id = p_user_id) then
    raise exception 'Account is already registered' using errcode = '23505';
  end if;

  -- The browser can control its own name/company text, never tenant, role,
  -- dates, billing state, or another person's identity.
  v_name := trim(v_user.raw_user_meta_data ->> 'trial_company_name');
  v_owner := trim(v_user.raw_user_meta_data ->> 'full_name');
  v_phone := nullif(trim(v_user.raw_user_meta_data ->> 'trial_phone'), '');
  if v_name is null or length(v_name) not between 2 and 120
    or v_owner is null or length(v_owner) not between 2 and 120
    or length(v_phone) > 50
    or v_name ~ '[[:cntrl:]]' or v_owner ~ '[[:cntrl:]]' or v_phone ~ '[[:cntrl:]]'
    or p_trial_days is null or p_trial_days not between 1 and 365 then
    raise exception 'Invalid signup details' using errcode = '22023';
  end if;

  v_slug_base := trim(both '-' from left(regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'), 62));
  v_slug := coalesce(nullif(v_slug_base, ''), 'catering') || '-' || left(replace(gen_random_uuid()::text, '-', ''), 12);

  insert into public.companies (company_name, slug, email, phone, owner_id, subscription_status, trial_ends_at, is_active)
  values (v_name, v_slug, lower(v_user.email), v_phone, p_user_id, 'trial', v_start + p_trial_days * interval '24 hours', true)
  returning * into v_company;

  insert into public.profiles (id, company_id, full_name, email, phone, role, active_role, email_verified, is_active)
  values (p_user_id, v_company.id, v_owner, lower(v_user.email), v_phone, 'company_admin', 'owner', true, true);

  -- This server-owned marker makes retries safe and prevents a second free
  -- trial if a workspace was subsequently removed.
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
    || jsonb_build_object('cateringms_trial_workspace', v_company.id)
  where id = p_user_id;

  return query select v_company.slug, v_company.trial_ends_at, true;
end;
$$;

revoke all on function public.provision_verified_company_trial(uuid, integer) from public, anon, authenticated;
grant execute on function public.provision_verified_company_trial(uuid, integer) to service_role;
