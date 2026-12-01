import { toZonedISO } from "@/lib/localDate";
import { effectiveOvertimeRate, needsKitchenShiftReview } from "@/services/kitchenStaffService";
import type { KitchenShift, KitchenStaffMember } from "@/services/kitchenStaffService";

export interface RecordedPayslip {
  id: string;
  staff_id: string;
  status: string;
  period_start: string;
  period_end: string;
  total_pay: number;
}

/** Logged liabilities only: closed approved shifts and issued payslips.
 * Monthly salary is included when issued, not extrapolated indefinitely
 * from a staff rate. Paid/issued payslips replace their covered shift values.
 */
export function rosterLiabilities(args: {
  staff: KitchenStaffMember[];
  shifts: KitchenShift[];
  payslips: RecordedPayslip[];
  timezone: string | null;
  payments?: Array<{ staff_id: string; payment_period_start: string; payment_period_end: string; total_amount?: number; total_earnings?: number; payment_date?: string | null; deleted_at?: string | null }>;
  paidLegacy?: Array<{ id: string; staff_id: string; clock_in: string; clock_out: string | null; total_earnings: number }>;
  now?: number;
}) {
  const now = args.now ?? Date.now();
  const staffMap = new Map(args.staff.map(s => [s.id, s]));
  const rows: Array<{ id: string; staff_id: string; total_earnings: number; clock_in: string; clock_out: string | null; source: string; period_end?: string }> = [];
  const dayOf = (at: string) => /^\d{4}-\d{2}-\d{2}$/.test(at) ? at : toZonedISO(new Date(at), args.timezone);
  const covers = (slip: RecordedPayslip, profileId: string | null, at: string) => {
    const day = dayOf(at);
    return profileId === slip.staff_id && day >= slip.period_start && day <= slip.period_end;
  };
  const committed = args.payslips.filter(p => p.status === "paid" || p.status === "issued");
  const sameWork = (shift: KitchenShift, session: { staff_id: string; clock_in: string; clock_out?: string | null }) =>
    staffMap.get(shift.staff_member_id)?.linked_profile_id === session.staff_id && !!shift.shift_end && !!session.clock_out
    && Math.abs(Date.parse(shift.shift_start) - Date.parse(session.clock_in)) <= 120_000
    && Math.abs(Date.parse(shift.shift_end) - Date.parse(session.clock_out)) <= 120_000;
  for (const session of args.paidLegacy || []) {
    // An issued snapshot already contains this work; its bank payout
    // should reduce that snapshot rather than a second earning record.
    if (committed.some(p => p.status === "issued" && covers(p, session.staff_id, session.clock_in))) continue;
    if (Number(session.total_earnings) > 0) rows.push({ ...session, total_earnings: Number(session.total_earnings), source: "legacy_paid" });
  }
  const accrued = new Map<string, { standard: number; overtime: number; holiday: number; cents: number }>();
  const representedShifts = new Set<string>();
  for (const slip of committed) {
    if (slip.status !== "issued" || Number(slip.total_pay) <= 0) continue;
    rows.push({ id: slip.id, staff_id: slip.staff_id, total_earnings: Number(slip.total_pay), clock_in: slip.period_start, clock_out: null, source: "kitchen_payslip", period_end: slip.period_end });
  }
  const orderedShifts = [...args.shifts].sort((a, b) => a.shift_start.localeCompare(b.shift_start) || a.id.localeCompare(b.id));
  for (const shift of orderedShifts) {
    const staff = staffMap.get(shift.staff_member_id);
    if (!staff || !shift.shift_end || Date.parse(shift.shift_end) > now || needsKitchenShiftReview(shift)) continue;
    if ((args.paidLegacy || []).some(session => sameWork(shift, session))) continue;
    if (committed.some(p => covers(p, staff.linked_profile_id, shift.shift_start))) continue;
    const hour = Number(staff.hourly_rate) || 0;
    const sunday = staff.sunday_holiday_rate == null ? hour * 2 : Number(staff.sunday_holiday_rate);
    const bucket = accrued.get(staff.id) || { standard: 0, overtime: 0, holiday: 0, cents: 0 };
    if (staff.pay_type === "monthly") continue;
    if (staff.pay_type === "shift") {
      const base = Number(staff.shift_rate) || 0;
      const fullHoliday = staff.sunday_holiday_shift_rate == null ? base * 2 : Number(staff.sunday_holiday_shift_rate);
      bucket.standard += base;
      bucket.holiday += (shift.sunday_holiday_min || 0) > 0 ? Math.max(0, fullHoliday - base) : 0;
    } else {
      bucket.standard += (Number(shift.standard_min) || 0) / 60 * hour;
      bucket.overtime += (Number(shift.overtime_min) || 0) / 60 * (effectiveOvertimeRate(staff) || 0);
      bucket.holiday += (Number(shift.sunday_holiday_min) || 0) / 60 * sunday;
    }
    // Wages rounds each person's aggregated pay buckets, rather than
    // rounding every short shift and accumulating a penny discrepancy.
    const nextCents = Math.round(bucket.standard * 100) + Math.round(bucket.overtime * 100) + Math.round(bucket.holiday * 100);
    const amount = (nextCents - bucket.cents) / 100;
    bucket.cents = nextCents;
    accrued.set(staff.id, bucket);
    if (amount > 0) {
      representedShifts.add(shift.id);
      rows.push({ id: shift.id, staff_id: staff.linked_profile_id || staff.id, total_earnings: Math.round(amount * 100) / 100, clock_in: shift.shift_start, clock_out: shift.shift_end, source: "kitchen_staff_shift" });
    }
  }
  const payments = (args.payments || []).filter(p => !!p.payment_date && !p.deleted_at);
  // Allocate cents only to the same person's overlapping earning periods.
  // Residual edges allow an earlier broad-period allocation to move when
  // a later narrow-period payment needs that row. A greedy subtraction
  // changes the reported debt when identical records arrive in another order.
  type Edge = { to: number; reverse: number; capacity: number };
  const sink = 1 + payments.length + rows.length;
  const graph: Edge[][] = Array.from({ length: sink + 1 }, () => []);
  const addEdge = (from: number, to: number, capacity: number) => {
    const edge = { to, reverse: graph[to].length, capacity };
    graph[from].push(edge);
    graph[to].push({ to: from, reverse: graph[from].length - 1, capacity: 0 });
    return edge;
  };
  const balances = rows.map((row, i) => addEdge(1 + payments.length + i, sink, row.source === "legacy_paid" ? Math.round(row.total_earnings * 100) : 0));
  payments.forEach((payment, pi) => {
    const amount = Number(payment.total_amount ?? payment.total_earnings ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) return;
    const cents = Math.round(amount * 100);
    addEdge(0, 1 + pi, cents);
    rows.forEach((row, ri) => {
      const day = dayOf(row.clock_in);
      if (row.staff_id === payment.staff_id && (row.period_end || day) >= payment.payment_period_start && day <= payment.payment_period_end) {
        addEdge(1 + pi, 1 + payments.length + ri, cents);
      }
    });
  });
  const allocate = () => {
    for (;;) {
      const previous: Array<{ from: number; edge: Edge } | undefined> = new Array(graph.length);
      const visited = new Set([0]);
      const queue = [0];
      for (let qi = 0; qi < queue.length && !visited.has(sink); qi++) {
        const from = queue[qi];
        for (const edge of graph[from]) {
          if (edge.capacity <= 0 || visited.has(edge.to)) continue;
          visited.add(edge.to); previous[edge.to] = { from, edge }; queue.push(edge.to);
        }
      }
      if (!visited.has(sink)) break;
      let amount = Number.MAX_SAFE_INTEGER;
      for (let node = sink; node !== 0; node = previous[node]!.from) amount = Math.min(amount, previous[node]!.edge.capacity);
      for (let node = sink; node !== 0; node = previous[node]!.from) {
        const { edge } = previous[node]!;
        edge.capacity -= amount;
        graph[edge.to][edge.reverse].capacity += amount;
      }
    }
  };
  // A payout already used for paid legacy work is not available again
  // for a new roster shift. Reserve that amount first; residual paths
  // can still rearrange overlapping periods without unpaying old work.
  allocate();
  rows.forEach((row, i) => {
    if (row.source !== "legacy_paid") balances[i].capacity = Math.round(row.total_earnings * 100);
  });
  allocate();
  rows.forEach((row, i) => { row.total_earnings = balances[i].capacity / 100; });
  return {
    rows: rows.filter(row => row.source !== "legacy_paid" && row.total_earnings > 0),
    // The tablet and legacy clock can both contain the same work. Match
    // linked identity AND both timestamps, as kitchen settlement does.
    duplicatesLegacy(session: { staff_id: string; clock_in: string; clock_out?: string | null }) {
      return args.shifts.some(s => {
        return representedShifts.has(s.id) && sameWork(s, session);
      }) || committed.some(p => covers(p, session.staff_id, session.clock_in));
    },
  };
}
