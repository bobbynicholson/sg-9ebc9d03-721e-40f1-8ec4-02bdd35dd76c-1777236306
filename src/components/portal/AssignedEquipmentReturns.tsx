import { useEffect, useId, useState } from "react";
import { ArrowUpRight, CalendarClock, CheckCircle, FileText, MapPin, Navigation, PackageCheck, RefreshCw, Route } from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantHref } from "@/lib/tenantUrl";
import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_TENANT_TIMEZONE, isValidTimezone } from "@/lib/localDate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatMapCoordinates } from "@/lib/mapCoordinates";
import { pickupDateForSuggestion } from "@/lib/collectionSuggestions";
import { driverEquipmentReturnHref } from "@/lib/collectionLinks";
import { isValidGeoPoint } from "@/lib/liveDriverLocation";

const PickupRouteMap = dynamic(() => import("@/components/tracking/RouteOptimizationMap"), {
  ssr: false,
  loading: () => <p className="p-4 text-sm text-muted-foreground" role="status">Loading pickup map...</p>,
});

type Return = { id: string; order_number: string | null; event_name: string | null;
  venue_name: string | null; venue_address: string | null; equipment_return_scheduled_for: string;
  venue_lat?: number | null; venue_lng?: number | null; equipment_return_started_at?: string | null;
  equipment_return_arrived_at?: string | null; equipment_return_collected_at?: string | null; equipment_return_back_at?: string | null };
type ReturnStep = "start" | "arrive" | "collect" | "back_at_base";

type Props = { driverRouteLink?: boolean; collectionList?: boolean; focusedReturnId?: string; upcoming?: boolean; search?: string };

export function AssignedEquipmentReturns({ driverRouteLink = false, collectionList = false, focusedReturnId, upcoming = false, search = "" }: Props) {
  const portal = driverRouteLink ? "driver" : "waiter";
  const showStartAction = collectionList || !driverRouteLink;
  const { user, isStaffPreview, staffPreview } = useAuth();
  const { slug, withSlug } = useTenantHref();
  const heading = useId();
  const previewId = isStaffPreview ? staffPreview?.userId : undefined;
  const identity = user?.id && (!isStaffPreview || previewId) ? JSON.stringify([user.id, user.company_id, slug, previewId, portal]) : null;
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<{ identity: string; rows: Return[]; timezone: string; error?: string; unavailable?: boolean; canStart?: boolean; canStartAsAdmin?: boolean; journeyAvailable?: boolean; portal?: "driver" | "waiter" } | null>(null);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [counting, setCounting] = useState<{ identity: string; order: string } | null>(null);
  const [actionMessage, setActionMessage] = useState<{ identity: string; order: string; text: string } | null>(null);
  const current = identity && result?.identity === identity ? result : null;

  useEffect(() => {
    if (!identity) return;
    const controller = new AbortController();
    const params = new URLSearchParams(slug ? { tenant: slug } : {});
    params.set("portal", portal);
    setLoading(true);
    if (previewId) params.set("preview_staff_id", previewId);
    void (async () => {
      const headers: Record<string, string> = {};
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session?.access_token) headers.Authorization = "Bearer " + sessionData.session.access_token;
      if (controller.signal.aborted) return;
      const response = await fetch("/api/staff/equipment-returns?" + params, { signal: controller.signal, cache: "no-store", headers });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        setResult({ identity, rows: data.returns || [], timezone: isValidTimezone(data.timezone) ? data.timezone : DEFAULT_TENANT_TIMEZONE,
          unavailable: data.available === false, canStart: data.canStart === true, canStartAsAdmin: data.canStartAsAdmin === true, journeyAvailable: data.journeyAvailable === true, portal: data.portal });
      })().catch(() => {
        if (!controller.signal.aborted) setResult({ identity, rows: [], timezone: DEFAULT_TENANT_TIMEZONE, error: "Could not load your equipment returns." });
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [identity, slug, refresh, previewId, portal]);

  useEffect(() => {
    if (!identity) return;
    const onFocus = () => setRefresh(n => n + 1);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [identity]);

  const advance = async (row: Return, step: ReturnStep, allAccountedFor = false) => {
    const adminStart = !!previewId && current?.canStartAsAdmin === true;
    if (!identity || (isStaffPreview ? !adminStart : !current?.canStart) || starting || row.equipment_return_back_at ||
      (step === "start" ? !!row.equipment_return_started_at : !current?.journeyAvailable)) return;
    setStarting(row.id);
    setActionMessage(null);
    try {
      const { data } = await supabase.auth.getSession();
      const params = new URLSearchParams(slug ? { tenant: slug } : {});
      params.set("portal", portal);
      if (adminStart && previewId) params.set("preview_staff_id", previewId);
      const token = data.session?.access_token;
      const response = await fetch("/api/staff/equipment-returns?" + params, {
        method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
        body: JSON.stringify({ orderId: row.id, ...(adminStart ? { action: "start_as_admin" } : {}),
          ...(step === "start" ? {} : { step, allAccountedFor }) }),
      });
      const out = await response.json();
      if (!response.ok || !out.startedAt) throw new Error(out.error || "Could not save this return step.");
      setResult(old => old?.identity === identity ? { ...old, rows: old.rows.map(item =>
        item.id === row.id ? { ...item, equipment_return_started_at: out.startedAt,
          equipment_return_arrived_at: out.arrivedAt ?? item.equipment_return_arrived_at,
          equipment_return_collected_at: out.collectedAt ?? item.equipment_return_collected_at,
          equipment_return_back_at: out.backAt ?? item.equipment_return_back_at } : item) } : old);
      if (typeof out.warning === "string") setActionMessage({ identity, order: row.id, text: out.warning });
      setRefresh(n => n + 1);
    } catch (error) {
      setActionMessage({ identity, order: row.id, text: error instanceof Error ? error.message : "Could not save this return step." });
    } finally { setStarting(null); }
  };

  const clock = new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone: current?.timezone || DEFAULT_TENANT_TIMEZONE });
  const rows = current?.rows || [];
  const dateFor = (row: Return) => pickupDateForSuggestion(row.equipment_return_scheduled_for, current?.timezone || DEFAULT_TENANT_TIMEZONE);
  const term = search.trim().toLocaleLowerCase();
  const matchingRows = rows.filter(row => !term || [row.order_number, row.event_name, row.venue_name, row.venue_address]
    .some(value => value?.toLocaleLowerCase().includes(term)));
  const focus = collectionList && focusedReturnId ? matchingRows.find(row => row.id === focusedReturnId) : undefined;
  const visibleRows = focus ? [focus] : matchingRows;
  const collectionHref = (orderId?: string) => withSlug(driverEquipmentReturnHref(orderId));

  return <section id="assigned-equipment-returns" aria-labelledby={heading}
    className="mb-4 min-w-0 scroll-mt-24 rounded-xl border border-border bg-card p-4 text-card-foreground sm:mb-6 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id={heading} className="flex items-center gap-2 text-base font-semibold"><PackageCheck aria-hidden="true" className="size-5 shrink-0" />{focus ? "Equipment return order" : collectionList ? "Assigned collections" : upcoming ? "Upcoming equipment returns" : "Equipment returns"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{focus ? "Review the pickup schedule, venue and return status." : collectionList ? "Start a return here or open the order to review its details." : "Your assigned pickups, separate from event service and deliveries."}</p>
      </div>
      {collectionList && focusedReturnId && <Button asChild size="sm" variant="outline"><Link href={collectionHref()}>All collections</Link></Button>}
      {identity && <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => setRefresh(n => n + 1)}>
        <RefreshCw aria-hidden="true" className="mr-2 size-4" />Refresh returns
      </Button>}
    </div>
    {previewId && <p className="mt-3 text-sm text-muted-foreground">Previewing returns assigned to {staffPreview?.fullName || "this staff member"}.</p>}
    {collectionList && focusedReturnId && current && !loading && !current.error && !current.unavailable && !focus && <p role="status" className="mt-3 text-sm text-muted-foreground">This return is no longer in your assigned collections.</p>}
    {isStaffPreview && !previewId ? <p className="mt-3 text-sm text-muted-foreground">Select a staff member to preview their equipment returns.</p>
      : !current || (loading && !current.rows.length) ? <p role="status" className="mt-3 text-sm text-muted-foreground">Loading equipment returns...</p>
      : current.error ? <p role="alert" className="mt-3 text-sm text-destructive">{current.error}</p>
      : current.unavailable ? <p className="mt-3 text-sm text-muted-foreground">Equipment returns are not enabled for this database yet.</p>
      : current.portal && current.portal !== portal ? <p className="mt-3 text-sm text-muted-foreground">
        Your equipment returns are in the {current.portal === "driver" ? "Driver" : "Waiter"} portal.
      </p>
      : !visibleRows.length ? <p className="mt-3 text-sm text-muted-foreground">{term ? "No equipment returns match your search." : "No equipment returns assigned to you."}</p>
      : <ul className="mt-4 grid gap-3">
        {visibleRows.map(row => {
          const coords = isValidGeoPoint(row.venue_lat, row.venue_lng) ? formatMapCoordinates(row.venue_lat, row.venue_lng) : null;
          const address = row.venue_address?.trim();
          const point = coords || address;
          const directionsUrl = point ? "https://www.google.com/maps/dir/?" + new URLSearchParams({ api: "1", destination: point, travelmode: "driving" }) : null;
          const notYet = dateFor(row) >
            pickupDateForSuggestion(new Date().toISOString(), current.timezone);
          const started = row.equipment_return_started_at;
          const canStartHere = isStaffPreview ? current.canStartAsAdmin : current.canStart;
          const blocked = !canStartHere || (!started && notYet);
          const step: ReturnStep = !started ? "start" : !row.equipment_return_arrived_at ? "arrive"
            : !row.equipment_return_collected_at ? "collect" : "back_at_base";
          const checkpoints = [
            { id: "start", title: "On my way to collect", action: "Start return", done: "Started", at: started },
            { id: "arrive", title: "Arrived to collect", action: "Arrived to collect", done: "Arrived", at: row.equipment_return_arrived_at },
            { id: "collect", title: "Equipment collected", action: "Mark collected", done: "Collected", at: row.equipment_return_collected_at },
            { id: "back_at_base", title: "Equipment back at base", action: "Mark back at base", done: "Done", at: row.equipment_return_back_at },
          ] as const;
          const completed = !!row.equipment_return_back_at;
          const confirming = counting?.identity === identity && counting?.order === row.id;
          const note = !current.canStart ? "Starting returns requires the database update."
            : isStaffPreview && !canStartHere ? "Staff Preview is read-only without administrator access to start this return."
            : notYet ? "You can start this return on its scheduled day." : "";
          const venueName = row.venue_name?.trim();
          return <li className={"min-w-0 rounded-xl border bg-background p-4 text-sm shadow-sm sm:p-5 " + (focusedReturnId === row.id ? "border-primary ring-1 ring-primary" : "border-border")} key={row.id}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                {row.event_name && row.order_number && <p className="break-words text-xs font-medium text-muted-foreground">{row.event_name}</p>}
                <h3 className="mt-0.5 break-words text-base font-semibold">{row.order_number || row.event_name || "Equipment return"}</h3>
              </div>
              <span className={"shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold " + (started ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-muted text-muted-foreground")}>{completed ? "Back at base" : row.equipment_return_collected_at ? "Collected" : row.equipment_return_arrived_at ? "At pickup" : started ? "In progress" : "Scheduled"}</span>
            </div>
            <div className="mt-4 grid min-w-0 gap-3 rounded-lg bg-muted/50 p-3 sm:grid-cols-2">
              <div className="flex min-w-0 items-start gap-2.5">
                <CalendarClock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-muted-foreground">Scheduled return</p>
                  <time className="block font-semibold" dateTime={row.equipment_return_scheduled_for}>{clock.format(new Date(row.equipment_return_scheduled_for))}</time>
                  <p className="text-xs text-muted-foreground">Company time ({current.timezone.replaceAll("_", " ")})</p>
                </div>
              </div>
              <div className="flex min-w-0 items-start gap-2.5">
                <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 break-words">
                  <p className="text-xs font-medium text-muted-foreground">Pickup venue</p>
                  <p className="font-semibold">{venueName || address || (directionsUrl ? "Saved pickup location" : "No venue set")}</p>
                  {venueName && address && address !== venueName && <p className="text-xs text-muted-foreground">{address}</p>}
                </div>
              </div>
            </div>
            {!driverRouteLink && <div className="mt-4 overflow-hidden rounded-xl border border-border bg-muted/25">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <p className="flex items-center gap-2 font-semibold"><Route aria-hidden="true" className="size-4" />Pickup route map</p>
                <span className="text-xs text-muted-foreground">Scheduled stop · not live GPS</span>
              </div>
              {coords ? <div className="relative isolate h-64 px-2 pb-2 sm:h-80">
                <PickupRouteMap equipmentPickup route={{
                  total_distance: 0, total_duration: 0,
                  stops: [{ id: row.id, order_id: row.id, client_name: venueName || "Pickup venue",
                    venue_address: address, venue_lat: row.venue_lat, venue_lng: row.venue_lng,
                    status: started ? "in progress" : "scheduled", priority: 2, delivery_time: row.equipment_return_scheduled_for }],
                }} />
              </div> : <p className="border-t border-border px-3 py-3 text-xs text-muted-foreground">
                No pickup pin is saved for this venue. Use Get directions if an address is saved, or ask dispatch to set a pickup pin on the order.
              </p>}
            </div>}
            <div className="mt-4 grid gap-2 sm:flex sm:flex-wrap">
              {driverRouteLink && !focus && <Button asChild variant={collectionList ? "outline" : "default"} className="min-h-11">
                <Link href={collectionHref(row.id)}><FileText aria-hidden="true" className="mr-1.5 size-4" />Open return order</Link>
              </Button>}
                {(!driverRouteLink || collectionList) && directionsUrl && <Button asChild variant="outline" className="min-h-11">
                  <a href={directionsUrl} target="_blank" rel="noopener noreferrer">
                    <Navigation aria-hidden="true" className="mr-1.5 size-4" />Get directions<ArrowUpRight aria-hidden="true" className="ml-1.5 size-3.5" />
                  </a>
                </Button>}

            </div>
            {(!driverRouteLink || !!focus) && !directionsUrl && <p className="mt-2 text-xs text-muted-foreground">Directions are unavailable until a pickup address or pin is saved.</p>}
            {showStartAction && <section aria-label="Collection trip" className="mt-4 space-y-3 rounded-lg border border-brand-primary/20 bg-brand-primary/5 p-4">
              <h4 className="flex items-center gap-2 font-semibold"><PackageCheck className="size-5 shrink-0 text-brand-primary" aria-hidden="true" />Collection trip</h4>
              <ol aria-label="Return journey" className="divide-y divide-border/70">
                {checkpoints.map(checkpoint => {
                  const active = !completed && checkpoint.id === step;
                  const showAction = active && !confirming && (!isStaffPreview || canStartHere) && (!started || current.journeyAvailable);
                  return <li key={checkpoint.id} aria-current={active ? "step" : undefined}
                    className="flex min-w-0 flex-col items-stretch gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium">{checkpoint.title}</p>
                      {checkpoint.at && <time dateTime={checkpoint.at} className="block text-xs text-muted-foreground">{clock.format(new Date(checkpoint.at))}</time>}
                    </div>
                    {checkpoint.at ? <Badge className="w-fit shrink-0 bg-brand-primary text-white"><CheckCircle aria-hidden="true" className="mr-1 size-3" />{checkpoint.done}</Badge>
                      : showAction ? <Button type="button" size="sm" variant={step === "arrive" ? "outline" : "default"}
                        className="min-h-11 w-full whitespace-normal sm:w-auto" disabled={blocked || !!starting}
                        onClick={() => {
                          if (step === "back_at_base" && identity) setCounting({ identity, order: row.id });
                          else void advance(row, step);
                        }}>{starting === row.id ? "Saving..." : checkpoint.action}</Button>
                      : !active ? <span className="text-xs text-muted-foreground">Pending</span> : null}
                  </li>;
                })}
              </ol>
            {!completed && confirming && <div className="mt-3 rounded-lg border bg-background p-3">
              <p className="font-medium">Confirm the equipment count at base</p>
              <p className="mt-1 text-xs text-muted-foreground">Confirm only if all equipment is accounted for and undamaged. If anything is missing or damaged, leave the return open and report it to dispatch.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" size="sm" disabled={blocked || !!starting} onClick={() => void advance(row, "back_at_base", true)}>Confirm all equipment returned</Button>
                <Button type="button" size="sm" variant="outline" disabled={!!starting} onClick={() => setCounting(null)}>Cancel</Button>
              </div>
            </div>}

            {showStartAction && started && !current.journeyAvailable && <p className="mt-2 text-xs text-muted-foreground">The remaining journey steps require the database update.</p>}
            {!started && note && <p className="mt-2 text-xs text-muted-foreground">{note}</p>}
            </section>}
            {actionMessage?.identity === identity && actionMessage?.order === row.id && <p className="mt-2 text-sm text-destructive" role="alert">{actionMessage.text}</p>}
          </li>;
        })}
      </ul>}
  </section>;
}
