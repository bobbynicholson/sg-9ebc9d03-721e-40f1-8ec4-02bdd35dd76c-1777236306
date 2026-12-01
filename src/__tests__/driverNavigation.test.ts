import { buildNavigationUrl } from "@/lib/driverNavigation";

it("uses the explicit kitchen and venue coordinates over ambiguous addresses", () => {
  const url = buildNavigationUrl(
    { lat: -26.2041, lng: 28.0473, address: "Bramley, India" },
    { lat: -33.9249, lng: 18.4241, address: "Cape Town" },
  );

  expect(url).not.toBeNull();
  const params = new URL(url!).searchParams;
  expect(params.get("origin")).toBe("-33.9249,18.4241");
  expect(params.get("destination")).toBe("-26.2041,28.0473");
});

it("does not let Google Maps substitute the phone location for a missing kitchen", () => {
  expect(buildNavigationUrl({ address: "Delivery venue" })).toBeNull();
  expect(buildNavigationUrl({ lat: 0, lng: 0 }, null)).toBeNull();
});

it("requires exact coordinates rather than ambiguous address-only directions", () => {
  expect(buildNavigationUrl(
    { address: "Delivery venue, Cape Town" },
    { address: "Kitchen, Cape Town" },
  )).toBeNull();
});
