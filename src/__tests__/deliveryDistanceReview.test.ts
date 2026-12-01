import { needsDeliveryDistanceReview } from "@/lib/deliveryDistanceReview";

describe("needsDeliveryDistanceReview", () => {
  it("holds a wildly overstated round trip against the dispatch and venue pins", () => {
    expect(needsDeliveryDistanceReview(2932.94, 50)).toBe(true);
  });

  it("allows a plausible road detour", () => {
    expect(needsDeliveryDistanceReview(240, 50)).toBe(false);
  });

  it("holds an extreme route when pins are unavailable, but leaves ordinary mileage alone", () => {
    expect(needsDeliveryDistanceReview(2932.94, null)).toBe(true);
    expect(needsDeliveryDistanceReview(500, null)).toBe(false);
    expect(needsDeliveryDistanceReview(2932.94, 0)).toBe(true);
  });
});
