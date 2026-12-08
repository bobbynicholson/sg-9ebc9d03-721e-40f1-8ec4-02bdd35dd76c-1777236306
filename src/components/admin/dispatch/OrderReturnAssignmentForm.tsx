import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { tenantDateTime } from "@/lib/portalTime";
import { useTenantHref } from "@/lib/tenantUrl";

type Person = { id: string; full_name: string | null; assigned?: boolean };
type Details = { timezone: string; drivers: Person[]; waiters: Person[];
  trips: Array<{ id: string; driver_id: string; status: string; scheduled_for: string | null; en_route_at: string | null; picked_up_at: string | null; completed_at: string | null }>;
  order: { equipment_return_method: string | null; equipment_return_scheduled_for: string | null; equipment_return_waiter_id: string | null;
    equipment_return_started_at?: string | null; equipment_return_arrived_at?: string | null; equipment_return_collected_at?: string | null; equipment_return_back_at?: string | null } };
const inputClass = "h-11 w-full rounded-md border border-input bg-background px-3 text-base focus-visible:border-brand-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/20 disabled:opacity-60 sm:text-sm";

export function OrderReturnAssignmentForm({ orderId, onChanged }: { orderId: string; onChanged: () => void }) {
  const { slug } = useTenantHref();
  const [details, setDetails] = useState<Details | null>(null);
  const [method, setMethod] = useState<"driver" | "waiter" | "client">("driver");
  const [assignee, setAssignee] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    void (async () => {
      try {
        const response = await fetch("/api/admin/collections?" + new URLSearchParams({ action: "orderReturnOptions", orderId,
          ...(slug ? { tenant: slug } : {}) }), { signal: controller.signal });
        const result: Details & { error?: string } = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load return choices.");
        if (controller.signal.aborted) return;
        const trip = result.trips[0];
        const current = trip ? "driver" : result.order.equipment_return_method === "waiter" ? "waiter"
          : result.order.equipment_return_method === "none" ? "client" : "driver";
        setDetails(result); setMethod(current);
        setAssignee(current === "driver" ? trip?.driver_id || "" : current === "waiter" ? result.order.equipment_return_waiter_id || "" : "");
        const scheduled = trip?.scheduled_for || result.order.equipment_return_scheduled_for;
        if (scheduled && Number.isFinite(Date.parse(scheduled)) && new Date(scheduled).getTime() > Date.now()) {
          const parts = new Intl.DateTimeFormat("en-GB", { timeZone: result.timezone, year: "numeric", month: "2-digit", day: "2-digit",
            hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(scheduled));
          const part = (key: string) => parts.find(item => item.type === key)?.value || "";
          setDate(`${part("year")}-${part("month")}-${part("day")}`); setTime(`${part("hour")}:${part("minute")}`);
        } else { setDate(""); setTime(""); }
      } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load return choices."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [orderId, slug, revision]);
  const trip = details?.trips[0];
  const started = details && (details.trips.length > 1 || (trip && (!["assigned", "accepted"].includes(trip.status)
    || trip.en_route_at || trip.picked_up_at || trip.completed_at)) || details.order.equipment_return_started_at
    || details.order.equipment_return_arrived_at || details.order.equipment_return_collected_at || details.order.equipment_return_back_at);
  const people = method === "driver" ? details?.drivers : details?.waiters;
  const scheduled = date && time && details ? tenantDateTime(date, time, "00:00", details.timezone) : null;
  const save = async () => {
    if (!details || saving || started) return;
    if (!scheduled || scheduled.getTime() <= Date.now() || (method !== "client" && !assignee) || !reason.trim()) {
      setError("Choose a return person, future date and time, and a reason."); return;
    }
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/collections", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "changeOrder", orderId, returnMethod: method,
          driverId: method === "driver" ? assignee : null, waiterId: method === "waiter" ? assignee : null,
          scheduledFor: scheduled.toISOString(), reason: reason.trim(), tenant: slug || undefined }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not change the return assignment.");
      setNotice(result.notificationWarning ? "Return assignment saved. Some notices could not be confirmed." : "Return assignment saved.");
      setReason(""); onChanged(); setRevision(value => value + 1);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not change the return assignment."); }
    finally { setSaving(false); }
  };
  if (loading) return <div role="status" className="rounded-lg border border-border p-4 text-sm text-muted-foreground">Loading return assignment choices...</div>;
  if (!details) return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 p-4 text-sm">
    <p>{error || "Could not load return assignment choices."}</p>
    <Button type="button" variant="outline" className="min-h-11" onClick={() => setRevision(value => value + 1)}>Try again</Button>
  </div>;
  return <form aria-label="Change equipment return assignment" className="overflow-hidden rounded-xl border border-border bg-card" onSubmit={event => { event.preventDefault(); void save(); }}>
    <div className="border-b border-border bg-muted/30 px-4 py-3 sm:px-5"><h3 className="font-semibold text-foreground">Change return assignment</h3><p className="mt-1 text-sm text-muted-foreground">Set the person and time for this equipment return. The event schedule stays as agreed.</p></div>
    <div className="grid gap-4 px-4 py-4 sm:px-5">
    {notice && <p role="status" className="rounded-md bg-green-50 p-3 text-sm text-green-900">{notice}</p>}
    {started && <p role="status" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">This return has started or has multiple collection trips. Open the order to review its current progress.</p>}
    <div className="grid gap-4 sm:grid-cols-2">
    <label className="grid gap-1.5 text-sm font-medium">Who will return the equipment?
      <select className={inputClass} value={method} disabled={!!started || saving} onChange={event => { setMethod(event.target.value as typeof method); setAssignee(""); }}>
        <option value="driver">Driver</option><option value="waiter">Waiter</option><option value="client">Client</option>
      </select>
    </label>
    {method !== "client" ? <label className="grid gap-1.5 text-sm font-medium">{method === "driver" ? "Collection driver" : "Returning waiter"}
      <select className={inputClass} value={assignee} disabled={!!started || saving} onChange={event => setAssignee(event.target.value)}>
        <option value="">Choose {method === "driver" ? "a driver" : "a waiter"}</option>
        {people?.map(person => <option key={person.id} value={person.id}>{person.full_name || (method === "driver" ? "Driver" : "Waiter")}{person.assigned ? " · Assigned to event" : ""}</option>)}
      </select>
    </label> : <p className="self-end rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">The client will return the equipment. No staff pickup is assigned.</p>}
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1.5 text-sm font-medium">Return date<Input type="date" className="h-11 text-base" value={date} disabled={!!started || saving} onChange={event => setDate(event.target.value)} /></label>
      <label className="grid gap-1.5 text-sm font-medium">Return time ({details.timezone})<Input type="time" className="h-11 text-base" value={time} disabled={!!started || saving} onChange={event => setTime(event.target.value)} /></label>
    </div>
    <label className="grid gap-1.5 text-sm font-medium">Reason for change<Input className="h-11 text-base" maxLength={500} value={reason} disabled={!!started || saving} onChange={event => setReason(event.target.value)} placeholder="For example, the assigned driver is unavailable" /></label>
    {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    <div className="flex justify-end"><Button type="submit" className="min-h-11 w-full sm:w-auto" disabled={!!started || saving || !scheduled || scheduled.getTime() <= Date.now() || (method !== "client" && !assignee) || !reason.trim()}>{saving ? "Saving..." : "Save return assignment"}</Button></div>
    </div>
  </form>;
}
