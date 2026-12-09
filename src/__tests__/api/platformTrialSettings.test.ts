/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from "next";
import handler from "@/pages/api/platform/app-config";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
import { TRIAL_DAYS_CONFIG_KEY } from "@/lib/platformBilling";

jest.mock("@/lib/supabase/server", () => ({ createPagesServerClient: jest.fn() }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: jest.fn() }));
jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (fn: unknown) => fn }));

async function save(value: string, role = "super_admin") {
  const lookup = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: { role } }) };
  jest.mocked(createPagesServerClient).mockReturnValue({
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: "operator" } } }) },
    from: jest.fn().mockReturnValue(lookup),
  } as never);
  const upsert = jest.fn().mockResolvedValue({ error: null });
  const remove = jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ error: null }) });
  const db = { from: jest.fn().mockReturnValue({ upsert, delete: remove }) };
  jest.mocked(getServiceSupabase).mockReturnValue(db);
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await handler({ method: "PUT", body: { key: TRIAL_DAYS_CONFIG_KEY, value } } as NextApiRequest, res as unknown as NextApiResponse);
  return { res, db, upsert, remove };
}

test("platform owner saves a supported duration", async () => {
  const { res, upsert } = await save("45");
  expect(res.status).toHaveBeenCalledWith(200);
  expect(upsert).toHaveBeenCalledWith({ key: TRIAL_DAYS_CONFIG_KEY, value: "45" }, { onConflict: "key" });
});
test("ordinary tenant administrator cannot change the default", async () => {
  const { res, db } = await save("45", "company_admin");
  expect(res.status).toHaveBeenCalledWith(403);
  expect(db.from).not.toHaveBeenCalled();
});
test.each(["0", "2.5", "366", "days"])("invalid duration %s is not saved", async (value) => {
  const { res, upsert } = await save(value);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(upsert).not.toHaveBeenCalled();
});
test("clearing the override restores the default", async () => {
  const { res, remove } = await save("");
  expect(remove).toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith({ ok: true, deleted: true });
});
