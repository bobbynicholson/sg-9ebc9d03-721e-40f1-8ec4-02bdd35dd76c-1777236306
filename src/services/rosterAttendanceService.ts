import { DEFAULT_TENANT_TIMEZONE, toZonedISO } from "@/lib/localDate";
import type { RosterDepartment } from "@/lib/rosterStaff";

/** Verify every clock source before a roster worker declares someone absent. */
export async function hasRosterAttendance(
  client: any,
  args: { companyId: string; profileId: string | null; staffMemberId?: string | null;
    date: string; department: RosterDepartment; timezone?: string },
): Promise<boolean> {
  const { companyId, profileId, staffMemberId, date, department } = args;
  const timezone = args.timezone || DEFAULT_TENANT_TIMEZONE;
  const attended = (rows: any[], field: string) => rows.some((row) =>
    row[field] && Number.isFinite(Date.parse(row[field])) &&
    toZonedISO(new Date(row[field]), timezone) === date);
  const checked = async (query: any, field: string) => {
    const result = await query;
    if (result.error) throw result.error;
    return attended(result.data || [], field);
  };
  // A completed session still proves attendance; clocking out is not absence.
  const from = new Date(`${date}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 1);
  const to = new Date(`${date}T00:00:00Z`);
  to.setUTCDate(to.getUTCDate() + 2);
  const windowed = (query: any, field: string) => query.gte(field, from.toISOString()).lt(field, to.toISOString());
  if (profileId) {
    if (await checked(windowed(client.from("role_work_sessions").select("started_at")
      .eq("company_id", companyId).eq("user_id", profileId)
      .in("role", [department, `${department}_manager`]), "started_at"), "started_at")) return true;
    if (department === "driver") {
      return checked(client.from("driver_shifts").select("actual_start")
        .eq("company_id", companyId).eq("driver_id", profileId)
        .eq("shift_date", date).is("deleted_at", null), "actual_start");
    }
    if (department === "cleaning") {
      if (await checked(windowed(client.from("cleaning_duty_logs").select("duty_started_at")
        .eq("company_id", companyId).eq("user_id", profileId), "duty_started_at"), "duty_started_at")) return true;
    } else {
      if (await checked(windowed(client.from("kitchen_duty_shifts").select("shift_start")
        .eq("company_id", companyId).eq("staff_id", profileId), "shift_start"), "shift_start")) return true;
    }
  }
  if (department === "driver") return false;
  const memberIds = new Set<string>(staffMemberId ? [staffMemberId] : []);
  if (profileId) {
    const members = await client.from("kitchen_staff_members").select("id")
      .eq("company_id", companyId).eq("linked_profile_id", profileId).is("deleted_at", null);
    if (members.error) throw members.error;
    for (const member of members.data || []) memberIds.add(member.id);
  }
  if (!memberIds.size) return false;
  return checked(windowed(client.from("kitchen_staff_shifts").select("shift_start")
    .eq("company_id", companyId).eq("department", department)
    .in("staff_member_id", [...memberIds]).is("deleted_at", null), "shift_start"), "shift_start");
}
