import { hasRosterAttendance } from "@/services/rosterAttendanceService";

function database(tables: Record<string, any[]>, failedTable?: string) {
  return { from(table: string) {
    let rows = tables[table] || [];
    const query: any = {
      select: () => query,
      eq: (key: string, value: any) => { rows = rows.filter((r) => r[key] === value); return query; },
      is: (key: string, value: any) => { rows = rows.filter((r) => (r[key] ?? null) === value); return query; },
      in: (key: string, values: any[]) => { rows = rows.filter((r) => values.includes(r[key])); return query; },
      gte: (key: string, value: string) => { rows = rows.filter((r) => r[key] >= value); return query; },
      lt: (key: string, value: string) => { rows = rows.filter((r) => r[key] < value); return query; },
      then: (resolve: any) => Promise.resolve({ data: rows, error: table === failedTable ? new Error("unavailable") : null }).then(resolve),
    };
    return query;
  } };
}

const args = { companyId: "company", profileId: "person", date: "2026-12-03", timezone: "Africa/Johannesburg" };
const base = { company_id: "company", user_id: "person" };

test.each(["kitchen", "cleaning", "driver"] as const)("recognises %s work even for a manager with a completed clock", async (department) => {
  const db = database({ role_work_sessions: [{ ...base, role: department === "driver" ? "driver" : `${department}_manager`, started_at: "2026-12-03T05:00:00Z", ended_at: "2026-12-03T06:00:00Z" }] });
  expect(await hasRosterAttendance(db, { ...args, department })).toBe(true);
});

test.each([
  ["kitchen", "kitchen_duty_shifts", { staff_id: "person", shift_start: "2026-12-03T05:00:00Z" }],
  ["cleaning", "cleaning_duty_logs", { user_id: "person", duty_started_at: "2026-12-03T05:00:00Z" }],
  ["driver", "driver_shifts", { driver_id: "person", shift_date: "2026-12-03", actual_start: "2026-12-03T05:00:00Z" }],
] as const)("recognises the legacy %s clock", async (department, table, row) => {
  expect(await hasRosterAttendance(database({ [table]: [{ company_id: "company", ...row }] }), { ...args, department })).toBe(true);
});

test("recognises tablet-only staff and linked profiles", async () => {
  const db = database({ kitchen_staff_members: [{ company_id: "company", id: "member", linked_profile_id: "person" }],
    kitchen_staff_shifts: [{ company_id: "company", staff_member_id: "member", department: "cleaning", shift_start: "2026-12-02T22:30:00Z" }] });
  expect(await hasRosterAttendance(db, { ...args, department: "cleaning" })).toBe(true);
  expect(await hasRosterAttendance(db, { ...args, profileId: null, staffMemberId: "member", department: "cleaning" })).toBe(true);
});

test.each([
  { company_id: "another-company" }, { user_id: "other" },
  { role: "cleaning_manager" }, { started_at: "2026-12-02T05:00:00Z" },
])("does not borrow attendance from a different company, person, department or day: %j", async (change) => {
  const db = database({ role_work_sessions: [{ ...base, role: "kitchen_manager", started_at: "2026-12-03T05:00:00Z", ...change }] });
  expect(await hasRosterAttendance(db, { ...args, department: "kitchen" })).toBe(false);
});

test("fails safely when attendance cannot be verified", async () => {
  await expect(hasRosterAttendance(database({}, "role_work_sessions"), { ...args, department: "kitchen" })).rejects.toThrow("unavailable");
});
