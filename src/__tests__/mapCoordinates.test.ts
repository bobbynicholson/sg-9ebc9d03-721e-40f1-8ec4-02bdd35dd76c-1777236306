import { formatMapCoordinates } from "@/lib/mapCoordinates";

it.each([
  [-33.9249, 18.4241, "-33.9249,18.4241"],
  [0, 0, "0,0"],
  ["-26.2041", "28.0473", "-26.2041,28.0473"],
] as const)("formats exact coordinates (%s, %s)", (lat, lng, expected) => {
  expect(formatMapCoordinates(lat, lng)).toBe(expected);
});

it.each([[null, 18], [-91, 0], [0, 181], [Number.NaN, 0]] as const)(
  "rejects invalid coordinate pairs (%s, %s)",
  (lat, lng) => expect(formatMapCoordinates(lat, lng)).toBeNull(),
);
