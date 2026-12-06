import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("unused staff deletion is atomic, tenant-scoped and preserves linked work", async () => {
  const db = new PGlite();
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const [company, other, actor, clean, signedIn, assigned, legacy, outside, active, protectedRole, roleViaDepartment, staffCaller, arrTarget, authRef] = Array.from({ length: 14 }, (_, i) => id(i+1));
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key, last_sign_in_at timestamptz);
      create table auth.identities(id uuid primary key, user_id uuid references auth.users(id) on delete cascade);
      create table profiles(id uuid primary key references auth.users on delete cascade, company_id uuid, role text,
        active_role text, deleted_at timestamptz, is_active boolean, last_sign_in_at timestamptz);
      create table user_departments(user_id uuid references profiles(id) on delete cascade, department text);
      create table shifts(id uuid primary key, worker_id uuid references profiles(id) on delete cascade);
      create table orders(id uuid primary key, assigned_driver_id uuid);
      create table notifications(recipient_ids uuid[]);
      create table attachments(owner uuid references auth.users on delete set null);
      create table audit_logs(company_id uuid, user_id uuid, action text, entity_type text, entity_id uuid, details jsonb);
    `);
    for (const [uid, tenant, role, enabled, login] of [
      [actor, company, "company_admin", true, null],
      [clean, company, "shopping_staff", false, null],
      [signedIn, company, "cleaning_staff", false, "2026-10-01T08:00:00Z"],
      [assigned, company, "driver", false, null],
      [legacy, company, "driver", false, null],
      [outside, other, "driver", false, null],
      [active, company, "driver", true, null],
      [protectedRole, company, "owner", false, null],
      [roleViaDepartment, company, "kitchen_staff", false, null],
      [staffCaller, company, "driver", true, null],
      [arrTarget, company, "driver", false, null],
      [authRef, company, "driver", false, null],
    ]) {
      await db.query("insert into auth.users values ($1,$2)", [uid, login]);
      await db.query("insert into profiles (id,company_id,role,is_active) values ($1,$2,$3,$4)", [uid,tenant,role,enabled]);
    }
    await db.query("insert into auth.identities values ($1,$2)", [id(21), clean]);
    await db.query("insert into user_departments values ($1,'buyer'),($2,'admin')", [clean,roleViaDepartment]);
    await db.query("insert into shifts values ($1,$2)", [id(22),assigned]);
    await db.query("insert into orders values ($1,$2)", [id(23),legacy]);
    await db.query("insert into notifications values (array[$1::uuid])", [arrTarget]);
    await db.query("insert into attachments values ($1)", [authRef]);
    await db.exec(await readFile(new URL("../../supabase/migrations/20261205204000_safe_staff_account_deletion.sql", import.meta.url), "utf8"));
    const call = (target, caller = actor) => db.query("select public.delete_unused_staff_account($1,$2)", [caller,target]);
    assert.deepEqual((await db.query(`select
      has_function_privilege('authenticated','public.delete_unused_staff_account(uuid,uuid)','execute') as client,
      has_function_privilege('service_role','public.delete_unused_staff_account(uuid,uuid)','execute') as service`)).rows,
    [{ client: false, service: true }]);
    await assert.rejects(call(actor), /own account/);
    await assert.rejects(call(outside), /not in your company/);
    await assert.rejects(call(clean, staffCaller), /active administrator/);
    await assert.rejects(call(active), /Deactivate this user/);
    await assert.rejects(call(signedIn), /signed in before/);
    await assert.rejects(call(protectedRole), /protected role/);
    await assert.rejects(call(roleViaDepartment), /protected role/);
    for (const target of [assigned, legacy, arrTarget, authRef]) await assert.rejects(call(target), /linked to existing work/);
    assert.equal((await db.query("select count(*)::int as n from auth.users")).rows[0].n, 12);
    await db.exec("alter table audit_logs add constraint reject_audit check (false)");
    await assert.rejects(call(clean), /reject_audit/);
    assert.equal((await db.query("select count(*)::int as n from user_departments where user_id=$1", [clean])).rows[0].n, 1);
    assert.equal((await db.query("select count(*)::int as n from auth.users where id=$1", [clean])).rows[0].n, 1);
    await db.exec("alter table audit_logs drop constraint reject_audit");
    await db.exec("set role service_role");
    await call(clean);
    await db.exec("reset role");
    assert.equal((await db.query("select count(*)::int as n from auth.users where id=$1", [clean])).rows[0].n, 0);
    assert.equal((await db.query("select count(*)::int as n from profiles where id=$1", [clean])).rows[0].n, 0);
    assert.equal((await db.query("select count(*)::int as n from auth.identities")).rows[0].n, 0);
    assert.equal((await db.query("select count(*)::int as n from shifts")).rows[0].n, 1);
    assert.deepEqual((await db.query("select action, user_id, entity_id from audit_logs")).rows,
      [{ action: "unused_staff_account_deleted", user_id: actor, entity_id: clean }]);
  } finally { await db.close(); }
});
