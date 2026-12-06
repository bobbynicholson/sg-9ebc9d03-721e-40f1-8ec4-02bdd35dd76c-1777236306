import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("return advances in order, preserves delivery, and closes bookings and audit atomically", async () => {
  const db = new PGlite();
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const [company, assignee, admin, stranger, order, foreignBooking, cancelledBooking] = [1,2,3,4,5,6,7].map(id);
  const scheduled = "2026-12-05T20:00:00Z";
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table profiles(id uuid, company_id uuid, role text, deleted_at timestamptz, is_active boolean);
      create table user_departments(user_id uuid, department text);
      create table orders(id uuid primary key, company_id uuid, equipment_return_waiter_id uuid,
        equipment_return_method text, equipment_return_scheduled_for timestamptz, status text, deleted_at timestamptz);
      create table equipment_bookings(id uuid, company_id uuid, order_id uuid, status text, quantity int,
        returned_quantity int, returned_at timestamptz, returned_by_user_id uuid);
      create table audit_logs(company_id uuid, user_id uuid, action text, entity_type text, entity_id uuid, details jsonb);
      insert into profiles values ('${assignee}','${company}','waiter',null,true),
        ('${admin}','${company}','company_admin',null,true), ('${stranger}','${company}','driver',null,true);
      insert into orders values ('${order}','${company}','${assignee}','waiter','${scheduled}','delivered',null);
      insert into equipment_bookings values ('${id(8)}','${company}','${order}','booked',2,0,null,null),
        ('${foreignBooking}','${id(10)}','${order}','booked',9,0,null,null),
        ('${cancelledBooking}','${company}','${order}','cancelled',3,0,null,null);
    `);
    for (const file of ["20261205170000_equipment_return_start.sql", "20261205180000_equipment_return_journey.sql"]) {
      await db.exec(await readFile(new URL("../../supabase/migrations/" + file, import.meta.url), "utf8"));
    }
    assert.equal((await db.query("select has_function_privilege('authenticated','public.advance_equipment_return_journey(uuid,uuid,uuid,uuid,timestamptz,text,boolean)','execute') as allowed")).rows[0].allowed, false);
    const step = async (name, actor = assignee, confirmed = false, at = scheduled) => (await db.query(
      "select public.advance_equipment_return_journey($1,$2,$3,$4,$5,$6,$7) as state",
      [company, actor, assignee, order, at, name, confirmed])).rows[0].state;
    await assert.rejects(step("arrive"), /Start this return first/);
    await db.query("update orders set equipment_return_started_at=now() where id=$1", [order]);
    await assert.rejects(step("arrive", stranger), /Not authorized/);
    await assert.rejects(step("collect"), /Mark arrival/);
    await assert.rejects(step("arrive", assignee, false, "2026-12-06T20:00:00Z"), /assignment changed/);
    assert.ok((await step("arrive", admin)).arrivedAt);
    assert.equal((await step("arrive", admin)).changed, false);
    assert.ok((await step("collect")).collectedAt);
    await assert.rejects(step("back_at_base"), /Confirm the equipment count/);
    assert.ok((await step("back_at_base", admin, true)).backAt);
    assert.equal((await step("back_at_base", admin, true)).changed, false);
    assert.deepEqual((await db.query("select status,returned_quantity,returned_by_user_id from equipment_bookings order by id")).rows, [
      { status:"booked", returned_quantity:0, returned_by_user_id:null },
      { status:"cancelled", returned_quantity:0, returned_by_user_id:null },
      { status:"returned", returned_quantity:2, returned_by_user_id:assignee },
    ]);
    assert.equal((await db.query("select status from orders")).rows[0].status,"delivered");
    assert.deepEqual((await db.query("select user_id from audit_logs order by action")).rows.map(r=>r.user_id),[admin,admin,assignee]);
    await db.query("update orders set equipment_return_scheduled_for=now() where id=$1",[order]);
    assert.deepEqual((await db.query("select equipment_return_started_at, equipment_return_arrived_at, equipment_return_collected_at, equipment_return_back_at from orders")).rows[0],
      {equipment_return_started_at:null,equipment_return_arrived_at:null,equipment_return_collected_at:null,equipment_return_back_at:null});
  } finally { await db.close(); }
});
