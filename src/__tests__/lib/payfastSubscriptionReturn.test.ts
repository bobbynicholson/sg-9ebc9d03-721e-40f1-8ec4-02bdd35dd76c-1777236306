import reconcile from "@/pages/api/subscription/reconcile-return";
import { fetchRecentPayFastTransactions } from "@/lib/payfastService";

jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (fn: unknown) => fn }));
jest.mock("@/lib/supabase/server", () => ({ createPagesServerClient: () => ({
  auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) },
  from: () => ({ select: () => ({ eq: () => ({
    maybeSingle: async () => ({ data: { company_id: "company-1", role: "owner" } }),
  }) }) }),
}) }));
jest.mock("@/lib/payfastService", () => ({
  fetchRecentPayFastTransactions: jest.fn(),
  queryPayFastTransaction: jest.fn(),
}));

const PAYMENT = "deadbeef-dead-4001-aaa1-beef00000011";
let mockStatus: string;
let mockTrialEndsAt: string;
let mockNotifications: Array<Record<string, unknown>>;
const verificationQuery = jest.fn();
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: () => ({
  from: (name: string) => {
    if (name === "companies") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({
      data: { id: "company-1", slug: "regular-tenant", subscription_status: mockStatus, trial_ends_at: mockTrialEndsAt },
    }) }) }) };
    if (name !== "subscription_webhook_events") throw new Error("Unexpected outbound read/write: " + name);
    const matches: Array<(row: Record<string, unknown>) => boolean> = [];
    const eq = (field: string, value: unknown) => {
      matches.push((r) => (field === "raw->>m_payment_id"
        ? (r.raw as Record<string, unknown>).m_payment_id : r[field]) === value);
      return q;
    };
    const q = {
      select: () => q, eq, is: eq,
      in: (field: string, values: unknown[]) => { matches.push((r) => values.includes(r[field])); return q; },
      order: () => q, limit: () => q,
      maybeSingle: () => {
        verificationQuery();
        return Promise.resolve({ data: mockNotifications.find((r) => matches.every((match) => match(r))) || null });
      },
    };
    return q;
  },
}) }));

function event(overrides = {}) {
  return {
    provider: "payfast",
    company_id: "company-1",
    event_type: "payment_status.complete",
    rejection_reason: null,
    raw: { m_payment_id: PAYMENT, amount_gross: "299.00" },
    ...overrides,
  };
}

async function check() {
  const res: any = {
    statusCode: 200, setHeader: jest.fn(),
    status(code: number) { this.statusCode = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
  await reconcile({ method: "POST", body: { m_payment_id: PAYMENT } } as any, res);
  return res;
}
beforeEach(() => {
  jest.clearAllMocks();
  mockStatus = "active";
  mockTrialEndsAt = "2099-01-01T00:00:00Z";
  mockNotifications = [];
});

it("never substitutes active access or someone else's transaction for proof", async () => {
  mockNotifications = [
    event({ company_id: "company-2" }),
    event({ raw: { m_payment_id: "old-payment", amount_gross: "299.00" } }),
    event({ rejection_reason: "processing" }),
    event({ provider: "stripe" }),
  ];
  expect((await check()).body).toEqual({ ok: true, confirmed: false, pending: true });
  expect(fetchRecentPayFastTransactions).not.toHaveBeenCalled();
});

it("keeps an unverified trial setup pending even if the company has trial access", async () => {
  mockStatus = "trial";
  expect((await check()).statusCode).toBe(202);
  expect(verificationQuery).toHaveBeenCalledTimes(1);
});

it("returns the exact provider-verified paid confirmation", async () => {
  mockNotifications = [event()];
  expect((await check()).body).toEqual({ ok: true, confirmed: true, status: "paid" });
  expect(fetchRecentPayFastTransactions).not.toHaveBeenCalled();
});

it("distinguishes a zero-value mandate from a real payment and does not claim expired trial access", async () => {
  mockStatus = "trial";
  mockNotifications = [event({ raw: { m_payment_id: PAYMENT, amount_gross: "0.00" } })];
  expect((await check()).body).toEqual({ ok: true, confirmed: true, status: "trial_setup" });
  mockTrialEndsAt = "2000-01-01T00:00:00Z";
  expect((await check()).body).toEqual({ ok: true, confirmed: false, status: "expired" });
});

it("reports a verified failed checkout even if the workspace separately has access", async () => {
  mockNotifications = [event({ event_type: "payment_status.failed" })];
  expect((await check()).body).toEqual({ ok: true, confirmed: false, status: "failed" });
});
