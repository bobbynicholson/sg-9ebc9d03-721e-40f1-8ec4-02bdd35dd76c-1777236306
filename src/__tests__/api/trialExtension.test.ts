/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from "next";
import { handler } from "@/pages/api/admin/platform/extend-trial";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";

jest.mock("@/lib/supabase/server", () => ({ createPagesServerClient: jest.fn() }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: jest.fn() }));
jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (fn: unknown) => fn }));

const companyId = "00000000-0000-4000-8000-000000000123";
const expectedEndsAt = "2026-12-30T12:00:00.000Z";

async function request(options: { role?: string; signedOut?: boolean; mandate?: boolean; overlaps?: boolean; date?: string; days?: number; endsAt?: string } = {}) {
  const roleQuery = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: { role: options.role || "super_admin" } }) };
  jest.mocked(createPagesServerClient).mockReturnValue({
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user: options.signedOut ? null : { id: "admin" } } }) },
    from: jest.fn().mockReturnValue(roleQuery),
  } as never);
  const mandateQuery = { ...roleQuery, maybeSingle: jest.fn().mockResolvedValue({ data: options.mandate ? { company_id: companyId } : null }) };
  const updateQuery = { update: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(), gt: jest.fn().mockReturnThis(), is: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: options.overlaps ? null : { id: companyId } }) };
  const from = jest.fn((table: string) => table === "companies" ? updateQuery : mandateQuery);
  jest.mocked(getServiceSupabase).mockReturnValue({ from });
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await handler({ method: "POST", body: { companyId, days: options.days ?? 7, expectedEndsAt: options.date || expectedEndsAt, endsAt: options.endsAt } } as NextApiRequest, res as unknown as NextApiResponse);
  return { res, from, updateQuery, mandateQuery };
}

beforeEach(() => { jest.clearAllMocks(); jest.useFakeTimers().setSystemTime(new Date("2026-12-09T12:00:00Z")); });
afterEach(() => jest.useRealTimers());

test("platform owner extends the exact active trial without setting paid status", async () => {
  const { res, updateQuery } = await request();
  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.json).toHaveBeenCalledWith({ trialEndsAt: "2027-01-06T12:00:00.000Z" });
  expect(updateQuery.eq).toHaveBeenCalledWith("subscription_status", "trial");
  expect(updateQuery.eq).toHaveBeenCalledWith("trial_ends_at", expectedEndsAt);
  expect(updateQuery.update.mock.calls[0][0]).not.toHaveProperty("subscription_status");
});
test("company admin and signed-out caller cannot extend", async () => {
  const admin = await request({ role: "admin" });
  expect(admin.res.status).toHaveBeenCalledWith(403);
  expect(admin.from).not.toHaveBeenCalled();
  const anon = await request({ signedOut: true });
  expect(anon.res.status).toHaveBeenCalledWith(401);
  expect(anon.from).not.toHaveBeenCalled();
});
test("stale or expired trial cannot be extended", async () => {
  expect((await request({ overlaps: true })).res.status).toHaveBeenCalledWith(409);
  const expired = await request({ date: "2026-12-09T12:00:00Z" });
  expect(expired.res.status).toHaveBeenCalledWith(409);
  expect(expired.from).not.toHaveBeenCalled();
});
test("a PayFast billing schedule blocks a conflicting local-only extension", async () => {
  const { res, from, mandateQuery } = await request({ mandate: true });
  expect(res.status).toHaveBeenCalledWith(409);
  expect(from).not.toHaveBeenCalledWith("companies");
  expect(mandateQuery.select).toHaveBeenCalledWith("company_id");
});

test("saves an exact future end date (changing the date does not mark a trial paid)", async () => {
  const endsAt = "2026-12-28T16:30:00.000Z";
  const { res, updateQuery } = await request({ endsAt });
  expect(res.status).toHaveBeenCalledWith(200);
  expect(updateQuery.update).toHaveBeenCalledWith(expect.objectContaining({ trial_ends_at: endsAt }));
  const past = await request({ endsAt: "2026-12-01T09:00:00.000Z" });
  expect(past.res.status).toHaveBeenCalledWith(400);
  expect(past.updateQuery.update).not.toHaveBeenCalled();
});
