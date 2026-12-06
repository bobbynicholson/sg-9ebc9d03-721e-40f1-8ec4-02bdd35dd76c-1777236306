import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantHref } from "@/lib/tenantUrl";
import { staffOrderHref } from "@/lib/orderUrls";
import { Button } from "@/components/ui/button";
import { RequestCollectionMove } from "@/components/driver/RequestCollectionMove";
import { CalendarClock, MapPin, Navigation, Package, RefreshCw, Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buildCollectionSuggestions } from "@/lib/collectionSuggestions";
import { DEFAULT_TENANT_TIMEZONE, isValidTimezone } from "@/lib/localDate";
import { formatClock, getPortalTimeSettings } from "@/lib/portalTime";
import { allocateSittingQuantities, menuLineSittingSequence } from "@/lib/serviceSittings";

function tripVenue(trip: any) {
  const sitting = trip.sitting;
  if (sitting?.venue_address) return sitting;
  return {
    venue_address: trip.order?.venue_address,
    venue_lat: sitting?.venue_lat ?? trip.order?.venue_lat,
    venue_lng: sitting?.venue_lng ?? trip.order?.venue_lng,
  };
}

const nextStage = (trip: any): [string, string] | undefined => {
  const stages = trip.assignment_type === "collection"
    ? [["assigned", "Start collection trip"], ["accepted", "Start collection trip"], ["en_route", "Equipment collected"], ["picked_up", "Equipment back at base"]]
    : [["assigned", "Accept delivery"], ["accepted", "Depart kitchen"], ["en_route", "Arrived at venue"], ["at_venue", "Delivery complete"], ["delivered", "Finish delivery trip"]];
  const states = trip.assignment_type === "collection" ? ["en_route", "en_route", "picked_up", "completed"] : ["accepted", "en_route", "at_venue", "delivered", "completed"];
  const index = stages.findIndex(([status]) => status === trip.status);
  return index < 0 ? undefined : [states[index], stages[index][1]];
};

export function SittingTrips({ collectionsOnly = false }: { collectionsOnly?: boolean } = {}) {
  const { query } = useRouter();
  const focusId = typeof query.collectionTripId === "string" && !query.orderId ? query.collectionTripId : "";
  const openedTrip = useRef("");
  const { user, isStaffPreview } = useAuth();
  const { withSlug } = useTenantHref();
  const [trips, setTrips] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => {
    if (!user?.id || !user.company_id) return;
    setError("");
    try {
      const { data, error: loadError } = await (supabase as any).from("driver_assignments")
        .select("id,assignment_type,status,scheduled_for,en_route_at,picked_up_at,completed_at,notes,order_id,sitting:service_sittings(sequence_number,guest_count,service_time,packing_notes,venue_name,venue_address,venue_lat,venue_lng,delivery_fee,collection_fee),order:orders!driver_assignments_order_id_fkey(order_number,client_name,event_date,venue_name,venue_address,venue_lat,venue_lng,status,service_sittings(sequence_number,guest_count),order_items(item_name,quantity,description))")
        .eq("company_id", user.company_id).eq("driver_id", user.id).not("service_sitting_id", "is", null)
        .not("status", "in", "(cancelled,rejected,completed)").order("scheduled_for");
      if (loadError) throw loadError;
      const activeTrips = (data || [])
        .filter((t: any) => t.order && !["cancelled", "postponed", "completed"].includes(t.order.status))
        .sort((a: any, b: any) => new Date(a.scheduled_for || 0).getTime() - new Date(b.scheduled_for || 0).getTime()
          || String(a.sitting?.service_time || "").localeCompare(String(b.sitting?.service_time || ""))
          || Number(a.sitting?.sequence_number || 0) - Number(b.sitting?.sequence_number || 0)
          || String(a.order?.order_number || "").localeCompare(String(b.order?.order_number || "")));
      const orderIds = Array.from(new Set(activeTrips.map((trip: any) => trip.order_id)));
      const runCounts = new Map<string, number>();
      for (const trip of activeTrips) {
        const runKey = `${trip.assignment_type}:${trip.scheduled_for || "unscheduled"}`;
        runCounts.set(runKey, (runCounts.get(runKey) || 0) + 1);
      }
      const equipmentResult = orderIds.length
        ? await (supabase as any).from("equipment_bookings").select("id,order_id,quantity,service_sitting_sequence,status,equipment:equipment_id(name)").in("order_id", orderIds).neq("status", "cancelled")
        : { data: [], error: null };
      if (equipmentResult.error) throw equipmentResult.error;
      const equipmentRows = equipmentResult.data || [];
      setTrips(activeTrips.map((trip: any) => ({
        ...trip,
        sharedRunSize: runCounts.get(`${trip.assignment_type}:${trip.scheduled_for || "unscheduled"}`) || 1,
        equipmentItems: equipmentRows.filter((item: any) => Number(item.service_sitting_sequence) === Number(trip.sitting?.sequence_number) && item.equipment?.name),
        sharedEquipmentCount: equipmentRows.filter((item: any) => item.service_sitting_sequence == null && item.equipment?.name).length,
        foodItems: (trip.order?.order_items || []).flatMap((line: any) => {
          const assignedSequence = menuLineSittingSequence(line);
          if (assignedSequence && assignedSequence !== Number(trip.sitting?.sequence_number)) return [];
          const sittingRows = [...(trip.order?.service_sittings || [])].sort((a: any, b: any) => a.sequence_number - b.sequence_number);
          const index = sittingRows.findIndex((sitting: any) => Number(sitting.sequence_number) === Number(trip.sitting?.sequence_number));
          const quantity = assignedSequence ? Number(line.quantity || 0) : allocateSittingQuantities(Number(line.quantity || 0), sittingRows.map((sitting: any) => Number(sitting.guest_count || 0)))[index] || 0;
          return quantity > 0 ? [{ name: line.item_name, quantity }] : [];
        }),
      })));
    } catch (e: any) { setError(e.message || "Your sitting trips could not be loaded."); }
    finally { setLoading(false); }
  }, [user?.id, user?.company_id]);
  useEffect(() => { void load(); const timer = setInterval(() => { void load(); }, 30000); return () => clearInterval(timer); }, [load]);
  useEffect(() => {
    if (!focusId) { openedTrip.current = ""; return; }
    if (openedTrip.current === focusId || !trips.some(t => t.id === focusId && t.assignment_type === "collection")) return;
    const target = document.getElementById("collection-trip-" + focusId);
    if (!target) return;
    openedTrip.current = focusId;
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: "start" });
  }, [focusId, trips]);
  async function advance(trip: any, status: string) {
    const isCollection = trip.assignment_type === "collection";
    if (busy || (isCollection && isStaffPreview)) return;
    setBusy(trip.id); setError("");
    async function saveStage(nextStatus: string) {
      const response = await fetch("/api/driver/sitting-trip", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assignmentId: trip.id, status: nextStatus }) });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "Trip progress could not be saved.");
    }
    try {
      // The existing sitting-trip API requires consecutive transitions. Keep that
      // internal checkpoint, but only perform it when the driver starts the pickup.
      if (isCollection && trip.status === "assigned" && status === "en_route") {
        await saveStage("accepted");
      }
      await saveStage(status);
      await load();
    } catch (e: any) { setError(e.message); }
    finally { setBusy(""); }
  }
  const shownTrips = collectionsOnly ? trips.filter(t => t.assignment_type === "collection") : trips;
  if (loading && !collectionsOnly) return null;
  if (!collectionsOnly && !trips.length && !error && !focusId) return null;
  const configuredZone = getPortalTimeSettings().timeZone;
  const timeZone = configuredZone && isValidTimezone(configuredZone) ? configuredZone : DEFAULT_TENANT_TIMEZONE;
  const tripClock = new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone });
  return <section className="mb-5 min-w-0 rounded-xl border border-border bg-card text-card-foreground" aria-label="Your sitting trips">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold text-foreground">{collectionsOnly ? "Sitting pickups" : "Your sitting deliveries & collections"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{collectionsOnly ? "Equipment pickups assigned to you for individual sittings." : "Each trip has its own pickup or delivery time and status."}</p>
      </div>
      <Button type="button" size="sm" variant="outline" className="min-h-11 gap-2" onClick={() => void load()}>
        <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />Refresh trips
      </Button>
    </header>
    {error && <p role="alert" className="px-4 py-3 text-sm font-medium text-destructive sm:px-5">{error}</p>}
    {loading && collectionsOnly && <p role="status" className="px-4 py-3 text-sm text-muted-foreground">Loading sitting pickups...</p>}
    {!loading && !error && collectionsOnly && !focusId && !shownTrips.length && <p role="status" className="px-4 py-3 text-sm text-muted-foreground">No open sitting pickups assigned to you.</p>}
    {!loading && !error && focusId && !trips.some(t => t.id === focusId && t.assignment_type === "collection") &&
      <p role="status" className="px-4 py-3 text-sm text-muted-foreground sm:px-5">This collection is no longer active or assigned to you.</p>}
    <ul className="divide-y divide-border">{shownTrips.map(t => {
      const next = nextStage(t);
      const canRequestMove = t.assignment_type === "collection"
        && ["assigned", "accepted"].includes(t.status)
        && !t.en_route_at && !t.picked_up_at && !t.completed_at;
      const venueName = t.sitting?.venue_name || t.order.venue_name;
      const venueAddress = t.sitting?.venue_address || t.order.venue_address;
      const mapDestination = t.sitting?.venue_lat != null && t.sitting?.venue_lng != null
        ? `${t.sitting.venue_lat},${t.sitting.venue_lng}`
        : venueAddress;
      const isCollection = t.assignment_type === "collection";
      const TripIcon = isCollection ? Package : Truck;
      const tripLabel = isCollection ? "Equipment collection" : "Delivery";
      const fee = Number(isCollection ? t.sitting?.collection_fee : t.sitting?.delivery_fee) || 0;
      const validSchedule = t.scheduled_for && Number.isFinite(Date.parse(t.scheduled_for));
      const suggestions = canRequestMove ? buildCollectionSuggestions(tripVenue(t), trips
        .filter(other => other.id !== t.id && ["assigned", "accepted"].includes(other.status)
          && !other.en_route_at && !other.picked_up_at && !other.completed_at && other.scheduled_for)
        .map(other => ({
          key: other.id, at: other.scheduled_for, venue: tripVenue(other), driverId: user?.id,
          text: (other.assignment_type === "collection" ? "Pickup" : "Delivery") + " · " + (other.order.order_number || "Trip")
            + (other.sitting?.sequence_number ? " · Sitting " + other.sitting.sequence_number : ""),
        })), timeZone) : [];
      const groupCount = Number(t.sitting?.guest_count);
      const eventTime = formatClock(String(t.sitting?.service_time || "").slice(0, 5));
      return <li key={t.id} id={isCollection ? "collection-trip-" + t.id : undefined}
        tabIndex={focusId === t.id ? -1 : undefined} className="min-w-0 scroll-mt-24 space-y-4 px-4 py-5 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border text-brand-primary">
              <TripIcon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="break-words text-base font-semibold text-foreground">{tripLabel} <span className="font-medium text-muted-foreground">&middot; Sitting {t.sitting?.sequence_number}</span></h3>
              <p className="mt-0.5 break-words text-sm text-muted-foreground">{t.order.order_number}{t.order.client_name && <> &middot; {t.order.client_name}</>}</p>
            </div>
          </div>
          <Badge variant="secondary" className="shrink-0 capitalize">{(isCollection && t.status === "accepted" ? "assigned" : t.status).replaceAll("_", " ")}</Badge>
        </div>
        <dl className="grid min-w-0 gap-4 border-y border-border py-3 sm:grid-cols-2">
          <div className="flex min-w-0 gap-2.5">
            <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-muted-foreground">{isCollection ? "Scheduled pickup" : "Scheduled delivery"}</dt>
              <dd className="mt-0.5 break-words text-sm font-semibold tabular-nums text-foreground">{validSchedule ? tripClock.format(new Date(t.scheduled_for)) : "Awaiting dispatch time"}</dd>
              {(groupCount > 0 || eventTime) && <dd className="mt-0.5 text-xs text-muted-foreground">{groupCount > 0 && <>{groupCount} guests</>}{groupCount > 0 && eventTime && " · "}{eventTime && <>Event at {eventTime}</>}</dd>}
            </div>
          </div>
          <div className="flex min-w-0 gap-2.5">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-muted-foreground">Venue</dt>
              <dd className="mt-0.5 break-words text-sm text-foreground">{venueName && <span className="block font-semibold">{venueName}</span>}{(venueName !== venueAddress && venueAddress) || (!venueName && !venueAddress && "Venue not recorded")}</dd>
            </div>
          </div>
        </dl>
        {t.sharedRunSize > 1 && <p className="text-sm text-muted-foreground"><strong className="text-foreground">Shared run:</strong> {t.sharedRunSize} stops share this departure time. Follow the listed service-time order.</p>}
        {fee > 0 && <p className="text-xs text-muted-foreground">{tripLabel} fee on the booking invoice: R {fee.toFixed(2)}</p>}
        {t.assignment_type === "delivery" && !!t.foodItems?.length && <div className="mt-2 rounded-md border border-slate-200 bg-white p-3 text-sm"><p className="font-semibold text-slate-800">Planned food for this sitting</p><p className="mt-1 text-xs text-slate-600">Confirm the actual ready load with the kitchen before leaving.</p><ul className="mt-2 space-y-0.5 text-slate-700">{t.foodItems.map((item: any, index: number) => <li key={`${item.name}-${index}`}>{item.quantity} × {item.name}</li>)}</ul></div>}
        {!!t.equipmentItems?.length && <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm"><p className="font-semibold text-slate-800">{t.assignment_type === "collection" ? "Equipment to collect from this sitting" : "Equipment to deliver to this sitting"}</p><ul className="mt-1 space-y-0.5 text-slate-700">{t.equipmentItems.map((item: any) => <li key={item.id}>{item.quantity} × {item.equipment.name}</li>)}</ul></div>}
        {t.sharedEquipmentCount > 0 && <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">There {t.sharedEquipmentCount === 1 ? "is 1 unassigned equipment line" : `are ${t.sharedEquipmentCount} unassigned equipment lines`} for the primary venue. Confirm whether it belongs on this {t.assignment_type === "collection" ? "collection" : "delivery"} with dispatch.</p>}
        {t.sitting?.packing_notes && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{t.sitting.packing_notes}</p>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {next && <Button type="button" className="min-h-11" disabled={!!busy || (isCollection && isStaffPreview)} onClick={() => void advance(t, next[0])}>{busy === t.id ? "Saving…" : next[1]}</Button>}
          {mapDestination && <a className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-brand-primary underline-offset-4 hover:underline" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(mapDestination)}`} target="_blank" rel="noreferrer"><Navigation className="h-4 w-4 shrink-0" aria-hidden="true" />Navigate</a>}
          <Link className="inline-flex min-h-11 items-center rounded-md px-2 text-sm font-semibold text-brand-primary underline-offset-4 hover:underline" href={withSlug(staffOrderHref(t.order_id, "driver"))}>Open booking</Link>
        </div>
        {canRequestMove && <div className="border-t border-border pt-3">
          <RequestCollectionMove assignmentId={t.id} previewOnly={isStaffPreview}
            openFromNotification={focusId === t.id && query.collectionAction === "request"} scheduledFor={t.scheduled_for} suggestions={suggestions} />
        </div>}
      </li>;
    })}</ul>
  </section>;
}
