import { useEffect, useState } from "react";
import Link from "next/link";
import { Package } from "lucide-react";
import { PortalCard, PortalCardHeader } from "@/components/portal/ui";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { getTrackingFieldStaff } from "@/services/trackingFieldStaff";
import { useTenantHref } from "@/lib/tenantUrl";
import { staffOrderHref } from "@/lib/orderUrls";
import { isValidTimezone } from "@/lib/localDate";
import { TRACKING_REFRESH_INTERVAL_MS } from "@/lib/trackingSync";
import { isAutomatedTestOrder } from "@/lib/testDataDetection";

type Return = {
  id: string; order_number: string | null; event_name: string | null;
  venue_address: string | null; venue_name: string | null;
  equipment_return_scheduled_for: string; equipment_return_waiter_id: string;
};
type DisplayReturn = Return & { assignee: string };

export function OperationsEquipmentReturns({ companyId, timezone, search }: {
  companyId?: string; timezone?: string | null; search: string;
}) {
  const { withSlug } = useTenantHref();
  const [result, setResult] = useState<{ companyId: string; rows: DisplayReturn[]; error: boolean } | null>(null);
  useEffect(() => {
    if (!companyId) return;
    let active = true;
    let pending = false;
    const load = async () => {
      if (pending) return;
      pending = true;
      try {
        const now = Date.now();
        const [assigned, staff] = await Promise.all([
          (supabase as any).from("orders")
            .select("id,order_number,event_name,venue_name,venue_address,equipment_return_waiter_id,equipment_return_scheduled_for")
            .eq("company_id", companyId).eq("equipment_return_method", "waiter").is("deleted_at", null)
            .not("equipment_return_waiter_id", "is", null)
            .in("status", ["confirmed", "preparing", "ready", "in_transit", "delivered", "completed"])
            .gte("equipment_return_scheduled_for", new Date(now - 2 * 86400000).toISOString())
            .lt("equipment_return_scheduled_for", new Date(now + 15 * 86400000).toISOString())
            .order("equipment_return_scheduled_for").limit(100),
          getTrackingFieldStaff(companyId),
        ]);
        if (assigned.error) throw assigned.error;
        const rows = ((assigned.data || []) as Return[]).filter(row => !isAutomatedTestOrder(row));
        const bookings = rows.length > 0 ? await (supabase as any).from("equipment_bookings")
          .select("order_id,status,quantity,returned_quantity").eq("company_id", companyId)
          .in("order_id", rows.map(row => row.id)) : { data: [], error: null };
        if (bookings.error) throw bookings.error;
        const known = new Set<string>();
        const outstanding = new Set<string>();
        for (const item of bookings.data || []) {
          known.add(item.order_id);
          if (!["returned", "cancelled", "canceled"].includes(String(item.status)) &&
            Number(item.quantity || 0) > Number(item.returned_quantity || 0)) outstanding.add(item.order_id);
        }
        if (active) setResult({ companyId, error: false, rows: rows.filter(row =>
          !known.has(row.id) || outstanding.has(row.id)
        ).map(row => ({ ...row, assignee: staff.find(person => person.id === row.equipment_return_waiter_id)?.full_name || "Assigned staff" })) });
      } catch {
        if (active) setResult({ companyId, error: true, rows: [] });
      } finally {
        pending = false;
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), TRACKING_REFRESH_INTERVAL_MS);
    return () => { active = false; window.clearInterval(timer); };
  }, [companyId]);

  const current = result?.companyId === companyId ? result : null;
  const query = search.trim().toLowerCase();
  const visible = (current?.rows || []).filter(row => !query ||
    [row.order_number, row.event_name, row.venue_address, row.venue_name, row.assignee]
      .some(value => value?.toLowerCase().includes(query)));
  const clock = new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short",
    timeZone: isValidTimezone(timezone) ? timezone! : "Africa/Johannesburg" });
  return <PortalCard className="mb-5" id="scheduled-equipment-returns">
    <PortalCardHeader title={<><Package className="h-4 w-4" /> Assigned equipment returns</>} />
    <p className="mb-3 text-xs text-muted-foreground">Pickups appear by return date, even after the event. This schedule does not show live GPS.</p>
    {!current ? <p role="status" className="text-sm text-muted-foreground">Loading assigned equipment returns...</p>
      : current.error ? <p role="status" className="text-sm text-muted-foreground">Could not load assigned equipment returns.</p>
      : !visible.length ? <p className="text-sm text-muted-foreground">No assigned returns match this view.</p>
      : <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {visible.map(row => <li key={row.id} className="min-w-0 rounded-lg border border-border bg-muted/25 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href={withSlug(staffOrderHref(row.id, "admin"))} className="text-sm font-semibold underline-offset-4 hover:underline">
              {row.order_number || "Open order"}
            </Link>
            {/\btest only\b/i.test(row.event_name || "") && <Badge variant="secondary">Test order</Badge>}
          </div>
          <p className="mt-1 text-sm font-medium">{row.assignee} · <time dateTime={row.equipment_return_scheduled_for}>
            {clock.format(new Date(row.equipment_return_scheduled_for))}
          </time></p>
          <p className="mt-1 break-words text-xs text-muted-foreground">{row.venue_address || row.venue_name || "No pickup venue saved"}</p>
        </li>)}
      </ul>}
  </PortalCard>;
}
