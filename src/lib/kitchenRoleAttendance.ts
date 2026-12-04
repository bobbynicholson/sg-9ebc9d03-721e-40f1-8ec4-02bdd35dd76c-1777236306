import { toZonedISO, DEFAULT_TENANT_TIMEZONE } from "@/lib/localDate";
import type { RosterDepartment } from "@/lib/rosterStaff";

export interface KitchenRoleAttendance {
  user_id: string;
  role: string;
  started_at: string;
  ended_at: string | null;
}

export function roleAttendanceWindow(fromDate: string, toDate: string) {
  const from = new Date(`${fromDate}T00:00:00Z`);
  const to = new Date(`${toDate}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 1);
  to.setUTCDate(to.getUTCDate() + 2);
  return { from: from.toISOString(), to: to.toISOString() };
}

/** Preserve attendance after a manager clocks out, even without a crew row. */
export function projectCompletedRoleAttendance<T extends {
  shift_date: string; actual_start: string | null; actual_end: string | null; status: string;
}>(rows: T[], sessions: KitchenRoleAttendance[], department: RosterDepartment,
  profileId: (row: T) => string | null, timezone = DEFAULT_TENANT_TIMEZONE): T[] {
  return rows.map((row) => {
    if (row.actual_start || row.actual_end || ["cancelled", "completed"].includes(row.status)) return row;
    const matches = sessions.filter((session) => session.user_id === profileId(row) &&
      [department, `${department}_manager`].includes(session.role) && session.ended_at &&
      Number.isFinite(Date.parse(session.started_at)) &&
      Date.parse(session.ended_at) >= Date.parse(session.started_at) &&
      toZonedISO(new Date(session.started_at), timezone) === row.shift_date);
    if (!matches.length) return row;
    return { ...row,
      actual_start: matches.map((s) => s.started_at).sort((a, b) => Date.parse(a) - Date.parse(b))[0],
      actual_end: matches.map((s) => s.ended_at!).sort((a, b) => Date.parse(b) - Date.parse(a))[0],
      status: "completed",
    };
  });
}

/** Manager work uses the unified clock rather than a crew duty record. */
export function kitchenRoleStartForDay(
  sessions: KitchenRoleAttendance[],
  userId: string,
  date: string,
  timezone = DEFAULT_TENANT_TIMEZONE,
): string | null {
  return rosterRoleStartForDay(sessions, userId, date, "kitchen", timezone);
}

export function rosterRoleStartForDay(
  sessions: KitchenRoleAttendance[],
  userId: string,
  date: string,
  department: RosterDepartment,
  timezone = DEFAULT_TENANT_TIMEZONE,
): string | null {
  const starts = sessions.filter((session) =>
    session.user_id === userId &&
    [department, `${department}_manager`].includes(session.role) &&
    !session.ended_at &&
    Number.isFinite(Date.parse(session.started_at)) &&
    toZonedISO(new Date(session.started_at), timezone) === date,
  ).map((session) => session.started_at);
  return starts.sort((a, b) => Date.parse(a) - Date.parse(b))[0] || null;
}
