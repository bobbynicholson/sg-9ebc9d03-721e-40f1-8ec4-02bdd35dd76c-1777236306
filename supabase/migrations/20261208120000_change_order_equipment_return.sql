-- One order-level change path for driver, waiter and client returns.
-- It can create the first driver collection and can replace an unstarted one.
create or replace function public.change_order_equipment_return(
  p_company uuid, p_actor uuid, p_order uuid, p_method text, p_assignee uuid,
  p_when timestamptz, p_reason text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  ord public.orders%rowtype;
  trip public.driver_assignments%rowtype;
  sitting public.service_sittings%rowtype;
  trip_count integer;
  sitting_count integer;
  zone text;
  old_method text;
  old_assignee uuid;
  next_method text;
begin
  if not exists (select 1 from public.profiles p where p.id=p_actor and p.company_id=p_company
    and coalesce(p.active_role::text,p.role::text) in ('admin','owner','company_admin','super_admin')) then
    raise exception using errcode='42501', message='Company admin access required.';
  end if;
  select * into ord from public.orders where id=p_order and company_id=p_company and deleted_at is null for update;
  if not found or ord.status::text in ('cancelled','canceled','archived','refunded','rejected') then
    raise exception using errcode='22023', message='This order cannot have its return assignment changed.';
  end if;
  if p_method is null or p_method not in ('driver','waiter','client') or p_when is null or p_when <= now()
    or nullif(trim(p_reason),'') is null or length(trim(p_reason)) > 500 then
    raise exception using errcode='22023', message='Choose a return method, future date and time, and a reason.';
  end if;
  select c.timezone into zone from public.companies c where c.id=p_company;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name=zone) then zone := 'Africa/Johannesburg'; end if;
  if ord.event_date is not null and (p_when at time zone zone) <
    (ord.event_date::date + coalesce(ord.event_time::time,'00:00'::time)) then
    raise exception using errcode='22023', message='Choose a return time after the event starts.';
  end if;
  select count(*) into sitting_count from public.service_sittings where order_id=p_order and company_id=p_company;
  if sitting_count > 1 then
    raise exception using errcode='22023', message='This order has multiple sittings. Change each return in its sitting collection plan.';
  end if;
  select * into sitting from public.service_sittings where order_id=p_order and company_id=p_company limit 1;
  select count(*) into trip_count from public.driver_assignments where order_id=p_order and company_id=p_company
    and assignment_type='collection' and status::text not in ('cancelled','rejected');
  if trip_count > 1 then
    raise exception using errcode='22023', message='This order has multiple collection trips. Change them in the sitting collection plan.';
  end if;
  select * into trip from public.driver_assignments where order_id=p_order and company_id=p_company
    and assignment_type='collection' and status::text not in ('cancelled','rejected') for update;
  if found and (trip.status::text not in ('assigned','accepted') or trip.en_route_at is not null
    or trip.picked_up_at is not null or trip.completed_at is not null) then
    raise exception using errcode='22023', message='A collection that already started cannot be changed.';
  end if;
  if ord.equipment_return_started_at is not null or ord.equipment_return_arrived_at is not null
    or ord.equipment_return_collected_at is not null or ord.equipment_return_back_at is not null then
    raise exception using errcode='22023', message='This equipment return already started and cannot be reassigned.';
  end if;
  if exists (select 1 from public.equipment_bookings b where b.order_id=p_order and b.company_id=p_company
      and b.status::text not in ('cancelled','canceled') and b.quantity > 0)
    and not exists (select 1 from public.equipment_bookings b where b.order_id=p_order and b.company_id=p_company
      and b.status::text not in ('returned','cancelled','canceled')
      and b.quantity > coalesce(b.returned_quantity,0)) then
    raise exception using errcode='22023', message='All equipment has already been returned.';
  end if;
  if p_method='driver' and not exists (select 1 from public.profiles p where p.id=p_assignee and p.company_id=p_company
    and p.deleted_at is null and coalesce(p.is_active,true)
    and (p.role::text='driver' or p.active_role::text='driver')) then
    raise exception using errcode='22023', message='Choose an active driver from this company.';
  end if;
  if p_method='waiter' and not exists (select 1 from public.profiles p where p.id=p_assignee and p.company_id=p_company
    and p.deleted_at is null and coalesce(p.is_active,true)
    and (p.role::text='waiter' or p.active_role::text='waiter'
      or exists (select 1 from public.event_attendance a where a.order_id=p_order and a.waiter_id=p.id)
      or exists (select 1 from public.user_departments d where d.user_id=p.id
        and d.department::text in ('waiter','waitering','server')))) then
    raise exception using errcode='22023', message='Choose an active waiter from this company.';
  end if;
  if p_method='client' and p_assignee is not null then
    raise exception using errcode='22023', message='A client return does not need a staff assignee.';
  end if;
  old_method := ord.equipment_return_method;
  old_assignee := case when trip.id is not null then trip.driver_id else ord.equipment_return_waiter_id end;
  next_method := case when p_method='driver' and (p_when at time zone zone)::date > ord.event_date::date
    then 'driver_next_day' when p_method='driver' then 'driver_same_day'
    when p_method='waiter' then 'waiter' else 'none' end;
  if trip.id is not null then
    if p_method='driver' then
      update public.driver_assignments set driver_id=p_assignee,scheduled_for=p_when,status='assigned',
        accepted_at=null,assigned_at=now(),collection_schedule_overridden_at=now(),updated_at=now()
        where id=trip.id;
    else
      update public.driver_assignments set status='cancelled',updated_at=now() where id=trip.id;
    end if;
  elsif p_method='driver' then
    insert into public.driver_assignments(company_id,order_id,driver_id,assignment_type,service_sitting_id,
      scheduled_for,status,assigned_at,collection_schedule_overridden_at,notes)
      values(p_company,p_order,p_assignee,'collection',sitting.id,p_when,'assigned',now(),now(),
        'Equipment return assigned in Collection Assignment.');
  end if;
  update public.orders set equipment_return_method=next_method,
    equipment_return_plan=case when p_method='driver' then 'final_collection'
      when p_method='waiter' then 'on_site_return' else 'client_return' end,
    collection_next_day=next_method='driver_next_day',
    equipment_return_scheduled_for=case when p_method='driver' then null else p_when end,
    equipment_return_waiter_id=case when p_method='waiter' then p_assignee else null end,
    updated_at=now() where id=p_order;
  if sitting.id is not null then
    update public.service_sittings set return_date=(p_when at time zone zone)::date,
      return_time=(p_when at time zone zone)::time,return_required=p_method='driver'
      where id=sitting.id and order_id=p_order and company_id=p_company;
  end if;
  update public.cleaning_event_handovers set expected_at=p_when + interval '1 hour',updated_at=now()
    where company_id=p_company and order_id=p_order and status::text='expected' and deleted_at is null;
  update public.collection_schedule_requests set status='closed'
    where company_id=p_company and assignment_id=trip.id and status='pending';
  insert into public.audit_logs(company_id,user_id,action,entity_type,entity_id,details)
    values(p_company,p_actor,'collection_assignment_changed','order',p_order,
      jsonb_build_object('previous_method',old_method,'previous_assignee',old_assignee,
        'method',next_method,'assignee',p_assignee,'scheduled_for',p_when,'reason',trim(p_reason)));
  return jsonb_build_object('orderId',p_order,'orderNumber',ord.order_number,'regionId',ord.region_id,
    'previousDriverId',case when trip.id is not null then trip.driver_id else null end,
    'previousWaiterId',ord.equipment_return_waiter_id,'driverId',case when p_method='driver' then p_assignee else null end,
    'waiterId',case when p_method='waiter' then p_assignee else null end,
    'returnMethod',p_method,'scheduledFor',p_when,'timezone',zone);
end;
$$;
revoke all on function public.change_order_equipment_return(uuid,uuid,uuid,text,uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.change_order_equipment_return(uuid,uuid,uuid,text,uuid,timestamptz,text) to service_role;
notify pgrst, 'reload schema';
