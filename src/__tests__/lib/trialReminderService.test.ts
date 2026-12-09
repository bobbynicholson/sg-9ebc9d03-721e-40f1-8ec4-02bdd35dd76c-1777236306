/** @jest-environment node */
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendDueTrialReminders } from "@/services/trialReminderService";

type Row = Record<string, any>;
function fixture() {
  const c = (id: string, date: string, patch: Row = {}) => ({
    id, owner_id: id + "-owner", trial_ends_at: date, subscription_status: "trial", is_active: true, deleted_at: null, ...patch,
  });
  const companies = [
    c("due", "2026-12-11T12:00:00.000Z"),
    c("too-early", "2026-12-11T13:00:00.000Z"),
    c("expired", "2026-12-09T12:00:00.000Z"),
    c("paid", "2026-12-11T11:00:00.000Z", { subscription_status: "active" }),
    c("deactivated", "2026-12-11T11:00:00.000Z", { is_active: false }),
    c("deleted", "2026-12-11T11:00:00.000Z", { deleted_at: "2026-12-01" }),
  ];
  const events: Row[] = [];
  const db = { from(table: string) {
    const rows: Row[] = table === "companies" ? companies : events;
    let first = false;
    let change: Row | undefined;
    const filters: Array<(r: Row) => boolean> = [];
    const query = {
      eq(k: string, v: unknown) { filters.push(r => r[k] === v); return this; },
      is(k: string, v: unknown) { return this.eq(k, v); },
      not(k: string, _op: string, v: unknown) { filters.push(r => r[k] !== v); return this; },
      gt(k: string, v: string) { filters.push(r => r[k] > v); return this; },
      lte(k: string, v: string) { filters.push(r => r[k] <= v); return this; },
      or(expr: string) { filters.push(r => r.claimed_at === null || r.claimed_at < expr.split("lt.")[1]); return this; },
      order() { return this; },
      select() { return this; },
      update(v: Row) { change = v; return this; },
      upsert(v: Row) {
        if (!rows.some(r => r.company_id === v.company_id && r.notification_type === v.notification_type && r.trial_ends_at === v.trial_ends_at)) {
          rows.push({ ...v, claimed_at: null, id: "event-" + rows.length });
        }
        return this;
      },
      maybeSingle() { first = true; return this; },
      then(resolve: (result: { data: Row | Row[] | null; error: null }) => void) {
        const result = rows.filter(r => filters.every(fn => fn(r)));
        if (change) for (const row of result) Object.assign(row, change);
        resolve({ data: first ? result[0] || null : result, error: null });
      },
    };
    return query;
  }};
  return { db: db as unknown as SupabaseClient, events, companies };
}
const now = new Date("2026-12-09T12:00:00Z");
test("sends once when two days remain, not to paid, expired, deleted or deactivated companies", async () => {
  const { db, events } = fixture();
  const send = jest.fn(async () => true);
  expect(await sendDueTrialReminders(db, now, send)).toEqual({ sent: 1, failed: 0 });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: "due" }), 2, "trial-ending:due:2026-12-11T12:00:00.000Z");
  expect(events[0].sent_at).toBeTruthy();
  expect(await sendDueTrialReminders(db, now, send)).toEqual({ sent: 0, failed: 0 });
});
test("retries a failed delivery without a false sent record and uses the same send key", async () => {
  const { db, events } = fixture();
  const send = jest.fn(async (..._args: unknown[]) => false).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  expect(await sendDueTrialReminders(db, now, send)).toEqual({ sent: 0, failed: 1 });
  expect(events[0].sent_at).toBeNull();
  expect(await sendDueTrialReminders(db, new Date("2026-12-09T12:45:00Z"), send)).toEqual({ sent: 1, failed: 0 });
  expect(send.mock.calls[0][2]).toBe(send.mock.calls[1][2]);
});
test("an extension gets a new reminder only for the new expiry, not at the old date", async () => {
  const { db, companies } = fixture();
  const send = jest.fn(async () => true);
  await sendDueTrialReminders(db, now, send);
  companies[0].trial_ends_at = "2026-12-18T12:00:00.000Z";
  await sendDueTrialReminders(db, now, send);
  expect(send).toHaveBeenCalledTimes(1);
  await sendDueTrialReminders(db, new Date("2026-12-16T12:00:00Z"), send);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ id: "due" }), 2, "trial-ending:due:2026-12-18T12:00:00.000Z");
});
