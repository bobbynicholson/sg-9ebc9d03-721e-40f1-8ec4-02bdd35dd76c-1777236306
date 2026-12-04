import { managerShiftPayroll } from "@/lib/managerShiftPayroll";
const base = { companyId: "tenant", timezone: "Africa/Johannesburg", fromISO: "2026-12-02T22:00:00Z", toISO: "2026-12-03T22:00:00Z", shifts: [], holidays: [],
  members: [{ id: "member", linked_profile_id: "wilma", pay_type: "shift" }],
  sessions: [
    { id: "one", user_id: "wilma", role: "kitchen_manager", started_at: "2026-12-03T06:00:00Z", ended_at: "2026-12-03T07:00:00Z" },
    { id: "two", user_id: "wilma", role: "kitchen_manager", started_at: "2026-12-03T08:00:00Z", ended_at: "2026-12-03T12:00:00Z" },
  ] };
test("manager work becomes one shift per day, preserving breaks between recorded sessions", () => {
  const rows = managerShiftPayroll(base);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ staff_member_id: "member", standard_min: 300, total_break_min: 60, shift_end: "2026-12-03T12:00:00Z" });
});
test("existing payroll clocks are authoritative and never paid twice", () => {
  const existing: any = { id: "real", staff_member_id: "member", department: "kitchen", shift_start: "2026-12-03T06:00:00Z" };
  expect(managerShiftPayroll({ ...base, shifts: [existing] })).toEqual([existing]);
});
test("open manager attendance stays nonpayable until closed", () => {
  expect(managerShiftPayroll({ ...base, sessions: [{ ...base.sessions[0], ended_at: null }] })[0].shift_end).toBeNull();
});
test("never guesses missing or ambiguous roster links and does not invent hourly payroll", () => {
  expect(managerShiftPayroll({ ...base, members: [{ ...base.members[0], linked_profile_id: null }] })).toEqual([]);
  expect(managerShiftPayroll({ ...base, members: [base.members[0], { ...base.members[0], id: "duplicate" }] })).toEqual([]);
  expect(managerShiftPayroll({ ...base, members: [{ ...base.members[0], pay_type: "hourly" }] })).toEqual([]);
});
test("unrelated staff and crew-only clocks do not become manager earnings", () => {
  expect(managerShiftPayroll({ ...base, sessions: base.sessions.map((s) => ({ ...s, user_id: "other" })) })).toEqual([]);
  expect(managerShiftPayroll({ ...base, sessions: base.sessions.map((s) => ({ ...s, role: "kitchen" })) })).toEqual([]);
});
test("duplicate intervals count worked minutes only once", () => {
  expect(managerShiftPayroll({ ...base, sessions: [base.sessions[0], { ...base.sessions[0], id: "duplicate" }] })[0].standard_min).toBe(60);
});
