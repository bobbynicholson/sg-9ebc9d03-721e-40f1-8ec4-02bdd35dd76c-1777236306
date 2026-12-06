/** @jest-environment node */
import handler from "@/pages/api/admin/permanently-delete-user";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (fn: unknown) => fn }));
jest.mock("@/lib/supabase/server", () => ({ createPagesServerClient: jest.fn() }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: jest.fn() }));

const actor = "00000000-0000-4000-8000-000000000001";
const target = "00000000-0000-4000-8000-000000000002";
function setup({ confirmation = "DELETE", code = "", authStatus = 0 } = {}) {
  const rpc = jest.fn()
    .mockResolvedValueOnce(code ? { error: { code, message: "Blocked" } } : { data: "pending" })
    .mockResolvedValueOnce({ data: "removed" });
  const deleteUser = jest.fn().mockResolvedValue(authStatus ? { error: { status: authStatus } } : { error: null });
  (createPagesServerClient as jest.Mock).mockReturnValue({auth:{getUser:async()=>({data:{user:{id:actor}}})}});
  (getServiceSupabase as jest.Mock).mockReturnValue({rpc,auth:{admin:{deleteUser}}});
  const req:any={method:"POST",headers:{"content-type":"application/json"},body:{userId:target,confirmation}};
  const res:any={status:jest.fn().mockReturnThis(),json:jest.fn().mockReturnThis()};
  return {req,res,rpc,deleteUser};
}
test("requires typed confirmation before beginning removal",async()=>{
  const {req,res,rpc,deleteUser}=setup({confirmation:""});
  await handler(req,res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(rpc).not.toHaveBeenCalled();
  expect(deleteUser).not.toHaveBeenCalled();
});
test.each([["42501",403],["55000",409],["PGRST202",503]])("does not call Auth when the database blocks the request (%s)",async(code,status)=>{
  const {req,res,deleteUser}=setup({code});
  await handler(req,res);
  expect(res.status).toHaveBeenCalledWith(status);
  expect(deleteUser).not.toHaveBeenCalled();
});
test("uses only auth soft deletion and completes through the checked RPC",async()=>{
  const {req,res,rpc,deleteUser}=setup();
  await handler(req,res);
  expect(rpc.mock.calls.map(([,body])=>body.p_step)).toEqual(["begin","finish"]);
  expect(deleteUser).toHaveBeenCalledWith(target,true);
  expect(res.status).toHaveBeenCalledWith(200);
});
test("leaves a retryable disabled account if Auth cannot complete removal",async()=>{
  const {req,res,rpc}=setup({authStatus:500});
  await handler(req,res);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(res.status).toHaveBeenCalledWith(502);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({pending:true}));
});
