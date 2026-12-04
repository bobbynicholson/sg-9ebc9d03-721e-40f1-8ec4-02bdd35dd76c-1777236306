import { toZonedISO } from "@/lib/localDate";
import type { KitchenShift } from "@/services/kitchenStaffService";

/** Shift-paid managers use the shared role clock, not a second active payroll timer. */
export function managerShiftPayroll(args: {
  companyId: string; timezone: string; fromISO: string; toISO: string;
  shifts: KitchenShift[];
  members: { id: string; linked_profile_id: string | null; pay_type: string | null }[];
  sessions: { id: string; user_id: string; role: string; started_at: string; ended_at: string | null }[];
  holidays: { date: string; is_recurring?: boolean }[];
}): KitchenShift[] {
  const result = [...args.shifts];
  for (const member of args.members) {
    if (member.pay_type !== "shift" || !member.linked_profile_id) continue;
    // Ambiguous directory links never earn duplicate shift fees.
    if (args.members.filter((other) => other.linked_profile_id === member.linked_profile_id).length !== 1) continue;
    for (const department of ["kitchen", "cleaning"]) {
      const sessions = args.sessions.filter((s) => s.user_id === member.linked_profile_id &&
        [department, `${department}_manager`].includes(s.role) && Number.isFinite(Date.parse(s.started_at)));
      const days = new Set(sessions.filter((s) => s.role === `${department}_manager`).map((s) => toZonedISO(new Date(s.started_at), args.timezone)));
      for (const day of days) {
        if (args.shifts.some((s) => s.staff_member_id === member.id && s.department === department && toZonedISO(new Date(s.shift_start), args.timezone) === day)) continue;
        const segments = sessions.filter((s) => toZonedISO(new Date(s.started_at), args.timezone) === day).sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
        const start = segments[0].started_at;
        if (Date.parse(start) < Date.parse(args.fromISO) || Date.parse(start) >= Date.parse(args.toISO)) continue;
        const closed = segments.every((s) => s.ended_at && Date.parse(s.ended_at) >= Date.parse(s.started_at));
        const end = closed ? segments.map((s) => s.ended_at!).sort().at(-1)! : null;
        // Union recorded intervals; role handoffs and duplicate rows never double hours.
        let workedMs = 0, through = -Infinity;
        if (closed) for (const s of segments) {
          const from = Date.parse(s.started_at), to = Date.parse(s.ended_at!);
          workedMs += Math.max(0, to - Math.max(from, through)); through = Math.max(through, to);
        }
        const minutes = Math.floor(workedMs / 60000);
        const sunday = new Date(`${day}T12:00:00Z`).getUTCDay() === 0;
        const holiday = sunday || args.holidays.some((h) => h.date === day || h.is_recurring && h.date.slice(5) === day.slice(5));
        result.push({ id: `manager-role:${member.id}:${department}:${day}`, company_id: args.companyId,
          staff_member_id: member.id, department, shift_start: start, shift_end: end,
          total_break_min: end ? Math.max(0, Math.round((Date.parse(end) - Date.parse(start) - workedMs) / 60000)) : 0,
          break_started_at: null, standard_min: holiday ? 0 : minutes, overtime_min: 0, sunday_holiday_min: holiday ? minutes : 0,
          clocked_in_by: member.linked_profile_id, clocked_out_by: closed ? member.linked_profile_id : null,
          manual_override: false, override_reason: null, deleted_at: null, created_at: start, updated_at: end || start,
          notes: `Manager attendance from shared role clocks (${segments.map((s) => s.id).join(", ")}). One shift fee for this department/day.`,
        });
      }
    }
  }
  return result;
}
