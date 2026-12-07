/** @jest-environment node */
const mockSend = jest.fn();
const mockUpsert = jest.fn();
let mockProfile: any;
let mockOrder: any;

jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (handler: any) => handler }));
jest.mock("@/lib/supabase/server", () => ({ createPagesServerClient: () => ({
  auth: { getUser: async () => ({ data: { user: { id: "staff" } } }) },
  from: () => { const query: any = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: mockProfile }) }; return query; },
}) }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: () => ({
  from: (table: string) => {
    const query: any = { select: () => query, eq: () => query, is: () => query,
      maybeSingle: async () => ({ data: table === "orders" ? mockOrder : null }),
      upsert: (...args: any[]) => { mockUpsert(...args); return Promise.resolve({ error: null }); },
      update: () => query };
    return query;
  },
}) }));
jest.mock("@/lib/apiKeyRateLimit", () => ({ consumeApiKeyRateLimitDb: async () => ({ allowed: true }), hashRateLimitIdentifier: (value: string) => value }));
jest.mock("@/services/order/sendReviewRequest", () => ({ sendOrderReviewRequest: (...args: any[]) => mockSend(...args) }));
import handler from "@/pages/api/orders/[id]/request-review";

beforeEach(() => {
  jest.clearAllMocks();
  mockProfile = { role: "company_admin", company_id: "company" };
  mockOrder = { id: "11111111-1111-1111-1111-111111111111", company_id: "company", status: "completed" };
  mockSend.mockResolvedValue({ sent: true });
});

async function request() {
  const res: any = { statusCode: 200, status(code: number) { this.statusCode = code; return this; }, json(body: any) { this.body = body; return this; } };
  await handler({ method: "POST", query: { id: mockOrder.id } } as any, res);
  return res;
}

test.each(["pending", "confirmed", "preparing", "cancelled"])("%s orders cannot queue or send review emails", async (status) => {
  mockOrder.status = status;
  if (status === "cancelled") mockOrder.delivered_at = "2026-12-01T12:00:00Z";
  expect((await request()).statusCode).toBe(409);
  expect(mockUpsert).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalled();
});

test("completed orders can send a review request", async () => {
  const res = await request();
  expect(res.statusCode).toBe(200);
  expect(res.body).toEqual({ ok: true, sent: true });
  expect(mockSend).toHaveBeenCalledTimes(1);
});

test("staff visibility does not grant email sending permission", async () => {
  mockProfile.role = "driver";
  expect((await request()).statusCode).toBe(403);
  expect(mockUpsert).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalled();
});

test("another company's order cannot be sent a review request", async () => {
  mockOrder.company_id = "other-company";
  expect((await request()).statusCode).toBe(404);
  expect(mockSend).not.toHaveBeenCalled();
});
