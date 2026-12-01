import { paymentLedgerService } from "@/services/paymentLedgerService";
import { supabase } from "@/integrations/supabase/client";

jest.mock("@/integrations/supabase/client", () => ({ supabase: { from: jest.fn() } }));
const staff = { id: "roster", linked_profile_id: "profile", pay_type: "hourly", hourly_rate: 100, overtime_rate: null, sunday_holiday_rate: null };
const shift = { id: "shift", staff_member_id: "roster", shift_start: "2026-11-30T06:00:00Z", shift_end: "2026-11-30T10:00:00Z", standard_min: 240, overtime_min: 0, sunday_holiday_min: 0, total_break_min: 0 };
const slip = { id: "slip", staff_id: "profile", status: "paid", period_start: "2026-11-30", period_end: "2026-11-30", total_pay: 400 };
let tables: Record<string, any[]>;
let calls: Array<{ table: string; filters: unknown[][]; offset: number }>;
let failure: string | undefined;
let timezone: string;
beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date("2026-12-01T12:00:00Z"));
  tables = { kitchen_staff_members: [staff], kitchen_staff_shifts: [shift], staff_work_sessions: [], kitchen_payslips: [], staff_payment_ledger: [] };
  calls = []; failure = undefined; timezone = "Africa/Johannesburg";
  (supabase.from as jest.Mock).mockImplementation((table: string) => {
    const filters: unknown[][] = [];
    const q: any = {};
    for (const name of ["select", "eq", "is", "in", "order"]) q[name] = jest.fn((...args: unknown[]) => { filters.push([name, ...args]); return q; });
    q.range = jest.fn((from: number, to: number) => {
      calls.push({ table, filters, offset: from });
      return Promise.resolve({ data: (tables[table] || []).slice(from, to + 1), error: failure === table ? new Error("Read unavailable") : null });
    });
    q.single = jest.fn().mockResolvedValue({ data: { timezone }, error: failure === table ? new Error("Read unavailable") : null });
    return q;
  });
});
afterEach(() => jest.useRealTimers());

it("includes four approved roster hours even without a legacy work session or login", async () => {
  tables.kitchen_staff_members = [{ ...staff, linked_profile_id: null }];
  expect(await paymentLedgerService.getPaymentLedger("tenant")).toMatchObject({ totalOwed: 400, staffCount: 1 });
});
it("replaces covered roster wages with an issued payslip, and removes paid wages", async () => {
  tables.kitchen_payslips = [{ ...slip, status: "issued", total_pay: 375 }];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(375);
  tables.kitchen_payslips = [slip];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(0);
});
it("does not count the same linked legacy clock and roster shift twice", async () => {
  tables.staff_work_sessions = [{ id: "legacy", staff_id: "profile", clock_in: shift.shift_start, clock_out: shift.shift_end, total_earnings: 400 }];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(400);
  tables.staff_work_sessions[0].staff_id = "another-profile";
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(800);
});
it("deducts a partial recorded payout once without changing the legacy unpaid balance", async () => {
  tables.staff_payment_ledger = [{ staff_id: "profile", payment_period_start: "2026-11-30", payment_period_end: "2026-11-30", total_amount: 150, payment_date: "2026-12-01" }];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(250);
  tables.kitchen_payslips = [slip];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(0);
});
it("honours the tenant's calendar date for a paid overnight shift", async () => {
  tables.kitchen_staff_shifts = [{ ...shift, shift_start: "2026-11-29T23:00:00Z", shift_end: "2026-11-30T03:00:00Z" }];
  tables.kitchen_payslips = [slip];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(0);
});
it("includes issued monthly salary without inventing unissued salary from a rate", async () => {
  tables.kitchen_staff_members = [{ ...staff, pay_type: "monthly", monthly_salary: 9000 }];
  tables.kitchen_payslips = [{ ...slip, status: "issued", total_pay: 9000 }];
  expect(await paymentLedgerService.getPaymentLedger("tenant")).toMatchObject({ totalOwed: 9000, unpaidSessions: [], staffCount: 1 });
});
it("keeps date-only payslip periods on their actual calendar dates west of UTC", async () => {
  timezone = "America/Los_Angeles";
  tables.kitchen_staff_shifts = [];
  tables.kitchen_payslips = [{ ...slip, status: "issued", period_start: "2026-11-01", total_pay: 3000 }];
  tables.staff_payment_ledger = [{ staff_id: "profile", payment_period_start: "2026-11-15", payment_period_end: "2026-11-15", total_amount: 100, payment_date: "2026-11-16" }];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(2900);
});
it("does not deduct deleted payments or payments for unrelated periods", async () => {
  tables.staff_payment_ledger = [
    { staff_id: "profile", payment_period_start: "2026-10-01", payment_period_end: "2026-10-31", total_amount: 400, payment_date: "2026-11-01" },
    { staff_id: "profile", payment_period_start: "2026-11-30", payment_period_end: "2026-11-30", total_amount: 400, payment_date: "2026-12-01", deleted_at: "2026-12-01" },
  ];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(400);
});
it("does not lose recorded legacy earnings when an unissued monthly roster has no payable shift value", async () => {
  tables.kitchen_staff_members = [{ ...staff, pay_type: "monthly", monthly_salary: 9000 }];
  tables.staff_work_sessions = [{ id: "legacy", staff_id: "profile", clock_in: shift.shift_start, clock_out: shift.shift_end, total_earnings: 400 }];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(400);
});
it("allocates overlapping payment periods independently of payment and shift order", async () => {
  tables.kitchen_staff_shifts = [
    { ...shift, id: "early", shift_start: "2026-11-29T06:00:00Z", shift_end: "2026-11-29T10:00:00Z" },
    shift,
  ];
  const wide = { staff_id: "profile", payment_period_start: "2026-11-29", payment_period_end: "2026-11-30", total_amount: 400, payment_date: "2026-12-01" };
  const narrow = { ...wide, payment_period_end: "2026-11-29" };
  for (const payments of [[wide, narrow], [narrow, wide]]) {
    tables.staff_payment_ledger = payments;
    expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(0);
    tables.kitchen_staff_shifts.reverse();
    expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(0);
  }
});
it("does not use an overpayment to erase work outside its recorded earning period", async () => {
  tables.kitchen_staff_shifts = [
    { ...shift, id: "early", shift_start: "2026-11-29T06:00:00Z", shift_end: "2026-11-29T10:00:00Z" },
    shift,
  ];
  tables.staff_payment_ledger = [{ staff_id: "profile", payment_period_start: "2026-11-29", payment_period_end: "2026-11-29", total_amount: 800, payment_date: "2026-12-01" }];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(400);
});
it("does not spend a legacy payout again on a new roster shift in the same period", async () => {
  tables.staff_work_sessions = [{ id: "paid-old", staff_id: "profile", payment_status: "paid", clock_in: "2026-11-29T06:00:00Z", clock_out: "2026-11-29T10:00:00Z", total_earnings: 400 }];
  tables.staff_payment_ledger = [{ staff_id: "profile", payment_period_start: "2026-11-29", payment_period_end: "2026-11-30", total_amount: 400, payment_date: "2026-12-01" }];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(400);
  tables.staff_payment_ledger[0].total_amount = 800;
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(0);
});
it("honours a paid legacy clock mirrored in the roster without a second payout", async () => {
  tables.staff_work_sessions = [{ id: "paid-old", staff_id: "profile", payment_status: "paid", clock_in: shift.shift_start, clock_out: shift.shift_end, total_earnings: 400 }];
  tables.staff_payment_ledger = [{ staff_id: "profile", payment_period_start: "2026-11-30", payment_period_end: "2026-11-30", total_amount: 400, payment_date: "2026-12-01" }];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(0);
});
it("holds open or inconsistent shifts out of payable liabilities", async () => {
  tables.kitchen_staff_shifts = [{ ...shift, shift_end: null }, { ...shift, id: "bad", standard_min: 900 }];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(0);
});
it("rounds aggregated wage buckets consistently with Wages", async () => {
  tables.kitchen_staff_members = [{ ...staff, hourly_rate: 1 }];
  tables.kitchen_staff_shifts = [27, 28, 29].map(day => ({ ...shift, id: String(day), standard_min: 20, shift_start: `2026-11-${day}T06:00:00Z`, shift_end: `2026-11-${day}T06:20:00Z` }));
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(1);
});
it("uses saved overtime and holiday rates and per-shift premiums", async () => {
  tables.kitchen_staff_shifts = [{ ...shift, standard_min: 120, overtime_min: 60, sunday_holiday_min: 60 }];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(550);
  tables.kitchen_staff_members = [{ ...staff, pay_type: "shift", shift_rate: 300, sunday_holiday_shift_rate: 600 }];
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(600);
});
it("paginates and explicitly scopes every source to the company", async () => {
  tables.staff_work_sessions = Array.from({ length: 501 }, (_, i) => ({ id: String(i), staff_id: "legacy", total_earnings: 1 }));
  expect((await paymentLedgerService.getPaymentLedger("tenant")).totalOwed).toBe(901);
  expect(calls.some(c => c.table === "staff_work_sessions" && c.offset === 500)).toBe(true);
  for (const call of calls) expect(call.filters).toContainEqual(["eq", call.table === "staff_payment_ledger" ? "staff.company_id" : "company_id", "tenant"]);
});
it.each(["staff_work_sessions", "kitchen_staff_shifts", "kitchen_payslips", "staff_payment_ledger", "companies"])("surfaces a %s failure instead of showing zero", async table => {
  failure = table;
  await expect(paymentLedgerService.getPaymentLedger("tenant")).rejects.toThrow("Read unavailable");
});
it("rejects an absent tenant before any data read", async () => {
  (supabase.from as jest.Mock).mockClear();
  await expect(paymentLedgerService.getPaymentLedger("")).rejects.toThrow("Company is required");
  expect(supabase.from).not.toHaveBeenCalled();
});
