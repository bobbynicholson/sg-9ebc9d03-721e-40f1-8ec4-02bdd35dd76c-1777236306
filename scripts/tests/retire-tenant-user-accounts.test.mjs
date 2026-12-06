import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("permanent account removal preserves linked shifts and checks company, authority, and Auth state", async () => {
  const db = new PGlite();
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12,"0");
  const [company, other, owner, business, opsAdmin, driver, outside, client, platform, secondOwner] =
    Array.from({ length: 10 }, (_, i) => id(i+1));
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key, deleted_at timestamptz);
      create table public.profiles(id uuid primary key references auth.users(id) on delete cascade,
        company_id uuid, role text, active_role text, deleted_at timestamptz, is_active boolean, email text);
      create table public.user_departments(user_id uuid, department text);
      create table public.audit_logs(company_id uuid, user_id uuid, action text, entity_type text, entity_id uuid, details jsonb);
      create table public.shifts(id uuid primary key, driver_id uuid references public.profiles(id) on delete cascade);
      grant usage on schema public to authenticated, service_role;
      grant select,update on public.profiles to authenticated;
    `);
    for (const [uid, tenant, role, active] of [
      [owner,company,"owner",true], [business,company,"company_admin",true], [opsAdmin,company,"admin",true],
      [driver,company,"driver",true], [outside,other,"driver",true], [client,company,"client",true],
      [platform,company,"super_admin",true], [secondOwner,company,"owner",true],
    ]) {
      await db.query("insert into auth.users (id) values ($1)",[uid]);
      await db.query("insert into profiles (id,company_id,role,active_role,is_active,email) values ($1,$2,$3,$3,$4,'person@example.test')",
        [uid,tenant,role,active]);
    }
    await db.query("insert into shifts values ($1,$2)",[id(55),driver]);
    await db.exec(await readFile(new URL("../../supabase/migrations/20261205210000_retire_tenant_user_accounts.sql",import.meta.url),"utf8"));
    const call = async (actor,target,step="begin") => (await db.query("select manage_tenant_account_removal($1,$2,$3) as status",[actor,target,step])).rows[0].status;
    await assert.rejects(call(owner,owner),/own account/);
    await assert.rejects(call(owner,outside),/not in your company/);
    await assert.rejects(call(owner,client),/managed separately/);
    await assert.rejects(call(owner,platform),/managed separately/);
    await assert.rejects(call(opsAdmin,business),/business administrator/);
    await assert.rejects(call(business,owner),/another company owner/);
    assert.equal(await call(owner,secondOwner),"pending");
    // A transfer/deactivation must not leave the company without another active owner.
    await db.query("update profiles set role='super_admin',active_role='super_admin' where id=$1",[platform]);
    await assert.rejects(call(platform,owner),/another active company owner/);
    assert.equal(await call(opsAdmin,driver),"pending");
    assert.equal(await call(opsAdmin,driver),"pending");
    await db.exec("set role authenticated");
    await assert.rejects(call(opsAdmin,driver),/permission denied/);
    await assert.rejects(db.query("update profiles set is_active=true where id=$1",[driver]),/cannot be reactivated/);
    await assert.rejects(db.query("update profiles set account_removed_at=now() where id=$1",[driver]),/deletion workflow/);
    await db.exec("reset role");
    await assert.rejects(call(opsAdmin,driver,"finish"),/has not been removed yet/);
    // Emulate the supported Auth soft-deletion result: FK identity stays intact.
    await db.query("update auth.users set deleted_at=now() where id=$1",[driver]);
    assert.equal(await call(opsAdmin,driver,"finish"),"removed");
    assert.equal(await call(opsAdmin,driver,"begin"),"removed");
    assert.deepEqual((await db.query("select driver_id from shifts")).rows,[{driver_id:driver}]);
    const [record]=(await db.query("select is_active,email,account_removed_at from profiles where id=$1",[driver])).rows;
    assert.equal(record.is_active,false);
    assert.match(record.email,/@accounts.invalid$/);
    assert.ok(record.account_removed_at);
    assert.deepEqual((await db.query("select action from audit_logs where entity_id=$1 order by action",[driver])).rows,
      [{action:"user_permanent_removal_started"},{action:"user_permanently_removed"}]);
  } finally { await db.close(); }
});
