import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("collection moves are tenant-scoped, atomic, audited, and protect cleaning timing", async () => {
  const db = new PGlite();
  const uid = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const company = uid(1), otherCompany = uid(2), admin = uid(3), driver = uid(4), nextDriver = uid(5), foreignDriver = uid(6);
  const order = uid(7), assignment = uid(8), pending = uid(9), sitting = uid(10), siblingDelivery = uid(11), waiter = uid(12), request2 = uid(13);
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create type assignment_status as enum ('assigned','accepted','en_route','picked_up','completed','cancelled','rejected');
      create table public.companies(id uuid primary key, timezone text);
      create table public.profiles(id uuid primary key, company_id uuid, role text, active_role text, deleted_at timestamptz, is_active boolean);
      create table public.event_attendance(order_id uuid, waiter_id uuid);
      create table public.user_departments(user_id uuid, department text);
      create table public.orders(id uuid primary key, company_id uuid, status text, deleted_at timestamptz, event_date date, event_time time, order_number text, region_id uuid, equipment_return_method text, collection_next_day boolean);
      create table public.service_sittings(id uuid primary key, order_id uuid, company_id uuid, return_date date, return_time time);
      create table public.driver_assignments(id uuid primary key, company_id uuid, order_id uuid, driver_id uuid, scheduled_for timestamptz, assignment_type text, service_sitting_id uuid,
        status assignment_status, assigned_at timestamptz, accepted_at timestamptz, en_route_at timestamptz, picked_up_at timestamptz, completed_at timestamptz, updated_at timestamptz);
      create table public.cleaning_event_handovers(company_id uuid, order_id uuid, status text, expected_at timestamptz, updated_at timestamptz, deleted_at timestamptz);
      create table public.audit_logs(company_id uuid, user_id uuid, action text, entity_type text, entity_id uuid, details jsonb);
      insert into companies values ('${company}','Africa/Johannesburg'), ('${otherCompany}','Africa/Johannesburg');
      insert into profiles(id,company_id,role,active_role) values ('${admin}','${company}','admin',null), ('${driver}','${company}','driver',null),
        ('${nextDriver}','${company}','driver',null), ('${foreignDriver}','${otherCompany}','driver',null), ('${waiter}','${company}','waiter',null);
      insert into orders values ('${order}','${company}','completed',null,'2099-01-01','12:00','ORDER-1',null,'driver_same_day',false);
      insert into service_sittings values ('${sitting}','${order}','${company}','2099-01-01','17:00');
      insert into driver_assignments(id,company_id,order_id,driver_id,scheduled_for,assignment_type,service_sitting_id,status,accepted_at)
        values ('${assignment}','${company}','${order}','${driver}','2099-01-01 17:00+02','collection','${sitting}','accepted',now()),
               ('${siblingDelivery}','${company}','${order}','${driver}','2099-01-01 09:00+02','delivery','${sitting}','completed',now());
      insert into cleaning_event_handovers(company_id,order_id,status,expected_at) values
        ('${company}','${order}','expected','2099-01-01 18:00+02'), ('${company}','${order}','complete','2099-01-01 18:00+02');
    `);
    await db.exec(await readFile(new URL("../../supabase/migrations/20261204183000_collection_rescheduling.sql", import.meta.url), "utf8"));
    await db.exec(await readFile(new URL("../../supabase/migrations/20261205100000_sync_order_collection_schedule.sql", import.meta.url), "utf8"));
    await db.exec(await readFile(new URL("../../supabase/migrations/20261205160000_equipment_return_reassignment.sql", import.meta.url), "utf8"));
    await db.exec(await readFile(new URL("../../supabase/migrations/20261205170000_equipment_return_start.sql", import.meta.url), "utf8"));
    assert.equal((await db.query("select has_function_privilege('authenticated','public.move_catering_collection(uuid,uuid,uuid,timestamptz,uuid,text,uuid)','execute') as allowed")).rows[0].allowed, false);
    const move = (a,d,t="2099-01-03T07:00:00Z",request=null) => db.query(
      "select public.move_catering_collection($1,$2,$3,$4,$5,$6,$7) as receipt", [company,a,assignment,t,d,"Combine nearby stops",request]);
    await assert.rejects(move(driver, nextDriver), /Company admin access/);
    await assert.rejects(move(admin, foreignDriver), /driver from your company/);
    await assert.rejects(move(admin, null, "2099-01-01T09:00:00Z"), /earlier than the event/);
    await db.query("insert into collection_schedule_requests(id,company_id,assignment_id,requested_by,scheduled_for,reason) values ($1,$2,$3,$4,$5,$6)", [pending,company,assignment,driver,"2099-01-03T08:00:00Z","Venue access only after 10"]);
    const getTrip = async (id = assignment) => (await db.query(
      "select driver_id,status,accepted_at,scheduled_for,service_sitting_id from driver_assignments where id=$1", [id])).rows[0];
    assert.equal((await db.query("select status from collection_schedule_requests")).rows[0].status, "pending");
    assert.equal((await getTrip()).scheduled_for.toISOString(), "2099-01-01T15:00:00.000Z");
    const deliveryBefore = await getTrip(siblingDelivery);
    const moved = (await move(admin, nextDriver, null, pending)).rows[0].receipt;
    assert.equal(moved.previousDriverId, driver);
    assert.equal(moved.driverId, nextDriver);
    assert.deepEqual(await getTrip(siblingDelivery), deliveryBefore);
    let trip = await getTrip();
    assert.equal(trip.status, "assigned");
    assert.equal(trip.accepted_at, null);
    assert.equal(trip.service_sitting_id, sitting);
    assert.equal(trip.scheduled_for.toISOString(), "2099-01-03T08:00:00.000Z");
    assert.deepEqual((await db.query("select equipment_return_method,collection_next_day from orders")).rows[0], { equipment_return_method: "driver_next_day", collection_next_day: true });
    assert.deepEqual((await db.query("select return_date::text as date,return_time::text as time from service_sittings")).rows[0], { date: "2099-01-03", time: "10:00:00" });
    const due = async state => (await db.query("select expected_at from cleaning_event_handovers where status=$1", [state])).rows[0].expected_at.toISOString();
    assert.equal(await due("expected"), "2099-01-03T09:00:00.000Z");
    assert.equal(await due("complete"), "2099-01-01T16:00:00.000Z");
    assert.equal((await db.query("select status from collection_schedule_requests")).rows[0].status, "approved");
    assert.equal((await db.query("select details from audit_logs")).rows[0].details.assignment_id, assignment);
    const audit = (await db.query("select a.user_id, a.details, r.requested_by, r.reason as driver_reason from audit_logs a join collection_schedule_requests r on r.id::text = a.details->>'request_id'")).rows[0];
    assert.equal(audit.user_id, admin);
    assert.equal(audit.details.reason, "Combine nearby stops");
    assert.equal(audit.requested_by, driver);
    assert.equal(audit.driver_reason, "Venue access only after 10");
    await db.query("update driver_assignments set scheduled_for='2099-01-02T06:00:00Z' where id=$1", [assignment]);
    await db.exec("update cleaning_event_handovers set expected_at='2099-01-02T06:00:00Z' where status='expected';");
    assert.equal((await getTrip()).scheduled_for.toISOString(), "2099-01-03T08:00:00.000Z");
    assert.equal(await due("expected"), "2099-01-03T09:00:00.000Z");
    const returnSql = "select public.schedule_catering_equipment_return($1,$2,$3,$4,$5,$6,$7,$8) as receipt";
    const returnAt = "2099-01-05T12:00:00.000Z";
    const scheduleReturn = (method, person=null, requestId=null) =>
      db.query(returnSql, [company,admin,assignment,requestId ? null : returnAt,method,person,"Use the agreed return",requestId]);
    const orderSchedule = async () => (await db.query("select equipment_return_method,equipment_return_scheduled_for,equipment_return_waiter_id,event_date::text from orders")).rows[0];
    const beforeReturn = await getTrip();
    await assert.rejects(scheduleReturn("waiter",foreignDriver), /active waiter from your company/);
    await assert.rejects(scheduleReturn("waiter",admin), /active waiter from your company/);
    await db.exec("begin");
    const unassignedWaiterReturn = (await scheduleReturn("waiter",waiter)).rows[0].receipt;
    assert.equal(unassignedWaiterReturn.waiterId, waiter);
    const startedAt = async () => (await db.query("select equipment_return_started_at from orders where id=$1", [order])).rows[0].equipment_return_started_at;
    await db.query("update orders set equipment_return_started_at=$2 where id=$1", [order,returnAt]);
    assert.equal((await startedAt()).toISOString(), returnAt);
    await db.query("update orders set equipment_return_scheduled_for=$2 where id=$1", [order,"2099-01-06T12:00:00Z"]);
    assert.equal(await startedAt(), null);
    assert.equal((await db.query("select count(*)::int as count from event_attendance")).rows[0].count, 0);
    assert.equal((await getTrip()).status, "cancelled");
    await db.exec("rollback");
    assert.deepEqual(await getTrip(), beforeReturn);
    await db.exec("begin");
    const clientReturn = (await scheduleReturn("client")).rows[0].receipt;
    assert.equal(clientReturn.returnMethod, "client");
    assert.equal((await getTrip()).status, "cancelled");
    assert.equal((await orderSchedule()).equipment_return_method, "none");
    assert.equal((await orderSchedule()).equipment_return_scheduled_for.toISOString(), returnAt);
    assert.equal((await orderSchedule()).event_date, "2099-01-01");
    assert.deepEqual(await getTrip(siblingDelivery), deliveryBefore);
    await db.exec("rollback");

    await db.query("insert into event_attendance values ($1,$2)", [order,waiter]);
    await db.query("insert into collection_schedule_requests(id,company_id,assignment_id,requested_by,scheduled_for,reason,suggested_return_method,suggested_waiter_id) values ($1,$2,$3,$4,$5,$6,$7,$8)",
      [request2,company,assignment,nextDriver,returnAt,"Waiter is already there","waiter",waiter]);
    assert.deepEqual(await getTrip(), beforeReturn);
    await db.exec("begin");
    const waiterReturn = (await scheduleReturn(null,null,request2)).rows[0].receipt;
    assert.equal(waiterReturn.waiterId, waiter);
    assert.equal((await db.query("select status from collection_schedule_requests where id=$1", [request2])).rows[0].status, "approved");
    assert.equal((await orderSchedule()).equipment_return_waiter_id, waiter);
    assert.equal((await getTrip()).status, "cancelled");
    await db.exec("rollback");

    await db.exec("alter table audit_logs add check (action <> 'collection_rescheduled') not valid");
    await assert.rejects(scheduleReturn(null,null,request2), /check constraint/);
    assert.deepEqual(await getTrip(), beforeReturn);
    assert.equal((await orderSchedule()).equipment_return_scheduled_for, null);
    assert.equal((await db.query("select status from collection_schedule_requests where id=$1", [request2])).rows[0].status, "pending");
    await assert.rejects(move(admin, null, "2099-01-04T08:00:00Z"), /check constraint/);
    assert.equal((await getTrip()).scheduled_for.toISOString(), "2099-01-03T08:00:00.000Z");
    assert.equal(await due("expected"), "2099-01-03T09:00:00.000Z");
    await db.query("update driver_assignments set status='en_route' where id=$1", [assignment]);
    await assert.rejects(move(admin, null, "2099-01-04T08:00:00Z"), /has not started/);
  } finally {
    await db.close();
  }
});
