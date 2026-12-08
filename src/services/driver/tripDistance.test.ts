import { calculateRoadMatchedTripDistance } from "@/services/driver/tripDistance";

const point = (latitude: number, longitude: number, seconds: number) => ({
  latitude, longitude, accuracy: 8, timestamp: new Date(Date.UTC(2026, 11, 8, 10, 0, seconds)).toISOString(),
});

test("road matching measures the observed detour rather than the start-to-end chord", async () => {
  const points = [point(0, 0, 0), point(0, 0.001, 5), point(0, 0.002, 10)];
  const request = jest.fn(async () => ({ ok: true, json: async () => ({ snappedPoints: [
    { location: { latitude: 0, longitude: 0 }, originalIndex: 0 },
    { location: { latitude: 0.001, longitude: 0 } },
    { location: { latitude: 0.001, longitude: 0.001 } },
    { location: { latitude: 0, longitude: 0.001 }, originalIndex: 1 },
    { location: { latitude: 0, longitude: 0.002 }, originalIndex: 2 },
  ] }) })) as unknown as typeof fetch;
  const result = await calculateRoadMatchedTripDistance(points, points[0].timestamp, points[2].timestamp, "secret", request);
  expect(result).toMatchObject({ status: "complete", acceptedPoints: 3 });
  expect(result.distanceKm).toBeGreaterThan(0.4);
  expect(request).toHaveBeenCalledTimes(1);
});

test("GPS outages never become an inferred road segment", async () => {
  const points = [point(0, 0, 0), point(0, 0.001, 5), point(0, 0.02, 10)];
  const request = jest.fn(async () => ({ ok: true, json: async () => ({ snappedPoints: [
    { location: { latitude: 0, longitude: 0 }, originalIndex: 0 },
    { location: { latitude: 0, longitude: 0.001 }, originalIndex: 1 },
  ] }) })) as unknown as typeof fetch;
  const result = await calculateRoadMatchedTripDistance(points, points[0].timestamp, points[2].timestamp, "secret", request);
  expect(result.status).toBe("partial");
  expect(result.distanceKm).toBeCloseTo(0.11, 2);
  expect(request).toHaveBeenCalledTimes(1);
});
