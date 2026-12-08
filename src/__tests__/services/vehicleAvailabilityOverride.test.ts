import { vehicleService, type Vehicle } from "@/services/vehicleService";
import { supabase } from "@/integrations/supabase/client";

jest.mock("@/integrations/supabase/client", () => ({ supabase: { from: jest.fn() } }));

const vehicle = { id: "vehicle-1", company_id: "company-1", plate: "CA 123", is_active: true,
  owner_kind: "company", driver_owner_id: null, capacity_kg: 500, max_pax_served: 100,
  refrigerated: false, has_warmer: false, requires_two_people: false } as Vehicle;

test("manual dispatch can reuse a vehicle booked on another order, while automatic matching still excludes it", async () => {
  const fleet = jest.spyOn(vehicleService, "getVehiclesForCompany").mockResolvedValue([vehicle]);
  const query: any = { select: () => query, eq: () => query, in: () => query,
    lte: () => query, gte: () => Promise.resolve({ data: [{ id: "booking-1", vehicle_id: vehicle.id, order_id: "other-order" }], error: null }) };
  (supabase.from as jest.Mock).mockReturnValue(query);
  const request = { companyId: "company-1", bookedFrom: "2099-01-01T09:00:00Z",
    bookedUntil: "2099-01-01T13:00:00Z", ignoreBookingForOrderId: "current-order" };
  try {
    expect(await vehicleService.findAvailableVehicles(request)).toEqual([]);
    const manual = await vehicleService.findAvailableVehicles({ ...request, allowBookedVehicles: true });
    expect(manual).toHaveLength(1);
    expect(manual[0].vehicle.id).toBe(vehicle.id);
    expect(manual[0].overlappingBookings).toBe(1);
    expect(manual[0].warnings[0]).toMatch(/Booked on 1 other order/);
  } finally { fleet.mockRestore(); }
});
