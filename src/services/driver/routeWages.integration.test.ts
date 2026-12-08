import { calculateRoadMatchedTripDistance } from "@/services/driver/tripDistance";
import { calculateDeliveryPayLine, type DriverPayRates } from "@/services/driverPayService";

const testOrder = {
  id: "test-route-order",
  order_number: "TEST-ROUTE-20261208",
  delivery_distance_km: 32.44,
  gps_expected_distance_km: 64.88,
};
const rates: DriverPayRates = { hourly_rate: 50, distance_rate_per_km: 2.6, base_callout_fee: 0 };
const hourlyPay = 203.68;
const origin = { latitude: -34.068587, longitude: 18.4199876 };
const destination = { latitude: -34.068587, longitude: 18.7699876 };

type Coordinate = { latitude: number; longitude: number };

function leg(from: Coordinate, to: Coordinate): Coordinate[] {
  const count = Math.ceil(Math.max(Math.abs(to.latitude - from.latitude), Math.abs(to.longitude - from.longitude)) / 0.002);
  return Array.from({ length: count + 1 }, (_, index) => ({
    latitude: from.latitude + (to.latitude - from.latitude) * index / count,
    longitude: from.longitude + (to.longitude - from.longitude) * index / count,
  }));
}

function route(...stops: Coordinate[]): Coordinate[] {
  return stops.slice(1).flatMap((stop, index) => leg(stops[index], stop).slice(index === 0 ? 0 : 1));
}

async function settleJourney(coordinates: Coordinate[]) {
  const start = Date.UTC(2026, 11, 8, 10, 0, 0);
  const points = coordinates.map((coordinate, index) => ({
    ...coordinate,
    accuracy: 8,
    timestamp: new Date(start + index * 10_000).toISOString(),
  }));
  // This replaces only the external Google response. The production matcher
  // still checks each GPS segment, chunks Roads API requests and sums geometry.
  const roads = jest.fn(async (url: string) => ({
    ok: true,
    json: async () => ({ snappedPoints: new URL(url).searchParams.get("path")!.split("|").map((pair, index) => {
      const [latitude, longitude] = pair.split(",").map(Number);
      return { location: { latitude, longitude }, originalIndex: index };
    }) }),
  })) as unknown as typeof fetch;
  const gps = await calculateRoadMatchedTripDistance(points, points[0].timestamp, points[points.length - 1].timestamp, "test-key", roads);
  const delivery = calculateDeliveryPayLine({ ...testOrder,
    gps_distance_km: gps.distanceKm,
    gps_distance_status: gps.status,
  }, rates);
  return { gps, delivery, wages: Number((hourlyPay + delivery.total).toFixed(2)), requests: (roads as jest.Mock).mock.calls.length };
}

test("same test order and destination pay different amounts for two recorded driving routes", async () => {
  const direct = await settleJourney(route(origin, destination, origin));
  const sideRoad = { latitude: origin.latitude + 0.02, longitude: origin.longitude };
  const sideRoadEnd = { latitude: destination.latitude + 0.02, longitude: destination.longitude };
  const detour = await settleJourney(route(origin, sideRoad, sideRoadEnd, destination, origin));

  expect(direct.gps.status).toBe("complete");
  expect(detour.gps.status).toBe("complete");
  expect(direct.gps.distanceKm).toBeGreaterThan(60);
  expect(detour.gps.distanceKm).toBeGreaterThan(direct.gps.distanceKm! + 3);
  expect(direct.delivery.distance_source).toBe("gps_actual");
  expect(detour.delivery.distance_source).toBe("gps_actual");
  expect(detour.delivery.distance_pay).toBeGreaterThan(direct.delivery.distance_pay);
  expect(detour.wages).toBeGreaterThan(direct.wages);
  expect(direct.requests).toBeGreaterThan(1);
  expect(detour.requests).toBeGreaterThan(1);
  console.log(JSON.stringify({ testOrder: testOrder.order_number,
    direct: { km: direct.gps.distanceKm, deliveryPay: direct.delivery.distance_pay, wages: direct.wages },
    detour: { km: detour.gps.distanceKm, deliveryPay: detour.delivery.distance_pay, wages: detour.wages },
  }));
});
