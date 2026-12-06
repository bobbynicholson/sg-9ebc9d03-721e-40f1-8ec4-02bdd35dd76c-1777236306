import { DriverDayItinerary } from "@/components/driver/DriverDayItinerary";
import { RouteDayPicker, routeDayLabel } from "@/components/driver/RouteDayPicker";
import { DEFAULT_TENANT_TIMEZONE, toZonedISO } from "@/lib/localDate";
import { useState, useEffect, useRef } from "react";
import { formatClock, getPortalTimeSettings } from "@/lib/portalTime";
import Link from "next/link";
import { useRouter } from "next/router";
import { driverEquipmentReturnHref } from "@/lib/collectionLinks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  MapPin,
  Navigation,
  Clock,
  CheckCircle,
  Route as RouteIcon,
  Banknote,
  Leaf,
  ChevronRight,
  Map,
  AlertCircle,
  Bell,
  CalendarDays,
  Truck,
  Play,
  Pause,
  Flag,
  X,
  ExternalLink,
  Package,
  UtensilsCrossed,
  RefreshCw,
  MessageCircle,
} from "lucide-react";
import {
  Accordion, AccordionItem, AccordionTrigger, AccordionContent,
} from "@/components/ui/accordion";
import { useTenantHref } from "@/lib/tenantUrl";
import { staffOrderHref } from "@/lib/orderUrls";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DriverPageShell } from "@/components/driver/DriverPageShell";
import { LiveDriverRouteMap } from "@/components/driver/LiveDriverRouteMap";
import { DriverDetailsDisclosure } from "@/components/driver/DriverDetailsDisclosure";
import { PortalCard, PortalCardHeader } from "@/components/portal/ui";
import { useAuth } from "@/contexts/AuthContext";
import { LazyChatBot as ChatBot } from "@/components/chatbot/LazyChatBot";
import { routeOptimizationService, OptimizedRoute, DeliveryStop } from "@/services/routeOptimizationService";
import driverService from "@/services/driverService";
import { notificationService } from "@/services/notificationService";
import { useDriverPayRates } from "@/hooks/useDriverPayRates";
import { useToast } from "@/hooks/use-toast";
import { DeliveryStatusModal } from "@/components/driver/DeliveryStatusModal";
import { OrderClientChatPanel } from "@/components/chat/OrderClientChatPanel";
import { openNavigation as openMapsNavigation } from "@/lib/driverNavigation";
import { useKitchenOrigin } from "@/hooks/useKitchenOrigin";
import { useTenantCurrency } from "@/hooks/useTenantCurrency";
import { useDriverTripTimer } from "@/hooks/useDriverTripTimer";
import { updateDeliveryStatus as updateDeliveryStatusRaw } from "@/services/driver/deliveryManagement";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { UserRole } from "@/types/app";
import { supabase } from "@/integrations/supabase/client";
import { emitOrderUpdated } from "@/lib/events/orderEvents";
import { dbErrorMessage } from "@/lib/errors/dbErrorMessage";

const ACTIVE_STOP_STATUSES = new Set(["in_transit", "in_progress", "at_venue", "picked_up", "en_route"]);

function isStopInProgress(status?: string) {
  return ACTIVE_STOP_STATUSES.has(status?.toLowerCase() ?? "");
}

/** One food line the driver loads off the kitchen bench. Merged in
 *  from the old /tracking page (single "driving" page restructure). */
interface MenuLine {
  id: string;
  name: string;
  quantity: number;
  description: string | null;
  special_instructions: string | null;
}

interface EquipmentLine {
  id: string;
  name: string;
  quantity: number;
}

interface StopManifest {
  menuItems: MenuLine[];
  equipment: EquipmentLine[];
}

/** driver_assignments slice for the current stop - carries the
 *  at_venue arrival state, which lives on the assignment row, not
 *  on orders.status. */
interface StopAssignment {
  id: string;
  status: string;
}

function DriverRouteSummary({
  assigned,
  today,
  leftToDo,
  alerts,
  dayLabel = "Today",
}: {
  assigned: number;
  today: number;
  leftToDo: number;
  alerts: number;
  dayLabel?: string;
}) {
  const cards = [
    { label: "Assigned", value: assigned, helper: "Your active deliveries", icon: Truck, iconClassName: "text-slate-500" },
    { label: "Today", value: today, helper: "Scheduled for today", icon: CalendarDays, iconClassName: "text-slate-500" },
    { label: "Left to do", value: leftToDo, helper: "Still to complete", icon: Clock, iconClassName: leftToDo > 0 ? "text-amber-600" : "text-slate-500" },
    { label: "Alerts", value: alerts, helper: alerts > 0 ? "Needs your attention" : "All clear", icon: Bell, iconClassName: alerts > 0 ? "text-rose-600" : "text-slate-500" },
  ];
  return (
    <>
      <PortalCard className="mb-4 sm:mb-6">
        <p className="text-xs font-semibold uppercase tracking-normal text-slate-500 dark:text-slate-400">{dayLabel}</p>
        <h2 className="mt-1 text-lg font-semibold leading-tight text-slate-950 dark:text-white">Your daily snapshot</h2>
      </PortalCard>
      <PortalCard className="mb-4 sm:mb-6">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(({ label, value, helper, icon: Icon, iconClassName }) => (
            <div key={label} className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
              <div className="flex items-center gap-2">
                <Icon className={`h-4 w-4 shrink-0 ${iconClassName}`} aria-hidden="true" />
                <p className="truncate text-xs font-semibold">{label}</p>
              </div>
              <p className="mt-2 truncate text-xl font-semibold leading-none tabular-nums">{value}</p>
              <p className="mt-1 line-clamp-2 text-xs leading-4 opacity-80">{helper}</p>
            </div>
          ))}
        </div>
      </PortalCard>
    </>
  );
}

function DriverRoutesInner() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { withSlug } = useTenantHref();
  const today = toZonedISO(new Date(), getPortalTimeSettings().timeZone || DEFAULT_TENANT_TIMEZONE);
  const router = useRouter();
  const requestedDate = typeof router.query.date === "string" ? router.query.date : "";
  const dateTime = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? new Date(requestedDate + "T00:00:00Z") : null;
  const routeDate = dateTime && Number.isFinite(dateTime.getTime()) && dateTime.toISOString().slice(0, 10) === requestedDate
    ? requestedDate : today;
  const legacyReturnId = typeof router.query.returnId === "string" ? router.query.returnId : undefined;
  useEffect(() => {
    if (router.isReady && (legacyReturnId || window.location.hash === "#assigned-equipment-returns")) {
      void router.replace(withSlug(driverEquipmentReturnHref(legacyReturnId)));
    }
  }, [router, withSlug, legacyReturnId]);
  const [routeDates, setRouteDates] = useState<Record<string, number>>({});
  const isTodayRoute = routeDate === today;
  const routeHeading = isTodayRoute ? "Today's Routes" : `Route for ${routeDayLabel(routeDate)}`;
  const itinerary = <DriverDayItinerary driverId={user?.id || ""} companyId={user?.company_id || ""} date={routeDate} driverName={user?.full_name} />;
  const datePicker = <RouteDayPicker today={today} selected={routeDate} dates={routeDates} onChange={date => {
    if (routeDate === date) return;
    void router.push(withSlug("/team-portal/driver/routes?" + new URLSearchParams({ date })), undefined, { scroll: false });
  }} />;
  const routeRequest = useRef(0);
  const [route, setRoute] = useState<OptimizedRoute | null>(null);
  const [loading, setLoading] = useState(true);
  // Recovery-card state: a failed route load must surface a Retry
  // action, not just a toast that decays into an empty board.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentStopIndex, setCurrentStopIndex] = useState(0);
  // Merged from /tracking: manifest + assignment state for the
  // current stop. Best-effort loads - a failed read collapses the
  // manifest section rather than blocking the route board.
  const [manifest, setManifest] = useState<StopManifest | null>(null);
  const [assignment, setAssignment] = useState<StopAssignment | null>(null);
  const [markingArrived, setMarkingArrived] = useState(false);
  const [tripStarted, setTripStarted] = useState(false);
  const [tripCompleted, setTripCompleted] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [selectedDelivery, setSelectedDelivery] = useState<{ id: string; name: string } | null>(null);
  // Kitchen origin: driver's region kitchen if set, otherwise company HQ
  const { originForRegion, originForOrder } = useKitchenOrigin(user?.id, user?.company_id);
  // Per-driver pay rates (override falling back to companies.default_*)
  // - used so the earnings tiles show the real number, not R250.
  // DRV-C (driver deep audit, DRV-9): payRates lifted to a shared
  // hook. Was a duplicate of the same fetch on /dashboard.
  const { payRates } = useDriverPayRates();
  // Wave 24: tenant-currency aware so non-ZAR tenants don't see "R"
  // hardcoded on the route stop callout/distance summary.
  const tenantCurrency = useTenantCurrency(user?.company_id ?? null);

  // Driver trip timer + Pause / Cancel controls. Bobby's brief:
  // Start Trip flipped a hidden boolean and showed nothing for
  // accountability. The hook persists clock to localStorage so a
  // phone lock or reload doesn't lose it, and resets when the
  // set of stops changes (claimed a different job).
  const stopIds = (route?.stops || []).map((s) => s.order_id);
  const trip = useDriverTripTimer(user?.id ?? null, stopIds);
  const [showCancelDialog, setShowCancelDialog] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [chatStop, setChatStop] = useState<DeliveryStop | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    const loadUnread = () => {
      void notificationService.getUnreadCount(user.id, "driver").then((count) => {
        if (active) setUnreadCount(count);
      });
    };
    loadUnread();
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    if (router.isReady && user?.id && user?.company_id) {
      loadOptimizedRoute();
    }
  }, [router.isReady, user?.id, user?.company_id, routeDate]);

  useEffect(() => {
    if (loading) return;
    const target = window.location.hash.slice(1);
    if (target !== "current") return;

    // Next.js can try the fragment before the route card has loaded.
    const frame = window.requestAnimationFrame(() => {
      if (window.location.hash === "#" + target) {
        document.getElementById(target)?.scrollIntoView({ block: "start" });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loading, routeDate]);

  const loadOptimizedRoute = async () => {
    if (!user?.id || !user?.company_id) return;

    const request = ++routeRequest.current;
    setLoading(true);
    setLoadError(null);
    try {
      // Tenant-scoped: the service now requires company_id so a
      // driver can only ever see their own company's stops.
      const pendingStops = await routeOptimizationService.getDriverPendingOrders(user.id, user.company_id);
      const counts: Record<string, number> = {};
      for (const stop of pendingStops) {
        if (stop.event_date) counts[stop.event_date] = (counts[stop.event_date] || 0) + 1;
      }
      const optimizedRoute = await routeOptimizationService.getDriverOptimizedRoute(user.id, user.company_id, routeDate);
      if (request !== routeRequest.current) return;
      if (optimizedRoute?.stops.length) counts[routeDate] = optimizedRoute.stops.length;
      setRouteDates(counts);
      setRoute(optimizedRoute);
      
      if (optimizedRoute) {
        // An in-progress delivery takes precedence over the planned sequence.
        const activeStopIndex = optimizedRoute.stops.findIndex((stop) => isStopInProgress(stop.status));
        const firstIncomplete = optimizedRoute.stops.findIndex(
          stop => stop.status !== "completed" && stop.status !== "delivered"
        );
        const nextStopIndex = activeStopIndex >= 0 ? activeStopIndex : Math.max(firstIncomplete, 0);
        if (optimizedRoute.stops[nextStopIndex]?.order_id !== currentOrderId) {
          setManifest(null);
          setAssignment(null);
        }
        setCurrentStopIndex(nextStopIndex);
        
        // Check if trip was already started
        const hasStartedStop = optimizedRoute.stops.some(
          stop => stop.status === "in_progress" || stop.status === "completed" || stop.status === "delivered"
        );
        setTripStarted(hasStartedStop);
        
        // Check if all stops completed
        const allCompleted = optimizedRoute.stops.every(
          stop => stop.status === "completed" || stop.status === "delivered"
        );
        setTripCompleted(allCompleted);
      }
    } catch (error) {
      if (request !== routeRequest.current) return;
      console.error("Error loading route:", error);
      setLoadError(
        error instanceof Error && error.message
          ? error.message
          : "Failed to load your route. Check your connection and try again.",
      );
      toast({
        title: "Error",
        description: "Failed to load your route. Please try again.",
        variant: "destructive",
      });
    } finally {
      if (request === routeRequest.current) setLoading(false);
    }
  };

  // Manifest + assignment for the CURRENT stop, merged in from the
  // old /tracking page. Reloads whenever the driver advances to the
  // next stop. order_items + equipment_bookings are what the driver
  // physically loads; driver_assignments carries the at_venue state
  // that "Mark as arrived" writes.
  const currentOrderId = route?.stops?.[currentStopIndex]?.order_id ?? null;
  useEffect(() => {
    let cancelled = false;
    if (!currentOrderId || !user?.id) {
      setManifest(null);
      setAssignment(null);
      return;
    }
    (async () => {
      const [itemsRes, equipRes, assignRes] = await Promise.all([
        supabase
          .from("order_items")
          .select("id, item_name, quantity, description, special_instructions")
          .eq("order_id", currentOrderId)
          .order("created_at", { ascending: true }),
        supabase
          .from("equipment_bookings")
          .select("id, quantity, equipment:equipment_id(id, name)")
          .eq("order_id", currentOrderId),
        supabase
          .from("driver_assignments")
          .select("id, status")
          .eq("order_id", currentOrderId)
          .eq("driver_id", user.id)
          .order("assigned_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (cancelled) return;

      const menuItems: MenuLine[] = ((itemsRes.data as any[]) || []).map((r) => ({
        id: r.id,
        name: r.item_name || "Item",
        quantity: Number(r.quantity) || 0,
        description: r.description || null,
        special_instructions: r.special_instructions || null,
      }));
      const equipment: EquipmentLine[] = ((equipRes.data as any[]) || [])
        .map((r) => ({
          id: r.id,
          name: r.equipment?.name || "Equipment",
          quantity: Number(r.quantity) || 0,
        }))
        .filter((r) => r.quantity > 0);

      setManifest({ menuItems, equipment });
      setAssignment(
        assignRes.data ? { id: (assignRes.data as any).id, status: (assignRes.data as any).status } : null,
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [currentOrderId, user?.id]);

  /** Merged from /tracking: record arrival at the venue.
   *  `at_venue` is the canonical "driver has reached the delivery
   *  venue" state on driver_assignments (NOT picked_up, which is the
   *  earlier collected-from-kitchen moment). Broadcasts on the
   *  cross-tab order bus - same recipe the dashboard uses for POD /
   *  decline - so dispatch and client surfaces refresh immediately. */
  const markArrived = async () => {
    if (!assignment || markingArrived) return;
    const stop = route?.stops[currentStopIndex];
    if (!stop) return;
    setMarkingArrived(true);
    const { error } = await supabase
      .from("driver_assignments")
      .update({
        status: "at_venue",
        arrived_at_venue_at: new Date().toISOString(),
      })
      .eq("id", assignment.id);
    setMarkingArrived(false);
    if (error) {
      toast({
        title: "Could not update",
        description: dbErrorMessage(error, { entity: "delivery" }),
        variant: "destructive",
      });
      return;
    }
    setAssignment({ ...assignment, status: "at_venue" });
    toast({ title: "Marked as arrived", description: "Status updated to at venue." });
    emitOrderUpdated(stop.order_id, "driver/routes:arrived", ["status"]);
    await loadOptimizedRoute();
  };

  // Bobby's separation-of-concerns brief:
  //   - "Start shift" (top-right) is generic. Driver clocks on to
  //     the timer. No order writes. No client notification. Just
  //     proof-of-shift + GPS pinger activation.
  //   - "Start delivery" (per-stop) is order-specific. Flips that
  //     stop's order to in_transit so the orderWorkflow cascade
  //     fires sendStatusNotifications -> client "Driver on the way"
  //     in-app + cateringms:order-updated bus broadcast that the
  //     client portal subscribes to.
  // Previously startTrip implicitly fired the first-stop order
  // write, which conflated shift-tracking with per-order comms
  // and broke on routes with multiple stops.
  const startShift = async () => {
    if (!route || route.stops.length === 0) return;
    setTripStarted(true);
    trip.start();
    toast({
      title: "Shift started",
      description: "GPS tracking on. Tap Start delivery on each stop when you set off.",
    });
  };

  /** Per-stop: flip this order to in_transit so the client gets
   *  the "Driver on the way" push + the dispatch + kitchen dashboards
   *  see the rolling status. Idempotent if already in_transit. */
  const startStopDelivery = async (stopIndex: number) => {
    if (!route) return;
    const stop = route.stops[stopIndex];
    if (!stop) return;
    try {
      const result = await driverService.startJob(stop.order_id);
      if (!result?.success) {
        // Most likely cause: the temporal guard in orderWorkflow
        // (event > 24h away). Surface the service-supplied error so
        // the driver sees "Too early - event is 47h away" rather
        // than a generic failure toast.
        toast({
          title: "Can't start delivery yet",
          description: result?.error || "Try again in a few minutes.",
          variant: "destructive",
        });
        return;
      }
      toast({
        title: "Delivery started",
        description: `Client notified you're on the way to ${stop.client_name}.`,
      });
      // Refresh so the per-stop status reflects in_transit; the timer
      // (if not already running) starts now too so the driver has
      // proof-of-shift even if they skipped the top-right button.
      if (!trip.isActive) trip.start();
      setTripStarted(true);
      await loadOptimizedRoute();
    } catch (error) {
      console.error("Error starting delivery:", error);
      toast({
        title: "Error",
        description: "Failed to start delivery. Please try again.",
        variant: "destructive",
      });
    }
  };

  // Pause / Resume control the timer only. Order status stays as
  // in_transit because the driver is still on the trip - they're
  // just stopped for a break, traffic, or admin.
  const togglePause = () => {
    if (!trip.isActive) return;
    if (trip.isPaused) {
      trip.resume();
      toast({ title: "Trip resumed", description: "Clock is ticking again." });
    } else {
      trip.pause();
      toast({ title: "Trip paused", description: "Clock saved. Resume when you're moving again." });
    }
  };

  // Cancel: revert order statuses (in_transit -> ready), wipe the
  // timer, reset UI. Only available before any stop has been
  // completed - otherwise the driver should finish the trip rather
  // than discard a successful delivery.
  const handleCancelTrip = async () => {
    if (!route || cancelling) return;
    setCancelling(true);
    try {
      const userId = user?.id;
      if (!userId) throw new Error("Not authenticated");
      // Walk every in-flight stop back to ready. Stops already
      // delivered are left alone - cancelling shouldn't un-deliver
      // history.
      for (const stop of route.stops) {
        if (isStopInProgress(stop.status)) {
          try {
            await updateDeliveryStatusRaw(stop.order_id, "ready" as any, userId);
          } catch (revertErr) {
            console.warn("[routes/cancel] revert failed for", stop.order_id, revertErr);
          }
        }
      }
      trip.cancel();
      setTripStarted(false);
      setShowCancelDialog(false);
      toast({ title: "Trip cancelled", description: "Clock reset. The trip can be started again any time." });
      await loadOptimizedRoute();
    } catch (err) {
      console.error("Error cancelling trip:", err);
      toast({
        title: "Couldn't cancel",
        description: err instanceof Error ? err.message : "Try again.",
        variant: "destructive",
      });
    } finally {
      setCancelling(false);
    }
  };

  /**
   * Open Google Maps with kitchen as origin and the venue as destination.
   * Accepts either a stop object (uses lat/lng) or a plain address string.
   */
  const openNavigation = (stopOrAddress: { venue_lat?: number | null; venue_lng?: number | null; venue_address?: string | null; region_id?: string | null; dispatch_origin_address?: string | null; dispatch_origin_lat?: number | null; dispatch_origin_lng?: number | null } | string) => {
    const dest = typeof stopOrAddress === "string"
      ? { address: stopOrAddress }
      : { lat: stopOrAddress.venue_lat, lng: stopOrAddress.venue_lng, address: stopOrAddress.venue_address ?? null };
    const pickupOrigin = typeof stopOrAddress === "string"
      ? originForRegion(null)
      : originForOrder(stopOrAddress);
    const opened = openMapsNavigation(dest, pickupOrigin);
    if (!opened) toast({
      title: "Pickup location missing",
      description: "Set a pickup pin and delivery pin before opening directions. The phone location is not used as a fallback.",
      variant: "destructive",
    });
  };

  const openStatusModal = (deliveryId: string, clientName: string) => {
    setSelectedDelivery({ id: deliveryId, name: clientName });
    setStatusModalOpen(true);
  };

  const handleStatusUpdated = async () => {
    await loadOptimizedRoute();
    setStatusModalOpen(false);
    setSelectedDelivery(null);
  };

  const markStopComplete = async (stopIndex: number) => {
    if (!route) return;
    
    const stop = route.stops[stopIndex];
    
    // Open status modal instead of auto-completing
    openStatusModal(stop.order_id, stop.client_name);
  };

  const completeTrip = async () => {
    if (!route) return;
    
    try {
      // Mark all assignments as completed. Skip stops already
      // "delivered" as well as "completed" - previously a delivered
      // stop got completeJob called a second time, re-firing the
      // completion cascade for an order that was already done.
      for (const stop of route.stops) {
        if (stop.status !== "completed" && stop.status !== "delivered") {
          await driverService.completeJob(stop.order_id);
        }
      }
      
      // Freeze the timer at the final elapsed - the driver still
      // wants to see "trip ran 1h 23m" in the completed summary.
      trip.stop();
      toast({
        title: "Trip completed",
        description: `Trip completed in ${trip.elapsedLabel}. Earnings recorded.`,
      });

      // Reload route (will show as completed)
      await loadOptimizedRoute();
    } catch (error) {
      console.error("Error completing trip:", error);
      toast({
        title: "Error",
        description: "Failed to complete trip. Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleNavigateToStop = (stop: any) => {
    if (stop.venue_lat != null && stop.venue_lng != null) {
      const opened = openMapsNavigation(
        { lat: stop.venue_lat, lng: stop.venue_lng, address: stop.venue_address ?? null },
        originForOrder(stop),
      );
      if (!opened) toast({
        title: "Pickup location missing",
        description: "Set a pickup pin and delivery pin before opening directions. The phone location is not used as a fallback.",
        variant: "destructive",
      });
    } else {
      toast({
        title: "Navigation unavailable",
        description: "Location coordinates not available for this stop",
        variant: "destructive",
      });
    }
  };

  if (loading) {
    return (
      <DriverPageShell
        pageTitle="My Routes - Driver Portal"
        heading={routeHeading}
        subheading={isTodayRoute ? "Today?s remaining deliveries, current stop and trip clock" : "Deliveries and assigned equipment returns for the selected day."}
        icon={RouteIcon}
        width="full"
      >
        <div className="space-y-6" aria-busy="true" aria-label="Loading your optimised route">
          <div className="h-32 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm animate-pulse" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="h-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm animate-pulse" />
            ))}
          </div>
          <div className="h-72 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm animate-pulse" />
        </div>
      </DriverPageShell>
    );
  }

  // Recovery card (error-handling standard): a failed load renders a
  // rose-bordered card with the message and a Retry button instead of
  // silently presenting the "no route assigned" empty state.
  if (loadError) {
    return (
      <DriverPageShell
        pageTitle="My Routes - Driver Portal"
        heading={routeHeading}
        subheading={isTodayRoute ? "Today?s remaining deliveries, current stop and trip clock" : "Deliveries and assigned equipment returns for the selected day."}
        icon={RouteIcon}
        width="full"
        hideFooter
      >
        {datePicker}
        <PortalCard id="current" className="scroll-mt-24 border-rose-200 dark:border-rose-900">
          <h2 className="text-base font-bold text-rose-900 dark:text-rose-200 mb-1">Couldn&apos;t load your route</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-3">{loadError}</p>
          <Button
            onClick={() => loadOptimizedRoute()}
            size="sm"
            disabled={loading}
            className="bg-brand-primary hover:opacity-90 text-white"
          >
            <RefreshCw className="w-4 h-4 mr-2" /> Retry
          </Button>
        </PortalCard>
        <ChatBot userRole="driver" companyId={user?.company_id} />
      </DriverPageShell>
    );
  }

  if (!route || route.stops.length === 0) {
    return (
      <DriverPageShell
        pageTitle="My Routes - Driver Portal"
        heading={routeHeading}
        subheading={isTodayRoute ? "Today?s remaining deliveries, current stop and trip clock" : "Deliveries and assigned equipment returns for the selected day."}
        icon={RouteIcon}
        width="full"
        hideFooter
      >
        <div className="mb-4 sm:mb-6 flex flex-wrap gap-2">
          <Button asChild size="sm" className="bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-700">
            <Link href={withSlug("/team-portal/driver/deliveries")}>All deliveries</Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="border-blue-200 text-blue-700 hover:bg-blue-50 dark:border-blue-900/60 dark:text-blue-300 dark:hover:bg-blue-950/30">
            <Link href={withSlug("/team-portal/driver/notifications")}>
              <Bell className="mr-1.5 h-4 w-4" />
              Notifications{unreadCount > 0 ? ` (${unreadCount})` : ""}
            </Link>
          </Button>
        </div>
        {datePicker}
        {itinerary}
        <DriverRouteSummary dayLabel={isTodayRoute ? "Today" : routeDayLabel(routeDate)} assigned={0} today={0} leftToDo={0} alerts={unreadCount} />
        <PortalCard id="current" className="scroll-mt-24" padded={false}>
          <div className="py-16 px-6 text-center">
            <div className="w-12 h-12 mx-auto mb-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center">
              <RouteIcon className="w-6 h-6 text-slate-400 dark:text-slate-500" />
            </div>
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-1.5">{isTodayRoute ? "No deliveries remaining today" : "No deliveries for this date"}</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              {Object.keys(routeDates).some((date) => date > today)
                ? "Your upcoming work is listed in the route day selector above. Choose a date to preview it, or open Today to review completed deliveries."
                : "There are no remaining deliveries for this day. Open Today to review completed work, or check with dispatch."}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button
                size="sm"
                onClick={() => void loadOptimizedRoute()}
                disabled={loading}
                className="bg-brand-primary text-white hover:opacity-90"
              >
                <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                Refresh route
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href={withSlug("/team-portal/driver/dashboard#today")}>View today?s deliveries</Link>
              </Button>
            </div>
          </div>
        </PortalCard>
        <ChatBot userRole="driver" companyId={user?.company_id} />
      </DriverPageShell>
    );
  }

  const completedStops = route.stops.filter(s => s.status === "completed" || s.status === "delivered").length;
  const remainingStops = route.stops.length - completedStops;
  const currentStop = route.stops[currentStopIndex];
  const stopIsRolling = isStopInProgress(currentStop?.status);
  const hasCurrentStop = tripStarted || stopIsRolling;
  // Estimated earnings = callout per stop + per-km on the optimised
  // route's total_distance (the actual driven path including legs
  // between stops). Shows 0 until rates load so we don't flash R250.
  // Distance is DOUBLED to match actual pay: calculateDeliveryPay in
  // driverPayService pays the round trip (out + back), so quoting the
  // one-way figure here under-stated the estimate vs the earnings
  // page. Still an estimate - the settlement run is the truth.
  const calloutFee = payRates?.base_callout_fee ?? 0;
  const distanceRate = payRates?.distance_rate_per_km ?? 0;
  const estimatedEarnings = payRates
    ? Math.round(route.stops.length * calloutFee + route.total_distance * 2 * distanceRate)
    : 0;

  // Hero meta chips - only rendered here, i.e. once the route has
  // loaded without error (loading / error / empty branches above
  // return early and pass no meta).
  const chipClass =
    "inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white";
  const metaChips = (
    <>
      <span className={chipClass}>
        <span className={`h-1.5 w-1.5 rounded-full ${remainingStops === 0 ? "bg-emerald-400" : "bg-amber-300"}`} />
        {remainingStops === 0
          ? "All stops done"
          : `${remainingStops} ${remainingStops === 1 ? "stop" : "stops"} remaining`}
      </span>
      <span className={chipClass}>{route.total_distance.toFixed(1)} km route</span>
      <span className={chipClass}>{tenantCurrency.format(estimatedEarnings, 0)} estimated</span>
    </>
  );

  // Trip-control cluster lives on the right side of the shell header.
  // Extracted from the inline JSX so the populated render is just
  // <DriverPageShell ...>{contents}</DriverPageShell> without the
  // ad-hoc flex wrapper.
  const tripControls = (
    <div className="flex flex-wrap items-center gap-2">
      {!tripStarted && !tripCompleted && (
        <Button
          size="lg"
          onClick={startShift}
          className="bg-brand-primary hover:opacity-90 text-white min-h-11"
          title="Start your driving shift. Each stop has its own Start delivery button that notifies the client."
        >
          <Play className="w-5 h-5 mr-2" />
          Start shift
        </Button>
      )}
      {tripStarted && !tripCompleted && (
        <>
          <div
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-base font-semibold tabular-nums shadow-sm ${
              trip.isPaused
                ? "bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-900"
                : "bg-brand-primary text-white"
            }`}
            aria-live="polite"
          >
            <Clock className={`w-4 h-4 ${trip.isPaused ? "" : "animate-pulse"}`} />
            {trip.elapsedLabel}
            {trip.isPaused && (
              <span className="text-xs font-normal opacity-80">paused</span>
            )}
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={togglePause}
            className="min-h-11"
            aria-label={trip.isPaused ? "Resume trip" : "Pause trip"}
          >
            {trip.isPaused ? (
              <>
                <Play className="w-4 h-4 mr-1.5" />
                Resume
              </>
            ) : (
              <>
                <Pause className="w-4 h-4 mr-1.5" />
                Pause
              </>
            )}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowCancelDialog(true)}
            className="min-h-11 text-rose-700 border-rose-300 hover:bg-rose-50 dark:text-rose-300 dark:border-rose-900 dark:hover:bg-rose-950/40"
            aria-label="Cancel trip"
          >
            <X className="w-4 h-4 mr-1.5" />
            Cancel
          </Button>
        </>
      )}
      {tripCompleted && (
        <Badge className="bg-brand-primary/10 text-brand-primary border border-brand-primary/20 text-base px-4 py-2 dark:bg-brand-primary/10 dark:text-brand-primary dark:border-brand-primary/30">
          <CheckCircle className="w-4 h-4 mr-2" />
          Trip completed{trip.elapsedMs > 0 ? ` - ${trip.elapsedLabel}` : ""}
        </Badge>
      )}
    </div>
  );

  return (
    <DriverPageShell
      pageTitle="My Routes - Driver Portal"
      heading={routeHeading}
      subheading={isTodayRoute ? "Today?s remaining deliveries, current stop and trip clock" : "Deliveries and assigned equipment returns for the selected day."}
      icon={RouteIcon}
      width="full"
      headerAction={isTodayRoute ? tripControls : undefined}
      meta={metaChips}
      hideFooter
    >
          <div className="mb-4 sm:mb-6 flex flex-wrap gap-2">
            <Button asChild size="sm" className="bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-700">
              <Link href={withSlug("/team-portal/driver/deliveries")}>All deliveries</Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="border-blue-200 text-blue-700 hover:bg-blue-50 dark:border-blue-900/60 dark:text-blue-300 dark:hover:bg-blue-950/30">
              <Link href={withSlug("/team-portal/driver/notifications")}>
                <Bell className="mr-1.5 h-4 w-4" />
                Notifications{unreadCount > 0 ? ` (${unreadCount})` : ""}
              </Link>
            </Button>
          </div>
          {datePicker}
          {itinerary}
          <DriverRouteSummary dayLabel={isTodayRoute ? "Today" : routeDayLabel(routeDate)} assigned={route.stops.length} today={isTodayRoute ? route.stops.length : 0} leftToDo={remainingStops} alerts={unreadCount} />
          <div className="mb-6 lg:mb-8">
            {/* Progress Banner */}
            <PortalCard>
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="text-3xl lg:text-4xl font-semibold tabular-nums text-slate-900 dark:text-white">
                        {completedStops}/{route.stops.length}
                      </div>
                      <div className="text-sm lg:text-base text-slate-600 dark:text-slate-400">
                        <div className="font-semibold text-slate-900 dark:text-white">Stops completed</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {Math.round((completedStops / route.stops.length) * 100)}% complete
                        </div>
                      </div>
                    </div>
                    <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-2">
                      <div
                        className="bg-brand-primary h-2 rounded-full transition-all duration-500"
                        style={{ width: `${(completedStops / route.stops.length) * 100}%` }}
                      />
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl lg:text-3xl font-semibold tabular-nums text-slate-900 dark:text-white">
                      {tenantCurrency.format(estimatedEarnings, 0)}
                    </div>
                    <div className="text-xs lg:text-sm text-slate-500 dark:text-slate-400">Estimated earnings (round trip)</div>
                  </div>
                </div>

                {/* Complete Trip Button */}
                {tripStarted && completedStops === route.stops.length && !tripCompleted && (
                  <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                    <Button
                      size="lg"
                      onClick={completeTrip}
                      className="w-full bg-brand-primary hover:opacity-90 text-white"
                    >
                      <Flag className="w-5 h-5 mr-2" />
                      Complete trip & record earnings
                    </Button>
                  </div>
                )}
            </PortalCard>
          </div>

          {/* All Stops List */}
          <DriverDetailsDisclosure label="Route stops" count={`${route.stops.length} stops | ${routeDayLabel(routeDate)}`} className="mb-6" defaultOpen>
          <PortalCard>
            <PortalCardHeader
              title={
                <span className="flex items-center gap-2">
                  <RouteIcon className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                  Delivery sequence | {routeDayLabel(routeDate)}
                </span>
              }
            />
              <div className="space-y-3">
                {route.stops.map((stop, index) => {
                  const isCompleted = stop.status === "completed" || stop.status === "delivered";
                  const isCurrent = index === currentStopIndex && hasCurrentStop && !tripCompleted;
                  const isPending = !isCompleted && !isCurrent && (index > currentStopIndex || !tripStarted);

                  return (
                    <div
                      key={stop.id}
                      className={`p-4 rounded-xl border transition-colors duration-150 ${
                        isCurrent
                          ? "border-brand-primary/40 bg-brand-primary/10 dark:border-brand-primary/40 dark:bg-brand-primary/20"
                          : isCompleted
                          ? "border-brand-primary/20 bg-brand-primary/10 dark:border-brand-primary/30 dark:bg-brand-primary/10"
                          : isPending
                          ? "border-slate-200 bg-slate-50 opacity-70 dark:border-slate-800 dark:bg-slate-900"
                          : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                      }`}
                    >
                      <div className="flex items-start gap-4">
                        <div className="flex-shrink-0">
                          <div
                            className={`w-10 h-10 rounded-full flex items-center justify-center font-semibold text-lg tabular-nums ${
                              isCompleted
                                ? "bg-brand-primary text-white"
                                : isCurrent
                                ? "bg-brand-primary text-white ring-4 ring-brand-primary/20 dark:ring-brand-primary/30"
                                : "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                            }`}
                          >
                            {isCompleted ? <CheckCircle className="w-5 h-5" /> : index + 1}
                          </div>
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between mb-2">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-1 flex-wrap">
                                <h4 className="font-semibold text-slate-900 dark:text-white">{stop.client_name}</h4>
                                {isCurrent && (
                                  <Badge className="bg-brand-primary/10 text-brand-primary border border-brand-primary/20 dark:bg-brand-primary/20 dark:text-brand-primary">
                                    <Navigation className="w-3 h-3 mr-1 animate-pulse" />
                                    Current stop
                                  </Badge>
                                )}
                                {isCompleted && (
                                  <Badge className="bg-brand-primary/10 text-brand-primary border border-brand-primary/20 dark:bg-brand-primary/10 dark:text-brand-primary dark:border-brand-primary/30">
                                    <CheckCircle className="w-3 h-3 mr-1" />
                                    Completed
                                  </Badge>
                                )}
                                {isPending && !tripStarted && (
                                  <Badge className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                    {isTodayRoute ? "Pending" : "Scheduled"}
                                  </Badge>
                                )}
                                <Badge
                                  className={
                                    stop.priority === 1
                                      ? "bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-900"
                                      : stop.priority === 3
                                      ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                                      : "bg-brand-primary/10 text-brand-primary border border-brand-primary/20 dark:bg-brand-primary/20 dark:text-brand-primary"
                                  }
                                >
                                  {stop.priority === 1 ? "High" : stop.priority === 3 ? "Low" : "Normal"}
                                </Badge>
                                <Link
                                  href={withSlug(staffOrderHref(stop.order_id, "driver"))}
                                  className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-brand-primary/30 bg-brand-primary/10 hover:bg-brand-primary/5 text-brand-primary font-semibold min-h-[32px] transition-colors duration-150 dark:border-brand-primary/30 dark:bg-brand-primary/20 dark:text-brand-primary"
                                  title="Open the driver brief for this order"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  Open brief
                                </Link>
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={() => setChatStop(stop)}
                                  className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border-blue-200 bg-blue-50 text-blue-700 font-semibold min-h-[32px] hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-300 dark:hover:bg-blue-950/50"
                                  title="Message the client about this order"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  Chat
                                </Button>
                              </div>
                              <p className="text-sm text-slate-600 dark:text-slate-400 mb-2 flex items-start gap-1">
                                <MapPin className="w-4 h-4 mt-0.5 flex-shrink-0 text-slate-400 dark:text-slate-500" />
                                {stop.venue_address}
                              </p>
                              <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                                {/* Collect time leads the row because
                                    that's the actionable next step for
                                    the driver. Delivery follows. */}
                                {stop.pickup_time && (
                                  <span className="flex items-center gap-1 text-brand-primary font-medium">
                                    <Clock className="w-3 h-3" />
                                    Pickup scheduled {formatClock(stop.pickup_time)}
                                  </span>
                                )}
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                                  Delivery due {new Date(stop.delivery_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                                </span>
                                <span className="flex items-center gap-1 tabular-nums">
                                  <Banknote className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                                  {tenantCurrency.format(calloutFee, 0)} callout
                                </span>
                              </div>
                            </div>
                          </div>

                          {!isCompleted && isCurrent && (() => {
                            const rolling = isStopInProgress(stop.status);
                            return (
                              <div className="flex gap-2 mt-3">
                                {!rolling && (
                                  <Button
                                    size="sm"
                                    onClick={() => startStopDelivery(index)}
                                    className="flex-1 sm:flex-none bg-brand-primary hover:opacity-90 text-white"
                                  >
                                    <Play className="w-4 h-4 sm:mr-2" />
                                    <span className="hidden sm:inline">Start delivery</span>
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openNavigation(stop)}
                                  disabled={!rolling}
                                  className="flex-1 sm:flex-none"
                                >
                                  <Navigation className="w-4 h-4 sm:mr-2" />
                                  <span className="hidden sm:inline">Navigate</span>
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={() => markStopComplete(index)}
                                  disabled={!rolling}
                                  className="flex-1 sm:flex-none"
                                >
                                  <CheckCircle className="w-4 h-4 sm:mr-2" />
                                  <span className="hidden sm:inline">
                                    {rolling ? "Complete" : "Start delivery first"}
                                  </span>
                                </Button>
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {index < route.stops.length - 1 && (
                        <div className="ml-5 mt-3 pl-5 border-l-2 border-dashed border-slate-300 dark:border-slate-700 py-2">
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            <ChevronRight className="w-4 h-4" />
                            <span>
                              ~{routeOptimizationService.calculateDistance(
                                stop.venue_lat,
                                stop.venue_lng,
                                route.stops[index + 1].venue_lat,
                                route.stops[index + 1].venue_lng
                              ).toFixed(1)} km to next stop
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
          </PortalCard>
          </DriverDetailsDisclosure>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* The current-stop shortcut and the old /tracking redirect
                land here, clear of the fixed mobile header. */}
            <div className="lg:col-span-1 space-y-4">
              <PortalCard id="current" className="scroll-mt-24">
                <PortalCardHeader
                  title={
                    <span className="flex items-center gap-2">
                      <Navigation className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                      {tripCompleted ? "Trip complete" : hasCurrentStop ? "Current stop" : "Next stop"}
                    </span>
                  }
                />
                <div className="space-y-4">
                  {!tripCompleted && currentStop ? (
                    <>
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <div className="w-8 h-8 rounded-full bg-brand-primary text-white flex items-center justify-center font-semibold tabular-nums">
                            {currentStopIndex + 1}
                          </div>
                          <h3 className="font-semibold text-lg text-slate-900 dark:text-white">{currentStop.client_name}</h3>
                        </div>
                        <p className="text-sm text-slate-600 dark:text-slate-400 flex items-start gap-2">
                          <MapPin className="w-4 h-4 mt-0.5 flex-shrink-0 text-slate-400 dark:text-slate-500" />
                          {currentStop.venue_address}
                        </p>
                      </div>

                      <div className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
                        {/* Collection time is the driver's FIRST
                            question - "when do I leave the kitchen?".
                            Render it above delivery because that's
                            the action the driver takes first. */}
                        {currentStop.pickup_time && (
                          <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                            <Clock className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                            <span>Collect: {formatClock(currentStop.pickup_time)}</span>
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                          <span>Delivery: {new Date(currentStop.delivery_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Banknote className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                          <span>Callout: {tenantCurrency.format(calloutFee, 0)} + {tenantCurrency.format(distanceRate)}/km</span>
                        </div>
                      </div>

                      {/* Load manifest - merged from the old /tracking
                          page. Collapsed by default: the driver opens
                          it while loading the bakkie, then closes it
                          and drives. Food + equipment, each with a
                          quantity total in the trigger. */}
                      {manifest && (manifest.menuItems.length > 0 || manifest.equipment.length > 0) && (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 px-1">
                          <Accordion type="multiple" className="w-full">
                            {manifest.menuItems.length > 0 && (
                              <AccordionItem value="food" className="border-0">
                                <AccordionTrigger className="hover:no-underline py-3 px-2">
                                  <span className="flex items-center gap-2 text-left">
                                    <UtensilsCrossed className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                                      Food to load
                                      <span className="ml-2 font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                                        {manifest.menuItems.length} {manifest.menuItems.length === 1 ? "item" : "items"}
                                        {" · "}
                                        {manifest.menuItems.reduce((s, i) => s + i.quantity, 0)} portions
                                      </span>
                                    </span>
                                  </span>
                                </AccordionTrigger>
                                <AccordionContent className="px-2 pb-3">
                                  <ul className="space-y-2">
                                    {manifest.menuItems.map((m) => (
                                      <li
                                        key={m.id}
                                        className="flex items-start justify-between gap-3 p-2.5 rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
                                      >
                                        <div className="min-w-0 flex-1">
                                          <p className="text-sm font-medium text-slate-900 dark:text-white">{m.name}</p>
                                          {m.description && (
                                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{m.description}</p>
                                          )}
                                          {m.special_instructions && (
                                            <p className="text-xs text-rose-700 dark:text-rose-300 italic mt-1">
                                              Note: {m.special_instructions}
                                            </p>
                                          )}
                                        </div>
                                        <Badge variant="outline" className="tabular-nums shrink-0">
                                          x{m.quantity}
                                        </Badge>
                                      </li>
                                    ))}
                                  </ul>
                                </AccordionContent>
                              </AccordionItem>
                            )}
                            {manifest.equipment.length > 0 && (
                              <AccordionItem value="equipment" className="border-0">
                                <AccordionTrigger className="hover:no-underline py-3 px-2">
                                  <span className="flex items-center gap-2 text-left">
                                    <Package className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                                      Equipment to load
                                      <span className="ml-2 font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                                        {manifest.equipment.length} {manifest.equipment.length === 1 ? "type" : "types"}
                                        {" · "}
                                        {manifest.equipment.reduce((s, e) => s + e.quantity, 0)} units
                                      </span>
                                    </span>
                                  </span>
                                </AccordionTrigger>
                                <AccordionContent className="px-2 pb-3">
                                  <ul className="space-y-2">
                                    {manifest.equipment.map((e) => (
                                      <li
                                        key={e.id}
                                        className="flex items-center justify-between gap-3 p-2.5 rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
                                      >
                                        <p className="text-sm font-medium text-slate-900 dark:text-white">{e.name}</p>
                                        <Badge variant="outline" className="tabular-nums shrink-0">
                                          x{e.quantity}
                                        </Badge>
                                      </li>
                                    ))}
                                  </ul>
                                </AccordionContent>
                              </AccordionItem>
                            )}
                          </Accordion>
                        </div>
                      )}

                      {(() => {
                        // Per-stop gate (Bobby's brief): the page-level
                        // "Start shift" is for the driver's clock. The
                        // client notification "Driver on the way" only
                        // fires when THIS stop's order flips to
                        // in_transit. So Navigate + Mark Complete here
                        // gate on the stop's own status, not on the
                        // generic shift flag.
                        return (
                          <>
                            {!stopIsRolling && (
                              <div className="rounded-lg p-3 text-sm bg-brand-primary/10 text-brand-primary border border-brand-primary/20 dark:bg-brand-primary/20 dark:text-brand-primary">
                                <p className="flex items-start gap-2">
                                  <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                                  Tap <strong>Start delivery</strong> to let the client know you're on the way.
                                </p>
                              </div>
                            )}

                            <div className="space-y-2 pt-2">
                              {!stopIsRolling && (
                                <Button
                                  onClick={() => startStopDelivery(currentStopIndex)}
                                  className="w-full bg-brand-primary hover:opacity-90 text-white"
                                  size="lg"
                                >
                                  <Play className="w-4 h-4 mr-2" />
                                  Start delivery
                                </Button>
                              )}
                              <Button
                                onClick={() => openNavigation(currentStop)}
                                disabled={!stopIsRolling}
                                variant="outline"
                                className="w-full disabled:opacity-50"
                                size="lg"
                              >
                                <Navigation className="w-4 h-4 mr-2" />
                                Navigate now
                              </Button>
                              {/* Arrival step (merged from /tracking):
                                  writes driver_assignments.status =
                                  at_venue. Only offered while rolling
                                  and before arrival is recorded; hidden
                                  when no assignment row exists. */}
                              {stopIsRolling && assignment && assignment.status !== "at_venue" && (
                                <Button
                                  onClick={() => void markArrived()}
                                  disabled={markingArrived}
                                  variant="outline"
                                  className="w-full"
                                  size="lg"
                                >
                                  <MapPin className="w-4 h-4 mr-2" />
                                  {markingArrived ? "Updating..." : "Mark as arrived"}
                                </Button>
                              )}
                              {stopIsRolling && assignment?.status === "at_venue" && (
                                <div className="rounded-lg p-2.5 text-sm text-center bg-brand-primary/10 text-brand-primary border border-brand-primary/20 font-medium">
                                  At venue. Hand over, then mark complete.
                                </div>
                              )}
                              <Button
                                onClick={() => markStopComplete(currentStopIndex)}
                                disabled={!stopIsRolling}
                                variant="outline"
                                className="w-full disabled:opacity-50"
                              >
                                <CheckCircle className="w-4 h-4 mr-2" />
                                {stopIsRolling ? "Mark complete" : "Start delivery first"}
                              </Button>
                              <Button
                                onClick={() => setChatStop(currentStop)}
                                variant="outline"
                                className="w-full border-blue-200 text-blue-700 hover:bg-blue-50 dark:border-blue-900/60 dark:text-blue-300 dark:hover:bg-blue-950/30"
                              >
                                <MessageCircle className="w-4 h-4 mr-2" />
                                Message client
                              </Button>
                              {/* ODOC H.10: easy-reference link to the
                                  full order brief from inside the Next
                                  Stop hero card. Bobby's brief - the
                                  driver wants to glance at the venue
                                  contact / equipment / special notes
                                  without leaving the routes page. */}
                              {currentStop.order_id && (
                                <Link
                                  href={withSlug(staffOrderHref(currentStop.order_id, "driver"))}
                                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md border border-slate-200 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors duration-150 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                                  title="Open the full driver brief for this order"
                                >
                                  <ExternalLink className="w-4 h-4" />
                                  See order
                                </Link>
                              )}
                            </div>
                          </>
                        );
                      })()}
                    </>
                  ) : tripCompleted ? (
                    <div className="text-center py-8">
                      <div className="w-12 h-12 mx-auto mb-4 rounded-xl border border-brand-primary/20 bg-brand-primary/10 flex items-center justify-center dark:border-brand-primary/30 dark:bg-brand-primary/10">
                        <CheckCircle className="w-6 h-6 text-brand-primary dark:text-brand-primary" />
                      </div>
                      <h3 className="text-lg font-semibold mb-1.5 text-slate-900 dark:text-white">All stops completed</h3>
                      <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">Great work on finishing your route.</p>
                      <div className="rounded-lg p-4 bg-slate-50 border border-slate-200 dark:bg-slate-800 dark:border-slate-700">
                        <p className="text-2xl font-semibold tabular-nums mb-1 text-slate-900 dark:text-white">{tenantCurrency.format(estimatedEarnings, 0)}</p>
                        <p className="text-sm text-slate-500 dark:text-slate-400">Estimated earnings (see Earnings for the recorded amount)</p>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-8">
                      <CheckCircle className="w-10 h-10 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                      <p className="text-sm text-slate-600 dark:text-slate-400">All stops completed.</p>
                    </div>
                  )}
                </div>
              </PortalCard>

              {/* Route efficiency note */}
              {!tripCompleted && (
                <PortalCard className="bg-slate-50 dark:bg-slate-900">
                  <h4 className="font-semibold text-slate-900 dark:text-white mb-2 flex items-center gap-2">
                    <Leaf className="h-4 w-4 text-brand-primary dark:text-brand-primary" />
                    Route efficiency
                  </h4>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    Stops are sequenced to reduce driving between deliveries and
                    to hit each delivery window, saving time and fuel and cutting
                    emissions.
                  </p>
                </PortalCard>
              )}
            </div>

            {/* Route Map */}
            <div className="lg:col-span-2">
              <DriverDetailsDisclosure label="Route map and driver GPS" count="Interactive" defaultOpen>
              <PortalCard className="h-[500px] lg:h-[700px] flex flex-col">
                <PortalCardHeader
                  title={
                    <span className="flex items-center gap-2">
                      <Map className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                      Route map
                    </span>
                  }
                />
                <div className="flex-1 min-h-0">
                  <LiveDriverRouteMap
                    route={route}
                    companyId={user?.company_id || ""}
                    driverId={user?.id || ""}
                    currentOrderId={currentStop?.order_id}
                  />
                </div>
              </PortalCard>
              </DriverDetailsDisclosure>
            </div>
          </div>



      {/* Delivery Status Modal */}
      {selectedDelivery && (
        <DeliveryStatusModal
          open={statusModalOpen}
          onClose={() => {
            setStatusModalOpen(false);
            setSelectedDelivery(null);
          }}
          onStatusUpdated={handleStatusUpdated}
          deliveryId={selectedDelivery.id}
          stopName={selectedDelivery.name}
        />
      )}

      <ChatBot userRole="driver" companyId={user?.company_id} />

      <Dialog open={!!chatStop} onOpenChange={(open) => !open && setChatStop(null)}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-xl gap-0 overflow-hidden rounded-3xl border-slate-200 bg-white p-0 shadow-2xl dark:border-slate-700 dark:bg-slate-950">
          <DialogHeader className="border-b border-slate-200 bg-gradient-to-br from-blue-600 to-indigo-700 px-5 py-4 text-white dark:border-slate-800">
            <DialogTitle className="flex items-center gap-2 text-base text-white">
              <MessageCircle className="h-5 w-5" />
              Message {chatStop?.client_name || "client"}
            </DialogTitle>
            <p className="mt-1 text-xs text-blue-100">Live conversation for this delivery. The client receives an in-app alert.</p>
          </DialogHeader>
          <div className="max-h-[min(70vh,560px)] overflow-y-auto p-3 sm:p-4">
            {chatStop && user?.id && user?.company_id && (
              <OrderClientChatPanel
                companyId={user.company_id}
                orderId={chatStop.order_id}
                userId={user.id}
                senderRole="driver"
                orderLabel={`${chatStop.client_name || "Client"} · ${chatStop.event_date || "Delivery"}`}
                maxHeight="min(42vh, 320px)"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Cancel-trip confirmation. Spells out what reverts so the
          driver doesn't accidentally throw away a partially-done
          trip. Delivered stops are NOT touched - only in-flight
          ones revert to ready. */}
      <AlertDialog open={showCancelDialog} onOpenChange={setShowCancelDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <X className="w-5 h-5 text-rose-600" />
              Cancel this trip?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm">
                <p>
                  The clock resets to 0 and any in-flight stops revert to
                  &quot;ready&quot; so dispatch can re-route them. Stops you've
                  already delivered stay delivered.
                </p>
                <p className="text-slate-500 text-xs">
                  Trip ran for {trip.elapsedLabel} - this elapsed time is
                  discarded on cancel.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelling}>Keep trip</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleCancelTrip();
              }}
              disabled={cancelling}
              className="bg-rose-600 hover:bg-rose-700"
            >
              {cancelling ? "Cancelling..." : "Yes, cancel"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DriverPageShell>
  );
}

// Defence-in-depth: same guard recipe as the driver dashboard. The
// page previously relied purely on useAuth().user for fetching, so a
// logged-in non-driver hitting the URL rendered an empty board rather
// than being bounced. Admin roles are admitted for support /
// cross-tenant troubleshooting.
export default function DriverRoutes() {
  return (
    <ProtectedRoute
      allowedRoles={[
        UserRole.DRIVER,
        UserRole.SUPER_ADMIN,
        UserRole.OWNER,
        UserRole.COMPANY_ADMIN,
        UserRole.REGION_ADMIN,
        UserRole.ADMIN,
      ]}
    >
      <DriverRoutesInner />
    </ProtectedRoute>
  );
}
