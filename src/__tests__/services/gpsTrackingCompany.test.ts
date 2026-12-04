/** @jest-environment node */
let mockAuthId: string | null = "driver-1";
jest.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getSession: async () => ({ data: { session: mockAuthId ? { user: { id: mockAuthId }, access_token: "token" } : null }, error: null }) },
} }));
import { updateDriverLocation } from "@/services/driver/gpsTracking";
beforeEach(() => {
  mockAuthId = "driver-1";
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ success: true, history_saved: true, saved_at: "2026-12-03T12:00:00Z" }) })) as any;
});

test("GPS goes through the authenticated endpoint with only a shift ID for attribution", async () => {
  const result = await updateDriverLocation("driver-1", { latitude: -33.9, longitude: 18.4 }, { shiftId: "shift", orderId: "order", driverAssignmentId: "assignment", serviceSittingId: null, assignmentType: "delivery", startedAt: null });
  expect(result).toMatchObject({ success: true, savedAt: "2026-12-03T12:00:00Z" });
  const options = (global.fetch as jest.Mock).mock.calls[0][1];
  expect(options.headers.Authorization).toBe("Bearer token");
  expect(JSON.parse(options.body)).toEqual({ driver_id: "driver-1", location: { latitude: -33.9, longitude: 18.4 }, record_history: true, trip_shift_id: "shift" });
});

test("presence does not request a delivery history row", async () => {
  await updateDriverLocation("driver-1", { latitude: -33.8, longitude: 18.5 }, undefined, { recordHistory: false });
  expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).record_history).toBe(false);
});

test("admin preview cannot submit another person's GPS", async () => {
  mockAuthId = "admin";
  const result = await updateDriverLocation("driver-1", { latitude: -33.8, longitude: 18.5 });
  expect(result.success).toBe(false);
  expect(result.error).toMatch(/Staff preview/);
  expect(global.fetch).not.toHaveBeenCalled();
});

test("server rejection is not displayed as saved GPS", async () => {
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => ({ error: "Staff access denied" }) })) as any;
  expect(await updateDriverLocation("driver-1", { latitude: -33.8, longitude: 18.5 })).toEqual({ success: false, error: "Staff access denied" });
});

test("network failure produces a retryable GPS error", async () => {
  global.fetch = jest.fn(async () => { throw new Error("offline"); });
  expect(await updateDriverLocation("driver-1", { latitude: -33.8, longitude: 18.5 })).toMatchObject({ success: false, error: expect.stringMatching(/connection and retry/) });
});


test("manual driving history sends the work shift to the same authenticated endpoint", async () => {
  await updateDriverLocation("driver-1", { latitude: -33.8, longitude: 18.5 }, undefined, { recordHistory: true, workShiftId: "manual" });
  expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toMatchObject({ record_history: true, trip_shift_id: "manual" });
});

test("missing history confirmation is explicitly reported to the driver", async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ success: true, history_saved: false }) })) as any;
  const result = await updateDriverLocation("driver-1", { latitude: -33.8, longitude: 18.5 }, undefined, { recordHistory: true, workShiftId: "manual" });
  expect(result).toMatchObject({ success: true, historySaved: false, warning: expect.stringMatching(/history was not saved/) });
});
