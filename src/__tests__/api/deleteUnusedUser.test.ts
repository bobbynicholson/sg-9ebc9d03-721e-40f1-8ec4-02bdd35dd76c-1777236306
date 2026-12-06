/** @jest-environment node */
import handler from "@/pages/api/admin/delete-unused-user";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";

jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (fn: unknown) => fn }));
jest.mock("@/lib/supabase/server", () => ({ createPagesServerClient: jest.fn() }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: jest.fn() }));

const actor = "00000000-0000-4000-8000-000000000001";
const target = "00000000-0000-4000-8000-000000000002";

function setup({ method = "POST", userId = target, confirmation = "DELETE", signedIn = true, rpcCode = "" } = {}) {
  const rpc = jest.fn(async () => ({ error: rpcCode ? { code: rpcCode, message: "Blocked by the database guard." } : null }));
  (createPagesServerClient as jest.Mock).mockReturnValue({
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: actor } : null } }) },
  });
  (getServiceSupabase as jest.Mock).mockReturnValue({ rpc });
  const req: any = { method, headers: { "content-type": "application/json" }, body: { userId, confirmation, p_actor: target } };
  const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  return { req, res, rpc };
}

test.each([
  [{ method: "GET" }, 405],
  [{ confirmation: "" }, 400],
  [{ userId: "bad-id" }, 400],
  [{ userId: actor }, 403],
  [{ signedIn: false }, 401],
] as const)("rejects invalid or unauthorized requests before touching accounts: %p", async (options, status) => {
  const { req, res, rpc } = setup(options);
  await handler(req, res);
  expect(res.status).toHaveBeenCalledWith(status);
  expect(rpc).not.toHaveBeenCalled();
});

test.each([["", 200], ["42501", 403], ["55000", 409], ["PGRST202", 503]])("reports the result of the guarded database transaction (%s)", async (rpcCode, status) => {
  const { req, res, rpc } = setup({ rpcCode });
  await handler(req, res);
  expect(rpc).toHaveBeenCalledWith("delete_unused_staff_account", { p_actor: actor, p_target: target });
  expect(res.status).toHaveBeenCalledWith(status);
});
