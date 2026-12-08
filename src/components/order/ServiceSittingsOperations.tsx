import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { useTenantHref } from "@/lib/tenantUrl";
import { adminOrderCollectionsHref } from "@/lib/collectionLinks";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatClock, getPortalTimeSettings } from "@/lib/portalTime";
import { DEFAULT_TENANT_TIMEZONE, isValidTimezone } from "@/lib/localDate";
import { formatDate } from "@/lib/formatters";
import { emitOrderUpdated, onOrderUpdated } from "@/lib/events/orderEvents";
import { useToast } from "@/hooks/use-toast";
import { Check, ChevronDown, Search } from "lucide-react";
import { AddressAutocomplete } from "@/components/admin/AddressAutocomplete";
import { filterRosterStaff, rosterDepartmentAliases, type RosterDepartmentRow, type RosterStaffProfile } from "@/lib/rosterStaff";
import { allocateSittingQuantities, menuLineSittingSequence } from "@/lib/serviceSittings";

export type SittingOperations = {
  id: string; sequence_number: number; guest_count: number; service_time: string;
  venue_name?: string | null; venue_address?: string | null; venue_lat?: number | null; venue_lng?: number | null;
  updated_at?: string; persisted?: boolean;
  kitchenReadyTime: string; dispatchTime: string; returnDate: string; returnTime: string;
  packingNotes: string; cleaningResetRequired: boolean; deliveryDriverIds: string[]; collectionDriverIds: string[];
  collectionDriverAutoDefault?: boolean;
  delivery_fee?: number | null; collection_fee?: number | null;
  equipmentItems?: Array<{ id: string; name: string; quantity: number; sequence: number | null }>;
  menuItems?: Array<{ id: string; name: string; quantity: number }>;
};
type Driver = { id: string; full_name: string; is_active?: boolean | null };
const openTrip = (a: any) => !["cancelled", "rejected"].includes(a.status);
const sameDriverIds = (left: string[], right: string[]) =>
  left.length === right.length && left.every(id => right.includes(id));

function DriverMultiSelect({
  drivers,
  selectedIds,
  disabled,
  label,
  onChange,
}: {
  drivers: Driver[];
  selectedIds: string[];
  disabled: boolean;
  label: string;
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const normalizedSearch = search.trim().toLowerCase();
  const visibleDrivers = drivers.filter(driver => !normalizedSearch || (driver.full_name || "Driver").toLowerCase().includes(normalizedSearch));
  const selectedDrivers = drivers.filter(driver => selectedIds.includes(driver.id));
  const allVisibleSelected = visibleDrivers.length > 0 && visibleDrivers.every(driver => selectedIds.includes(driver.id));
  const selectedLabel = selectedDrivers.length === 0
    ? "Select drivers"
    : selectedDrivers.length <= 2
      ? selectedDrivers.map(driver => driver.full_name || "Driver").join(", ")
      : `${selectedDrivers[0].full_name || "Driver"} + ${selectedDrivers.length - 1} more`;

  const toggleDriver = (driverId: string) => {
    onChange(selectedIds.includes(driverId)
      ? selectedIds.filter(id => id !== driverId)
      : Array.from(new Set([...selectedIds, driverId])));
  };

  const toggleVisible = () => {
    onChange(allVisibleSelected
      ? selectedIds.filter(id => !visibleDrivers.some(driver => driver.id === id))
      : Array.from(new Set([...selectedIds, ...visibleDrivers.map(driver => driver.id)])));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled || !drivers.length}
          className="mt-2 min-h-11 w-full min-w-0 justify-between gap-2 bg-white px-3 text-left font-normal"
          aria-label={label}
          aria-expanded={open}
        >
          <span className="min-w-0 truncate">{drivers.length ? selectedLabel : "No company drivers found"}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22rem,calc(100vw-2rem))] overflow-hidden p-0">
        <div className="border-b border-slate-200 p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              autoFocus
              type="search"
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Search company drivers"
              aria-label={`Search ${label.toLowerCase()}`}
              className="min-h-10 pl-9"
            />
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-600">
            <span>{selectedIds.length} selected</span>
            <Button type="button" variant="ghost" size="sm" className="min-h-8 px-2 text-xs" onClick={toggleVisible} disabled={!visibleDrivers.length}>
              {allVisibleSelected ? "Clear shown" : "Select shown"}
            </Button>
          </div>
        </div>
        <div className="max-h-64 overflow-y-auto p-1" role="listbox" aria-label={`${label} options`}>
          {visibleDrivers.length ? visibleDrivers.map(driver => (
            <label key={driver.id} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-slate-700 hover:bg-slate-50">
              <input
                type="checkbox"
                className="h-4 w-4 shrink-0 accent-brand-primary"
                checked={selectedIds.includes(driver.id)}
                onChange={() => toggleDriver(driver.id)}
              />
              <span className="min-w-0 flex-1 truncate">{driver.full_name || "Driver"}</span>
              {selectedIds.includes(driver.id) && <Check className="h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />}
            </label>
          )) : (
            <p className="px-2 py-3 text-sm text-slate-600">No company drivers match “{search}”.</p>
          )}
        </div>
        <div className="border-t border-slate-200 px-3 py-2 text-[11px] leading-relaxed text-slate-500">
          Select one or more drivers for this {label.toLowerCase()}.
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function ServiceSittingsOperations({
  orderId,
  companyId,
  canEdit = false,
  onSaved,
  embedded = false,
  collectionMode = "summary",
}: {
  orderId: string;
  companyId: string;
  canEdit?: boolean;
  onSaved?: () => void;
  embedded?: boolean;
  collectionMode?: "edit" | "summary";
}) {
  const { withSlug } = useTenantHref();
  const editCollections = collectionMode === "edit";
  const uid = useId();
  const [rows, setRows] = useState<SittingOperations[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [returnPlan, setReturnPlan] = useState("final_collection");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { toast } = useToast();
  // The panel's own message sits at its top, often off screen when the team
  // clicks Save at the bottom, so a refused save also pops up as a toast.
  const saveFailed = (message: string) => {
    setError(message);
    toast({ title: "Schedule not saved", description: message, variant: "destructive" });
  };
  const [saved, setSaved] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");
  const [totalGuests, setTotalGuests] = useState(0);
  const [eventDate, setEventDate] = useState("");
  const [parentVenue, setParentVenue] = useState({ name: "", address: "", lat: null as number | null, lng: null as number | null });
  const [editableBooking, setEditableBooking] = useState(true);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const db = supabase as any;
      const results = await Promise.all([
        db.from("service_sittings").select("*").eq("order_id", orderId).eq("company_id", companyId).order("sequence_number"),
        db.from("driver_assignments").select("id,service_sitting_id,driver_id,assignment_type,status,scheduled_for").eq("order_id", orderId).eq("company_id", companyId),
        db.from("orders").select("event_date,event_time,guest_count,status,equipment_return_plan,equipment_return_method,delivery_fee,collection_fee,assigned_driver_id,secondary_driver_id,driver_id,venue_name,venue_address,venue_lat,venue_lng").eq("id", orderId).eq("company_id", companyId).single(),
        db.from("profiles").select("id,full_name,email,role,active_role").eq("company_id", companyId).or("is_active.is.null,is_active.eq.true").is("deleted_at", null).order("full_name"),
        db.from("equipment_bookings").select("id,quantity,service_sitting_sequence,status,equipment:equipment_id(name)").eq("order_id", orderId).neq("status", "cancelled"),
        db.from("order_items").select("id,item_name,quantity,description").eq("order_id", orderId).order("item_name"),
      ]);
      for (const result of results) if (result.error) throw result.error;
      const [sittings, assignments, order, pool, equipmentBookings, orderItems] = results;
      const profileRows = (pool.data || []) as RosterStaffProfile[];
      let driverDepartments: RosterDepartmentRow[] = [];
      if (profileRows.length) {
        const departmentResult = await db.from("user_departments").select("user_id,department").in("user_id", profileRows.map(profile => profile.id)).in("department", rosterDepartmentAliases("driver"));
        if (departmentResult.error) console.warn("Could not load driver department assignments:", departmentResult.error);
        else driverDepartments = departmentResult.data || [];
      }
      setReturnPlan(order.data.equipment_return_method === "waiter" ? "on_site_return"
        : order.data.equipment_return_method === "none" ? "client_return"
          : ["final_collection", "per_sitting_collection"].includes(order.data.equipment_return_plan)
            ? order.data.equipment_return_plan : "final_collection");
      setTotalGuests(Number(order.data.guest_count || 0));
      setEventDate(order.data.event_date);
      setParentVenue({ name: order.data.venue_name || "", address: order.data.venue_address || "", lat: order.data.venue_lat ?? null, lng: order.data.venue_lng ?? null });
      setEditableBooking(!["draft", "cancelled", "completed", "postponed"].includes(order.data.status));
      setDrivers(filterRosterStaff(profileRows, driverDepartments, "driver").map(profile => ({ id: profile.id, full_name: profile.full_name || "Driver" })));
      const source = sittings.data?.length ? sittings.data : [{ id: crypto.randomUUID(), sequence_number: 1, guest_count: order.data.guest_count, service_time: order.data.event_time || "", venue_name: null, venue_address: null, venue_lat: null, venue_lng: null, delivery_fee: order.data.delivery_fee, collection_fee: order.data.collection_fee }];
      const sittingGuests = source.map((s: any) => Number(s.guest_count || 0));
      const assignmentRows = (assignments.data || []) as any[];
      const equipmentRows = (equipmentBookings.data || []) as any[];
      const menuRows = (orderItems.data || []) as any[];
      const orderDeliveries = assignmentRows.filter((a: any) =>
        a.service_sitting_id === null && a.assignment_type === "delivery" && openTrip(a) && a.driver_id,
      );
      const zone = getPortalTimeSettings().timeZone;
      const pickupClock = new Intl.DateTimeFormat("en-GB", { timeZone: zone && isValidTimezone(zone) ? zone : DEFAULT_TENANT_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
      setRows(source.map((s: any, index: number) => {
        const sittingDeliveries = assignmentRows.filter((a: any) =>
          a.service_sitting_id === s.id && a.assignment_type === "delivery" && openTrip(a) && a.driver_id,
        );
        const deliveryDriverIds = sittingDeliveries.length
          ? sittingDeliveries.map((a: any) => a.driver_id)
          : index === 0
            ? orderDeliveries.length
              ? orderDeliveries.map((a: any) => a.driver_id)
              : [order.data.assigned_driver_id, order.data.secondary_driver_id, order.data.driver_id].filter(Boolean)
            : [];
        const savedPickups = assignmentRows.filter((a: any) => a.service_sitting_id === s.id && a.assignment_type === "collection" && !["cancelled", "rejected"].includes(a.status));
        const times = [...new Set<string>(savedPickups.map(a => a.scheduled_for).filter(at => at && Number.isFinite(Date.parse(at))))];
        const actual = times.length === 1 ? Object.fromEntries(pickupClock.formatToParts(new Date(times[0])).map(p => [p.type, p.value])) : null;
        const sittingCollections = assignmentRows.filter((a: any) =>
          a.service_sitting_id === s.id && a.assignment_type === "collection" && openTrip(a) && a.driver_id,
        ).map((a: any) => a.driver_id);
        const collectionDriverAutoDefault = editCollections && (!sittingCollections.length || sameDriverIds(sittingCollections, deliveryDriverIds));

        return {
          ...s,
          persisted: !!sittings.data?.length,
          service_time: s.service_time.slice(0, 5),
          kitchenReadyTime: s.kitchen_ready_time?.slice(0, 5) || "",
          dispatchTime: s.dispatch_time?.slice(0, 5) || "",
          returnDate: actual ? [actual.year, actual.month, actual.day].join("-") : s.return_date || order.data.event_date,
          returnTime: actual ? [actual.hour, actual.minute].join(":") : s.return_time?.slice(0, 5) || "",
          packingNotes: s.packing_notes || "",
          cleaningResetRequired: !!s.cleaning_reset_required,
          deliveryDriverIds,
          collectionDriverIds: collectionDriverAutoDefault ? deliveryDriverIds : sittingCollections,
          collectionDriverAutoDefault,
          delivery_fee: s.delivery_fee ?? 0,
          collection_fee: s.collection_fee ?? 0,
          equipmentItems: equipmentRows.filter((item: any) => Number(item.service_sitting_sequence) === Number(s.sequence_number) && item.equipment?.name)
            .map((item: any) => ({ id: item.id, name: item.equipment.name, quantity: Number(item.quantity || 0), sequence: Number(item.service_sitting_sequence) })),
          menuItems: menuRows.flatMap((item: any) => {
            const assignedSequence = menuLineSittingSequence(item);
            if (assignedSequence && assignedSequence !== Number(s.sequence_number)) return [];
            const quantity = assignedSequence ? Number(item.quantity || 0) : allocateSittingQuantities(Number(item.quantity || 0), sittingGuests)[index] || 0;
            return quantity > 0 ? [{ id: item.id, name: item.item_name, quantity }] : [];
          }),
        };
      }));
    } catch (e: any) { setError(e.message || "The sitting schedule could not be loaded. Please retry."); }
    finally { setLoading(false); }
  }, [orderId, companyId, canEdit, editCollections]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => onOrderUpdated(detail => {
    if (detail.source === "collection-assignment") void load();
  }, { orderId }), [load, orderId]);
  const edit = (id: string, patch: Partial<SittingOperations>) => { setRows(previous => previous.map(s => s.id === id ? { ...s, ...patch } : s)); setSaved(false); };
  const allocated = rows.reduce((sum, sitting) => sum + Number(sitting.guest_count || 0), 0);
  const requiresCollectionSetup = !editCollections && rows.some(row => !row.persisted);
  const mayEdit = canEdit && editableBooking && !requiresCollectionSetup;
  const namesForDrivers = (ids: string[]) => ids
    .map(id => drivers.find(driver => driver.id === id)?.full_name || "Assigned driver")
    .join(", ");
  const addSitting = () => {
    setRows(previous => {
      const existing = previous.length === 1 ? [{ ...previous[0], guest_count: Math.ceil(totalGuests / 2) }] : previous;
      return [...existing, { id: crypto.randomUUID(), sequence_number: existing.length + 1, guest_count: Math.max(1, totalGuests - existing.reduce((sum, sitting) => sum + sitting.guest_count, 0)), service_time: "", venue_name: null, venue_address: null, venue_lat: null, venue_lng: null, kitchenReadyTime: "", dispatchTime: "", returnDate: eventDate, returnTime: "", packingNotes: "", cleaningResetRequired: false, deliveryDriverIds: [], collectionDriverIds: [], persisted: false }];
    });
    setSaved(false);
  };
  async function save() {
    if (allocated !== totalGuests || rows.some(row => !row.service_time || row.guest_count < 1)) { saveFailed(`Set every service time and allocate exactly ${totalGuests} guests before saving.`); return; }
    // Name the exact missing field here; the database would otherwise refuse
    // the whole save with a general message and nobody gets assigned.
    for (const [index, row] of rows.entries()) {
      if (row.venue_address === "") { saveFailed(`Sitting ${row.sequence_number}: enter a separate address or choose the primary venue.`); return; }
      if (row.deliveryDriverIds.length && !(row.venue_address?.trim() || parentVenue.address.trim())) { saveFailed(`Sitting ${row.sequence_number}: enter a delivery address before assigning a driver.`); return; }
      const collection = returnPlan === "per_sitting_collection" || (returnPlan === "final_collection" && index === rows.length - 1);
      if (row.deliveryDriverIds.length && !row.dispatchTime) { saveFailed(`Sitting ${row.sequence_number}: set "Depart kitchen at" so the delivery driver has a trip time.`); return; }
      if (editCollections && collection && (!row.returnDate || !row.returnTime)) { saveFailed(`Sitting ${row.sequence_number}: set the equipment collection date and time, or change "Equipment returns".`); return; }
    }
    setSaving(true); setError(""); setSaved(false); setSaveNotice("");
    try {
      const submit = async (confirmDriverOverlap: boolean, confirmActiveWork: boolean): Promise<boolean> => {
        const response = await fetch(`/api/orders/${orderId}/service-plan`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sittings: rows, returnPlan, confirmDriverOverlap, confirmActiveWork, ...(!editCollections ? { preserveCollections: true } : {}) }) });
        const result = await response.json();
        if (response.status === 409 && result.confirmationRequired && result.confirmationType === "activeWork" && !confirmActiveWork) {
          const description = `${result.message || "Kitchen or service work has already started."}\n\nContinue with this schedule change? Started or completed kitchen batches keep their original quantities. Pending batches will be recalculated for the new guest split. A driver trip already underway must keep its current driver, time, and delivery address.`;
          if (window.confirm(description)) return submit(confirmDriverOverlap, true);
          setSaveNotice("Schedule unchanged. The new guest split and schedule were not saved.");
          toast({ title: "Schedule unchanged", description: "The new guest split and schedule were not saved." });
          return false;
        }
        if (response.status === 409 && result.confirmationRequired && !confirmDriverOverlap) {
          const description = `${result.message || "A selected driver already has another trip within 45 minutes."}\n\nYou can assign a driver to several sitting stops as one shared run. Confirm that the driver has capacity and the route timing allows each stop. Assign this schedule anyway?`;
          if (window.confirm(description)) return submit(true, confirmActiveWork);
          setSaveNotice("Schedule unchanged. Choose different drivers or times, or save again and confirm the shared run.");
          toast({ title: "Schedule unchanged", description: "Choose different drivers or times, or confirm the shared run when you save again." });
          return false;
        }
        if (!response.ok || !result.ok) throw new Error(result.error || result.message || "The sitting schedule could not be saved.");
        await load();
        setSaveNotice(result.notice || "Schedule saved. Kitchen batches and driver trips updated.");
        setSaved(true);
        toast({ title: "Schedule saved", description: result.notice || "Kitchen batches and driver trips updated." });
        emitOrderUpdated(orderId, "sitting-schedule", ["prep", "driver"]);
        onSaved?.();
        return true;
      };
      await submit(false, false);
    } catch (e: any) { saveFailed(e.message || "Please retry saving the schedule."); }
    finally { setSaving(false); }
  }
  if (loading && !rows.length) return <p className="text-sm text-slate-600" role="status">Loading service sittings…</p>;
  if (!canEdit && rows.length < 2 && !error) return null;
  const Panel = embedded ? "div" : "section";
  return <Panel className={embedded ? "min-w-0" : "min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"} aria-labelledby={embedded ? undefined : `${uid}-title`}>
    {!embedded && <h2 id={`${uid}-title`} className="text-base font-semibold text-slate-950 sm:text-lg">Service sittings &amp; trips</h2>}
    <p className={`${embedded ? "" : "mt-1 "}text-xs leading-relaxed text-slate-600 sm:text-sm`}>{mayEdit ? "Manage guest splits, service times, drivers and equipment returns under one booking." : "Review sitting details, drivers and equipment returns for this booking."}</p>
    {mayEdit && <div className="mt-4 flex flex-wrap items-center gap-3">
      {editCollections && rows.length < 12 && totalGuests > 1 && <Button type="button" variant="outline" disabled={saving || loading} onClick={addSitting}>{rows.length === 1 ? "Split into two sittings" : "Add sitting"}</Button>}
      <p role="status" className={`text-sm ${allocated === totalGuests ? "text-slate-600" : "font-medium text-red-800"}`}>{allocated} of {totalGuests} guests allocated</p>
    </div>}
    {!mayEdit && rows.length > 0 && <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900 sm:text-sm" role="status">
      {requiresCollectionSetup && canEdit ? <>Configure new sittings and their return plan in <Link className="font-medium underline" href={withSlug(adminOrderCollectionsHref(orderId))}>Collection assignment</Link> before changing delivery assignments.</> : !canEdit
        ? "This schedule is read-only. Switch to an administrator role to change sittings or addresses."
        : "This booking is closed or not active, so its sitting schedule is read-only."}
    </p>}
    {error && <div role="alert" className="mt-3 text-sm text-red-800">{error} <button type="button" className="underline underline-offset-4" onClick={() => void load()}>Reload saved schedule</button></div>}
    {!mayEdit && !!rows.length && (
      <div className="mt-3 space-y-3">
        {rows.length > 1 && <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 sm:px-4">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Equipment return plan</p>
          <p className="mt-0.5 text-xs font-medium text-slate-900 sm:text-sm">
            {returnPlan === "final_collection" ? "One collection after the final sitting" : returnPlan === "per_sitting_collection" ? "Separate collection after each sitting" : returnPlan === "on_site_return" ? "On-site team brings equipment back" : "Client returns equipment / nothing to collect"}
          </p>
        </div>}
        {rows.map((s, index) => {
          const collection = returnPlan === "per_sitting_collection" || (returnPlan === "final_collection" && index === rows.length - 1);
          const venueAddress = s.venue_address === "" ? "Separate address not set" : s.venue_address || parentVenue.address || "Venue not set";
          const contentsCount = (s.menuItems?.length || 0) + (s.equipmentItems?.length || 0);
          return (
            <article key={s.id} className="min-w-0 rounded-lg border border-slate-200 bg-white p-3 sm:p-4">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900">Sitting {s.sequence_number}</h3>
                  <p className="mt-0.5 text-xs text-slate-600">{s.guest_count} guests · {s.service_time ? formatClock(s.service_time.slice(0, 5)) : "Service time not set"}</p>
                </div>
                <p className="text-right text-xs tabular-nums text-slate-600">
                  Delivery R {Number(s.delivery_fee || 0).toFixed(2)}<br />Collection R {Number(s.collection_fee || 0).toFixed(2)}
                </p>
              </div>
              <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Venue</p>
                  <p className="mt-0.5 break-words text-xs font-medium text-slate-800">{s.venue_name || parentVenue.name || "Primary venue"}</p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-600">{venueAddress}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Kitchen and service</p>
                  <dl className="mt-1 grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
                    <dt className="text-slate-500">Kitchen ready</dt><dd className="font-medium text-slate-800">{s.kitchenReadyTime ? formatClock(s.kitchenReadyTime) : "Not set"}</dd>
                    <dt className="text-slate-500">Depart kitchen</dt><dd className="font-medium text-slate-800">{s.dispatchTime ? formatClock(s.dispatchTime) : "Not set"}</dd>
                  </dl>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Delivery drivers</p>
                  <p className="mt-0.5 break-words text-xs text-slate-700">{s.deliveryDriverIds.length ? namesForDrivers(s.deliveryDriverIds) : "Not assigned"}</p>
                </div>
                {collection && rows.length > 1 && (
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Equipment collection</p>
                    <p className="mt-0.5 text-xs text-slate-700">{s.returnDate ? formatDate(s.returnDate, { year: true }) : "Date not set"}{s.returnTime ? ` · ${formatClock(s.returnTime)}` : " · Time not set"}</p>
                    <p className="mt-0.5 break-words text-xs text-slate-700">{s.collectionDriverIds.length ? namesForDrivers(s.collectionDriverIds) : "No collection driver assigned"}</p>
                  </div>
                )}
              </div>
              {contentsCount > 0 && (
                <details className="mt-3 rounded-md border border-slate-200 bg-slate-50">
                  <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-700">
                    <span>Food and equipment ({contentsCount})</span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform open:rotate-180" />
                  </summary>
                  <div className="grid min-w-0 grid-cols-1 gap-3 border-t border-slate-200 px-3 py-2.5 sm:grid-cols-2">
                    {!!s.menuItems?.length && <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Food</p><ul className="mt-1 space-y-0.5 text-xs text-slate-700">{s.menuItems.map(item => <li key={item.id} className="break-words">{item.quantity} × {item.name}</li>)}</ul></div>}
                    {!!s.equipmentItems?.length && <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Equipment</p><ul className="mt-1 space-y-0.5 text-xs text-slate-700">{s.equipmentItems.map(item => <li key={item.id} className="break-words">{item.quantity} × {item.name}</li>)}</ul></div>}
                  </div>
                </details>
              )}
              {(s.cleaningResetRequired || s.packingNotes) && (
                <details className="mt-2 rounded-md border border-slate-200">
                  <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-700">Reset and packing notes<ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform open:rotate-180" /></summary>
                  <div className="space-y-2 border-t border-slate-200 px-3 py-2.5 text-xs text-slate-700">
                    <p>{s.cleaningResetRequired ? "Venue or equipment reset is required." : "No reset marked."}</p>
                    {s.packingNotes && <p className="break-words whitespace-pre-wrap">{s.packingNotes}</p>}
                  </div>
                </details>
              )}
            </article>
          );
        })}
      </div>
    )}
    {mayEdit && !!rows.length && <>
      {rows.some(row => row.equipmentItems?.length) && <p className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">Equipment listed on each sitting is the load for that stop. Shared equipment without a sitting assignment remains at the main venue; assign it to a sitting in the quote when it needs another address.</p>}
      <div className="mt-4 min-w-0 text-sm font-medium text-slate-900">
        <label htmlFor={`${uid}-equipment-return-plan`} className="block">Equipment returns</label>
        {editCollections ? <Select value={returnPlan} disabled={!mayEdit || saving} onValueChange={value => { setReturnPlan(value); setSaved(false); }}>
          <SelectTrigger id={`${uid}-equipment-return-plan`} className="mt-1 h-auto min-h-11 w-full min-w-0 whitespace-normal rounded-md border-slate-300 bg-white px-3 text-left text-base">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start" className="w-[var(--radix-select-trigger-width)]">
            <SelectItem value="final_collection">One collection after the final sitting</SelectItem>
            <SelectItem value="per_sitting_collection">Separate collection after each sitting</SelectItem>
            <SelectItem value="on_site_return">On-site team brings equipment back</SelectItem>
            <SelectItem value="client_return">Client returns equipment / nothing to collect</SelectItem>
          </SelectContent>
        </Select> : <div className="mt-1 text-sm text-slate-700"><p>{returnPlan === "final_collection" ? "One collection after the final sitting" : returnPlan === "per_sitting_collection" ? "Separate collection after each sitting" : returnPlan === "on_site_return" ? "On-site team brings equipment back" : "Client returns equipment / nothing to collect"}</p><Link href={withSlug(adminOrderCollectionsHref(orderId))} className="inline-block min-h-11 py-2 font-medium text-brand-primary underline">Manage collection assignment</Link></div>}
      </div>
      <p className="mt-3 text-xs text-slate-600">If a driver is assigned to several stops at nearby times, saving will ask whether those stops are one planned shared route.</p>
      <div className="mt-5 divide-y divide-slate-200">{rows.map((s, index) => {
        const collection = returnPlan === "per_sitting_collection" || (returnPlan === "final_collection" && index === rows.length - 1);
        const driverPicker = (leg: "delivery" | "collection") => {
          const key = leg === "delivery" ? "deliveryDriverIds" : "collectionDriverIds";
          const label = leg === "delivery" ? "delivery drivers" : "collection drivers";
          return <fieldset disabled={!mayEdit || saving} className="mt-3 min-w-0">
            <legend className="text-sm font-semibold text-slate-900">{leg === "delivery" ? "Delivery drivers" : "Collection drivers"}</legend>
            {canEdit ? <DriverMultiSelect
              drivers={drivers}
              selectedIds={s[key]}
              disabled={!mayEdit || saving}
              label={label}
              onChange={ids => {
                if (leg === "delivery") {
                  const followsDelivery = editCollections && (s.collectionDriverAutoDefault
                    || sameDriverIds(s.collectionDriverIds, s.deliveryDriverIds));
                  edit(s.id, {
                    deliveryDriverIds: ids,
                    ...(followsDelivery ? { collectionDriverIds: ids, collectionDriverAutoDefault: true } : {}),
                  });
                } else {
                  edit(s.id, { collectionDriverIds: ids, collectionDriverAutoDefault: false });
                }
              }}
            /> : <p className="mt-1 break-words text-sm text-slate-700">{s[key].length ? s[key].map(id => drivers.find(d => d.id === id)?.full_name || "Assigned driver").join(", ") : "Not assigned yet"}</p>}
            {leg === "collection" && canEdit && <p className="mt-1 text-xs text-slate-600">Defaults to the delivery driver. Select another driver here if needed.</p>}
          </fieldset>;
        };
        return <article key={s.id} className="min-w-0 py-5 first:pt-0">
          <h3 className="text-base font-semibold text-slate-950">Sitting {s.sequence_number} · {s.guest_count} guests{s.service_time ? ` · ${formatClock(s.service_time.slice(0, 5))}` : " · Set service time"}</h3>
          <p className="mt-1 text-xs text-slate-600">Delivery fee on one invoice: R {Number(s.delivery_fee || 0).toFixed(2)} · Collection fee: R {Number(s.collection_fee || 0).toFixed(2)}</p>
          {!!s.equipmentItems?.length && <div className="mt-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"><p className="font-medium text-slate-800">Equipment for this stop</p><ul className="mt-1 space-y-0.5 text-slate-700">{s.equipmentItems.map(item => <li key={item.id}>{item.quantity} × {item.name}</li>)}</ul></div>}
          {!!s.menuItems?.length && <div className="mb-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"><p className="font-medium text-slate-800">Food for this sitting</p><ul className="mt-1 space-y-0.5 text-slate-700">{s.menuItems.map(item => <li key={item.id}>{item.quantity} × {item.name}</li>)}</ul></div>}
          <fieldset disabled={!mayEdit || saving} className="mt-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-sm text-slate-700">Office / venue name<Input maxLength={200} value={s.venue_name || ""} placeholder={parentVenue.name || "e.g. Cape Town office"} onChange={e => edit(s.id, { venue_name: e.target.value || null })} className="mt-1 text-base" /></label>
            <div className="min-w-0 text-sm text-slate-700">
              <label className="mb-1 flex min-h-8 items-center gap-2 font-medium"><input type="checkbox" checked={s.venue_address == null} onChange={e => edit(s.id, e.target.checked ? { venue_address: null, venue_lat: null, venue_lng: null } : { venue_address: "", venue_lat: null, venue_lng: null })} />Use primary venue address</label>
              {s.venue_address == null
                ? <p className="text-xs text-slate-600">{parentVenue.address || "Primary venue address not set"}</p>
                : <><label htmlFor={`${uid}-venue-${s.id}`} className="mb-1 block">Sitting {s.sequence_number} delivery address</label><AddressAutocomplete id={`${uid}-venue-${s.id}`} value={s.venue_address} placeholder="Search this office address..." countryCode="za" disabled={!mayEdit || saving} onChange={pick => edit(s.id, { venue_address: pick.address || "", venue_lat: pick.lat, venue_lng: pick.lng })} hint="Choose a separate address for this sitting." /></>}
            </div>
            <p className="text-xs text-slate-500 sm:col-span-2">Effective delivery address: {s.venue_address === "" ? "Enter a separate address" : s.venue_address || parentVenue.address || "Not set"}</p>
          </fieldset>
          <fieldset disabled={!mayEdit || saving} className="mt-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-sm text-slate-700">Sitting {s.sequence_number} guests<Input type="number" min={1} max={totalGuests} step={1} value={s.guest_count || ""} onChange={e => edit(s.id, { guest_count: Number(e.target.value) })} className="mt-1 text-base" /></label>
            <label className="min-w-0 text-sm text-slate-700">Sitting {s.sequence_number} service time<Input type="time" value={s.service_time} onChange={e => edit(s.id, { service_time: e.target.value })} className="mt-1 min-w-0 text-base" /></label>
            <label className="min-w-0 text-sm text-slate-700">Kitchen ready by<Input type="time" value={s.kitchenReadyTime} onChange={e => edit(s.id, { kitchenReadyTime: e.target.value })} className="mt-1 min-w-0 text-base" /></label>
            <label className="min-w-0 text-sm text-slate-700">Depart kitchen at<Input type="time" value={s.dispatchTime} onChange={e => edit(s.id, { dispatchTime: e.target.value })} className="mt-1 min-w-0 text-base" /></label>
          </fieldset>
          {driverPicker("delivery")}
          {collection && editCollections && <>
            <fieldset disabled={!mayEdit || saving} className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="min-w-0 text-sm text-slate-700">Equipment collection date<Input type="date" value={s.returnDate} onChange={e => edit(s.id, { returnDate: e.target.value })} className="mt-1 min-w-0 text-base" /></label>
              <label className="min-w-0 text-sm text-slate-700">Equipment collection time<Input type="time" value={s.returnTime} onChange={e => edit(s.id, { returnTime: e.target.value })} className="mt-1 min-w-0 text-base" /></label>
            </fieldset>
            {driverPicker("collection")}
          </>}
          {collection && !editCollections && <div className="mt-4 rounded-md bg-slate-50 p-3 text-sm text-slate-700"><p className="font-medium">Saved collection assignment</p><p>{s.returnDate ? formatDate(s.returnDate, { year: true }) : "Date not set"}{s.returnTime ? ` · ${formatClock(s.returnTime)}` : " · Time not set"}</p><p>{s.collectionDriverIds.length ? namesForDrivers(s.collectionDriverIds) : "Collection driver not assigned"}</p><p className="mt-1 text-xs">Change the return person, date and time in Collection assignment.</p></div>}
          {!collection && <p className="mt-3 text-sm text-slate-600">{returnPlan === "final_collection" ? "Equipment stays on site until the final sitting collection." : "No driver collection for this sitting."}</p>}
          <fieldset disabled={!mayEdit || saving} className="mt-3 space-y-3">
            <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-brand-primary" checked={s.cleaningResetRequired} onChange={e => edit(s.id, { cleaningResetRequired: e.target.checked })} />Venue / equipment reset needed between sittings</label>
            <label className="block text-sm text-slate-700">Packing &amp; reset instructions<textarea maxLength={2000} value={s.packingNotes} onChange={e => edit(s.id, { packingNotes: e.target.value })} className="mt-1 block min-h-20 w-full rounded-md border border-slate-300 p-3 text-base" /></label>
          </fieldset>
          {editCollections && mayEdit && !s.persisted && index > 0 && index === rows.length - 1 && <Button type="button" variant="outline" className="mt-3" disabled={saving} onClick={() => { setRows(previous => previous.length === 2 ? [{ ...previous[0], guest_count: totalGuests }] : previous.slice(0, -1)); setSaved(false); }}>Remove unsaved sitting</Button>}
        </article>;
      })}</div>
      {mayEdit && <div className="flex flex-wrap items-center gap-3"><Button type="button" disabled={saving || loading || allocated !== totalGuests} onClick={() => void save()}>{saving ? "Saving schedule…" : "Save sitting schedule"}</Button>{saved && <p className="text-sm text-green-800" role="status">{saveNotice}</p>}{error && <p className="text-sm font-medium text-red-800">Not saved: {error}</p>}</div>}
    </>}
  </Panel>;
}
