import { isFreshDriverLocation, isLastKnownDriverLocation, mergeDriverLocationSnapshot } from "@/lib/liveDriverLocation";

const now = Date.parse("2026-12-05T13:30:00Z");
test("interrupted GPS remains available as last known without being reported live", () => {
  for (const timestamp of ["2026-12-05T13:18:00Z", "2026-12-03T18:16:00Z"]) {
    expect(isFreshDriverLocation(timestamp, now)).toBe(false);
    expect(isLastKnownDriverLocation(timestamp, now)).toBe(true);
  }
  for (const timestamp of [null, "invalid", "2026-12-06T13:30:00Z"]) {
    expect(isLastKnownDriverLocation(timestamp, now)).toBe(false);
  }
});

test("a slow snapshot cannot move a realtime GPS pin backwards", () => {
  const latest = { id: "driver-1", last_updated: "2026-12-05T13:30:00Z", lat: -29 };
  const stale = { ...latest, last_updated: "2026-12-05T13:29:00Z", lat: -30 };
  expect(mergeDriverLocationSnapshot([latest], [stale])).toEqual([latest]);
  expect(mergeDriverLocationSnapshot([stale], [latest])).toEqual([latest]);
});

test("a snapshot removes deleted or no longer eligible staff", () => {
  expect(mergeDriverLocationSnapshot([{ id: "removed", last_updated: "2026-12-05T13:30:00Z" }], [])).toEqual([]);
});
