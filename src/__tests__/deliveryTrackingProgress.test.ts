import { deliveryTrackingProgress } from "@/lib/deliveryTrackingProgress";

test("destination alone never implies arrival", () => {
  const result = deliveryTrackingProgress({ status: "ready", venue_address: "Customer address" }, { status: "accepted" }, []);
  expect(result.label).toBe("Driver accepted");
  expect(result.steps).toEqual([]);
  expect(result.pickupToDeliveryMinutes).toBeNull();
});

test("uses actual pickup, arrival and delivery records with their timestamps", () => {
  const result = deliveryTrackingProgress({ status: "delivered" }, { picked_up_at: "2026-12-03T09:35:03.747Z", delivered_at: "2026-12-03T10:38:33.320Z" }, [{ confirmation_type: "at_venue", confirmed_at: "2026-12-03T10:37:00Z" }]);
  expect(result.label).toBe("Delivery completed");
  expect(result.pickupToDeliveryMinutes).toBe(63);
  expect(result.steps.map((step) => step.label)).toEqual(["Picked up", "Arrived at customer", "Delivered"]);
});

test("does not calculate actual duration from scheduled times", () => {
  const result = deliveryTrackingProgress({ status: "confirmed", delivery_time: "13:00", pickup_time: "11:00" }, { status: "assigned" }, []);
  expect(result.pickupToDeliveryMinutes).toBeNull();
});

test("arrival is a checkpoint, independent of GPS being available", () => {
  expect(deliveryTrackingProgress({ status: "in_transit" }, null, [{ confirmation_type: "at_venue", confirmed_at: "2026-12-03T10:37:00Z" }]).label).toBe("At customer");
});

test("flags rejected assignments instead of claiming an active delivery", () => {
  expect(deliveryTrackingProgress({ status: "confirmed" }, { status: "rejected" }, []).label).toBe("Assignment requires review");
});
