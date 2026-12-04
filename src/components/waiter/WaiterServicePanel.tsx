import { WaiterEventNotes } from "@/components/waiter/WaiterEventNotes";
import { WaiterPhaseRow as PhaseRow } from "@/components/waiter/WaiterPhaseRow";
/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * WTR-A: Waiter / on-site server service panel.
 *
 * Renders on /team-portal/waiter/dashboard, and also inside the
 * driver dashboard for users who hold both roles. Shows the user's
 * assigned events for today + a 4-phase service tracker per event:
 *
 *   setup_started -> guests_arrived -> service_started -> service_ended
 *
 * Each phase is a single tap and stamps a timestamp on event_attendance.
 * An "I'm here" arrival button precedes the phases; a "Service complete"
 * button at the end (after service_ended) closes the row with
 * event_complete_at.
 *
 * Equipment-back-to-kitchen helper at the bottom of each card lets
 * the waiter signal "I'm bringing these back today" vs "next day"
 * so cleaning knows when to expect items.
 */

import { formatClock } from "@/lib/portalTime";
import { useState, useEffect, useCallback, useRef } from "react";
import { WaiterPhaseConfirmation } from "@/components/waiter/WaiterPhaseConfirmation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  ChefHat, Users, MapPin, Clock, CheckCircle2, Sparkles, Truck,
  Loader2, PartyPopper, Package, MessageSquareText, Calendar as CalendarIcon,
  ExternalLink,
} from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { captureException } from "@/lib/observability";
import { useTenantHref } from "@/lib/tenantUrl";
import { toLocalISO } from "@/lib/localDate";
import { staffOrderHref } from "@/lib/orderUrls";
import { orderDisplayName } from "@/lib/orderDisplayName";
import { waiterWorkClockPatch } from "@/lib/waiterWorkClock";
import { EquipmentReturnDialog } from "@/components/equipment/EquipmentReturnDialog";
import { EQUIPMENT_RETURN_ADMIN_ROLES, EQUIPMENT_RETURN_OPTIONS, resolveEquipmentReturn } from "@/lib/equipmentReturn";
import type { ReturnDamage } from "@/services/equipmentReturnService";
import {
  beginRoleClock,
  endCurrentRoleClock,
  promptForRoleHandoffNote,
  promptForWorkNote,
  saveRoleHandoffNote,
} from "@/services/roleClockService";

const ROUTE = "/team-portal/waiter/dashboard";

type Phase =
  | "arrived_at"
  | "setup_started_at"
  | "guests_arrived_at"
  | "service_started_at"
  | "service_ended_at"
  | "event_complete_at"
  | "equipment_returned_at";

interface AssignedOrder {
  equipment_return_method?: string | null;
  collection_next_day?: boolean | null;
  requires_waiter?: boolean | null;
  waiter_service_required?: boolean | null;
  id: string;
  order_number: string | null;
  event_name: string | null;
  event_date: string;
  event_time: string | null;
  venue_name: string | null;
  venue_address: string | null;
  guest_count: number | null;
  client_name: string | null;
  status: string;
}

interface Attendance {
  id: string;
  order_id: string;
  arrived_at: string | null;
  setup_started_at: string | null;
  guests_arrived_at: string | null;
  service_started_at: string | null;
  service_ended_at: string | null;
  event_complete_at: string | null;
  equipment_returned_at: string | null;
  work_started_at?: string | null;
  work_ended_at?: string | null;
  notes: string | null;
}

/** Counts the waiter dashboard shows as stat tiles. */
export interface WaiterServiceSummary {
  loading: boolean;
  failed: boolean;
  /** Assigned events in the next 48 hours. */
  events: number;
  today: number;
  guests: number;
  /** Events whose service is marked complete. */
  completed: number;
}

export function WaiterServicePanel({ onSummary }: { onSummary?: (summary: WaiterServiceSummary) => void } = {}) {
  const { user } = useAuth();
  const { withSlug } = useTenantHref();
  const { toast } = useToast();
  const [orders, setOrders] = useState<AssignedOrder[]>([]);
  const [attendance, setAttendance] = useState<Record<string, Attendance>>({});
  const [loading, setLoading] = useState(true);
  // Command-centre standard: a failed load must never render as the
  // "No events to staff" empty state - that reads as a day off when
  // the waiter may actually have three events.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingPhase, setSavingPhase] = useState<{ orderId: string; phase: Phase } | null>(null);
  const phaseInFlight = useRef(false);
  const [pendingPhase, setPendingPhase] = useState<{ order: AssignedOrder; phase: Phase } | null>(null);
  // Order whose "Equipment returned" check is open (damage / missing items).
  const [returnFor, setReturnFor] = useState<AssignedOrder | null>(null);
  const noteInFlight = useRef(false);
  const [savingNote, setSavingNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user?.company_id || !user?.id) return;
    setLoading(true);
    setLoadError(null);
    try {
      const today = toLocalISO(new Date());
      const horizon = new Date();
      horizon.setDate(horizon.getDate() + 2);
      const horizonIso = toLocalISO(horizon);
      // Past events stay listed while this waiter still owes the
      // equipment return (they may bring it back the next day, or come
      // here from an overdue reminder). Filtered below.
      const lookback = new Date();
      lookback.setDate(lookback.getDate() - 7);
      const lookbackIso = toLocalISO(lookback);
      const attendanceQuery = (supabase as any)
        .from("event_attendance")
        .select("id, order_id, arrived_at, setup_started_at, guests_arrived_at, service_started_at, service_ended_at, event_complete_at, equipment_returned_at, notes, work_started_at, work_ended_at")
        .eq("company_id", user.company_id)
        .eq("waiter_id", user.id);
      // The compatibility lookup does not depend on the attendance rows;
      // request it alongside them to remove one network wait from the queue.
      const legacyOrdersQuery = (supabase as any)
        .from("orders")
        .select("id, order_number, event_name, event_date, event_time, venue_name, venue_address, guest_count, client_name, status, equipment_return_method, collection_next_day, requires_waiter, waiter_service_required")
        .eq("company_id", user.company_id)
        .eq("assigned_driver_id", user.id)
        .gte("event_date", lookbackIso)
        .lte("event_date", horizonIso)
        .or("requires_waiter.eq.true,waiter_service_required.eq.true")
        .in("status", ["confirmed", "preparing", "ready", "in_transit", "delivered", "completed"])
        .order("event_date", { ascending: true });
      const [{ data: attRows, error: attErr }, { data: legacyDriverServiceOrders }] = await Promise.all([
        attendanceQuery,
        legacyOrdersQuery,
      ]);
      if (attErr) throw attErr;

      const attendanceByOrder: Record<string, Attendance> = {};
      const attendanceOrderIds = new Set<string>();
      (attRows || []).forEach((a: any) => {
        attendanceByOrder[a.order_id] = a as Attendance;
        attendanceOrderIds.add(a.order_id);
      });

      const orderMap = new Map<string, AssignedOrder>();
      if (attendanceOrderIds.size > 0) {
        const { data: assignedOrders, error: assignedErr } = await (supabase as any)
          .from("orders")
          .select("id, order_number, event_name, event_date, event_time, venue_name, venue_address, guest_count, client_name, status, equipment_return_method, collection_next_day, requires_waiter, waiter_service_required")
          .eq("company_id", user.company_id)
          .in("id", Array.from(attendanceOrderIds))
          .gte("event_date", lookbackIso)
          .lte("event_date", horizonIso)
          .in("status", ["confirmed", "preparing", "ready", "in_transit", "delivered", "completed"])
          .order("event_date", { ascending: true });
        if (assignedErr) throw assignedErr;
        (assignedOrders || []).forEach((order: any) => orderMap.set(order.id, order as AssignedOrder));
      }

      // Compatibility: older waiter jobs were implied by a driver
      // assignment plus requires_waiter before event_attendance became
      // the canonical assignment table.
      (legacyDriverServiceOrders || []).forEach((order: any) => {
        if (!orderMap.has(order.id)) orderMap.set(order.id, order as AssignedOrder);
      });

      const nextOrders = Array.from(orderMap.values()).sort((a, b) =>
        `${a.event_date} ${a.event_time || ""}`.localeCompare(`${b.event_date} ${b.event_time || ""}`),
      );
      // Upcoming / today's events, plus past ones whose equipment the
      // waiter still has to bring back.
      const shownOrders = nextOrders.filter((o) =>
        o.event_date >= today
        || (resolveEquipmentReturn(o) === "waiter"
          && !!attendanceByOrder[o.id]
          && !attendanceByOrder[o.id].equipment_returned_at));
      nextOrders.length = 0;
      nextOrders.push(...shownOrders);
      const visibleIds = new Set(nextOrders.map((o) => o.id));
      const visibleAttendance: Record<string, Attendance> = {};
      for (const [orderId, row] of Object.entries(attendanceByOrder)) {
        if (visibleIds.has(orderId)) visibleAttendance[orderId] = row;
      }
      setOrders(nextOrders);
      setAttendance(visibleAttendance);
    } catch (e: any) {
      captureException(e, { tags: { route: ROUTE, step: "loadWaiterAssignments", companyId: user.company_id } });
      setLoadError(e?.message || "We couldn't load your service queue.");
    } finally {
      setLoading(false);
    }
  }, [user?.company_id, user?.id]);

  useEffect(() => { load(); }, [load]);

  // Report counts to the page (waiter dashboard tiles). Display only.
  useEffect(() => {
    if (!onSummary) return;
    const today = toLocalISO(new Date());
    onSummary({
      loading,
      failed: Boolean(loadError),
      events: orders.length,
      today: orders.filter((o) => o.event_date === today).length,
      guests: orders.reduce((sum, o) => sum + (Number(o.guest_count) || 0), 0),
      completed: orders.filter((o) => Boolean(attendance[o.id]?.event_complete_at)).length,
    });
  }, [onSummary, loading, loadError, orders, attendance]);

  // WTR-A: realtime sub on event_attendance so a stamp from another
  // device (admin override / shared tablet) updates this UI live.
  useEffect(() => {
    if (!user?.company_id || !user?.id) return;
    const channel = supabase
      .channel(`waiter-attendance:${user.id}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes",
        { event: "*", schema: "public", table: "event_attendance", filter: `waiter_id=eq.${user.id}` },
        () => load(),
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user?.company_id, user?.id, load]);

  /** Stamps one phase; resolves true when it saved. */
  const stampPhase = async (orderId: string, phase: Phase): Promise<boolean> => {
    if (!user?.id || !user?.company_id || phaseInFlight.current) return false;
    phaseInFlight.current = true;
    setSavingPhase({ orderId, phase });
    try {
      const { data: latest, error: clockReadError } = await (supabase as any).from("event_attendance")
        .select("id,order_id,arrived_at,setup_started_at,guests_arrived_at,service_started_at,service_ended_at,event_complete_at,equipment_returned_at,work_started_at,work_ended_at,notes")
        .eq("company_id", user.company_id).eq("waiter_id", user.id).eq("order_id", orderId).maybeSingle();
      if (clockReadError) throw clockReadError;
      const existing: Attendance | undefined = latest || undefined;
      if (existing?.[phase]) {
        toast({ title: "Already recorded", description: "The original timestamp has been kept." });
        return true;
      }
      const previous: Partial<Record<Phase, Phase>> = {
        setup_started_at: "arrived_at", guests_arrived_at: "setup_started_at",
        service_started_at: "guests_arrived_at", service_ended_at: "service_started_at",
        event_complete_at: "service_ended_at", equipment_returned_at: "event_complete_at",
      };
      const required = previous[phase];
      if (required && !existing?.[required]) throw new Error(`Record "${PHASE_LABELS[required]}" first.`);
      const nowIso = new Date().toISOString();
      // A waiter may open an event after arrival was already stamped by an
      // admin/shared tablet. Claim the role on every service phase so the
      // same person's driver/kitchen/cleaning clock is still closed at the
      // real first waiter action, not only when they tap "On site".
      if (phase !== "equipment_returned_at" && !existing?.work_ended_at) {
        const roleClock = await beginRoleClock({ companyId: user.company_id, userId: user.id, role: "waiter", orderId, startedAt: nowIso });
        if (roleClock.closed.length > 0) {
          await saveRoleHandoffNote(roleClock.closed, await promptForRoleHandoffNote(roleClock.closed, "waiter"));
        }
      }
      const phasePayload = {
        [phase]: nowIso,
        ...waiterWorkClockPatch(phase, existing, nowIso),
      };
      if (existing) {
        const { data: saved, error } = await (supabase as any)
          .from("event_attendance")
          .update(phasePayload)
          .eq("id", existing.id)
          .eq("company_id", user.company_id).eq("waiter_id", user.id)
          .is(phase, null)
          .select("id");
        if (error) throw error;
        if (!saved?.length) {
          await load();
          throw new Error("This step changed on another device. Review its saved time before trying again.");
        }
      } else {
        const { error } = await (supabase as any)
          .from("event_attendance")
          .insert({
            company_id: user.company_id,
            order_id: orderId,
            waiter_id: user.id,
            ...phasePayload,
          });
        if (error) throw error;
      }
      if (phase === "event_complete_at") {
        const note = await promptForWorkNote("What did you complete during this waiter service?", "Waiter service completed; no additional note supplied.");
        try {
          await endCurrentRoleClock({ companyId: user.company_id, userId: user.id, role: "waiter", endedAt: nowIso, note });
          await (supabase as any).from("event_attendance")
            .update({ work_end_note: note })
            .eq("company_id", user.company_id).eq("order_id", orderId).eq("waiter_id", user.id);
        } catch (roleErr) {
          console.warn("[WaiterServicePanel] role clock-out note failed:", roleErr);
        }
      }
      toast({ title: PHASE_LABELS[phase], description: "Stamped now" });

      // Communication: the office was previously never told when a waiter
      // ran an event - tapping "Event complete" pinged nobody and (unlike
      // the driver flow) doesn't flip the order status. Broadcast the
      // milestone phases to admins/owner so they know service is
      // progressing / done. Best-effort + dedup; never fails the stamp.
      // "Equipment returned" is announced by equipmentReturnService (with
      // the count and who brought it back), so it is not repeated here.
      const MILESTONE_PHASES: Phase[] = [
        "arrived_at", "service_started_at", "event_complete_at",
      ];
      if (MILESTONE_PHASES.includes(phase)) {
        try {
          const ord = orders.find((o) => o.id === orderId);
          const label = ord ? orderDisplayName(ord as any) : "an event";
          const who = (user as any)?.full_name || (user as any)?.email || "A waiter";
          const { notificationService } = await import("@/services/notificationService");
          await notificationService.broadcastNotification({
            companyId: user.company_id,
            type: "waiter_service_update",
            title: `${PHASE_LABELS[phase]} - ${label}`,
            message: `${who} marked "${PHASE_LABELS[phase]}" for ${label}.`,
            targetRoles: [...EQUIPMENT_RETURN_ADMIN_ROLES] as any,
            priority: phase === "event_complete_at" ? "high" : "normal",
            relatedEntityType: "order",
            relatedEntityId: orderId,
            dedup: true,
            dedupWindowMinutes: 10,
          } as any, supabase);
        } catch (notifyErr) {
          console.warn("[WaiterServicePanel] milestone notify failed:", notifyErr);
        }
      }

      load();
      return true;
    } catch (e: any) {
      captureException(e, { tags: { route: ROUTE, step: "stampPhase", phase, orderId, companyId: user.company_id } });
      toast({ title: "Could not save", description: e?.message ?? "Unknown error", variant: "destructive" });
      return false;
    } finally {
      phaseInFlight.current = false;
      setSavingPhase(null);
    }
  };

  // Waiter-run jobs have no collection trip: the waiter brings the gear
  // back, so this does what the driver's "Equipment back at base" does -
  // records damage against the waiter, frees the bookings and tells
  // cleaning. The time stamp is saved first; the return follows only if
  // it saved.
  const confirmEquipmentReturn = async (orderId: string, damages: ReturnDamage[]) => {
    if (!user?.id) return;
    const saved = await stampPhase(orderId, "equipment_returned_at");
    if (!saved) throw new Error("Could not save the return. Try again.");
    const { equipmentReturnService } = await import("@/services/equipmentReturnService");
    const r = await equipmentReturnService.returnOrderEquipment({ orderId, responsibleUserId: user.id, damages });
    toast({
      title: "Equipment back at base",
      description: damages.length
        ? `${r.damagesRecorded} problem${r.damagesRecorded === 1 ? "" : "s"} recorded. Cleaning team notified.`
        : "Everything returned. Cleaning team notified.",
    });
  };

  const saveNote = async (orderId: string, draft: string): Promise<boolean> => {
    if (!user?.id || !user?.company_id || noteInFlight.current) return false;
    noteInFlight.current = true;
    setSavingNote(orderId);
    try {
      const existing = attendance[orderId];
      let result: any;
      if (existing) {
        let update = (supabase as any).from("event_attendance")
          .update({ notes: draft.trim() || null }).eq("id", existing.id)
          .eq("company_id", user.company_id).eq("waiter_id", user.id);
        update = existing.notes === null ? update.is("notes", null) : update.eq("notes", existing.notes);
        result = await update.select("*").maybeSingle();
        if (!result.error && !result.data) throw new Error("This note changed on another device. Refresh and review the latest note before saving your draft.");
      } else {
        result = await (supabase as any).from("event_attendance").insert({
          company_id: user.company_id, order_id: orderId, waiter_id: user.id, notes: draft.trim() || null,
        }).select("*").single();
      }
      if (result.error) throw result.error;
      setAttendance((current) => ({ ...current, [orderId]: result.data as Attendance }));
      toast({ title: "Notes saved" });
      return true;
    } catch (e: any) {
      captureException(e, { tags: { route: ROUTE, step: "saveNote", orderId, companyId: user.company_id } });
      toast({ title: "Could not save notes", description: e?.message, variant: "destructive" });
      return false;
    } finally {
      noteInFlight.current = false;
      setSavingNote(null);
    }
  };

  if (loading) {
    return (
      <Card className="border-0 shadow-md">
        <CardContent className="flex items-center justify-center py-10 text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading service queue...
        </CardContent>
      </Card>
    );
  }

  if (loadError) {
    return (
      <Card className="border-0 shadow-md">
        <CardContent className="py-6">
          <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-4 text-center dark:border-rose-900 dark:bg-rose-950/30">
            <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">Couldn&apos;t load your service queue</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{loadError}</p>
            <Button size="sm" variant="outline" className="mt-3" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (orders.length === 0) {
    return (
      <Card className="border-0 shadow-md">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ChefHat className="w-5 h-5 text-brand-primary" />
            Your service events
            <span className="ml-auto text-xs font-normal text-slate-500 dark:text-slate-400">Next 48 hours</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center py-8 text-slate-500 dark:text-slate-400">
            <PartyPopper className="w-10 h-10 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">No events assigned yet</p>
            <p className="text-xs mt-1">When the office puts you on an event in the next 48 hours, it shows up here with the venue, time and order brief.</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-0 shadow-md">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ChefHat className="w-5 h-5 text-brand-primary" />
          Your service events
          <Badge variant="outline" className="ml-auto text-[10px]">{orders.length}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {orders.map((o) => {
          const a = attendance[o.id];
          return (
            <Card key={o.id} className="border-slate-200">
              <CardContent className="p-3 sm:p-4 space-y-3">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    {/* ODOC G.5: tap event title to open the full
                        order doc with service team section auto-
                        expanded - venue contact, allergens,
                        dietary, briefing live there. */}
                    <Link
                      href={withSlug(staffOrderHref(o.id, "waiter"))}
                      className="text-sm font-semibold text-slate-900 truncate hover:text-brand-primary hover:underline inline-flex items-center gap-1"
                    >
                      {orderDisplayName(o)}
                      <ExternalLink className="w-3 h-3 flex-shrink-0" />
                    </Link>
                    <div className="text-xs text-slate-600 mt-0.5 space-y-0.5">
                      <p className="flex items-center gap-1">
                        <CalendarIcon className="w-3 h-3 text-slate-400" />
                        {new Date(o.event_date).toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short" })}
                        {o.event_time && <span> · {formatClock(o.event_time)}</span>}
                      </p>
                      {o.venue_name && (
                        <p className="flex items-center gap-1 truncate">
                          <MapPin className="w-3 h-3 text-slate-400" />
                          {o.venue_name}
                        </p>
                      )}
                      {o.guest_count != null && (
                        <p className="flex items-center gap-1">
                          <Users className="w-3 h-3 text-slate-400" />
                          {o.guest_count} guest{o.guest_count === 1 ? "" : "s"}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge variant="outline" className={a?.event_complete_at ? "border-emerald-200 bg-emerald-50 text-xs text-emerald-800" : "bg-slate-50 text-xs text-slate-700"}>
                      {a?.event_complete_at ? "Service complete" : a?.arrived_at ? "Service in progress" : "Awaiting arrival"}
                    </Badge>
                    <span className="text-xs capitalize text-slate-500">Order: {o.status.replace(/_/g, " ")}</span>
                  </div>
                </div>

                {/* Phase tracker. Each row collapses to a chip with the
                    timestamp once stamped. Confirm the event and action
                    before recording a new milestone. */}
                <div className="space-y-1 rounded-xl border border-slate-200 p-2 dark:border-slate-700">
                  <div className="mb-2 px-3 pt-2">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Service progress</h4>
                    <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-400">Review the next step before saving. Completed steps show their recorded time.</p>
                  </div>
                  <PhaseRow label="On-site" iconKey="arrived" stampedAt={a?.arrived_at} disabled={!!savingPhase || !!a?.arrived_at} loading={savingPhase?.orderId === o.id && savingPhase.phase === "arrived_at"} onStamp={() => setPendingPhase({ order: o, phase: "arrived_at" })} />
                  <PhaseRow label="Setup started" iconKey="setup" stampedAt={a?.setup_started_at} disabled={!!savingPhase || !a?.arrived_at || !!a?.setup_started_at} loading={savingPhase?.orderId === o.id && savingPhase.phase === "setup_started_at"} onStamp={() => setPendingPhase({ order: o, phase: "setup_started_at" })} />
                  <PhaseRow label="Guests arrived" iconKey="guests" stampedAt={a?.guests_arrived_at} disabled={!!savingPhase || !a?.setup_started_at || !!a?.guests_arrived_at} loading={savingPhase?.orderId === o.id && savingPhase.phase === "guests_arrived_at"} onStamp={() => setPendingPhase({ order: o, phase: "guests_arrived_at" })} />
                  <PhaseRow label="Service started" iconKey="service" stampedAt={a?.service_started_at} disabled={!!savingPhase || !a?.guests_arrived_at || !!a?.service_started_at} loading={savingPhase?.orderId === o.id && savingPhase.phase === "service_started_at"} onStamp={() => setPendingPhase({ order: o, phase: "service_started_at" })} />
                  <PhaseRow label="Service ended" iconKey="ended" stampedAt={a?.service_ended_at} disabled={!!savingPhase || !a?.service_started_at || !!a?.service_ended_at} loading={savingPhase?.orderId === o.id && savingPhase.phase === "service_ended_at"} onStamp={() => setPendingPhase({ order: o, phase: "service_ended_at" })} />
                  <PhaseRow label="Event complete" iconKey="complete" stampedAt={a?.event_complete_at} disabled={!!savingPhase || !a?.service_ended_at || !!a?.event_complete_at} loading={savingPhase?.orderId === o.id && savingPhase.phase === "event_complete_at"} onStamp={() => setPendingPhase({ order: o, phase: "event_complete_at" })} primary />
                </div>

                {/* Who brings the equipment back on this job. */}
                <p className="text-[11px] text-slate-600 flex items-center gap-1">
                  <Package className="w-3 h-3" />
                  <span><span className="font-semibold">Equipment return:</span> {EQUIPMENT_RETURN_OPTIONS[resolveEquipmentReturn(o)].responsible}</span>
                </p>

                {/* Equipment return signal - only when the waiter is the one
                    bringing the gear back. A driver collection trip or a
                    client return handles it otherwise. */}
                {resolveEquipmentReturn(o) === "waiter" && a?.event_complete_at && !a?.equipment_returned_at && (
                  <div className="flex items-center justify-between gap-2 p-2 rounded-md bg-amber-50 border border-amber-200">
                    <p className="text-xs text-amber-800 flex items-center gap-1">
                      <Package className="w-3 h-3" />
                      Bringing equipment back?
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setReturnFor(o)}
                      disabled={savingPhase?.orderId === o.id && savingPhase.phase === "equipment_returned_at"}
                      className="h-7 text-xs border-brand-primary/30 text-brand-primary hover:bg-brand-primary/10"
                    >
                      Equipment returned
                    </Button>
                  </div>
                )}
                {a?.equipment_returned_at && (
                  <p className="text-[11px] text-brand-primary flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    Equipment returned {new Date(a.equipment_returned_at).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}
                  </p>
                )}

                <WaiterEventNotes
                  savedNote={a?.notes}
                  storageKey={`waiter-note:${user?.company_id}:${user?.id}:${o.id}`}
                  busy={!!savingNote}
                  onSave={(draft) => saveNote(o.id, draft)}
                />
              </CardContent>
            </Card>
          );
        })}
      </CardContent>
      {pendingPhase && <WaiterPhaseConfirmation
        key={`${pendingPhase.order.id}:${pendingPhase.phase}`}
        label={PHASE_LABELS[pendingPhase.phase]}
        eventName={`${pendingPhase.order.order_number || "Event"} - ${orderDisplayName(pendingPhase.order as any)}`}
        eventWhen={`${pendingPhase.order.event_date}${pendingPhase.order.event_time ? ` - ${formatClock(pendingPhase.order.event_time)}` : ""}`}
        venue={pendingPhase.order.venue_address || pendingPhase.order.venue_name}
        closing={["service_ended_at", "event_complete_at"].includes(pendingPhase.phase)}
        busy={!!savingPhase}
        onCancel={() => setPendingPhase(null)}
        onConfirm={async () => {
          if (await stampPhase(pendingPhase.order.id, pendingPhase.phase)) setPendingPhase(null);
        }}
      />}
      {returnFor && (
        <EquipmentReturnDialog
          open={!!returnFor}
          onOpenChange={(o) => { if (!o) setReturnFor(null); }}
          orderId={returnFor.id}
          orderLabel={orderDisplayName(returnFor as any)}
          onConfirm={(damages) => confirmEquipmentReturn(returnFor.id, damages)}
        />
      )}
    </Card>
  );
}

const PHASE_LABELS: Record<Phase, string> = {
  arrived_at: "On site",
  setup_started_at: "Setup started",
  guests_arrived_at: "Guests arrived",
  service_started_at: "Service started",
  service_ended_at: "Service ended",
  event_complete_at: "Event complete",
  equipment_returned_at: "Equipment returned",
};
