/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from "next";
import expireTrials from "@/pages/api/cron/expire-trials";
import { requireCronAuth } from "@/lib/cronAuth";
import { getServiceSupabase } from "@/lib/supabase/service";
import { sendDueTrialReminders } from "@/services/trialReminderService";
import { notificationService } from "@/services/notificationService";

jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (fn: unknown) => fn }));
jest.mock("@/lib/cronAuth", () => ({ requireCronAuth: jest.fn() }));
jest.mock("@/lib/cronHeartbeat", () => ({ recordCronHeartbeat: jest.fn() }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: jest.fn() }));
jest.mock("@/services/trialReminderService", () => ({ sendDueTrialReminders: jest.fn() }));
jest.mock("@/services/notificationService", () => ({ notificationService: { broadcastNotification: jest.fn() } }));
jest.mock("@/services/billingEmailService", () => ({ billingEmailService: { notifyTrialEnding: jest.fn() } }));

async function run({ dryRun = false, unauthorized = false, alreadyPaid = false } = {}) {
  jest.mocked(requireCronAuth).mockResolvedValue(unauthorized ? { ok: false } : { ok: true, source: "cron" });
  jest.mocked(sendDueTrialReminders).mockResolvedValue({ sent: 1, failed: 0 });
  const lapsed = { id: "trial-test", company_name: "Synthetic", trial_ends_at: "2026-12-09T12:00:00.000Z" };
  const filter = (data: unknown) => ({
    select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), neq: jest.fn().mockReturnThis(),
    lt: jest.fn().mockReturnThis(), lte: jest.fn().mockReturnThis(), is: jest.fn().mockReturnThis(),
    not: jest.fn().mockReturnThis(), in: jest.fn().mockReturnThis(), limit: jest.fn().mockResolvedValue({ data, error: null }),
    then: (resolve: (x: unknown) => void) => resolve({ data, error: null }),
  });
  const write = filter(alreadyPaid ? [] : [{ id: lapsed.id }]);
  const update = jest.fn().mockReturnValue(write);
  const from = jest.fn((table: string) => table === "companies" ? { ...filter([lapsed]), update } : filter([]));
  jest.mocked(getServiceSupabase).mockReturnValue({ from });
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await expireTrials({ method: "GET", query: dryRun ? { dryRun: "1" } : {} } as NextApiRequest, res as unknown as NextApiResponse);
  return { res, update, write, lapsed, from };
}
beforeEach(() => { jest.clearAllMocks(); jest.useFakeTimers().setSystemTime(new Date("2026-12-09T12:00:00Z")); });
afterEach(() => jest.useRealTimers());

test("suspends a trial exactly at the cutoff and notifies only the suspended tenant", async () => {
  const { res, update, write, lapsed } = await run();
  expect(update).toHaveBeenCalledWith({ subscription_status: "suspended", updated_at: lapsed.trial_ends_at });
  expect(write.eq).toHaveBeenCalledWith("subscription_status", "trial");
  expect(write.lte).toHaveBeenCalledWith("trial_ends_at", lapsed.trial_ends_at);
  expect(notificationService.broadcastNotification).toHaveBeenCalledWith(expect.objectContaining({ companyId: lapsed.id }), expect.anything());
  expect(res.json).toHaveBeenCalledWith({ ok: true, expired: 1, trial_reminders: 1, reminder_failures: 0 });
});
test("concurrent payment or extension is not overridden or falsely announced", async () => {
  const { res } = await run({ alreadyPaid: true });
  expect(notificationService.broadcastNotification).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ expired: 0 }));
});
test("dry run neither sends reminders nor suspends trials, and unauthenticated calls never touch company data", async () => {
  const dry = await run({ dryRun: true });
  expect(sendDueTrialReminders).not.toHaveBeenCalled();
  expect(dry.update).not.toHaveBeenCalled();
  expect(dry.res.json).toHaveBeenCalledWith(expect.objectContaining({ would_expire: 1 }));
  const blocked = await run({ unauthorized: true });
  expect(blocked.from).not.toHaveBeenCalled();
});
