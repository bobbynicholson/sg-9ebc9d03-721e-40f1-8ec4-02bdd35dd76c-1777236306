import { buildCollectionSuggestions, nearbyCollectionVenue } from "./collectionSuggestions";

const venue = (lng: number, lat = -33.9) => ({ venue_lat: lat, venue_lng: lng });
const zone = "Africa/Johannesburg";
const now = Date.parse("2026-12-05T06:00:00Z");
const stop = (key: string, lng: number, at: string, driverId = "driver-1") =>
  ({ key, text: key, at, venue: venue(lng), driverId });

test("a pickup can fit between stops even when both endpoints are more than 5 km away", () => {
  const pickup = venue(18.5);
  const a = stop("Delivery A", 18.38, "2026-12-05T10:00:00Z");
  const b = stop("Pickup B", 18.62, "2026-12-05T11:00:00Z");
  expect(nearbyCollectionVenue(pickup, a.venue)).toBe(false);
  expect(nearbyCollectionVenue(pickup, b.venue)).toBe(false);
  expect(buildCollectionSuggestions(pickup, [b, a], zone, now)).toEqual([
    expect.objectContaining({ kind: "route", text: "Delivery A → Pickup B", at: a.at, driverId: "driver-1" }),
  ]);
});

test("different drivers, overnight gaps and stops with no coordinates do not form route legs", () => {
  const a = stop("A", 18.38, "2026-12-05T20:30:00Z");
  const b = stop("B", 18.62, "2026-12-05T21:00:00Z", "driver-2");
  const c = stop("C", 18.62, "2026-12-05T22:30:00Z");
  const d = { ...stop("D", 18.62, "2026-12-05T21:45:00Z"), venue: { venue_lat: 0, venue_lng: 0 } };
  const results = buildCollectionSuggestions(venue(18.5), [a, b, c, d], zone, now);
  expect(results).toHaveLength(4);
  expect(results.every(result => result.kind === "other")).toBe(true);
});

test("past trips and large detours are not marked as route fits, but future dates remain selectable", () => {
  const a = stop("A", 18.38, "2026-12-05T10:00:00Z");
  const b = stop("B", 18.62, "2026-12-05T11:00:00Z");
  const past = stop("Past", 18.5, "2026-12-05T05:00:00Z");
  const results = buildCollectionSuggestions(venue(18.5, -33.7), [a, b, past], zone, now);
  expect(results.map(result => result.kind)).toEqual(["other", "other"]);
  expect(results.some(result => result.key === "Past")).toBe(false);
});

test("the same address can be matched without mapped coordinates", () => {
  const a = { ...stop("A", 18.38, "2026-12-05T10:00:00Z"), venue: { venue_address: "1  Main Road" } };
  expect(buildCollectionSuggestions({ venue_address: " 1 main road " }, [a], zone, now)[0].kind).toBe("nearby");
});

test("it ranks a later route with less detour ahead of the first route and an earlier nearby stop", () => {
  const pickup = venue(18.5);
  const earlyA = { ...stop("Early A", 18.40, "2026-12-05T07:30:00Z"), venue: venue(18.40, -33.86) };
  const earlyB = { ...stop("Early B", 18.60, "2026-12-05T08:45:00Z"), venue: venue(18.60, -33.86) };
  const lateA = stop("Later A", 18.38, "2026-12-05T10:00:00Z", "driver-2");
  const lateB = stop("Later B", 18.62, "2026-12-05T11:00:00Z", "driver-2");
  const near = stop("Nearby single", 18.51, "2026-12-05T07:00:00Z", "driver-3");
  const results = buildCollectionSuggestions(pickup, [earlyA, earlyB, lateA, lateB, near], zone, now);
  expect(results.map(item => item.text)).toEqual(["Later A → Later B", "Early A → Early B", "Nearby single"]);
  expect(results[0].nextStopAt).toBe(lateB.at);
});

test("when detours are effectively equal, the option with more room between stops comes first", () => {
  const pickup = venue(18.5);
  const earlyA = stop("Early A", 18.38, "2026-12-05T07:30:00Z");
  const earlyB = stop("Early B", 18.62, "2026-12-05T08:15:00Z");
  const laterA = stop("Later A", 18.38, "2026-12-05T10:00:00Z", "driver-2");
  const laterB = stop("Later B", 18.62, "2026-12-05T11:15:00Z", "driver-2");
  expect(buildCollectionSuggestions(pickup, [earlyA, earlyB, laterA, laterB], zone, now)[0].text)
    .toBe("Later A → Later B");
});

test("an on-the-way pickup is not a route fit if the scheduled gap is plainly too short", () => {
  const pickup = venue(18.5);
  const a = stop("A", 18.38, "2026-12-05T10:00:00Z");
  const b = stop("B", 18.62, "2026-12-05T10:22:00Z");
  expect(buildCollectionSuggestions(pickup, [a, b], zone, now).map(item => item.kind)).toEqual(["other", "other"]);
});

test("the next day's run can fit a pickup about 13 km from either stop", () => {
  const a = stop("Next-day delivery", 18.36, "2026-12-06T08:00:00Z");
  const b = stop("Next-day collection", 18.64, "2026-12-06T09:30:00Z");
  expect(buildCollectionSuggestions(venue(18.5), [a, b], zone, now)).toEqual([
    expect.objectContaining({ kind: "route", at: a.at, nextStopAt: b.at }),
  ]);
});
