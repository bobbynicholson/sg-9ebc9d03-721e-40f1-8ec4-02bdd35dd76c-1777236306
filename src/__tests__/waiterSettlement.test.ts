import { buildWaiterSettlementShifts, loadWaiterSettlementClocks } from "@/services/driver/waiterSettlement";
import { driverPayService, type DriverShift } from "@/services/driverPayService";
import { formatWorkDuration, workClockInput, workClockISO } from "@/lib/workDuration";
import { setPortalTimeSettings, resetPortalTime } from "@/lib/portalTime";
import { waiterWorkClockPatch } from "@/lib/waiterWorkClock";

jest.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const range = { from: "2026-12-03", to: "2026-12-03" };
const base = { company_id: "c", driver_id: "u", shift_date: range.from, status: "completed", deleted_at: null, rate_multiplier: null };
const driverShifts = [
  { ...base, id: "d1", actual_start: "2026-12-03T09:10:12.753Z", actual_end: "2026-12-03T10:39:06.685Z", hours_worked: 1.48 },
  { ...base, id: "d2", actual_start: "2026-12-03T12:27:33.480Z", actual_end: "2026-12-03T13:15:01.581Z", hours_worked: .79 },
] as DriverShift[];
const sessions = [
  { id: "w1", user_id: "u", order_id: null, started_at: "2026-12-03T10:39:06.685Z", ended_at: "2026-12-03T10:39:19.755Z" },
  { id: "w2", user_id: "u", order_id: "o", started_at: "2026-12-03T10:39:19.755Z", ended_at: "2026-12-03T12:27:09.919Z" },
];
const attendance = [{ id: "a", waiter_id: "u", order_id: "o", work_started_at: "2026-12-03T12:27:09.919Z", work_ended_at: "2026-12-03T12:27:09.919Z" }];
const args = { companyId: "c", range, timezone: "Africa/Johannesburg", driverShifts, sessions, attendance };

function database(errorTable?: string) {
  const tables: Record<string, unknown> = {
    companies: { timezone: args.timezone, default_driver_hourly_rate: 50 },
    profiles: [{ id: "u", hourly_rate: 50 }], driver_shifts: driverShifts,
    role_work_sessions: sessions, event_attendance: attendance,
  };
  return { from: jest.fn((table: string) => {
    let single = table === "companies";
    const q: any = {};
    for (const key of ["select", "eq", "in", "is", "not", "gte", "lte", "lt", "order"]) q[key] = jest.fn(() => q);
    q.single = q.maybeSingle = jest.fn(() => { single = true; return q; });
    q.then = (resolve: any, reject: any) => Promise.resolve({ data: single && table === "profiles" ? (tables.profiles as any[])[0] : tables[table] || [], error: table === errorTable ? new Error("clock unavailable") : null }).then(resolve, reject);
    return q;
  }) };
}

afterEach(() => { jest.restoreAllMocks(); resetPortalTime(); });

test("recovers waiter time from its shared clock and excludes the overwritten attendance mirror", () => {
  const result = buildWaiterSettlementShifts(args);
  expect(result).toHaveLength(2);
  expect(result.every(s => s.settlement_role === "waiter" && !s.payroll_review_reason)).toBe(true);
  expect(formatWorkDuration(result.reduce((sum, s) => sum + s.hours_worked!, 0))).toBe("1h 48m");
});

test("bulk settlement and expanded details include both roles with the same total and no duplicate driver clock", async () => {
  const db = database();
  jest.spyOn(driverPayService, "_listCompletedDeliveries").mockResolvedValue([]);
  const summary = await driverPayService.getPaySummary({ companyId: "c", driverId: "u", range }, db);
  const bulk = (await driverPayService.getBulkPayTotals({ companyId: "c", driverIds: ["u"], range }, db)).get("u")!;
  expect(summary.shifts.map(s => s.role)).toEqual(["driver", "waiter", "waiter", "driver"]);
  expect(summary.totals.hours_total).toBe(4.07);
  expect(summary.totals.hourly_pay).toBe(203.68);
  expect(bulk.hours_total).toBe(summary.totals.hours_total);
  expect(bulk.hourly_pay).toBe(summary.totals.hourly_pay);
  expect(formatWorkDuration(summary.totals.hours_total)).toBe("4h 04m");
});

test("overlapping roles are held instead of adding the same time twice", () => {
  const result = buildWaiterSettlementShifts({ ...args, sessions: [{ ...sessions[1], started_at: "2026-12-03T10:00:00Z" }] });
  expect(result[0].payroll_review_reason).toMatch(/overlaps/);
});

test("legacy attendance is used only when there is no shared waiter session", () => {
  const result = buildWaiterSettlementShifts({ ...args, sessions: [], attendance: [{ ...attendance[0], work_started_at: sessions[1].started_at }] });
  expect(result).toHaveLength(1);
  expect(result[0].settlement_source).toBe("event_attendance");
});

test("uses the company calendar day at a UTC boundary", () => {
  expect(buildWaiterSettlementShifts({ ...args, attendance: [], sessions: [{ ...sessions[0], started_at: "2026-12-02T22:30:00Z", ended_at: "2026-12-02T23:30:00Z" }] })[0].shift_date).toBe(range.from);
  expect(buildWaiterSettlementShifts({ ...args, attendance: [], sessions: [{ ...sessions[0], started_at: "2026-12-03T22:30:00Z", ended_at: "2026-12-03T23:30:00Z" }] })).toHaveLength(0);
});

test("clock read failures prevent an incomplete payout calculation", async () => {
  await expect(loadWaiterSettlementClocks(database("role_work_sessions"), { companyId: "c", driverIds: ["u"], range })).rejects.toThrow("clock unavailable");
});

test("decimal hours display as minutes and clock editing uses company timezone", () => {
  expect(formatWorkDuration(.79)).toBe("0h 47m");
  expect(formatWorkDuration(1.48)).toBe("1h 29m");
  expect(formatWorkDuration(4 + 20 / 60)).toBe("4h 20m");
  setPortalTimeSettings({ timeZone: "Africa/Johannesburg", timeFormat: "24h" });
  expect(workClockInput(driverShifts[0].actual_start)).toBe("2026-12-03T11:10:12.753");
  expect(workClockISO(workClockInput(driverShifts[0].actual_start))).toBe(driverShifts[0].actual_start);
  expect(workClockISO("2026-12-03T11:10:12")).toBe("2026-12-03T09:10:12.000Z");
  expect(workClockISO("")).toBe("");
  expect(formatWorkDuration(13.07 / 3600)).toBe("13s");
});

test("later waiter phases preserve the original start and keep the work clock until event completion", () => {
  const clock = { work_started_at: sessions[1].started_at, arrived_at: sessions[1].started_at };
  expect(waiterWorkClockPatch("setup_started_at", clock, sessions[1].ended_at!)).toEqual({});
  expect(waiterWorkClockPatch("service_ended_at", clock, sessions[1].ended_at!)).toEqual({});
  const patch = waiterWorkClockPatch("event_complete_at", clock, sessions[1].ended_at!);
  expect(patch).not.toHaveProperty("work_started_at");
  expect(patch.work_ended_at).toBe(sessions[1].ended_at);
  expect(waiterWorkClockPatch("equipment_returned_at", clock, sessions[1].ended_at!)).toEqual({});
});

test("legacy waiter rows use the saved arrival and preserve an already closed clock", () => {
  expect(waiterWorkClockPatch("event_complete_at", { arrived_at: sessions[1].started_at }, sessions[1].ended_at!)).toMatchObject({ work_started_at: sessions[1].started_at, work_ended_at: sessions[1].ended_at });
  expect(waiterWorkClockPatch("event_complete_at", { work_started_at: sessions[1].started_at, work_ended_at: sessions[1].ended_at }, "2026-12-03T20:00:00Z")).toEqual({});
});
