import { splitDriverMapTrail } from "@/lib/driverMapTrail";

test("draws continuous recorded GPS points together", () => {
  expect(splitDriverMapTrail([
    { latitude: -33.9, longitude: 18.4, timestamp: "2026-12-03T10:00:00Z" },
    { latitude: -33.91, longitude: 18.41, timestamp: "2026-12-03T10:00:30Z" },
  ])).toEqual([[[-33.9, 18.4], [-33.91, 18.41]]]);
});

test("does not connect an unrecorded trip or long GPS outage", () => {
  const segments = splitDriverMapTrail([
    { latitude: -33.9, longitude: 18.4, timestamp: "2026-12-03T10:00:00Z" },
    { latitude: -33.91, longitude: 18.41, timestamp: "2026-12-03T10:01:00Z" },
    { latitude: -34, longitude: 18.5, timestamp: "2026-12-03T12:00:00Z" },
  ]);
  expect(segments).toHaveLength(2);
  expect(segments[0]).toHaveLength(2);
  expect(segments[1]).toHaveLength(1);
});
