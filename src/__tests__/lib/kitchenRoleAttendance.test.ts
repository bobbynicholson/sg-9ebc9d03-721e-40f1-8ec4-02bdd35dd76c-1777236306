import { kitchenRoleStartForDay, projectCompletedRoleAttendance, roleAttendanceWindow, type KitchenRoleAttendance } from "@/lib/kitchenRoleAttendance";

const manager: KitchenRoleAttendance = {
  user_id: "wilma", role: "kitchen_manager",
  started_at: "2026-12-03T05:30:00Z", ended_at: null,
};

test("recognises a manager clock without a crew duty record", () => {
  expect(kitchenRoleStartForDay([manager], "wilma", "2026-12-03")).toBe(manager.started_at);
});

test("does not borrow another person, department, closed clock or day", () => {
  for (const change of [
    { user_id: "other" }, { role: "cleaning_manager" },
    { ended_at: "2026-12-03T06:00:00Z" }, { started_at: "2026-12-02T05:30:00Z" },
    { started_at: "invalid" },
  ]) {
    expect(kitchenRoleStartForDay([{ ...manager, ...change }], "wilma", "2026-12-03")).toBeNull();
  }
});

test("uses the tenant day across UTC midnight and keeps earliest start", () => {
  const early = { ...manager, started_at: "2026-12-02T22:30:00Z" };
  expect(kitchenRoleStartForDay([manager, early], "wilma", "2026-12-03", "Africa/Johannesburg")).toBe(early.started_at);
  expect(kitchenRoleStartForDay([early], "wilma", "2026-12-03", "America/New_York")).toBeNull();
});

test.each(["kitchen", "cleaning", "driver"] as const)("retains completed %s attendance after clock-out", (department) => {
  const row = { shift_date: "2026-12-03", actual_start: null, actual_end: null, status: "missed" };
  const session = { ...manager, role: department === "driver" ? "driver" : `${department}_manager`, ended_at: "2026-12-03T12:00:00Z" };
  const [result] = projectCompletedRoleAttendance([row], [session], department, () => "wilma");
  expect(result).toMatchObject({ actual_start: manager.started_at, actual_end: session.ended_at, status: "completed" });
  expect(row.status).toBe("missed");
});

test("keeps cancelled shifts and existing actual clock records intact", () => {
  const cancelled = { shift_date: "2026-12-03", actual_start: null, actual_end: null, status: "cancelled" };
  const active = { ...cancelled, status: "active", actual_start: "2026-12-03T06:00:00Z" };
  expect(projectCompletedRoleAttendance([cancelled, active], [{ ...manager, ended_at: "2026-12-03T12:00:00Z" }], "kitchen", () => "wilma")).toEqual([cancelled, active]);
});

test("fetch window includes both extremes of tenant timezone offsets", () => {
  expect(roleAttendanceWindow("2026-12-01", "2026-12-07")).toEqual({ from: "2026-11-30T00:00:00.000Z", to: "2026-12-09T00:00:00.000Z" });
});
