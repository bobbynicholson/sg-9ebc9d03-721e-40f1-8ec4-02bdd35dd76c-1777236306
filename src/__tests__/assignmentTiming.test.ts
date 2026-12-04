import { assignmentDelayLabel, assignmentEventTiming } from "@/lib/assignmentTiming";
const now = Date.parse("2026-12-03T10:00:00Z"); // 12:00 in South Africa
const timezone = "Africa/Johannesburg";

test("past events never say they are happening in several hours", () => {
  const timing = assignmentEventTiming("2026-12-03", "11:30", timezone, now);
  expect(timing.relativeLabel).toBe("Event time passed");
  expect(timing.minutesUntil).toBe(-30);
  expect(timing.clockLabel).toMatch(/11:30/);
});
test("keeps the real event clock and a short imminent countdown", () => {
  expect(assignmentEventTiming("2026-12-03", "12:30", timezone, now)).toMatchObject({ clockLabel: "12:30", relativeLabel: "In 30 min", minutesUntil: 30 });
});
test("future bookings use calendar days instead of large hour totals", () => {
  expect(assignmentEventTiming("2026-12-04", "13:00", timezone, now).relativeLabel).toBe("Tomorrow");
  expect(assignmentEventTiming("2026-12-10", "13:00", timezone, now).relativeLabel).toBe("In 7 days");
});
test.each([null, "25:00", "not a clock"])("missing/invalid event time %s does not create a noon deadline", (time) => {
  expect(assignmentEventTiming("2026-12-03", time, timezone, now)).toMatchObject({ clockLabel: "Time not set", minutesUntil: null, relativeLabel: "Set event time" });
});
test("Today follows company time even across a UTC date boundary", () => {
  expect(assignmentEventTiming("2026-12-04", "01:00", timezone, Date.parse("2026-12-03T22:30:00Z")).relativeLabel).toBe("In 30 min");
});
test("assignment delay is a readable calendar duration", () => {
  expect(assignmentDelayLabel(2 * 1440 + 3 * 60)).toBe("2 days 3 hr");
  expect(assignmentDelayLabel(125)).toBe("2 hr 5 min");
  expect(assignmentDelayLabel(null)).toBe("No data yet");
});
