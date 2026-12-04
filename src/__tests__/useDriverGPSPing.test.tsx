import { act, renderHook } from "@testing-library/react";
import { useDriverGPSPing } from "@/hooks/useDriverGPSPing";
import { updateDriverLocation } from "@/services/driver/gpsTracking";

let mockTrip: any = null;
let mockOnPosition: any;
let mockOnError: any;
const mockGetPosition = jest.fn();
jest.mock("@/services/driver/gpsTracking", () => ({ updateDriverLocation: jest.fn(async () => ({ success: true })) }));
jest.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const query: any = { select: () => query, eq: () => query, not: () => query, is: () => query, order: () => query, limit: () => query, maybeSingle: async () => ({ data: mockTrip, error: null }) };
  return query;
} } }));
beforeEach(() => {
  jest.useFakeTimers(); jest.setSystemTime(new Date("2026-12-03T12:00:00Z"));
  jest.clearAllMocks(); mockTrip = null;
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
    watchPosition: jest.fn((callback, error) => { mockOnPosition = callback; mockOnError = error; return 1; }),
    clearWatch: jest.fn(), getCurrentPosition: mockGetPosition,
  } });
});
afterEach(() => jest.useRealTimers());
const point = { coords: { latitude: -33.9, longitude: 18.4, accuracy: 5, heading: null, speed: null } };

test("shares current GPS without requiring an open delivery timer", async () => {
  const { result, unmount } = renderHook(() => useDriverGPSPing("ronan"));
  await act(async () => {});
  await act(async () => { await mockOnPosition(point); });
  expect(updateDriverLocation).toHaveBeenCalledWith("ronan", expect.objectContaining({ latitude: -33.9 }), undefined, { recordHistory: false });
  expect(result.current.isTracking).toBe(true);
  expect(result.current.currentLocation?.latitude).toBe(-33.9);
  unmount();
  expect(navigator.geolocation.clearWatch).toHaveBeenCalledWith(1);
});

test("refreshes stationary GPS and stops polling after leaving the portal", async () => {
  const { unmount } = renderHook(() => useDriverGPSPing("ronan"));
  await act(async () => {});
  await act(async () => { jest.advanceTimersByTime(5_000); });
  expect(mockGetPosition).toHaveBeenCalledTimes(2);
  unmount();
  act(() => jest.advanceTimersByTime(60_000));
  expect(mockGetPosition).toHaveBeenCalledTimes(2);
});

test("active delivery GPS keeps its trip attribution", async () => {
  mockTrip = { id: "shift", order_id: "order", driver_assignment_id: "assignment", actual_start: "2026-12-03T11:00:00Z", assignment_type: "delivery" };
  const { unmount } = renderHook(() => useDriverGPSPing("ronan"));
  await act(async () => {});
  await act(async () => { await mockOnPosition(point); });
  expect(updateDriverLocation).toHaveBeenLastCalledWith("ronan", expect.anything(), expect.objectContaining({ shiftId: "shift", orderId: "order" }), { recordHistory: true });
  unmount();
});

test("a rejected GPS write never appears as the driver's live position", async () => {
  (updateDriverLocation as jest.Mock).mockResolvedValueOnce({ success: false, error: "row-level security policy" });
  const { result, unmount } = renderHook(() => useDriverGPSPing("ronan"));
  await act(async () => {});
  await act(async () => { await mockOnPosition({ coords: { ...point.coords, latitude: 28.6, longitude: 77.2 } }); });
  expect(result.current.currentLocation).toBeNull();
  expect(result.current.isTracking).toBe(false);
  expect(result.current.lastError).toMatch(/row-level security/);
  unmount();
});

test("permission denial has a direct retry path that restarts GPS", async () => {
  const { result, unmount } = renderHook(() => useDriverGPSPing("ronan"));
  await act(async () => {});
  act(() => mockOnError({ code: 1 }));
  expect(result.current.isTracking).toBe(false);
  expect(result.current.lastError).toMatch(/Location access is blocked/);
  act(() => result.current.retryLocation());
  expect(navigator.geolocation.watchPosition).toHaveBeenCalledTimes(2);
  await act(async () => { await mockOnPosition(point); });
  expect(result.current.isTracking).toBe(true);
  expect(result.current.lastError).toBeNull();
  unmount();
});

test("a history failure does not hide a successfully saved current position", async () => {
  (updateDriverLocation as jest.Mock).mockResolvedValueOnce({ success: true, warning: "Trip history unavailable", savedAt: "2026-12-03T12:00:00Z" });
  const { result, unmount } = renderHook(() => useDriverGPSPing("ronan"));
  await act(async () => {});
  await act(async () => { await mockOnPosition(point); });
  expect(result.current.isTracking).toBe(true);
  expect(result.current.currentLocation).toMatchObject({ latitude: -33.9, updatedAt: "2026-12-03T12:00:00Z" });
  expect(result.current.lastError).toBeNull();
  expect(result.current.historyWarning).toMatch(/Trip history/);
  unmount();
});

test("mobile insecure connections explain why GPS cannot start", async () => {
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: false });
  const { result, unmount } = renderHook(() => useDriverGPSPing("ronan"));
  await act(async () => {});
  expect(navigator.geolocation.watchPosition).not.toHaveBeenCalled();
  expect(result.current.lastError).toMatch(/HTTPS/);
  unmount();
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
});


test("manual driver clock records work history even without an order", async () => {
  mockTrip = { id: "manual", source: "manual", order_id: null, actual_start: "2026-12-03T11:00:00Z" };
  (updateDriverLocation as jest.Mock).mockResolvedValueOnce({ success: true, historySaved: true });
  const { result, unmount } = renderHook(() => useDriverGPSPing("ronan"));
  await act(async () => {});
  await act(async () => { await mockOnPosition(point); });
  expect(updateDriverLocation).toHaveBeenLastCalledWith("ronan", expect.anything(), undefined, { recordHistory: true, workShiftId: "manual" });
  expect(result.current.activeTrip).toBeNull();
  expect(result.current.isHistoryRecording).toBe(true);
  unmount();
});

test("offline status is immediate and reconnect asks for a new position", async () => {
  const { result, unmount } = renderHook(() => useDriverGPSPing("ronan"));
  await act(async () => {});
  await act(async () => { await mockOnPosition(point); });
  act(() => window.dispatchEvent(new Event("offline")));
  expect(result.current.isTracking).toBe(false);
  expect(result.current.lastError).toMatch(/offline/);
  const calls = mockGetPosition.mock.calls.length;
  act(() => window.dispatchEvent(new Event("online")));
  expect(mockGetPosition).toHaveBeenCalledTimes(calls + 1);
  unmount();
});

test("a stale successful fix stops appearing as active GPS", async () => {
  const { result, unmount } = renderHook(() => useDriverGPSPing("ronan"));
  await act(async () => {});
  await act(async () => { await mockOnPosition(point); });
  await act(async () => { jest.advanceTimersByTime(120_000); });
  expect(result.current.isTracking).toBe(false);
  expect(result.current.lastError).toMatch(/two minutes/);
  unmount();
});
