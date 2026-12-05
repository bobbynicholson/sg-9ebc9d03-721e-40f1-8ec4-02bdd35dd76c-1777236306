import { formatTrackingTime, resolveTrackingDriverId } from "@/lib/trackingSync";
import { resetPortalTime, setPortalTimeSettings } from "@/lib/portalTime";
afterEach(() => resetPortalTime());
test("client and admin follow the current dispatch driver when a legacy driver is also present", () => {
  expect(resolveTrackingDriverId({ assigned_driver_id: "current", driver_id: "legacy" })).toBe("current");
  expect(resolveTrackingDriverId({ driver_id: "legacy" })).toBe("legacy");
  expect(resolveTrackingDriverId({})).toBeNull();
});
test("GPS timestamp uses South African company time even before company settings finish loading", () => {
  expect(formatTrackingTime("2026-12-04T10:15:30Z")).toBe("12:15:30");
});
test("all portals honour the same company timezone and time format", () => {
  setPortalTimeSettings({ timeZone: "Asia/Kolkata", timeFormat: "24h" });
  expect(formatTrackingTime("2026-12-04T10:15:30Z")).toBe("15:45:30");
  expect(formatTrackingTime("invalid")).toBe("Time unavailable");
});
