jest.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { buildDriverDayItinerary } from "@/services/driverDayItinerary";

const from = "2026-12-02T22:00:00Z", to = "2026-12-03T22:00:00Z";
const order = { order_number: "ORD-918985", dispatch_origin_address: "Kitchen", venue_address: "Venue" };

test("builds the full chronological journey from clock-in through pickup, delivery and return", () => {
  const result = buildDriverDayItinerary(
    [{ id: "shift", source: "manual", actual_start: "2026-12-03T09:10:00Z", actual_end: "2026-12-03T10:39:00Z" }],
    [{ id: "return", orders: order, confirmation_type: "returned_to_base", confirmed_at: "2026-12-03T10:38:50Z" }],
    [{ id: "trip", orders: order, assignment_type: "delivery", status: "delivered", picked_up_at: "2026-12-03T09:35:00Z", delivered_at: "2026-12-03T10:38:00Z" }], from, to);
  expect(result.map((step) => step.label)).toEqual(["Clocked in", "Picked up delivery", "Delivery confirmed", "Returned to base", "Clocked out"]);
  expect(result[1].place).toBe("Kitchen");
  expect(result[2].place).toBe("Venue");
  expect(result[3].place).toBe("Kitchen");
});

test("does not invent locations or missing journey steps", () => {
  const result = buildDriverDayItinerary([{ id: "shift", actual_start: "2026-12-03T09:10:00Z" }], [], [], from, to);
  expect(result).toHaveLength(1);
  expect(result[0].place).toBe("Location not recorded");
});

test("excludes other days, invalid timestamps and rejected trips", () => {
  const result = buildDriverDayItinerary([], [
    { id: "old", confirmation_type: "at_venue", confirmed_at: "2026-11-28T12:00:00Z" },
    { id: "bad", confirmation_type: "at_venue", confirmed_at: "invalid" },
  ], [{ id: "rejected", status: "rejected", picked_up_at: "2026-12-03T09:35:00Z" }], from, to);
  expect(result).toEqual([]);
});

test("keeps an equipment collection distinct from a food delivery", () => {
  const result = buildDriverDayItinerary([], [], [{ id: "collection", orders: order, assignment_type: "collection", status: "completed", picked_up_at: "2026-12-03T14:00:00Z", completed_at: "2026-12-03T15:00:00Z" }], from, to);
  expect(result.map((step) => [step.label, step.place])).toEqual([["Collected equipment", "Venue"], ["Equipment return completed", "Kitchen"]]);
});
