import {supplierService} from "@/services/supplierService";
import {supabase} from "@/integrations/supabase/client";
jest.mock("@/integrations/supabase/client",()=>({supabase:{from:jest.fn()}}));
function mockRows(receipts:any[],transactions:any[],error:any=null){
 (supabase.from as jest.Mock).mockImplementation((table:string)=>{
  const result={data:table==="purchase_receipts"?receipts:transactions,error};
  const query:any={select:jest.fn(()=>query),eq:jest.fn(()=>query),is:jest.fn(()=>query),gte:jest.fn(()=>query),lte:jest.fn(()=>query),then:(resolve:any,reject:any)=>Promise.resolve(result).then(resolve,reject)};return query;
 });
}
const args={companyId:"training",supplierId:"supplier",fromIso:"2026-11-01",toIso:"2026-12-01"};
const tx=[{id:"tx",inventory_item_id:"cucumber",quantity:5,unit_cost:12,inventory_items:{item_name:"Cucumber"}}];
it("counts a reconciled receipt and its stock receive once",async()=>{
 mockRows([{id:"r",total:60,items:[{id:"line",inventory_item_id:"cucumber",quantity:5,amount:60,description:"Cucumber"}]}],tx);
 const r=await supplierService.getPurchaseSummary(args);expect(r.total_spend).toBe(60);expect(r.receipt_count).toBe(1);expect(r.by_item[0].quantity).toBe(5);expect(r.by_item[0].spend).toBe(60);expect(r.avg_receipt_value).toBe(60);
});
it("retains stock-only legacy spend when there are no receipts",async()=>{
 mockRows([],tx);const r=await supplierService.getPurchaseSummary(args);expect(r.total_spend).toBe(60);expect(r.by_item[0].quantity).toBe(5);
});
it("keeps receipt totals authoritative when charges exceed item spend",async()=>{
 mockRows([{id:"r",total:75,items:[{id:"line",inventory_item_id:"cucumber",quantity:5,amount:60}]}],tx);const r=await supplierService.getPurchaseSummary(args);expect(r.total_spend).toBe(75);expect(r.avg_receipt_value).toBe(75);expect(r.by_item[0].spend).toBe(60);
});
it("surfaces query failures instead of showing a false zero",async()=>{
 const error={message:"unavailable"};mockRows([],[],error);await expect(supplierService.getPurchaseSummary(args)).rejects.toEqual(error);
});
