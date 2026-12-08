import { formatTrackingTime, resolveTrackingDriverId, isOrderInTrackingScope } from "@/lib/trackingSync";
import { resetPortalTime, setPortalTimeSettings } from "@/lib/portalTime";
afterEach(() => resetPortalTime());
test("client and admin follow the current dispatch driver when a legacy driver is also present", () => {
  expect(resolveTrackingDriverId({ assigned_driver_id: "current", driver_id: "legacy" })).toBe("current");
  expect(resolveTrackingDriverId({ driver_id: "legacy" })).toBe("legacy");
  expect(resolveTrackingDriverId({})).toBeNull();
});
test("stale in-transit orders do not appear in the live scope", () => {
  const trip = { event_date: "2026-12-04", status: "in_transit" };
  expect(isOrderInTrackingScope(trip, "2026-12-05")).toBe(false);
  expect(isOrderInTrackingScope(trip, "2026-12-05", "all")).toBe(false);
  expect(isOrderInTrackingScope({ ...trip, status: "delivered" }, "2026-12-05")).toBe(false);
  expect(isOrderInTrackingScope({ ...trip, event_date: null }, "2026-12-05")).toBe(false);
  expect(isOrderInTrackingScope({ ...trip, event_date: "2026-12-05" }, "2026-12-05")).toBe(true);
});
test("today's scope excludes future bookings while the upcoming scope includes them", () => {
  const booking = { event_date: "2026-12-06", status: "confirmed" };
  expect(isOrderInTrackingScope(booking, "2026-12-05")).toBe(false);
  expect(isOrderInTrackingScope(booking, "2026-12-05", "all")).toBe(true);
});
test("GPS timestamp uses South African company time even before company settings finish loading", () => {
  expect(formatTrackingTime("2026-12-04T10:15:30Z")).toBe("12:15:30");
});
test("all portals honour the same company timezone and time format", () => {
  setPortalTimeSettings({ timeZone: "Asia/Kolkata", timeFormat: "24h" });
  expect(formatTrackingTime("2026-12-04T10:15:30Z")).toBe("15:45:30");
  expect(formatTrackingTime("invalid")).toBe("Time unavailable");
});
