import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { buildCollectionSuggestions, collectionSuggestionLabel, nearbyCollectionVenue, pickupDateForSuggestion } from "@/lib/collectionSuggestions";
import { useTenantHref } from "@/lib/tenantUrl";
import { staffOrderHref } from "@/lib/orderUrls";
import { adminOrderCollectionsHref } from "@/lib/collectionLinks";
import { getPortalTimeSettings, tenantDateTime } from "@/lib/portalTime";
import { DEFAULT_TENANT_TIMEZONE, isValidTimezone } from "@/lib/localDate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CollectionSuggestionDates, type SuggestionRange } from "@/components/driver/CollectionSuggestionDates";
import { Textarea } from "@/components/ui/textarea";
import { emitOrderUpdated, onOrderUpdated } from "@/lib/events/orderEvents";
import { ArrowUpRight, CalendarDays, ClipboardList, PackageCheck, Truck } from "lucide-react";

type Event = { id: string; order_number: string | null; event_name: string | null; event_date: string; event_time: string | null;
  delivery_time?: string | null; venue_address: string | null; venue_name: string | null; venue_lat: number | null; venue_lng: number | null; status: string; collectionCompleted?: boolean };
type Trip = { id: string | null; driver_id: string | null; scheduled_for: string | null; status: string; order: Event; returnMethod?: "waiter" | "client"; returnName?: string | null };
type Request = { id: string; assignment_id: string; scheduled_for: string; reason: string | null; requested_by?: string; suggested_driver_id?: string | null; suggested_return_method?: "waiter" | "client" | null; suggested_waiter_id?: string | null; suggested_waiter_name?: string | null };
type HistoryEntry = { id: string; entity_id: string; action: string; created_at: string; orderNumber: string; actorName: string;
  details?: { reason?: string; method?: string; return_method?: string; scheduled_for?: string } | null };
type Data = { timezone: string; trips: Trip[]; drivers: { id: string; full_name: string | null }[]; deliveries: Event[]; requests: Request[]; truncated: boolean; migrationRequired?: boolean };
const formClass = "h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base focus-visible:border-brand-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/20 disabled:opacity-60 md:text-sm";
const OPEN = ["assigned", "accepted"];
type DateMode = "overview" | "today" | "tomorrow" | "specific" | "range";
type PickupKind = "all" | "event-day" | "later" | "unscheduled";
const dateModes: [DateMode, string][] = [
  ["overview", "All dates"], ["today", "Today"], ["tomorrow", "Tomorrow"],
  ["specific", "Specific date"], ["range", "Custom range"],
];

function pickupDay(trip: Trip, timezone: string) {
  return trip.scheduled_for && Number.isFinite(Date.parse(trip.scheduled_for))
    ? pickupDateForSuggestion(trip.scheduled_for, timezone) : null;
}

function pickupKind(trip: Trip, timezone: string): PickupKind {
  const day = pickupDay(trip, timezone);
  if (!day) return "unscheduled";
  return day === trip.order.event_date ? "event-day" : day > trip.order.event_date ? "later" : "all";
}

const label = (o: Event) => o.order_number || o.event_name || "Order";

export { nearbyCollectionVenue };

function parts(value: Date, timezone: string) {
  const result = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(value);
  const get = (key: string) => result.find(p => p.type === key)?.value;
  return { date: get("year") + "-" + get("month") + "-" + get("day"), time: get("hour") + ":" + get("minute") };
}

// Date inputs and the API both need stable YYYY-MM-DD keys, not locale strings.
export function collectionDateWindow(now: Date, timezone: string) {
  const today = new Date(parts(now, timezone).date + "T00:00:00Z");
  const offset = (days: number) => new Date(today.getTime() + days * 86400000).toISOString().slice(0, 10);
  return { from: offset(-7), through: offset(14) };
}

export default function CollectionsPanel() {
  const { withSlug: withTenant, slug } = useTenantHref();
  const router = useRouter();
  const focusId = typeof router.query.tripId === "string" ? router.query.tripId : "";
  const collectionAction = router.query.collectionAction;
  const openedNotification = useRef("");
  const configuredZone = getPortalTimeSettings().timeZone;
  const zone = configuredZone && isValidTimezone(configuredZone) ? configuredZone : DEFAULT_TENANT_TIMEZONE;
  const [range, setRange] = useState(() => {
    const today = parts(new Date(), zone).date;
    return { from: today, through: today };
  });
  const [draft, setDraft] = useState(range);
  const [dateMode, setDateMode] = useState<DateMode>("today");
  const [appliedMode, setAppliedMode] = useState<DateMode>("today");
  const [dateBasis, setDateBasis] = useState<"event" | "pickup">("pickup");
  const [kind, setKind] = useState<PickupKind>("all");
  const [filterDriver, setFilterDriver] = useState("");
  const [search, setSearch] = useState("");
  const [manageOrderId, setManageOrderId] = useState("");
  const [savedDate, setSavedDate] = useState<string | null>(null);
  const { from, through } = range;
  const validRange = Boolean(draft.from && draft.through && draft.from <= draft.through
    && Date.parse(draft.through) - Date.parse(draft.from) <= 90 * 86400000);
  const [data, setData] = useState<Data | null>(null);
  const [loadedFocusId, setLoadedFocusId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [view, setView] = useState<"board" | "list" | "history">("board");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [edit, setEdit] = useState<Trip | null>(null);
  const editorRef = useRef<HTMLElement>(null);
  const editorTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!edit) return;
    editorRef.current?.focus({ preventScroll: true });
    editorRef.current?.scrollIntoView?.({ block: "start" });
  }, [edit]);
  const cancelEdit = () => {
    setEdit(null);
    setMessage("");
    editorTrigger.current?.focus();
  };
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [driver, setDriver] = useState("");
  const [returnMethod, setReturnMethod] = useState<"driver" | "waiter" | "client">("driver");
  const [waiter, setWaiter] = useState("");
  const [returnOptions, setReturnOptions] = useState<{ waiters: (Data["drivers"][number] & { assigned?: boolean })[]; available: boolean; clientName?: string; lookupFailed?: boolean } | null>(null);
  const editId = edit?.id;
  useEffect(() => {
    if (!editId || returnMethod === "driver") return;
    const controller = new AbortController();
    const params = new URLSearchParams({ action: "returnOptions", assignmentId: editId, ...(slug ? { tenant: slug } : {}) });
    void fetch("/api/admin/collections?" + params, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const payload = await response.json();
      if (!controller.signal.aborted) setReturnOptions({ available: payload.alternateReturnsAvailable === true,
        waiters: payload.waiters || [], clientName: payload.clientName });
    }).catch(() => { if (!controller.signal.aborted) setReturnOptions({ available: false, waiters: [], lookupFailed: true }); });
    return () => controller.abort();
  }, [editId, returnMethod, slug]);
  const [reason, setReason] = useState("");
  const [selectedStop, setSelectedStop] = useState("");
  const [saving, setSaving] = useState(false);
  const [suggestionQuery, setSuggestionQuery] = useState<(SuggestionRange & { tripId: string | null }) | null>(null);
  const [suggestionData, setSuggestionData] = useState<Data | null>(null);
  const [suggestionError, setSuggestionError] = useState("");
  const [showAllSuggestions, setShowAllSuggestions] = useState(false);
  useEffect(() => {
    if (!suggestionQuery || !edit || suggestionQuery.tripId !== edit.id) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ from: suggestionQuery.from, through: suggestionQuery.through,
      dateBasis: "pickup", includeReturns: "1",
      ...(slug ? { tenant: slug } : {}) });
    void (async () => {
      try {
        const response = await fetch("/api/admin/collections?" + params, { signal: controller.signal });
        if (!response.ok) throw new Error("Could not load nearby stops.");
        const payload = await response.json();
        if (!controller.signal.aborted) setSuggestionData(payload);
      } catch {
        if (!controller.signal.aborted) setSuggestionError("Could not load nearby stops. Choose dates and try again.");
      }
    })();
    return () => controller.abort();
  }, [suggestionQuery, edit, slug]);
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/admin/collections?" + new URLSearchParams({ from, through, dateBasis, includeReturns: "1", ...(appliedMode === "overview" ? { allDates: "1" } : {}), ...(focusId ? { tripId: focusId } : {}), ...(slug ? { tenant: slug } : {}) }), { signal });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not load collections.");
      if (!signal?.aborted) { setData(payload); setLoadedFocusId(focusId); }
    } catch (e) {
      if (!signal?.aborted) { setData(null); setLoadError(e instanceof Error ? e.message : "Could not load collections."); }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [from, through, focusId, slug, appliedMode, dateBasis]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  useEffect(() => onOrderUpdated(() => { void load(); }), [load]);
  useEffect(() => {
    if (view !== "history") return;
    const controller = new AbortController();
    setHistoryLoading(true); setHistoryError("");
    void (async () => {
      try {
        const response = await fetch("/api/admin/collections?" + new URLSearchParams({ action: "history", ...(slug ? { tenant: slug } : {}) }), { signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load collection history.");
        if (!controller.signal.aborted) setHistory(result.entries || []);
      } catch (failure) {
        if (!controller.signal.aborted) setHistoryError(failure instanceof Error ? failure.message : "Could not load collection history.");
      } finally { if (!controller.signal.aborted) setHistoryLoading(false); }
    })();
    return () => controller.abort();
  }, [view, slug]);

  const zoneName = data?.timezone && isValidTimezone(data.timezone) ? data.timezone : zone;
  const display = (at: string) => new Date(at).toLocaleString("en-ZA", { timeZone: zoneName, dateStyle: "medium", timeStyle: "short" });
  const scheduleZone = zoneName.replaceAll("_", " ");
  const endClock = new Intl.DateTimeFormat("en-ZA", { timeZone: zoneName, timeStyle: "short" });
  const applyDates = (mode: DateMode, selected: SuggestionRange) => {
    setDateMode(mode); setAppliedMode(mode); setDraft(selected); setEdit(null);
    if (from === selected.from && through === selected.through && appliedMode === mode) void load();
    else setRange(selected);
  };
  const selectMode = (mode: DateMode) => {
    if (mode === "overview") {
      applyDates(mode, collectionDateWindow(new Date(), zoneName));
      return;
    }
    if (mode === "today" || mode === "tomorrow") {
      const today = new Date(pickupDateForSuggestion(new Date().toISOString(), zoneName) + "T00:00:00Z");
      if (mode === "tomorrow") today.setUTCDate(today.getUTCDate() + 1);
      const day = today.toISOString().slice(0, 10);
      applyDates(mode, { from: day, through: day });
      return;
    }
    setDateMode(mode);
    setDraft({ from: "", through: "" });
  };
  const open = useCallback((trip: Trip) => {
    setSavedDate(null);
    setSuggestionQuery(null); setSuggestionData(null); setSuggestionError(""); setShowAllSuggestions(false);
    setSelectedStop("");
    setEdit(trip); setDate(""); setTime(""); setDriver(""); setReturnMethod("driver"); setWaiter(""); setReturnOptions(null); setReason(""); setMessage("");
  }, []);
  useEffect(() => {
    const key = focusId + ":" + collectionAction;
    if (!focusId || (collectionAction !== "review" && collectionAction !== "manage")) {
      openedNotification.current = "";
      return;
    }
    if (loading || !data || loadedFocusId !== focusId || openedNotification.current === key) return;
    const target = data.trips.find(t => t.id === focusId);
    openedNotification.current = key;
    setEdit(null);
    if (!target) {
      setMessage("This collection is no longer available.");
    } else if (collectionAction === "review" && !data.requests.some(r => r.assignment_id === focusId)) {
      setMessage("This pickup request is no longer pending.");
    } else if (!data.migrationRequired && OPEN.includes(target.status)) {
      open(target);
    } else {
      setMessage("This collection cannot be rescheduled here. Check its current status below.");
    }
  }, [collectionAction, focusId, loading, data, loadedFocusId, open]);
  const save = async (requestId?: string) => {
    if (!edit?.id || saving || data?.migrationRequired) return;
    const note = reason.trim();
    if (!note) { setMessage("Enter a reason to save or approve the pickup change."); return; }
    const desired = requestId ? null : tenantDateTime(date, time, "00:00", zoneName);
    if (!requestId && (!date || !time || !desired || desired.getTime() <= Date.now())) { setMessage("Choose a future date and time."); return; }
    if (!requestId && returnMethod !== "driver" && (!returnOptions?.available || (returnMethod === "waiter" && !waiter))) {
      setMessage("Choose an available return option before saving."); return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/admin/collections", { method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({ action: "move", assignmentId: edit.id, scheduledFor: desired?.toISOString(), driverId: (requestId || returnMethod === "driver") ? driver || null : null, reason: note, requestId, tenant: slug || undefined,
          ...(!requestId && returnMethod !== "driver" ? { returnMethod, ...(returnMethod === "waiter" ? { waiterId: waiter } : {}) } : {}) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save the collection.");
      emitOrderUpdated(edit.order.id, "collection-assignment", ["equipment", "driver"]);
      setEdit(null);
      const savedFor = typeof result.scheduledFor === "string" && Number.isFinite(Date.parse(result.scheduledFor)) ? result.scheduledFor : null;
      setSavedDate(savedFor ? pickupDateForSuggestion(savedFor, zoneName) : null);
      setMessage(savedFor ? (result.returnMethod ? "Return by " + result.returnMethod + " scheduled for " : "Pickup moved to ") + display(savedFor) + "." +
        (result.notificationWarning ? " Some notifications could not be confirmed." : "")
        : result.notificationWarning ? "Collection moved. Some notifications could not be confirmed." : "Collection moved. The new time is saved.");
      await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not save the collection."); }
    finally { setSaving(false); }
  };
  const suggestions = edit && suggestionData && suggestionQuery ? buildCollectionSuggestions(edit.order, [
    ...suggestionData.trips.filter(t => t.order.id !== edit.order.id && t.scheduled_for
      && ((t.id && OPEN.includes(t.status)) || (t.returnMethod && t.status === "scheduled_return")))
      .map(t => ({ key: "collection-" + (t.id || t.returnMethod + "-" + t.order.id), at: t.scheduled_for!,
        text: (t.returnMethod === "waiter" ? "Waiter return: " : t.returnMethod === "client" ? "Client return: " : "Pickup: ") + label(t.order),
        venue: t.order, driverId: t.driver_id })),
    ...suggestionData.deliveries.filter(o => o.id !== edit.order.id && ["confirmed","preparing","ready"].includes(o.status))
      .map(o => ({ key: "delivery-" + o.id, at: tenantDateTime(o.event_date, o.delivery_time || o.event_time || "09:00", "09:00", zoneName)?.toISOString() || "", text: "Delivery: " + label(o), venue: o })),
  ].filter(stop => {
    if (!stop.at || !Number.isFinite(Date.parse(stop.at))) return false;
    const day = pickupDateForSuggestion(stop.at, zoneName);
    return day >= suggestionQuery.from && day <= suggestionQuery.through;
  }), zoneName) : [];
  const pending = edit && data?.requests.find(r => r.assignment_id === edit.id);
  const manualPickup = date && time ? tenantDateTime(date, time, "00:00", zoneName) : null;
  const query = search.trim().toLowerCase();
  const trips = (data?.trips || []).filter(t => {
    if (!showCompleted && t.status === "completed") return false;
    const day = pickupDay(t, zoneName);
    const inRange = day !== null && day >= from && day <= through;
    // A notification may fetch an exact row outside the normal overview.
    // That does not exempt it from a date range deliberately set by Admin.
    if (appliedMode !== "overview") {
      if (dateBasis === "event") {
        if (t.order.event_date < from || t.order.event_date > through) return false;
      } else {
        if (day && !inRange) return false;
        if (!day && kind !== "unscheduled") return false;
      }
    }
    if (kind !== "all" && pickupKind(t, zoneName) !== kind) return false;
    if (filterDriver && (t.returnMethod || (filterDriver === "unassigned" ? Boolean(t.driver_id) : t.driver_id !== filterDriver))) return false;
    return !query || [label(t.order), t.order.event_name, t.order.venue_name, t.order.venue_address]
      .some(text => text?.toLowerCase().includes(query));
  }).sort((a,b) => Number(Boolean(focusId && b.id === focusId)) - Number(Boolean(focusId && a.id === focusId)));
  const rangeDescription = from === through ? from : from + " to " + through;
  const ordersToManage = (data?.deliveries || []).filter(order => showCompleted || !order.collectionCompleted);
  const boardGroup = (trip: Trip) => trip.status === "completed" ? "collected"
    : ["en_route", "picked_up", "in_progress"].includes(trip.status) ? "inProgress"
      : trip.status === "needs_booking" || trip.status === "awaiting_return" || !trip.scheduled_for ? "needsPlan" : "scheduled";
  const awaitingPlan = trips.filter(t => boardGroup(t) === "needsPlan").length;
  const scheduledCount = trips.filter(t => boardGroup(t) === "scheduled").length;
  const inProgressCount = trips.filter(t => boardGroup(t) === "inProgress").length;
  const completedCount = (data?.trips || []).filter(t => t.status === "completed").length;
  const boardColumns = [
    { key: "needsPlan", title: "Needs a plan", description: "Assign a person and return time" },
    { key: "scheduled", title: "Scheduled", description: "Ready for the return" },
    { key: "inProgress", title: "In progress", description: "Return work has started" },
    ...(showCompleted ? [{ key: "collected", title: "Collected", description: "Equipment back or trip complete" }] : []),
  ];
  const visibleTrips = view === "history" ? trips.filter(t => t.status === "completed") : trips;
  const tripCard = (t: Trip) => <li key={t.id || (t.returnMethod || "missing") + "-" + t.order.id} className={`grid min-w-0 gap-3 rounded-xl border border-border bg-background p-4 transition-colors hover:border-brand-primary/30 ${view === "board" ? "" : "xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center"}`}>
    <div className="min-w-0"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><p className="min-w-0 break-words font-semibold text-foreground">{label(t.order)}{t.order.event_name && t.order.event_name !== label(t.order) ? " · " + t.order.event_name : ""}</p><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${t.status === "completed" ? "bg-emerald-100 text-emerald-900" : boardGroup(t) === "needsPlan" ? "bg-amber-100 text-amber-900" : boardGroup(t) === "inProgress" ? "bg-muted text-foreground" : "bg-sky-100 text-sky-900"}`}>{t.status === "completed" ? "Collected" : boardGroup(t) === "needsPlan" ? "Plan needed" : boardGroup(t) === "inProgress" ? "In progress" : "Scheduled"}</span>{t.id && data?.requests.some(r => r.assignment_id === t.id) && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">Time change requested</span>}</div>
      <p className="mt-1 text-xs text-muted-foreground">Event {t.order.event_date}{t.order.status === "completed" ? " · Order completed" : ""}</p>
      <p className="mt-1 break-words text-sm text-muted-foreground">{t.order.venue_name || t.order.venue_address || "Venue not recorded"}</p>
      <p className="mt-2 break-words text-sm font-medium tabular-nums text-foreground">{t.scheduled_for ? <>{t.returnMethod ? "Return" : "Pickup"}: {display(t.scheduled_for)} <span className="text-xs font-normal text-muted-foreground">({scheduleZone})</span></> : "Return time not set"}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{t.returnMethod ? (t.returnMethod === "waiter" ? "Waiter" : "Client") : "Driver"} · {t.returnMethod ? t.returnName || (t.returnMethod === "waiter" ? "Choose waiter" : "Client") : data?.drivers.find(x=>x.id===t.driver_id)?.full_name || (t.driver_id ? "Driver assigned" : "Choose driver")}{pickupKind(t, zoneName) === "later" ? " · After event day" : ""}</p>
    </div><div className={`flex flex-wrap items-center gap-2 ${view === "board" ? "" : "xl:justify-end"}`}>
      {t.status !== "completed" && (!data?.migrationRequired && t.id && OPEN.includes(t.status)
        ? <Button size="sm" className="min-h-10 w-full sm:w-auto" onClick={event => { editorTrigger.current = event.currentTarget; open(t); }}>Manage return</Button>
        : <Button asChild size="sm" variant={boardGroup(t) === "inProgress" ? "outline" : "default"} className="min-h-10 w-full sm:w-auto"><Link href={withTenant(adminOrderCollectionsHref(t.order.id))}>{boardGroup(t) === "inProgress" ? "View return progress" : "Manage return"} <ArrowUpRight className="ml-1 size-4" aria-hidden="true" /></Link></Button>)}
      <Link className="inline-flex min-h-10 items-center px-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href={withTenant(staffOrderHref(t.order.id, "admin")) + "#order-equipment-return"}>Open order</Link>
    </div>
  </li>;

  return <section id="equipment-collections" aria-labelledby="equipment-collections-heading" className="mb-6 min-w-0 scroll-mt-24 space-y-5 rounded-xl border border-border bg-card p-4 sm:p-5">
       <header className="space-y-2"><h2 id="equipment-collections-heading" className="text-xl font-bold tracking-tight">Equipment collections</h2><p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">Manage who returns equipment and when from each order. Driver, waiter and client returns are handled together.</p></header>
       {data && <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Collection overview for loaded orders">
        <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3"><div className="flex items-center gap-2 text-xs font-medium text-amber-900"><ClipboardList className="size-4" aria-hidden="true" />Needs a plan</div><p className="mt-1 text-2xl font-semibold tabular-nums text-amber-950">{awaitingPlan}</p></div>
        <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3"><div className="flex items-center gap-2 text-xs font-medium text-sky-900"><CalendarDays className="size-4" aria-hidden="true" />Scheduled</div><p className="mt-1 text-2xl font-semibold tabular-nums text-sky-950">{scheduledCount}</p></div>
        <div className="rounded-lg border border-border bg-muted/40 p-3"><div className="flex items-center gap-2 text-xs font-medium text-foreground"><Truck className="size-4" aria-hidden="true" />In progress</div><p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{inProgressCount}</p></div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3"><div className="flex items-center gap-2 text-xs font-medium text-emerald-900"><PackageCheck className="size-4" aria-hidden="true" />Collected</div><p className="mt-1 text-2xl font-semibold tabular-nums text-emerald-950">{completedCount}</p></div>
      </div>}
       {!!ordersToManage.length && <div className="space-y-2 rounded-lg border p-3"><div className="flex flex-wrap items-end gap-3"><label className="grid min-w-0 flex-1 gap-1.5 text-sm font-medium">Choose order to manage collection<select className={formClass} value={manageOrderId} onChange={event => setManageOrderId(event.target.value)}><option value="">Select an order...</option>{ordersToManage.map(order => <option key={order.id} value={order.id}>{label(order)} · {order.event_date}{order.collectionCompleted ? " · Collected" : ""}</option>)}</select></label>{ordersToManage.some(order => order.id === manageOrderId) && <Button asChild variant="outline" className="min-h-11 w-full sm:w-auto"><Link href={withTenant(adminOrderCollectionsHref(manageOrderId))}>Open collection assignment</Link></Button>}</div><p className="text-xs text-muted-foreground">Includes orders awaiting delivery or a collection booking. Fully returned equipment is under Show completed / collected.</p></div>}
      <form aria-label="Collection filters" className="space-y-4 rounded-xl border border-border p-4"
        onSubmit={event => {
          event.preventDefault();
          if (!validRange || loading || saving) return;
          applyDates(dateMode, draft);
        }}>
        <div>
          <h3 className="text-sm font-semibold">Order / collection date</h3>
          <label className="mt-2 grid max-w-sm gap-1.5 text-sm font-medium">Date applies to<select className={formClass} value={dateBasis} onChange={event => { setEdit(null); setDateBasis(event.target.value as "event" | "pickup"); }}><option value="event">Order event date — includes unassigned orders</option><option value="pickup">Scheduled collection date</option></select></label>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Pickup date presets">
            {dateModes.map(([mode, name]) => <Button key={mode} type="button" size="sm"
              variant={dateMode === mode ? "default" : "outline"} aria-pressed={dateMode === mode}
              disabled={saving} onClick={() => selectMode(mode)}>{name}</Button>)}
          </div>
        </div>
        {(dateMode === "specific" || dateMode === "range") && (
          <div className="grid items-end gap-3 sm:flex sm:flex-wrap">
            {dateMode === "specific" ? (
              <label className="grid min-w-0 gap-1.5 text-sm font-medium">Pick a date
                <Input type="date" value={draft.from} onChange={e=>setDraft({ from: e.target.value, through: e.target.value })} />
              </label>
            ) : <>
              <label className="grid min-w-0 gap-1.5 text-sm font-medium">From
                <Input type="date" value={draft.from} onChange={e=>setDraft({ ...draft, from: e.target.value })} />
              </label>
              <label className="grid min-w-0 gap-1.5 text-sm font-medium">Through
                <Input type="date" value={draft.through} onChange={e=>setDraft({ ...draft, through: e.target.value })} />
              </label>
            </>}
            <Button variant="outline" type="submit" disabled={!validRange || loading || saving}>Apply dates</Button>
            {!validRange && draft.from && draft.through && <p role="status" className="text-sm text-muted-foreground">Choose an ordered date range of up to 91 days.</p>}
          </div>
        )}
        <div className="grid gap-3 border-t border-border pt-3 md:grid-cols-3">
          <label className="grid min-w-0 gap-1.5 text-sm font-medium">Pickup timing
            <select className={formClass} value={kind} onChange={e=>setKind(e.target.value as PickupKind)}>
              <option value="all">All pickup timings</option>
              <option value="event-day">Same day as event</option>
              <option value="later">After the event day</option>
              <option value="unscheduled">Not scheduled</option>
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm font-medium">Assigned driver
            <select className={formClass} value={filterDriver} onChange={e=>setFilterDriver(e.target.value)}>
              <option value="">All drivers</option><option value="unassigned">Unassigned</option>
              {data?.drivers.map(d => <option key={d.id} value={d.id}>{d.full_name || "Driver"}</option>)}
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm font-medium">Find a collection
            <Input type="search" className="h-11" placeholder="Order number or venue" value={search} onChange={e=>setSearch(e.target.value)} />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {view !== "history" && <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={showCompleted} onChange={e=>setShowCompleted(e.target.checked)} />Show completed / collected</label>}
            <Button type="button" variant="ghost" size="sm" onClick={() => { setKind("all"); setFilterDriver(""); setSearch(""); setShowCompleted(false); setView("board"); setDateBasis("pickup"); selectMode("today"); }} disabled={saving}>Reset filters</Button>
          </div>
          <Button type="button" variant="outline" size="sm" disabled={loading || saving} onClick={() => {
            if (appliedMode === "today" || appliedMode === "tomorrow") selectMode(appliedMode);
            else void load();
          }}>Refresh</Button>
        </div>
        <p className="text-xs text-muted-foreground">{appliedMode === "overview" ? "Showing orders across all dates" : dateBasis === "event" ? `Showing orders with event dates ${rangeDescription}, including pickups booked for other days` : `Showing pickups scheduled for ${rangeDescription}`} ({zoneName}). “Same day as event” compares the pickup date with the event date.</p>
      </form>
      {message && !edit && <div className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm">
        <p role="status">{message}</p>
        {savedDate && (savedDate < from || savedDate > through || kind !== "all" || filterDriver || query) &&
          <Button type="button" size="sm" variant="outline" onClick={() => {
            setKind("all"); setFilterDriver(""); setSearch(""); setDateBasis("pickup"); applyDates("specific", { from: savedDate, through: savedDate });
          }}>Show new pickup date</Button>}
      </div>}
      {data?.migrationRequired && <p role="status" className="rounded-md border border-amber-300 p-3 text-sm">Pickup schedules are visible. Rescheduling is off until the database update is applied to an approved test environment.</p>}
      {data?.truncated && <p role="status" className="text-sm">Showing up to 500 records. Narrow the dates for a complete view.</p>}
      <div className="grid min-w-0 gap-2 border-b border-border pb-3">
        <div role="tablist" aria-label="Collection views" className="grid w-full min-w-0 grid-cols-3 gap-1 rounded-lg bg-muted p-1">
          {(["board", "list", "history"] as const).map(next => <button key={next} type="button" role="tab" aria-selected={view === next}
            className={`min-h-11 min-w-0 rounded-md px-2 py-2 text-center text-xs font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary sm:text-sm ${view === next ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            onClick={() => { setView(next); if (next === "history") setShowCompleted(true); }}>{next === "board" ? "Kanban board" : next === "list" ? "List" : "History"}</button>)}
        </div><p className="text-xs text-muted-foreground">{view === "history" ? "Collected returns and recent changes" : `${trips.length} returns in this view`}</p>
      </div>
      {view === "history" && <section aria-label="Collection change history" className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
        <div><h3 className="font-semibold">Recent assignment changes</h3><p className="text-xs text-muted-foreground">Who changed a return, when, and the recorded reason. Showing the latest 100 changes.</p></div>
        {historyLoading ? <p role="status" className="text-sm text-muted-foreground">Loading assignment history...</p>
          : historyError ? <p role="alert" className="text-sm text-destructive">{historyError}</p>
          : history.length ? <ol className="grid gap-2">{history.map(entry => <li key={entry.id} className="rounded-lg border border-border bg-background p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium"><Link href={withTenant(adminOrderCollectionsHref(entry.entity_id))} className="text-brand-primary underline-offset-4 hover:underline">{entry.orderNumber}</Link> · {entry.action === "collection_rescheduled" ? "Pickup rescheduled" : "Return assignment changed"}</p><time className="text-xs tabular-nums text-muted-foreground" dateTime={entry.created_at}>{display(entry.created_at)}</time></div>
            <p className="mt-1 text-xs text-muted-foreground">By {entry.actorName}{entry.details?.reason ? ` · ${entry.details.reason}` : ""}</p>
          </li>)}</ol> : <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No assignment changes have been recorded yet.</p>}
      </section>}
      {edit && <section ref={editorRef} tabIndex={-1} className="min-w-0 scroll-mt-24 rounded-xl border border-border bg-card focus:outline-none" aria-label="Reschedule collection">
        <header className="px-4 pb-4 pt-5 sm:px-6">
          <h2 className="text-xl font-semibold tracking-tight">Manage return {label(edit.order)}</h2>
          <p className="mt-1 text-sm text-muted-foreground">Choose who returns the equipment and when. The event date and time stay unchanged.</p>
          <dl className="mt-4 grid gap-x-6 gap-y-3 rounded-lg bg-muted/50 px-4 py-3 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-xs font-medium text-muted-foreground">Currently scheduled pickup</dt>
              <dd className="mt-0.5 break-words text-sm font-semibold tabular-nums">{edit.scheduled_for ? display(edit.scheduled_for) : "Not scheduled"}</dd>
              {edit.scheduled_for && <dd className="mt-0.5 text-xs text-muted-foreground">Company time: {scheduleZone}</dd>}
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-medium text-muted-foreground">Current driver</dt>
              <dd className="mt-0.5 break-words text-sm font-semibold">{data?.drivers.find(d => d.id === edit.driver_id)?.full_name || (edit.driver_id ? "Driver assigned" : "Unassigned")}</dd>
            </div>
          </dl>
        </header>
        <form aria-label="Change equipment pickup schedule" onSubmit={e => { e.preventDefault(); void save(); }} aria-busy={saving}>
          <div className="space-y-5 px-4 pb-5 sm:px-6">
            {message && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">{message}</p>}
            {pending && <div className="space-y-1 border-b border-border pb-4 text-sm">
              <h3 className="font-semibold">Driver request</h3>
              <p>{data?.drivers.find(d => d.id === pending.requested_by)?.full_name || "Driver"} requested <span className="font-medium">{display(pending.scheduled_for)}</span>.</p>
              {pending.suggested_driver_id && <p>Suggested replacement: <strong>{data?.drivers.find(d => d.id === pending.suggested_driver_id)?.full_name || "No longer in the driver list"}</strong>. Choose the driver below before approving.</p>}
              {pending.suggested_return_method && <p>Suggested return: <strong>{pending.suggested_return_method === "waiter" ? pending.suggested_waiter_name || "Assigned waiter" : "Client"}</strong>. Approval applies the proposed method and time.</p>}
              <p className="break-words text-muted-foreground">Driver reason: {pending.reason || "Not recorded (older request)"}</p>
            </div>}
            <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] items-start gap-4 lg:gap-6">
            <fieldset disabled={saving} className="grid min-w-0 gap-4">
              <legend className="mb-2 text-sm font-semibold">Return person and time</legend>
              <div className="grid gap-1.5 text-sm font-medium">
                <label htmlFor="collection-return-method">Who will return the equipment?</label>
                <select id="collection-return-method" className={formClass} value={returnMethod} onChange={e => {
                  setReturnMethod(e.target.value as typeof returnMethod); setWaiter(""); setReturnOptions(null);
                }}>
                  <option value="driver">Driver</option>
                  <option value="waiter">Waiter</option>
                  <option value="client">Client</option>
                </select>
              </div>
              {returnMethod !== "driver" && !returnOptions && <p className="text-sm">Checking return options...</p>}
              {returnMethod !== "driver" && returnOptions?.lookupFailed && <p role="alert" className="text-sm">Could not load return options. Reopen the form to try again.</p>}
              {returnMethod !== "driver" && returnOptions && !returnOptions.lookupFailed && !returnOptions.available &&
                <p className="text-sm">Waiter and client saves require the database update.</p>}
              {returnMethod === "waiter" && <div className="grid gap-1.5 text-sm font-medium">
                <label htmlFor="collection-return-waiter">Return waiter</label>
                <select id="collection-return-waiter" className={formClass} value={waiter}
                  disabled={!returnOptions?.waiters.length} onChange={e => setWaiter(e.target.value)}>
                  <option value="">{!returnOptions ? "Loading assigned waiters..." : returnOptions.lookupFailed
                    ? "Could not load waiters" : returnOptions.waiters.length ? "Choose a waiter" : "No active waiters found"}</option>
                  {returnOptions?.waiters.some(p => p.assigned) && <optgroup label="Assigned to this order">
                    {returnOptions.waiters.filter(p => p.assigned).map(p => <option key={p.id} value={p.id}>{p.full_name || "Waiter"}</option>)}
                  </optgroup>}
                  {returnOptions?.waiters.some(p => !p.assigned) && <optgroup label="Other waiters on your team">
                    {returnOptions.waiters.filter(p => !p.assigned).map(p => <option key={p.id} value={p.id}>{p.full_name || "Waiter"}</option>)}
                  </optgroup>}
                </select>
                {returnOptions && returnOptions.waiters.length > 0 && <p className="font-normal text-muted-foreground">This assigns the equipment return only. It does not change event staffing.</p>}
                {returnOptions && !returnOptions.lookupFailed && !returnOptions.waiters.length && <p className="font-normal">
                  No active waiters are available to select.{" "}
                  <Link className="underline" href={withTenant(staffOrderHref(edit.order.id, "admin")) + "#section-waiter"}>Open waiter assignments</Link>
                </p>}
              </div>}
              {returnMethod === "client" && returnOptions && !returnOptions.lookupFailed && <p className="text-sm">Return by {returnOptions.clientName || "the client on this order"}. No driver will be sent.</p>}
              <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
                <div className="grid min-w-0 gap-1.5 text-sm font-medium">
                  <label htmlFor="collection-pickup-date">Return date</label>
                  <Input id="collection-pickup-date" className="h-11 min-w-0 text-base sm:text-sm" required type="date" value={date}
                    onChange={e => { setDate(e.target.value); setSelectedStop(""); }} />
                </div>
                <div className="grid min-w-0 gap-1.5 text-sm font-medium">
                  <label htmlFor="collection-pickup-time">Return time</label>
                  <Input id="collection-pickup-time" className="h-11 min-w-0 text-base sm:text-sm" aria-describedby="collection-timezone"
                    required type="time" value={time} onChange={e => setTime(e.target.value)} />
                </div>
              </div>
              <p id="collection-timezone" className="text-xs text-muted-foreground">Enter the return time in the company time zone ({scheduleZone}).</p>
              {returnMethod === "driver" && <div className="grid min-w-0 gap-1.5 text-sm font-medium">
                <label htmlFor="collection-driver">Pickup driver</label>
                <select id="collection-driver" className={formClass} value={driver} onChange={e => setDriver(e.target.value)}>
                  <option value="">Keep current driver</option>
                  {data?.drivers.filter(d => d.id !== edit.driver_id).map(d => <option key={d.id} value={d.id}>{d.full_name || "Driver"}</option>)}
                </select>
              </div>}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
                  <label htmlFor="collection-change-reason">Reason for change</label>
                  <span aria-hidden="true" className="text-xs font-normal text-muted-foreground">Required</span>
                </div>
                <Textarea id="collection-change-reason" aria-describedby="collection-reason-hint" className="min-h-24 resize-y" required maxLength={500}
                  placeholder="For example, the venue requested a later pickup." value={reason} onChange={e => setReason(e.target.value)} />
                <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <p id="collection-reason-hint">Saved in the order history.</p>
                  <span aria-hidden="true" className="tabular-nums">{reason.length}/500</span>
                </div>
              </div>
            </fieldset>
            <section className="min-w-0 space-y-3 rounded-lg bg-muted/40 p-3 sm:p-4" aria-label="Route suggestions">
              <div>
                <h3 className="text-sm font-semibold">Scheduled stops and route fits</h3>
                <p className="mt-1 text-sm text-muted-foreground">Choose dates to compare this return with planned deliveries and equipment returns.</p>
              </div>
              <CollectionSuggestionDates key={edit.id || edit.order.id} busy={Boolean(suggestionQuery && !suggestionData && !suggestionError)}
                onSearch={selected => {
                  setSuggestionError(""); setSuggestionData(null); setShowAllSuggestions(false);
                  setSuggestionQuery({ ...selected, tripId: edit.id });
                }} />
              {!suggestionQuery ? null : suggestionError ? (
                <p role="alert" className="text-sm text-destructive">{suggestionError}</p>
              ) : !suggestionData ? (
                <p role="status" className="text-sm text-muted-foreground">Checking scheduled stops...</p>
              ) : suggestions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No upcoming returns or deliveries found for this date range. Try another range or choose a date manually.</p>
              ) : <>
                <p className="text-sm text-muted-foreground">Choose a stop to use its date. Route fits are estimates based on scheduled stops; confirm the drive and pickup time before saving.</p>
              <ul className="space-y-2">{(showAllSuggestions ? suggestions : suggestions.slice(0, 8)).map(x => <li className="min-w-0 max-w-full" key={x.key}>
                <Button type="button" variant="outline" size="sm" className="h-auto min-h-11 w-full flex-col items-start gap-0.5 whitespace-normal px-3 py-2 text-left aria-pressed:border-brand-primary" disabled={saving} aria-pressed={selectedStop === x.key}
                  onClick={() => { setDate(pickupDateForSuggestion(x.at, zoneName)); setSelectedStop(x.key); }}><span>{x.text}</span>
                  <span className="text-xs text-muted-foreground">{collectionSuggestionLabel(x.kind)} &middot; {display(x.at)}{x.nextStopAt && <> to {endClock.format(new Date(x.nextStopAt))}</>}{x.driverId && data?.drivers.find(d => d.id === x.driverId)?.full_name ? " · " + data.drivers.find(d => d.id === x.driverId)?.full_name : ""}</span>
                  {x.detail && <span className="text-xs text-muted-foreground">{x.detail}</span>}
                </Button>
              </li>)}</ul>
              {!showAllSuggestions && suggestions.length > 8 && <Button type="button" variant="outline" className="min-h-11" onClick={() => setShowAllSuggestions(true)}>Show all {suggestions.length} stops</Button>}
              </>}
            </section>
            </div>
            {manualPickup && manualPickup.getTime() > Date.now() && <p role="status" className="rounded-md bg-muted/50 px-3 py-2 text-sm"><strong>New return:</strong> {display(manualPickup.toISOString())} ({scheduleZone})</p>}
          </div>
          <div className="flex flex-col gap-2 border-t border-border px-4 py-4 sm:flex-row sm:flex-wrap sm:justify-end sm:px-6">
            <Button type="button" variant="ghost" className="h-11" disabled={saving} onClick={cancelEdit}>Cancel</Button>
            {pending && <Button type="button" variant="outline" className="h-11" disabled={saving || !reason.trim()} onClick={() => void save(pending.id)}>{pending.suggested_return_method ? "Approve proposed return" : "Approve driver's time"}</Button>}
            <Button type="submit" className="h-11" disabled={saving || !reason.trim() || !manualPickup || manualPickup.getTime() <= Date.now() || (returnMethod !== "driver" && (!returnOptions?.available || (returnMethod === "waiter" && !waiter)))}>{saving ? "Saving..." : "Save return changes"}</Button>
          </div>
        </form>
      </section>}
      {loading ? <p role="status">Loading collections.</p> : loadError ? <p role="alert" className="rounded-md border border-destructive/30 p-3 text-sm">{loadError}</p> : !visibleTrips.length ? <p className="rounded-xl border border-dashed border-border bg-muted/20 px-5 py-8 text-center text-sm text-muted-foreground">{view === "history" ? "No collected returns match these filters." : "No collections match these filters."}</p> : view === "board" ?
        <div className={`grid min-w-0 items-start gap-3 lg:grid-cols-2 ${showCompleted ? "2xl:grid-cols-4" : "2xl:grid-cols-3"}`} role="tabpanel" aria-label="Kanban board">
          {boardColumns.map(column => { const cards = trips.filter(trip => boardGroup(trip) === column.key); return <section key={column.key} aria-label={column.title} className="min-w-0 rounded-xl border border-border bg-muted/25 p-3">
            <div className="mb-3 flex items-start justify-between gap-2"><div><h3 className="font-semibold">{column.title}</h3><p className="mt-0.5 text-xs text-muted-foreground">{column.description}</p></div><span className="rounded-full bg-background px-2 py-0.5 text-xs font-semibold tabular-nums">{cards.length}</span></div>
            {cards.length ? <ul className="grid content-start gap-2">{cards.map(tripCard)}</ul> : <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">No orders here.</p>}
          </section>; })}
        </div> : <ul className="grid gap-2" role="tabpanel" aria-label={view === "history" ? "Collection history" : "Collection list"}>{visibleTrips.map(tripCard)}</ul>}
    </section>;
}
