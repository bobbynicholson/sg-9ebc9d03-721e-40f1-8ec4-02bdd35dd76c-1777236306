import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { adminCollectionHref } from "@/lib/collectionLinks";
import { useTenantHref } from "@/lib/tenantUrl";
import { CollectionSuggestionDates, type SuggestionRange } from "./CollectionSuggestionDates";
import { CalendarClock } from "lucide-react";
import { getPortalTimeSettings, tenantDateTime } from "@/lib/portalTime";
import { collectionSuggestionLabel, pickupDateForSuggestion, type CollectionSuggestion } from "@/lib/collectionSuggestions";
import { DEFAULT_TENANT_TIMEZONE, isValidTimezone } from "@/lib/localDate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Props = { assignmentId: string; previewOnly?: boolean; openFromNotification?: boolean; scheduledFor?: string | null; suggestions?: CollectionSuggestion[] };

export function RequestCollectionMove({ assignmentId, previewOnly = false, openFromNotification = false, scheduledFor, suggestions }: Props) {
  const formId = useId();
  const { withSlug } = useTenantHref();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(openFromNotification);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const [replacement, setReplacement] = useState("");
  const [returnMethod, setReturnMethod] = useState<"driver" | "waiter" | "client">("driver");
  const [waiter, setWaiter] = useState("");
  const [returnOptions, setReturnOptions] = useState<{ waiters: { id: string; full_name: string | null; assigned?: boolean }[]; available: boolean; lookupFailed?: boolean } | null>(null);
  useEffect(() => {
    if (!open || previewOnly || returnMethod === "driver") return;
    const controller = new AbortController();
    const params = new URLSearchParams({ action: "returnOptions", assignmentId });
    void fetch("/api/admin/collections?" + params, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const payload = await response.json();
      if (!controller.signal.aborted) setReturnOptions({ available: payload.alternateReturnsAvailable === true, waiters: payload.waiters || [] });
    }).catch(() => { if (!controller.signal.aborted) setReturnOptions({ available: false, waiters: [], lookupFailed: true }); });
    return () => controller.abort();
  }, [assignmentId, open, previewOnly, returnMethod]);
  const [driverOptions, setDriverOptions] = useState<{ id: string; full_name: string | null }[]>([]);
  const [driverLookupFailed, setDriverLookupFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const configuredZone = getPortalTimeSettings().timeZone;
  const timeZone = configuredZone && isValidTimezone(configuredZone) ? configuredZone : DEFAULT_TENANT_TIMEZONE;
  const [selectedSuggestion, setSelectedSuggestion] = useState("");
  const [searchRange, setSearchRange] = useState<SuggestionRange | null>(null);
  const suggestionClock = new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone });
  const endClock = new Intl.DateTimeFormat("en-ZA", { timeStyle: "short", timeZone });
  const currentTime = scheduledFor && Number.isFinite(Date.parse(scheduledFor))
    ? new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(scheduledFor))
    : null;

  useEffect(() => {
    if (openFromNotification) setOpen(true);
  }, [openFromNotification]);

  useEffect(() => {
    if (!open || previewOnly || sent) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ action: "eligibleDrivers", assignmentId });
    setDriverLookupFailed(false);
    void fetch("/api/admin/collections?" + params, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("Could not load replacement drivers.");
      const payload = await response.json();
      if (!controller.signal.aborted && Array.isArray(payload.drivers)) setDriverOptions(payload.drivers);
    }).catch(() => { if (!controller.signal.aborted) setDriverLookupFailed(true); });
    return () => controller.abort();
  }, [assignmentId, open, previewOnly, sent]);

  const matches = searchRange && suggestions ? suggestions.filter(stop => {
    const day = pickupDateForSuggestion(stop.at, timeZone);
    return day >= searchRange.from && day <= searchRange.through;
  }).slice(0, 8) : [];

  const submit = async () => {
    if (saving || sent || previewOnly) return;
    if (returnMethod !== "driver" && (!returnOptions?.available || (returnMethod === "waiter" && !waiter))) return;
    const note = reason.trim();
    if (!note) { setFailure("Enter a reason for the pickup change."); return; }
    const at = tenantDateTime(date, time, "00:00", timeZone);
    if (!date || !time || !at || at.getTime() <= Date.now()) { setFailure("Choose a future date and time."); return; }
    setSaving(true);
    setFailure("");
    try {
      const response = await fetch("/api/admin/collections", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request", assignmentId, scheduledFor: at.toISOString(), reason: note, ...(returnMethod === "driver" ? (replacement ? { driverId: replacement } : {}) : { returnMethod, ...(returnMethod === "waiter" ? { waiterId: waiter } : {}) }) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not send the request.");
      setSent(true);
      setOpen(false);
      setMessage(result.notificationWarning
        ? "Request saved, but the dispatch notification could not be confirmed. Your pickup time is unchanged."
        : "Request saved for dispatch. Your pickup stays on the current schedule until it is approved.");
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Could not send the request. Try again.");
    } finally { setSaving(false); }
  };

  return <div className="min-w-0">
    {!sent && <Button ref={triggerRef} type="button" variant="outline" size="sm" className="min-h-11 max-w-full gap-2"
      aria-expanded={open} aria-controls={open ? formId : undefined}
      onClick={() => { setOpen(!open); setFailure(""); }}>
      <CalendarClock aria-hidden="true" className="h-4 w-4 shrink-0" />
      {previewOnly ? "Preview pickup change request" : "Request a new pickup time"}
    </Button>}
    {open && !sent && <form id={formId} aria-label="Propose a new pickup time" className="mt-4 space-y-4 border-t border-border pt-4"
      onSubmit={e => { e.preventDefault(); void submit(); }}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h4 className="text-base font-semibold text-foreground">Pickup change request</h4>
          <p className="text-sm text-muted-foreground">{previewOnly ? "Nothing entered here will be sent or saved." : "The pickup stays as scheduled until dispatch approves your request."}</p>
        </div>
        {currentTime && <div className="rounded-md bg-muted/60 px-3 py-2 text-sm">
          <span className="block text-xs font-medium text-muted-foreground">Current pickup</span>
          <span className="block font-semibold tabular-nums text-foreground">{currentTime}</span>
        </div>}
      </header>
      {previewOnly && <div className="space-y-1 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
        <p className="font-semibold text-foreground">Staff Preview is read-only</p>
        <p className="text-muted-foreground">Only the assigned driver can submit a request from their own account. To move this pickup as an admin, open it in Admin Collections.</p>
      </div>}
      <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] gap-4 lg:gap-6">
        <fieldset className="min-w-0 space-y-3">
          <legend className="mb-2 text-sm font-semibold text-foreground">New pickup details</legend>
          <div className="grid gap-1.5 text-sm font-medium">
            <label htmlFor={formId + "-return-method"}>Who will return the equipment?</label>
            <select id={formId + "-return-method"} className="min-h-11 w-full rounded-md border border-input bg-background px-3"
              value={returnMethod} disabled={saving || previewOnly} onChange={e => {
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
            <p className="text-sm">Waiter and client requests require the database update.</p>}
          {returnMethod === "waiter" && <div className="grid gap-1.5 text-sm font-medium">
            <label htmlFor={formId + "-waiter"}>Return waiter</label>
            <select id={formId + "-waiter"} className="min-h-11 w-full rounded-md border border-input bg-background px-3" value={waiter}
              onChange={e => setWaiter(e.target.value)} disabled={saving || !returnOptions?.waiters.length}>
              <option value="">{!returnOptions ? "Loading assigned waiters..." : returnOptions.lookupFailed
                ? "Could not load waiters" : returnOptions.waiters.length ? "Choose a waiter" : "No active waiters found"}</option>
              {returnOptions?.waiters.map(p => <option key={p.id} value={p.id}>{p.full_name || "Waiter"}{p.assigned ? " (assigned to this order)" : ""}</option>)}
            </select>
            {returnOptions && !returnOptions.lookupFailed && !returnOptions.waiters.length &&
              <p className="font-normal">No active waiters are available to suggest.</p>}
          </div>}
          <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
            <div className="grid min-w-0 gap-1.5 text-sm font-medium">
              <label htmlFor={formId + "-date"}>New pickup date</label>
              <Input id={formId + "-date"} type="date" className="h-11 min-w-0 text-base sm:text-sm"
                required value={date} onChange={e=>{ setDate(e.target.value); setSelectedSuggestion(""); }} />
            </div>
            <div className="grid min-w-0 gap-1.5 text-sm font-medium">
              <label htmlFor={formId + "-time"}>New pickup time</label>
              <Input id={formId + "-time"} type="time" className="h-11 min-w-0 text-base sm:text-sm"
                required value={time} onChange={e=>setTime(e.target.value)} />
            </div>
          </div>
          {!previewOnly && returnMethod === "driver" && driverOptions.length > 0 && <div className="grid gap-1.5 text-sm">
            <label htmlFor={formId + "-driver"} className="font-medium">Suggest another driver (optional)</label>
            <select id={formId + "-driver"} className="min-h-11 w-full rounded-md border border-input bg-background px-3" value={replacement} onChange={event => setReplacement(event.target.value)} disabled={saving}>
              <option value="">No replacement suggested</option>
              {driverOptions.map(person => <option key={person.id} value={person.id}>{person.full_name || "Driver"}</option>)}
            </select>
            <p className="text-xs text-muted-foreground">Dispatch checks availability and chooses who will collect.</p>
          </div>}
          {returnMethod === "driver" && driverLookupFailed && <p className="text-xs text-muted-foreground">Replacement drivers could not be loaded. You can still request a different time.</p>}
          <p className="text-xs text-muted-foreground">Times are shown in company time ({timeZone.replaceAll("_", " ")}).</p>
          <div className="space-y-1.5">
            <label htmlFor={formId + "-reason"} className="block text-sm font-medium">Why do you need to move the pickup?</label>
            <Textarea id={formId + "-reason"} required maxLength={500} rows={3} className="resize-y text-base sm:text-sm"
              placeholder="For example, the venue is only available after 2 p.m." value={reason} onChange={e=>setReason(e.target.value)} />
            <p className="text-right text-xs tabular-nums text-muted-foreground">{reason.length} / 500</p>
          </div>
        </fieldset>
        {suggestions && <div className="min-w-0 space-y-3 rounded-lg bg-muted/40 p-3 sm:p-4">
          <div>
            <h5 className="text-sm font-semibold text-foreground">Scheduled stops and route fits</h5>
            <p className="mt-1 text-sm text-muted-foreground">Choose dates to look for nearby stops or places this pickup could fit between stops on your route.</p>
          </div>
          <CollectionSuggestionDates onSearch={setSearchRange} />
          {searchRange && (matches.length === 0 ? (
            <p role="status" className="text-sm text-muted-foreground">No upcoming stops on your schedule for these dates. Try a different range or enter a pickup date manually.</p>
          ) : <>
            <p className="text-sm text-muted-foreground">Choose a stop to use its date. Confirm the drive and enter a pickup time that works.</p>
            <ul className="space-y-2">{matches.map(stop => (
              <li className="min-w-0" key={stop.key}>
                <Button type="button" variant="outline" aria-pressed={selectedSuggestion === stop.key}
                  className="h-auto min-h-11 w-full flex-col items-start gap-0.5 whitespace-normal px-3 py-2 text-left aria-pressed:border-brand-primary"
                  onClick={() => { setDate(pickupDateForSuggestion(stop.at, timeZone)); setSelectedSuggestion(stop.key); setFailure(""); }}>
                  <span className="break-words">{stop.text}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{collectionSuggestionLabel(stop.kind)} &middot; {suggestionClock.format(new Date(stop.at))}{stop.nextStopAt && <> to {endClock.format(new Date(stop.nextStopAt))}</>}</span>
                  {stop.detail && <span className="text-xs text-muted-foreground">{stop.detail}</span>}
                </Button>
              </li>
            ))}</ul>
          </>)}
        </div>}
      </div>
      {failure && <p role="alert" className="text-sm font-medium text-destructive">{failure}</p>}
      <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" className="min-h-11" disabled={saving}
          onClick={() => { setOpen(false); setFailure(""); triggerRef.current?.focus(); }}>{previewOnly ? "Close preview" : "Cancel"}</Button>
        {previewOnly ? (
          <Button asChild className="min-h-11"><Link href={withSlug(adminCollectionHref(assignmentId))}>Open in Admin Collections</Link></Button>
        ) : (
          <Button type="submit" className="min-h-11" disabled={saving || !reason.trim() || (returnMethod !== "driver" && (!returnOptions?.available || (returnMethod === "waiter" && !waiter)))}>{saving ? "Sending request..." : "Send request"}</Button>
        )}
      </div>
    </form>}
    {message && <p role="status" className="mt-2 text-sm font-medium text-foreground">{message}</p>}
  </div>;
}
