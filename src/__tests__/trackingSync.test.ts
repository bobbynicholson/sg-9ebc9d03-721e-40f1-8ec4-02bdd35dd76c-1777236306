import { formatTrackingTime } from "@/lib/trackingSync";
import { resetPortalTime, setPortalTimeSettings } from "@/lib/portalTime";
afterEach(() => resetPortalTime());
test("GPS timestamp uses South African company time even before company settings finish loading", () => {
  expect(formatTrackingTime("2026-12-04T10:15:30Z")).toBe("12:15:30");
});
test("all portals honour the same company timezone and time format", () => {
  setPortalTimeSettings({ timeZone: "Asia/Kolkata", timeFormat: "24h" });
  expect(formatTrackingTime("2026-12-04T10:15:30Z")).toBe("15:45:30");
  expect(formatTrackingTime("invalid")).toBe("Time unavailable");
});
