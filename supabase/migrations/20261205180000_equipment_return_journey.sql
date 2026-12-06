-- Collection-only progress stays separate from delivery, attendance and payroll.
alter table public.orders
  add column if not exists equipment_return_arrived_at timestamptz,
  add column if not exists equipment_return_collected_at timestamptz,
  add column if not exists equipment_return_back_at timestamptz;

create or replace function public.reset_equipment_return_start_on_reschedule()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if old.equipment_return_waiter_id is distinct from new.equipment_return_waiter_id
    or old.equipment_return_method is distinct from new.equipment_return_method
    or old.equipment_return_scheduled_for is distinct from new.equipment_return_scheduled_for then
    new.equipment_return_started_at := null;
    new.equipment_return_arrived_at := null;
    new.equipment_return_collected_at := null;
    new.equipment_return_back_at := null;
  end if;
  return new;
end;
$$;

create or replace function public.advance_equipment_return_journey(
  p_company uuid, p_actor uuid, p_assignee uuid, p_order uuid,
  p_scheduled_for timestamptz, p_step text, p_all_accounted_for boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  ord public.orders%rowtype;
  stamp timestamptz;
  changed boolean := false;
begin
  if p_step is null or p_step not in ('arrive', 'collect', 'back_at_base') then
    raise exception using errcode='22023', message='Unknown return step.';
  end if;
  if not exists (
    select 1 from public.profiles p where p.id=p_actor and p.company_id=p_company
    and p.deleted_at is null and p.is_active is distinct from false
    and (p.id=p_assignee or p.role::text in ('owner','admin','company_admin','super_admin')
      or exists (select 1 from public.user_departments d where d.user_id=p.id
        and d.department::text in ('owner','admin','company_admin')))
  ) then raise exception using errcode='42501', message='Not authorized to update this return.'; end if;
  if not exists (
    select 1 from public.profiles p where p.id=p_assignee and p.company_id=p_company
    and p.deleted_at is null and p.is_active is distinct from false
  ) then raise exception using errcode='42501', message='No active assignee for this return.'; end if;

  select * into ord from public.orders o where o.id=p_order and o.company_id=p_company
    and o.equipment_return_waiter_id=p_assignee and o.equipment_return_method='waiter'
    and o.equipment_return_scheduled_for=p_scheduled_for and o.deleted_at is null
    and o.status::text in ('confirmed','preparing','ready','in_transit','delivered','completed')
    for update;
  if not found or ord.equipment_return_started_at is null then
    raise exception using errcode='23514', message='Start this return first, or refresh if the assignment changed.';
  end if;

  stamp := clock_timestamp();
  if p_step='arrive' and ord.equipment_return_arrived_at is null then
    update public.orders set equipment_return_arrived_at=stamp where id=p_order returning * into ord;
    changed := true;
  elsif p_step='collect' and ord.equipment_return_collected_at is null then
    if ord.equipment_return_arrived_at is null then
      raise exception using errcode='23514', message='Mark arrival before marking the equipment collected.';
    end if;
    update public.orders set equipment_return_collected_at=stamp where id=p_order returning * into ord;
    changed := true;
  elsif p_step='back_at_base' and ord.equipment_return_back_at is null then
    if ord.equipment_return_collected_at is null then
      raise exception using errcode='23514', message='Mark the equipment collected first.';
    end if;
    if p_all_accounted_for is not true then
      raise exception using errcode='23514', message='Confirm the equipment count at base before closing the return.';
    end if;
    update public.equipment_bookings b set status='returned', returned_quantity=b.quantity,
      returned_at=stamp, returned_by_user_id=p_assignee
      where b.company_id=p_company and b.order_id=p_order
      and coalesce(b.status::text,'') not in ('returned','cancelled','canceled');
    update public.orders set equipment_return_back_at=stamp where id=p_order returning * into ord;
    changed := true;
  end if;

  if changed then
    insert into public.audit_logs(company_id,user_id,action,entity_type,entity_id,details)
    values(p_company,p_actor,'equipment_return_' || p_step,'order',p_order,
      jsonb_build_object('at',stamp,'assignee_id',p_assignee,'scheduled_for',p_scheduled_for));
  end if;
  return jsonb_build_object(
    'startedAt',ord.equipment_return_started_at,'arrivedAt',ord.equipment_return_arrived_at,
    'collectedAt',ord.equipment_return_collected_at,'backAt',ord.equipment_return_back_at,'changed',changed);
end;
$$;

revoke all on function public.advance_equipment_return_journey(uuid,uuid,uuid,uuid,timestamptz,text,boolean) from public, anon, authenticated;
grant execute on function public.advance_equipment_return_journey(uuid,uuid,uuid,uuid,timestamptz,text,boolean) to service_role;
notify pgrst, 'reload schema';
