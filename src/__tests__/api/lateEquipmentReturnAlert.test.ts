/** @jest-environment node */
import handler from "@/pages/api/cron/late-equipment-return-alert";
import { getServiceSupabase } from "@/lib/supabase/service";
import { notificationService } from "@/services/notificationService";
jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (fn: unknown) => fn }));
jest.mock("@/lib/cronAuth", () => ({ requireCronAuth: async () => ({ ok: true }) }));
jest.mock("@/lib/cronHeartbeat", () => ({ recordCronHeartbeat: async () => {} }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: jest.fn() }));
jest.mock("@/services/notificationService", () => ({ notificationService: { broadcastNotification: jest.fn(async () => 1) } }));
test("a stale cleaning handover does not alert after closeout, while an active overdue handover still does", async () => {
  const handover = { company_id: "company-a", expected_at: "2026-01-01T13:00:00Z", total_items_expected: 10, total_items_returned: 0 };
  const handovers = [
    { ...handover, id: "h1", order_id: "o1" },
    { ...handover, id: "h2", order_id: "o2" },
    { ...handover, id: "h3", order_id: "o3", total_items_returned: 10 },
  ];
  const orders = [
    { id: "o1", company_id: "company-a", status: "completed", order_number: "ORD-1" },
    { id: "o2", company_id: "company-a", status: "delivered", order_number: "ORD-2" },
    { id: "o3", company_id: "company-a", status: "delivered", order_number: "ORD-3" },
  ];
  (getServiceSupabase as jest.Mock).mockReturnValue({ from(table: string) {
    const q: any = { select: () => q, eq: () => q, lt: () => q, is: () => q, not: () => q,
      limit: async () => ({ data: handovers }), in: async () => ({ data: table === "orders" ? orders : [] }) };
    return q;
  } });
  const req: any = { method: "GET" };
  const res: any = { status: jest.fn(function (this: any, code: number) { this.code = code; return this; }), json: jest.fn() };
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(notificationService.broadcastNotification).toHaveBeenCalledTimes(1);
  expect(notificationService.broadcastNotification).toHaveBeenCalledWith(expect.objectContaining({ relatedEntityId: "h2" }), expect.anything());
});
