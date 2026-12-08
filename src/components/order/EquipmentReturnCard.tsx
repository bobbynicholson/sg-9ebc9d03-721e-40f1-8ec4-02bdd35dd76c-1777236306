/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * "Equipment return" on the order page.
 *
 * Everyone who can open the order sees who is responsible for bringing the
 * equipment back, the live return status (collection booked / on the way /
 * back at base / overdue) and, once back, who returned it and the count.
 * Admins can:
 *   - change who returns it (equipmentReturnOps.changeEquipmentReturn:
 *     cancels / books / re-times the collection trip and tells the
 *     driver(s) and waiter(s) affected)
 *   - book the driver collection, or hand it to another driver
 *     (equipmentReturnOps.bookOrReassignCollection: new driver told, the
 *     previous one told it moved)
 */
import { getPortalTimeSettings, tenantDateTime } from "@/lib/portalTime";
import { useCallback, useEffect, useState } from "react";
import { PackageCheck, Loader2, AlertTriangle, CheckCircle2, Clock, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { dbErrorMessage } from "@/lib/errors/dbErrorMessage";
import operationStyles from "./OrderOperations.module.css";
import {
  EQUIPMENT_RETURN_METHODS, EQUIPMENT_RETURN_OPTIONS, computeReturnStatus, isDriverCollection,
  resolveEquipmentReturn, type EquipmentReturnMethod, type ReturnStatus,
} from "@/lib/equipmentReturn";
import { useTenantHref } from "@/lib/tenantUrl";
import Link from "next/link";
import { adminCollectionHref, adminOrderCollectionsHref } from "@/lib/collectionLinks";
import { DEFAULT_TENANT_TIMEZONE, isValidTimezone } from "@/lib/localDate";
import { pickupDateForSuggestion } from "@/lib/collectionSuggestions";

interface Trip { id: string; driver_id: string | null; status: string | null; scheduled_for: string | null; picked_up_at: string | null; completed_at: string | null }

export function EquipmentReturnCard({
  order, canEdit, onChanged, collectionEditor = false,
}: {
  order: {
    id: string;
    company_id?: string;
    event_date?: string | null;
    event_time?: string | null;
    status?: string | null;
    client_name?: string | null;
    delivered_at?: string | null;
    equipment_return_method?: string | null;
    collection_next_day?: boolean | null;
    requires_waiter?: boolean | null;
    waiter_service_required?: boolean | null;
  };
  canEdit: boolean;
  /** Only the Collection Assignment page enables mutation controls. */
  collectionEditor?: boolean;
  onChanged?: () => void;
}) {
  const canManage = canEdit && collectionEditor;
  const { toast } = useToast();
  const { withSlug } = useTenantHref();
  const [saving, setSaving] = useState(false);
  const method = resolveEquipmentReturn(order);
  const chosen = !!order.equipment_return_method;
  const opt = EQUIPMENT_RETURN_OPTIONS[method];
  const delivered = !!order.delivered_at || ["delivered", "completed"].includes(String(order.status || ""));
  const hasWaiter = !!(order.requires_waiter || order.waiter_service_required);

  const [status, setStatus] = useState<ReturnStatus | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const trip = trips[0] ?? null;
  const zone = getPortalTimeSettings().timeZone;
  const timeZone = zone && isValidTimezone(zone) ? zone : DEFAULT_TENANT_TIMEZONE;
  const pickupClock = new Intl.DateTimeFormat("en-ZA", { timeZone, dateStyle: "medium", timeStyle: "short" });
  const singlePickup = isDriverCollection(method) && trips.length === 1 && trip?.scheduled_for && Number.isFinite(Date.parse(trip.scheduled_for));
  const afterEvent = singlePickup && !!order.event_date && pickupDateForSuggestion(trip!.scheduled_for!, timeZone) > order.event_date;
  const savedMethod = singlePickup && order.event_date ? afterEvent ? "driver_next_day" : "driver_same_day" : method;
  const [names, setNames] = useState<Record<string, string>>({});
  const [waiterIds, setWaiterIds] = useState<string[]>([]);
  const [returnSchedule, setReturnSchedule] = useState<{ at: string; waiterId?: string | null } | null>(null);
  const [returnedBy, setReturnedBy] = useState<string | null>(null);
  const [drivers, setDrivers] = useState<Array<{ id: string; full_name: string | null }>>([]);
  const [pickDriver, setPickDriver] = useState("");

  const load = useCallback(async () => {
    try {
      const [col, att, ord, schedule] = await Promise.all([
        (supabase as any).from("driver_assignments")
          .select("id, driver_id, status, scheduled_for, picked_up_at, completed_at")
          .eq("order_id", order.id).eq("assignment_type", "collection").not("status", "in", "(cancelled,rejected)").order("scheduled_for"),
        (supabase as any).from("event_attendance")
          .select("waiter_id, event_complete_at, equipment_returned_at").eq("order_id", order.id),
        (supabase as any).from("orders").select("waiter_duration_hours").eq("id", order.id).maybeSingle(),
        !isDriverCollection(method) ? (supabase as any).from("orders").select("equipment_return_scheduled_for,equipment_return_waiter_id")
          .eq("id", order.id).maybeSingle() : null,
      ]);
      // returned_by_user_id needs migration 20261007170000; fall back without it.
      let bk = await (supabase as any).from("equipment_bookings")
        .select("quantity, returned_quantity, status, returned_by_user_id").eq("order_id", order.id);
      if (bk.error) {
        bk = await (supabase as any).from("equipment_bookings")
          .select("quantity, returned_quantity, status").eq("order_id", order.id);
      }
      const tripRows = ((col?.data || []) as Trip[]).sort((a, b) => Number(a.status === "completed") - Number(b.status === "completed"));
      const tripRow = tripRows[0] ?? null;
      const attRows = (att?.data as any[]) || [];
      const bookings = (bk?.data as any[]) || [];
      const returnAt = schedule?.data?.equipment_return_scheduled_for;
      setReturnSchedule(returnAt && Number.isFinite(Date.parse(returnAt))
        ? { at: returnAt, waiterId: schedule?.data?.equipment_return_waiter_id } : null);
      setTrips(tripRows);
      setWaiterIds([...new Set<string>(attRows.flatMap(a => a.waiter_id ? [String(a.waiter_id)] : []))]);

      const ids = new Set<string>();
      for (const row of tripRows) if (row.driver_id) ids.add(row.driver_id);
      if (method === "waiter") for (const row of attRows) if (row.waiter_id) ids.add(row.waiter_id);
      if (schedule?.data?.equipment_return_waiter_id) ids.add(schedule.data.equipment_return_waiter_id);
      const returnerId = bookings.map((b) => b.returned_by_user_id).find(Boolean)
        || attRows.find((a) => a.equipment_returned_at)?.waiter_id
        || null;
      if (returnerId) ids.add(returnerId);
      if (ids.size) {
        const { data: profs } = await (supabase as any).from("profiles").select("id, full_name").in("id", Array.from(ids));
        const m: Record<string, string> = {};
        for (const p of (profs || []) as any[]) if (p.full_name) m[p.id] = p.full_name;
        setNames(m);
        setReturnedBy(returnerId ? m[returnerId] || null : null);
      } else {
        setReturnedBy(null);
      }

      const start = order.event_date
        ? (tenantDateTime(order.event_date, String(order.event_time || "12:00").slice(0, 5)) ?? new Date(NaN))
        : null;
      const returnStatus = computeReturnStatus({
        method,
        now: new Date(),
        eventStart: start && !Number.isNaN(start.getTime()) ? start : null,
        waiterHours: (ord?.data as any)?.waiter_duration_hours ?? null,
        collection: tripRow,
        attendance: attRows,
        bookings,
      });
      setStatus(order.status === "completed" && returnStatus.state === "overdue"
        ? { ...returnStatus, state: "waiting", text: "Order closed. The equipment return was not recorded as complete." }
        : returnStatus);
    } catch {
      setStatus(null);
    }
  }, [order.id, order.event_date, order.event_time, order.status, method]);
  useEffect(() => { void load(); }, [load]);

  // Drivers for the collection picker (admins, driver collections only).
  useEffect(() => {
    if (!canManage || !isDriverCollection(method) || !order.company_id) return;
    let cancelled = false;
    (async () => {
      const { data } = await (supabase as any)
        .from("profiles").select("id, full_name")
        .eq("company_id", order.company_id).eq("role", "driver")
        .order("full_name", { ascending: true });
      if (!cancelled) setDrivers((data as any[]) || []);
    })();
    return () => { cancelled = true; };
  }, [canManage, method, order.company_id]);

  const change = async (next: EquipmentReturnMethod) => {
    if (!canManage) return;
    if (next === savedMethod && chosen) return;
    setSaving(true);
    try {
      const { changeEquipmentReturn } = await import("@/services/equipmentReturnOps");
      const r = await changeEquipmentReturn({ orderId: order.id, next });
      if (!r.ok) throw new Error(r.error || "Could not update");
      toast({ title: "Equipment return updated", description: r.notes.join(" ") || EQUIPMENT_RETURN_OPTIONS[next].detail });
      onChanged?.();
      await load();
    } catch (e) {
      toast({ title: "Could not update", description: dbErrorMessage(e, { entity: "order", fallback: "Try again" }), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const bookCollection = async () => {
    if (!canManage || !pickDriver) return;
    setSaving(true);
    try {
      const { bookOrReassignCollection } = await import("@/services/equipmentReturnOps");
      const r = await bookOrReassignCollection({ orderId: order.id, driverId: pickDriver });
      if (!r.ok) throw new Error(r.error || "Could not book the collection");
      toast({
        title: r.mode === "reassigned" ? "Collection handed to another driver" : r.mode === "booked" ? "Collection booked" : "No change",
        description: r.mode === "unchanged" ? "That driver already has this collection."
          : r.notificationWarning ? "The change was saved, but some notifications could not be confirmed." : "The driver assignment is saved.",
      });
      setPickDriver("");
      await load();
    } catch (e) {
      toast({ title: "Could not book the collection", description: dbErrorMessage(e, { entity: "collection", fallback: "Try again" }), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const tripOpen = !trip || ["assigned", "accepted"].includes(String(trip.status));
  const showDriverPicker = canManage && trips.length === 0 && isDriverCollection(method) && status?.state !== "returned" && tripOpen && (!!trip || delivered);

  return (
    <section id="order-equipment-return" className={`${operationStyles.panel} scroll-mt-36 lg:scroll-mt-20 min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4`}>
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 grow items-start gap-3">
          <PackageCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-slate-600" />
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-950">Equipment return</h2>
            <p className="mt-0.5 text-sm font-medium text-slate-800">{returnSchedule && method === "none" ? "Client returns the equipment" : isDriverCollection(method) && trip?.scheduled_for ? "Driver collection" : opt.responsible}</p>
            <p className="mt-1 break-words text-sm leading-relaxed text-slate-600">
              {returnSchedule ? "Use the scheduled return shown below." : isDriverCollection(method) && trip?.scheduled_for ? "Use the scheduled time shown below." : opt.detail}
              {!chosen && " (Not chosen on the quote, so this follows the default rule.)"}
            </p>
            {method === "waiter" && !hasWaiter && (
              <p className="mt-1 text-sm font-medium leading-relaxed text-amber-800">No waiter is booked on this order. Choose who brings the equipment back.</p>
            )}
          </div>
        </div>
        {canManage && (
          <div className={`${operationStyles.rowActions} min-w-0 max-w-full items-center`}>
            {saving && <Loader2 aria-hidden="true" className="size-4 shrink-0 animate-spin text-slate-600" />}
            <Select
              value={singlePickup ? savedMethod : chosen ? method : ""}
              onValueChange={(value) => { if (value) change(value as EquipmentReturnMethod); }}
              disabled={saving}
            >
              <SelectTrigger aria-label="Who brings the equipment back" className="h-auto min-h-11 min-w-0 max-w-full flex-1 whitespace-normal rounded-md border-slate-300 bg-white px-3 text-left text-base text-slate-800 focus-visible:ring-2 focus-visible:ring-brand-primary">
                <SelectValue placeholder="Choose who returns it...">{singlePickup ? afterEvent ? "Our driver collects after the event day" : "Our driver collects on the event day" : undefined}</SelectValue>
              </SelectTrigger>
              <SelectContent align="start" className="w-[var(--radix-select-trigger-width)]">
                {EQUIPMENT_RETURN_METHODS.map((m) => (
                  <SelectItem key={m} value={m}>{EQUIPMENT_RETURN_OPTIONS[m].label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {canEdit && !collectionEditor && <Link className="inline-flex min-h-11 items-center py-2 text-sm font-medium text-brand-primary underline" href={withSlug(adminOrderCollectionsHref(order.id))}>Manage collection assignment</Link>}
      </div>

      {isDriverCollection(method) && trips.length > 0 && (
        <ul className="space-y-2">{trips.map(pickup => (
          <li key={pickup.id} className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-sm leading-relaxed text-slate-700">
            <Truck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0 break-words">
              <p>Collection driver: <strong>{pickup.driver_id ? names[pickup.driver_id] || "Assigned driver" : "Unassigned"}</strong></p>
              {order.event_date && pickup.scheduled_for && Number.isFinite(Date.parse(pickup.scheduled_for)) && <p>{pickupDateForSuggestion(pickup.scheduled_for, timeZone) === order.event_date ? "Same day as event" : pickupDateForSuggestion(pickup.scheduled_for, timeZone) > order.event_date ? "After the event day" : "Before the event day"}</p>}
              <p>Scheduled pickup: {pickup.scheduled_for && Number.isFinite(Date.parse(pickup.scheduled_for)) ? pickupClock.format(new Date(pickup.scheduled_for)) : "Not scheduled"}</p>
              {canEdit && ["assigned", "accepted"].includes(String(pickup.status)) && <Link className="inline-block py-2 font-medium underline" href={withSlug(adminCollectionHref(pickup.id))}>Reschedule in Collections</Link>}
            </div>
          </li>
        ))}</ul>
      )}
      {isDriverCollection(method) && !trip && delivered && <p className="text-sm font-medium text-amber-800">No collection trip booked yet.</p>}
      {!isDriverCollection(method) && returnSchedule && <div className="rounded-lg bg-slate-50 p-3 text-sm">
        <p>Scheduled return: <strong>{pickupClock.format(new Date(returnSchedule.at))}</strong></p>
        {returnSchedule.waiterId && <p>Returning waiter: <strong>{names[returnSchedule.waiterId] || "Assigned waiter"}</strong></p>}
      </div>}
      {method === "none" && order.client_name && <p className="text-sm">Client: {order.client_name}</p>}
      {method === "waiter" && waiterIds.length > 0 && <p className="text-sm">Assigned service staff: {waiterIds.map(id => names[id]).filter(Boolean).join(", ") || "Waiter assigned"}</p>}

      {/* Live status + who returned it. */}
      {status && status.state !== "not_applicable" && (
        <p className={`flex items-start gap-2 rounded-lg p-3 text-sm leading-relaxed ${
          status.state === "overdue" ? "bg-rose-50 text-rose-900"
            : status.state === "returned" ? (status.missing ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-900")
            : "bg-slate-50 text-slate-700"}`}>
          {status.state === "overdue" ? <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            : status.state === "returned" ? <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            : <Clock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
          <span className="min-w-0 break-words">
          {status.text}
          {status.state === "returned" && returnedBy ? ` Returned by ${returnedBy}.` : ""}
          {status.state !== "returned" && status.booked > 0 ? ` ${status.booked} item${status.booked === 1 ? "" : "s"} out.` : ""}
          </span>
        </p>
      )}

      {showDriverPicker && (
        <div className={`${operationStyles.fields} min-w-0 items-center`}>
          <Select value={pickDriver} onValueChange={setPickDriver} disabled={saving}>
            <SelectTrigger aria-label="Collection driver" className="h-auto min-h-11 w-full min-w-0 whitespace-normal rounded-md border-slate-300 bg-white px-3 text-left text-base text-slate-800 focus-visible:ring-2 focus-visible:ring-brand-primary">
              <SelectValue placeholder={trip ? "Give the collection to..." : "Choose the collection driver..."} />
            </SelectTrigger>
            <SelectContent align="start" className="w-[var(--radix-select-trigger-width)]">
              {drivers.filter((d) => d.id !== trip?.driver_id).map((d) => (
                <SelectItem key={d.id} value={d.id}>{d.full_name || "Driver"}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="button" variant="outline" className="h-auto min-h-11 whitespace-normal" disabled={!pickDriver || saving} onClick={bookCollection}>
            {trip ? "Reassign collection" : "Book collection"}
          </Button>
        </div>
      )}
    </section>
  );
}
