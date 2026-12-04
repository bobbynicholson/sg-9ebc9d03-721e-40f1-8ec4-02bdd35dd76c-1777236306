import { isCurrentTripLocation } from "../lib/clientTripLocation";

const now = Date.parse("2026-12-03T18:00:00Z");
const start = "2026-12-03T17:58:00Z";
const point = (last_updated: string) => ({ lat: 21.146, lng: 72.772, last_updated });

test("never uses a saved position from before trip start, even if fresh", () => {
  expect(isCurrentTripLocation(point("2026-12-03T17:57:59Z"), start, now)).toBe(false);
});
test("uses the actual current trip position without country defaults", () => {
  expect(isCurrentTripLocation(point("2026-12-03T17:59:00Z"), start, now)).toBe(true);
});
test("expires a stopped GPS feed and rejects unknown trip or fix timestamps", () => {
  expect(isCurrentTripLocation(point("2026-12-03T17:59:00Z"), start, now + 6 * 60_000)).toBe(false);
  expect(isCurrentTripLocation(point("2026-12-03T17:59:00Z"), null, now)).toBe(false);
  expect(isCurrentTripLocation(point(""), start, now)).toBe(false);
  expect(isCurrentTripLocation({ ...point(start), lat: null }, start, now)).toBe(false);
});
