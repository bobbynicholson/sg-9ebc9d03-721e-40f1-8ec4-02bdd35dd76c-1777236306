import { computeOrderTimeline } from "@/services/order/orderTimeline";

function stageStatus(timeline: ReturnType<typeof computeOrderTimeline>, key: string) {
  return timeline.stages.find((stage) => stage.key === key)?.status;
}

describe("computeOrderTimeline post-event collection fallback", () => {
  const completedOrder = {
    id: "order-1",
    status: "completed",
    created_at: "2026-06-01T08:00:00.000Z",
    confirmed_at: "2026-06-01T08:05:00.000Z",
    ready_at: "2026-06-01T10:00:00.000Z",
    picked_up_at: "2026-06-01T10:30:00.000Z",
    delivered_at: "2026-06-01T11:15:00.000Z",
    completed_at: "2026-06-02T09:00:00.000Z",
    updated_at: "2026-06-02T09:00:00.000Z",
    event_date: "2026-06-01",
    event_time: "12:00:00",
    deposit_amount: 0,
    balance_amount: 0,
  };

  it("marks collection scheduled and equipment back complete when cleaning jobs prove gear returned", () => {
    const timeline = computeOrderTimeline({
      order: completedOrder,
      equipmentBookings: [{ id: "booking-1", equipment_id: "equipment-1" }],
      driverAssignments: [],
      cleaningJobsForOrder: [{
        status: "complete",
        created_at: "2026-06-01T12:30:00.000Z",
        actual_start: "2026-06-01T12:35:00.000Z",
        actual_end: "2026-06-01T13:30:00.000Z",
      }],
      invoices: [],
      emailLog: [],
    });

    expect(stageStatus(timeline, "collection_scheduled")).toBe("completed");
    expect(stageStatus(timeline, "collection_done")).toBe("completed");
    expect(stageStatus(timeline, "post_event_cleaning")).toBe("completed");
  });

  it("uses completed cleaning handovers when legacy cleaning jobs are missing", () => {
    const timeline = computeOrderTimeline({
      order: {
        ...completedOrder,
        id: "order-handover",
        status: "delivered",
        completed_at: null,
      },
      equipmentBookings: [{ id: "booking-1", equipment_id: "equipment-1" }],
      driverAssignments: [],
      cleaningJobsForOrder: [],
      cleaningHandoversForOrder: [{
        status: "complete",
        expected_at: "2026-06-01T12:30:00.000Z",
        in_progress_at: "2026-06-01T12:40:00.000Z",
        completed_at: "2026-06-01T13:30:00.000Z",
        total_items_expected: 18,
        total_items_returned: 18,
      }],
      invoices: [],
      emailLog: [],
    });

    expect(stageStatus(timeline, "collection_scheduled")).toBe("completed");
    expect(stageStatus(timeline, "collection_done")).toBe("completed");
    expect(stageStatus(timeline, "post_event_cleaning")).toBe("completed");
  });

  it("treats an in-progress handover as equipment returned without closing cleaning", () => {
    const timeline = computeOrderTimeline({
      order: {
        ...completedOrder,
        id: "order-handover-in-progress",
        status: "delivered",
        completed_at: null,
      },
      equipmentBookings: [{ id: "booking-1", equipment_id: "equipment-1" }],
      driverAssignments: [],
      cleaningJobsForOrder: [],
      cleaningHandoversForOrder: [{
        status: "in_progress",
        expected_at: "2026-06-01T12:30:00.000Z",
        in_progress_at: "2026-06-01T12:40:00.000Z",
        completed_at: null,
        total_items_expected: 18,
        total_items_returned: 12,
      }],
      invoices: [],
      emailLog: [],
    });

    expect(stageStatus(timeline, "collection_scheduled")).toBe("completed");
    expect(stageStatus(timeline, "collection_done")).toBe("completed");
    expect(stageStatus(timeline, "post_event_cleaning")).toBe("current");
  });

  it("keeps equipment return and close-out open when a completed order has no return evidence", () => {
    const timeline = computeOrderTimeline({
      order: completedOrder,
      equipmentBookings: [{ id: "booking-1", equipment_id: "equipment-1" }],
      driverAssignments: [],
      cleaningJobsForOrder: [],
      cleaningHandoversForOrder: [],
      invoices: [],
      emailLog: [],
    });

    expect(stageStatus(timeline, "collection_scheduled")).toBe("current");
    expect(stageStatus(timeline, "collection_picked_up")).toBe("upcoming");
    expect(stageStatus(timeline, "collection_done")).toBe("upcoming");
    expect(stageStatus(timeline, "post_event_cleaning")).toBe("upcoming");
    expect(stageStatus(timeline, "completed")).toBe("upcoming");
  });

  it("counts returned bookings as equipment back without pretending cleaning is done", () => {
    const timeline = computeOrderTimeline({
      order: {
        ...completedOrder,
        id: "order-returned-bookings",
        status: "delivered",
        completed_at: null,
      },
      equipmentBookings: [{
        id: "booking-1",
        equipment_id: "equipment-1",
        quantity: 10,
        returned_quantity: 10,
        status: "returned",
        updated_at: "2026-06-01T13:00:00.000Z",
      }],
      driverAssignments: [],
      cleaningJobsForOrder: [],
      cleaningHandoversForOrder: [],
      invoices: [],
      emailLog: [],
    });

    expect(stageStatus(timeline, "collection_scheduled")).toBe("completed");
    expect(stageStatus(timeline, "collection_done")).toBe("completed");
    expect(stageStatus(timeline, "post_event_cleaning")).not.toBe("completed");
  });

  it("keeps equipment back pending when there is no collection or cleaning signal", () => {
    const timeline = computeOrderTimeline({
      order: {
        ...completedOrder,
        id: "order-2",
        status: "delivered",
        completed_at: null,
      },
      equipmentBookings: [{ id: "booking-1", equipment_id: "equipment-1" }],
      driverAssignments: [],
      cleaningJobsForOrder: [],
      invoices: [],
      emailLog: [],
    });

    expect(stageStatus(timeline, "collection_done")).toBe("upcoming");
  });

  it("does not mark equipment back complete just because delivered orders queued cleaning", () => {
    const timeline = computeOrderTimeline({
      order: {
        ...completedOrder,
        id: "order-3",
        status: "delivered",
        completed_at: null,
      },
      equipmentBookings: [{ id: "booking-1", equipment_id: "equipment-1" }],
      driverAssignments: [{
        assignment_type: "collection",
        status: "assigned",
        created_at: "2026-06-01T12:20:00.000Z",
      }],
      cleaningJobsForOrder: [{
        status: "queued",
        created_at: "2026-06-01T12:30:00.000Z",
        actual_start: null,
        actual_end: null,
      }],
      invoices: [],
      emailLog: [],
    });

    expect(stageStatus(timeline, "collection_scheduled")).toBe("completed");
    expect(stageStatus(timeline, "collection_done")).not.toBe("completed");
    expect(stageStatus(timeline, "post_event_cleaning")).not.toBe("completed");
  });
});

describe("computeOrderTimeline service-started step (waiter-only)", () => {
  const base = {
    id: "order-2",
    status: "delivered",
    created_at: "2026-06-01T08:00:00.000Z",
    confirmed_at: "2026-06-01T08:05:00.000Z",
    delivered_at: "2026-06-01T11:15:00.000Z",
    setup_started_at: "2026-06-01T11:15:00.000Z",
    departed_venue_at: "2026-06-01T15:00:00.000Z",
    service_ended_at: "2026-06-01T15:00:00.000Z",
    updated_at: "2026-06-01T15:00:00.000Z",
    event_date: "2026-06-01",
    event_time: "12:00:00",
    deposit_amount: 0,
    balance_amount: 0,
  };
  const run = (order: Record<string, unknown>) =>
    computeOrderTimeline({ order, equipmentBookings: [], driverAssignments: [], invoices: [], emailLog: [] } as any);

  it("leaves service started out on a driver-only job", () => {
    const t = run(base);
    expect(stageStatus(t, "service_started")).toBe("not_applicable");
    expect(stageStatus(t, "departed_venue")).toBe("completed");
  });

  it("keeps service started as a pending step when waiters are booked", () => {
    expect(["upcoming", "current"]).toContain(stageStatus(run({ ...base, requires_waiter: true }), "service_started"));
  });

  it("completes it from the waiter's stamp", () => {
    const t = run({ ...base, requires_waiter: true, service_started_at: "2026-06-01T12:05:00.000Z" });
    expect(stageStatus(t, "service_started")).toBe("completed");
  });
});

test("scheduled equipment pickup is separate from delivery and cleaning, and every collection trip must finish", () => {
  const base = {
    order: { id: "order", event_date: "2026-12-05", event_time: "07:49", status: "delivered", equipment_return_method: "driver_same_day" },
    cleaningJobsForOrder: [{ status: "complete", created_at: "2026-12-05T07:00:00Z", actual_end: "2026-12-05T07:30:00Z" }],
  };
  const time = "2026-12-06T15:20:00Z";
  const assigned = { id: "pickup-1", assignment_type: "collection", status: "assigned", created_at: "2026-12-05T06:30:00Z", scheduled_for: time };
  const delivered = { id: "delivery", assignment_type: "delivery", status: "completed", picked_up_at: "2026-12-05T06:20:00Z" };
  const compute = (...trips: any[]) => computeOrderTimeline({ ...base, driverAssignments: [delivered, ...trips] });
  const timeline = compute(assigned);
  expect(timeline.stages.find(s => s.key === "collection_scheduled")).toMatchObject({ status: "completed", meta: { expectedAt: time } });
  expect(timeline.stages.find(s => s.key === "collection_picked_up")).toMatchObject({ completedAt: null });
  expect(stageStatus(timeline, "collection_done")).not.toBe("completed");
  const pickup = { ...assigned, status: "picked_up", picked_up_at: "2026-12-06T15:22:00Z" };
  expect(stageStatus(compute(pickup), "collection_picked_up")).toBe("completed");
  expect(stageStatus(compute(pickup), "collection_done")).not.toBe("completed");
  const complete = { ...pickup, status: "completed", completed_at: "2026-12-06T16:00:00Z" };
  expect(stageStatus(compute(complete, { ...assigned, id: "pickup-2" }), "collection_done")).not.toBe("completed");
  expect(stageStatus(compute(complete), "collection_done")).toBe("completed");
});
