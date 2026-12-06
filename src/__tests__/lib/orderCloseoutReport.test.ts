import { buildCloseoutReport } from "@/lib/orderCloseoutReport";
test("reports what was recorded before overriding order status", () => {
  const { checks } = buildCloseoutReport({
    recordedAt: "2026-12-04T18:00:00Z", order: { delivered_at: "2026-12-04T09:30:00Z", equipment_return_method: "driver_same_day" },
    trips: { data: [{ assignment_type: "collection", status: "assigned" }] },
    equipment: { data: [{ quantity: 4, returned_quantity: 2, status: "booked" }] },
    prep: { data: [{ status: "done" }, { status: "pending" }] }, cleaning: { error: new Error("offline") },
  });
  expect(checks.map(c => [c.label, c.state])).toEqual([
    ["Delivery", "complete"], ["Driver collection", "open"], ["Equipment return", "open"], ["Kitchen prep", "open"], ["Cleaning handover", "unverified"],
  ]);
  expect(checks[2].detail).toContain("2 units");
});
test("does not treat an absent same-day trip as a completed collection", () => {
  const { checks } = buildCloseoutReport({ recordedAt: "", order: { equipment_return_method: "driver_same_day" },
    trips: { data: [] }, equipment: { data: [] }, prep: { data: [] }, cleaning: { data: [] } });
  expect(checks.find(c => c.label === "Driver collection")?.state).toBe("unverified");
});
