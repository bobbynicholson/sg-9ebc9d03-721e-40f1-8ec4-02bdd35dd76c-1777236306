/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from "next";
import handler from "@/pages/api/auth/provision-company";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";

jest.mock("@/lib/supabase/server", () => ({ createPagesServerClient: jest.fn() }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: jest.fn() }));
jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (fn: unknown) => fn }));

const verified = {
  id: "verified-user",
  email: "owner@example.test",
  email_confirmed_at: "2026-12-09T09:00:00.000Z",
  user_metadata: { cateringms_signup: "trial_v1" },
};
const rpc = jest.fn();
let configuredDays: string | undefined;

async function call(user: unknown, extra: Partial<NextApiRequest> = {}) {
  jest.mocked(createPagesServerClient).mockReturnValue({ auth: { getUser: jest.fn().mockResolvedValue({ data: { user }, error: null }) } } as never);
  const lookup = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: configuredDays ? { value: configuredDays } : null, error: null }) };
  jest.mocked(getServiceSupabase).mockReturnValue({ rpc, from: jest.fn().mockReturnValue(lookup) });
  const req = { method: "POST", headers: { "content-type": "application/json" }, body: {}, ...extra } as NextApiRequest;
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis(), setHeader: jest.fn() };
  await handler(req, res as unknown as NextApiResponse);
  return res;
}

beforeEach(() => { jest.resetAllMocks(); configuredDays = undefined; });

test.each([null, { ...verified, email_confirmed_at: null }])("rejects unverified identity without any service write", async (user) => {
  const res = await call(user);
  expect(res.status).toHaveBeenCalledWith(401);
  expect(getServiceSupabase).not.toHaveBeenCalled();
});

test.each([{ ...verified, user_metadata: {} }, { ...verified, invited_at: "2026-12-08T00:00:00Z" }])("does not turn a staff account into a trial owner", async (user) => {
  const res = await call(user);
  expect(res.status).toHaveBeenCalledWith(403);
  expect(rpc).not.toHaveBeenCalled();
});

test("ignores forged body fields; provisions only for the authenticated identity, using the server's 30-day window", async () => {
  rpc.mockResolvedValue({ data: [{ company_slug: "test-catering", trial_end: "2027-01-08T09:00:00.000Z", created: true }], error: null });
  const res = await call(verified, { body: { userId: "someone-else", companyId: "spoof-company", role: "super_admin", trialDays: 999, subscriptionStatus: "active" } });
  expect(rpc).toHaveBeenCalledWith("provision_verified_company_trial", { p_user_id: "verified-user", p_trial_days: 30 });
  expect(res.status).toHaveBeenCalledWith(201);
  expect(res.json).toHaveBeenCalledWith({ workspaceUrl: "/test-catering/admin/onboarding", trialEndsAt: "2027-01-08T09:00:00.000Z" });
});

test("returns the same workspace on a repeated request", async () => {
  rpc.mockResolvedValue({ data: [{ company_slug: "test-catering", trial_end: "2027-01-08T09:00:00.000Z", created: false }], error: null });
  const res = await call(verified);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ workspaceUrl: "/test-catering/admin/onboarding" }));
});

test("cross-site attempts never reach authentication", async () => {
  const res = await call(verified, { headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" } });
  expect(res.status).toHaveBeenCalledWith(415);
  expect(createPagesServerClient).not.toHaveBeenCalled();
});

test("configuration or database errors are not sent to the client", async () => {
  rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "private fixture details" } });
  const res = await call(verified);
  expect(res.status).toHaveBeenCalledWith(503);
  expect(JSON.stringify(res.json.mock.calls)).not.toContain("private fixture");
});

test("uses the platform owner's configured duration for a new trial", async () => {
  configuredDays = "45";
  rpc.mockResolvedValue({ data: [{ company_slug: "test-catering", trial_end: "2027-01-23T09:00:00.000Z", created: true }], error: null });
  const res = await call(verified, { body: { trialDays: 12 } });
  expect(rpc).toHaveBeenCalledWith("provision_verified_company_trial", { p_user_id: "verified-user", p_trial_days: 45 });
  expect(res.status).toHaveBeenCalledWith(201);
});
