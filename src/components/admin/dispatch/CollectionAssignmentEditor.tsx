import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EquipmentReturnCard } from "@/components/order/EquipmentReturnCard";
import { ServiceSittingsOperations } from "@/components/order/ServiceSittingsOperations";
import { OrderReturnAssignmentForm } from "@/components/admin/dispatch/OrderReturnAssignmentForm";
import { emitOrderUpdated } from "@/lib/events/orderEvents";

/** Collection responsibility and schedules are edited only on this page. */
export function CollectionAssignmentEditor({ orderId, companyId }: { orderId: string; companyId: string }) {
  const [order, setOrder] = useState<any>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showSittings, setShowSittings] = useState(false);
  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const { data, error } = await (supabase as any).from("orders")
        .select("id,company_id,order_number,client_name,event_date,event_time,status,delivered_at,equipment_return_method,collection_next_day,requires_waiter,waiter_service_required,service_sittings(id)")
        .eq("id", orderId).eq("company_id", companyId).is("deleted_at", null).maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("This order is unavailable in this company.");
      setOrder(data);
    } catch (failure) { setOrder(null); setError(failure instanceof Error ? failure.message : "Could not load collection assignment."); }
    finally { if (!silent) setLoading(false); }
  }, [orderId, companyId]);
  useEffect(() => { void load(); }, [load]);
  const changed = () => { emitOrderUpdated(orderId, "collection-assignment", ["driver"]); void load(true); };
  const multipleSittings = (order?.service_sittings?.length || 0) > 1;
  const closed = ["cancelled", "canceled", "rejected", "refunded", "archived"].includes(order?.status);
  return <section id="collection-assignment" aria-label="Collection assignment for order" className="mb-6 scroll-mt-24 space-y-4">
    <div><h2 className="text-xl font-semibold tracking-tight">Collection assignment{order?.order_number ? ` · ${order.order_number}` : ""}</h2>
    <p className="mt-1 text-sm text-muted-foreground">Review the current return, then choose who handles it and when.</p></div>
    {loading ? <p role="status">Loading saved collection assignment...</p> : error ? <div role="alert"><p>{error}</p><Button variant="outline" onClick={() => void load()}>Retry collection assignment</Button></div> : order && <>
      {!multipleSittings && !showSittings && <EquipmentReturnCard order={order} canEdit={false} />}
      {!multipleSittings && !showSittings && !closed && <OrderReturnAssignmentForm orderId={orderId} onChanged={changed} />}
      {!multipleSittings && !closed && <Button variant="outline" onClick={() => setShowSittings(value => !value)}>{showSittings ? "Hide sitting return plan" : "Configure sitting collection plan"}</Button>}
      {(multipleSittings || showSittings) && <ServiceSittingsOperations orderId={orderId} companyId={companyId} canEdit={!closed} collectionMode="edit" onSaved={changed} />}
    </>}
  </section>;
}
