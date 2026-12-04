import { toZonedISO } from "@/lib/localDate";
import type { DriverShift } from "@/services/driverPayService";

type RoleSession = { id: string; user_id: string; order_id: string | null; started_at: string; ended_at: string | null; end_note?: string | null };
type Attendance = { id: string; waiter_id: string; order_id: string; work_started_at: string | null; work_ended_at: string | null; work_end_note?: string | null };

/** The shared role clock survives an attendance row's old start-time overwrite
 * bug. Prefer it; never add the attendance mirror as another payable shift. */
export function buildWaiterSettlementShifts(args: {
  companyId: string; range: { from: string; to: string }; timezone: string | null;
  sessions: RoleSession[]; attendance: Attendance[]; driverShifts: DriverShift[];
}): DriverShift[] {
  const candidates: Array<{ id: string; user: string; order: string | null; start: string; end: string | null; note?: string | null; source: "role_work_session" | "event_attendance" }> = args.sessions.map(s => ({ id: s.id, user: s.user_id, order: s.order_id, start: s.started_at, end: s.ended_at, note: s.end_note, source: "role_work_session" }));
  for (const a of args.attendance) {
    if (!a.work_started_at || args.sessions.some(s => s.user_id === a.waiter_id && s.order_id === a.order_id)) continue;
    candidates.push({ id: a.id, user: a.waiter_id, order: a.order_id, start: a.work_started_at, end: a.work_ended_at, note: a.work_end_note, source: "event_attendance" });
  }
  const occupied = args.driverShifts.filter(s => s.actual_start && s.actual_end && s.status !== "cancelled").map(s => ({ user: s.driver_id, start: Date.parse(s.actual_start!), end: Date.parse(s.actual_end!) }));
  return candidates.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id)).flatMap(c => {
    const start = Date.parse(c.start), end = c.end ? Date.parse(c.end) : NaN;
    if (!Number.isFinite(start)) throw new Error("A waiter clock has an invalid start time. Review staff hours before settlement.");
    const date = toZonedISO(new Date(start), args.timezone);
    if (date < args.range.from || date > args.range.to) return [];
    // Current work is shown by the live clock; settlement contains closed work.
    if (!c.end && Date.now() - start <= 14 * 3_600_000) return [];
    const overlaps = Number.isFinite(end) && end > start && occupied.some(o => o.user === c.user && o.start < end && o.end > start);
    if (Number.isFinite(end) && end > start) occupied.push({ user: c.user, start, end });
    return [{
      id: `waiter:${c.source}:${c.id}`, company_id: args.companyId, driver_id: c.user,
      shift_date: date, planned_start: null, planned_end: null,
      actual_start: c.start, actual_end: c.end, status: c.end ? "completed" : "active",
      source: "manual", order_id: c.order, notes: c.note || null, rate_multiplier: null,
      hours_worked: Number.isFinite(end) ? (end - start) / 3_600_000 : null,
      created_by_user_id: null, created_at: c.start, updated_at: c.end || c.start, deleted_at: null,
      settlement_role: "waiter", settlement_source: c.source,
      payroll_review_reason: overlaps ? "Waiter time overlaps another recorded shift; review before paying twice" : null,
    } as DriverShift];
  });
}

export async function loadWaiterSettlementClocks(client: any, opts: { companyId: string; driverIds: string[]; range: { from: string; to: string } }) {
  // Include timezone edges, then filter each clock's start by the company day.
  const from = new Date(Date.parse(`${opts.range.from}T00:00:00Z`) - 86_400_000).toISOString();
  const to = new Date(Date.parse(`${opts.range.to}T00:00:00Z`) + 2 * 86_400_000).toISOString();
  const [company, sessions, attendance] = await Promise.all([
    client.from("companies").select("timezone").eq("id", opts.companyId).single(),
    client.from("role_work_sessions").select("id,user_id,order_id,started_at,ended_at,end_note").eq("company_id", opts.companyId).in("user_id", opts.driverIds).eq("role", "waiter").gte("started_at", from).lt("started_at", to),
    client.from("event_attendance").select("id,waiter_id,order_id,work_started_at,work_ended_at,work_end_note").eq("company_id", opts.companyId).in("waiter_id", opts.driverIds).gte("work_started_at", from).lt("work_started_at", to),
  ]);
  for (const result of [company, sessions, attendance]) if (result.error) throw result.error;
  return { timezone: company.data?.timezone || null, sessions: sessions.data || [], attendance: attendance.data || [] };
}
