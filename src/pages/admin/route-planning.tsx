import { useState, useEffect, useCallback } from "react";
import { tenantDateTime } from "@/lib/portalTime";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { AdminNav } from "@/components/admin/AdminNav";
import { PortalShell, PortalHeader,
  PageWorkbench,
  StatTile,
} from "@/components/portal/ui";
import Link from "next/link";
import { useTenantHref } from "@/lib/tenantUrl";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { UserRole } from "@/types/app";
import { toLocalISO } from "@/lib/localDate";
import { formatLocalDate } from "@/lib/localFormat";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { AddressAutocomplete, type AddressPick } from "@/components/admin/AddressAutocomplete";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Footer } from "@/components/Footer";
import { NoIndexMeta } from "@/components/NoIndexMeta";
import { LazyChatBot as ChatBot } from "@/components/chatbot/LazyChatBot";
import Head from "next/head";
import {
  Route,
  MapPin,
  Clock,
  TrendingUp,
  Truck,
  Navigation,
  CheckCircle,
  AlertCircle,
  Fuel,
  Leaf,
  RefreshCw,
  Save,
} from "lucide-react";
import { routeOptimizationService, hasValidVenueCoordinates, OptimizedRoute, UnassignedQueueOrder } from "@/services/routeOptimizationService";
import dynamic from "next/dynamic";
import { DriverDayItinerary } from "@/components/driver/DriverDayItinerary";
import { LiveDriverRouteMap } from "@/components/driver/LiveDriverRouteMap";
import driverService from "@/services/driverService";
import { dispatchService, formatMinutesAsCountdown, minutesUntilSlaBreach } from "@/services/dispatchService";
import { supabase } from "@/integrations/supabase/client";
import { Sparkles, Download } from "lucide-react";

import { formatClock } from "@/lib/portalTime";

const RouteMap = dynamic(
  () => import("@/components/tracking/RouteOptimizationMap"),
  { ssr: false }
);

interface DriverProfile {
  id: string;
  full_name: string;
  // RP-B (route-planning audit, RP-1): driver GPS coordinates live in
  // driver_locations now, not on profiles. The legacy current_lat /
  // current_lng / available columns were never created on profiles -
  // queries against them silently errored. Optional flags kept for
  // any consumer still reading them.
  is_active?: boolean;
}

/**
 * /admin/route-planning - the PRE-FLIGHT dispatcher view.
 *
 * Different from /admin/tracking which is the LIVE ops view. This page is
 * for the dispatcher the night before: pull every confirmed order that
 * still needs a driver, run the optimiser, lock in routes that the driver
 * portal then renders. After a route is applied the order disappears from
 * the unassigned list and shows up in the driver's portal.
 */
function RoutePlanningInner() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { withSlug } = useTenantHref();
  const [loading, setLoading] = useState(false);
  // Command-centre audit: keep the toast for transient feedback but also
  // persist the failure so the page renders a Retry card instead of a
  // silently-empty queue (the zeros looked identical to "nothing to do").
  const [loadError, setLoadError] = useState<string | null>(null);
  const [optimising, setOptimising] = useState(false);
  const [unassignedOrders, setUnassignedOrders] = useState<UnassignedQueueOrder[]>([]);
  const [planningWindow, setPlanningWindow] = useState<{ fromDate: string; toDate: string } | null>(null);
  const [drivers, setDrivers] = useState<DriverProfile[]>([]);
  const [optimizedRoutes, setOptimizedRoutes] = useState<OptimizedRoute[]>([]);
  const [savedRoutes, setSavedRoutes] = useState<OptimizedRoute[]>([]);
  const [savedRoutesLoading, setSavedRoutesLoading] = useState(false);
  const [savedRouteRefresh, setSavedRouteRefresh] = useState(0);
  const [routeViewDate, setRouteViewDate] = useState("");
  const [selectedRoute, setSelectedRoute] = useState<OptimizedRoute | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [dateRangePreset, setDateRangePreset] = useState<14 | 30 | 90 | "custom">(30);
  const [customPlanningRange, setCustomPlanningRange] = useState<{ fromDate: string; toDate: string } | null>(null);
  const daysAhead = dateRangePreset === "custom" ? 30 : dateRangePreset;
  const activeCustomDateRange = dateRangePreset === "custom" ? customPlanningRange : null;
  const [pinEditOrder, setPinEditOrder] = useState<UnassignedQueueOrder | null>(null);
  const [venuePinDraft, setVenuePinDraft] = useState<AddressPick | null>(null);
  const [savingVenuePin, setSavingVenuePin] = useState(false);
  const [driverFilter, setDriverFilter] = useState<string>("all");
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [slaMinutes, setSlaMinutes] = useState(720);
  // Phase 3: batch suggestions
  const [batchPairs, setBatchPairs] = useState<any[]>([]);
  const [batchAssigning, setBatchAssigning] = useState<string | null>(null);

  // Load dispatch settings once for the SLA threshold
  useEffect(() => {
    if (!user?.company_id) return;
    dispatchService.getDispatchSettings(user.company_id)
      .then(s => setSlaMinutes(s.slaAssignMinutes))
      .catch(() => {});
  }, [user?.company_id]);

  // Load batch suggestions whenever the queue refreshes
  const loadBatchPairs = useCallback(async () => {
    if (!user?.company_id) return;
    try {
      const pairs = await dispatchService.findBatchableOrders(user.company_id, daysAhead, activeCustomDateRange ?? undefined);
      setBatchPairs(pairs);
    } catch (err) {
      // Batch suggestions are an optimisation aid, not core queue data.
      // A failure here must not reject unhandled or blank the page; the
      // card simply self-hides and the console records why.
      console.warn("[route-planning] batch suggestions failed:", err);
      setBatchPairs([]);
    }
  }, [user?.company_id, daysAhead, activeCustomDateRange?.fromDate, activeCustomDateRange?.toDate]);

  useEffect(() => { loadBatchPairs(); }, [loadBatchPairs]);

  const emitOrderUpdated = useCallback((orderIds: string[], action: string) => {
    if (typeof window === "undefined" || orderIds.length === 0) return;
    try {
      window.dispatchEvent(new CustomEvent("cateringms:order-updated", {
        detail: { orderIds, action, source: "route-planning" },
      }));
    } catch {
      // CustomEvent is available in supported browsers; ignore old polyfill gaps.
    }
  }, []);

  const handleBatchAssign = async (pair: any) => {
    if (!user?.company_id) return;
    // Pick the top-suggested driver for the primary order, then assign both.
    setBatchAssigning(pair.primary.id);
    try {
      const suggestions = await dispatchService.suggestDriversForOrder(user.company_id, {
        id: pair.primary.id,
        event_date: pair.primary.event_date,
        event_time: pair.primary.event_time,
        venue_lat: pair.primary.venue_lat,
        venue_lng: pair.primary.venue_lng,
        region_id: pair.primary.region_id ?? null,
        requires_refrigeration: !!(pair.primary.requires_refrigeration || pair.secondary.requires_refrigeration),
      }, 1);
      const top = suggestions.find(s => s.capacity.ok && s.feasibility.ok && s.vehicle.ok);
      if (!top) {
        toast({ title: "No eligible driver", description: "Try assigning manually.", variant: "destructive" });
        return;
      }
      const r1 = await dispatchService.assignDriverWithGate({
        companyId: user.company_id,
        orderId: pair.primary.id,
        driverId: top.driver.id,
        performedBy: user.id,
        score: top.score.total,
        reason: `Batched with ${pair.secondary.client_name}`,
      });
      const r2 = await dispatchService.assignDriverWithGate({
        companyId: user.company_id,
        orderId: pair.secondary.id,
        driverId: top.driver.id,
        performedBy: user.id,
        score: top.score.total,
        reason: `Batched with ${pair.primary.client_name}`,
      });
      const ok = (r1.ok ? 1 : 0) + (r2.ok ? 1 : 0);
      toast({
        title: ok === 2 ? "Batch assigned" : ok === 1 ? "Partially assigned" : "Could not assign",
        description: `${top.driver.full_name} on ${pair.primary.client_name} + ${pair.secondary.client_name}`,
        variant: ok === 0 ? "destructive" : "default",
      });
      emitOrderUpdated(
        [r1.ok ? pair.primary.id : null, r2.ok ? pair.secondary.id : null].filter(Boolean) as string[],
        "batch-assign",
      );
      loadDispatchData();
      loadBatchPairs();
    } catch (error: any) {
      // Without this catch a scorer/assign failure rejected unhandled and
      // left the button stuck on "Assigning..." with no feedback.
      console.error("Batch assign failed:", error);
      toast({
        title: "Batch assign failed",
        description: error?.message || "Try assigning manually.",
        variant: "destructive",
      });
    } finally {
      setBatchAssigning(null);
    }
  };

  const loadDispatchData = useCallback(async () => {
    if (!user?.company_id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [queue, driverList] = await Promise.all([
        routeOptimizationService.getUnassignedOrderQueue(user.company_id, daysAhead, activeCustomDateRange ?? undefined),
        driverService.getAllDrivers(user.company_id),
      ]);

      // Drivers must be active to receive routes; legacy rows may not have
      // is_active set so default to true rather than excluding them.
      const activeDrivers = (driverList || []).filter(
        (d: any) => d.is_active === undefined || d.is_active === true
      );

      // Sort by event_date ascending so the most urgent unassigned orders sit at the top.
      const sortedOrders = [...queue.orders].sort((a: any, b: any) => {
        const da = a.event_date ? new Date(a.event_date).getTime() : Infinity;
        const db = b.event_date ? new Date(b.event_date).getTime() : Infinity;
        return da - db;
      });
      setUnassignedOrders(sortedOrders);
      setPlanningWindow({ fromDate: queue.fromDate, toDate: queue.toDate });
      setDrivers(activeDrivers);
    } catch (error: any) {
      console.error("Error loading dispatch data:", error);
      setLoadError(error?.message || "Check your connection and try again.");
      toast({
        title: "Could not load dispatch data",
        description: error?.message || "Check your connection and try again.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [user?.company_id, toast, daysAhead, activeCustomDateRange?.fromDate, activeCustomDateRange?.toDate]);

  useEffect(() => {
    loadDispatchData();
  }, [loadDispatchData]);

  useEffect(() => {
    if (!routeViewDate && planningWindow?.fromDate) setRouteViewDate(planningWindow.fromDate);
  }, [routeViewDate, planningWindow?.fromDate]);

  useEffect(() => {
    const companyId = user?.company_id;
    if (!companyId || !routeViewDate) return;
    let cancelled = false;
    setSavedRoutesLoading(true);
    routeOptimizationService.getRoutesForDate(companyId, routeViewDate)
      .then((routes) => {
        if (cancelled) return;
        const namedRoutes = routes.map((route) => ({
          ...route,
          driver_name: route.driver_name || drivers.find((driver) => driver.id === route.driver_id)?.full_name || "Driver",
        }));
        setSavedRoutes(namedRoutes);
        setSelectedRoute((current) => {
          const refreshed = current?.saved_route_id ? namedRoutes.find((route) => route.saved_route_id === current.saved_route_id) : null;
          if (refreshed) return refreshed;
          if (current?.route_date === routeViewDate && !current.saved_route_id) {
            return namedRoutes.find((route) => route.driver_id === current.driver_id) || current;
          }
          return namedRoutes[0] || null;
        });
      })
      .catch((error) => {
        if (cancelled) return;
        setSavedRoutes([]);
        toast({
          title: "Could not load saved routes",
          description: error?.message || "Try refreshing the route list.",
          variant: "destructive",
        });
      })
      .finally(() => { if (!cancelled) setSavedRoutesLoading(false); });
    return () => { cancelled = true; };
  }, [user?.company_id, routeViewDate, drivers, savedRouteRefresh, toast]);

  const handleDateRangePresetChange = (value: string) => {
    if (value === "custom") {
      if (planningWindow) {
        setCustomPlanningRange(planningWindow);
      } else {
        const fromDate = toLocalISO(new Date());
        const toDateValue = new Date(`${fromDate}T12:00:00`);
        toDateValue.setDate(toDateValue.getDate() + 30);
        setCustomPlanningRange({ fromDate, toDate: toLocalISO(toDateValue) });
      }
      setDateRangePreset("custom");
      return;
    }
    setDateRangePreset(Number(value) as 14 | 30 | 90);
  };

  const handleCustomDateChange = (field: "fromDate" | "toDate", value: string) => {
    if (!value) return;
    const current = customPlanningRange || planningWindow;
    if (!current) return;
    if (field === "fromDate") {
      setCustomPlanningRange({
        fromDate: value,
        toDate: current.toDate < value ? value : current.toDate,
      });
    } else {
      setCustomPlanningRange({
        fromDate: current.fromDate > value ? value : current.fromDate,
        toDate: value,
      });
    }
  };

  const openVenuePinEditor = (order: UnassignedQueueOrder) => {
    setPinEditOrder(order);
    setVenuePinDraft({
      address: order.venue_address || "",
      lat: null,
      lng: null,
      placeId: null,
      components: {},
    });
  };

  const closeVenuePinEditor = () => {
    if (savingVenuePin) return;
    setPinEditOrder(null);
    setVenuePinDraft(null);
  };

  const saveVenuePin = async () => {
    if (!user?.company_id || !pinEditOrder || !venuePinDraft) return;
    const { address, lat, lng } = venuePinDraft;
    const validPin = address.trim().length > 0
      && lat != null && lng != null
      && Number.isFinite(lat) && Number.isFinite(lng)
      && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
    if (!validPin) {
      toast({
        title: "Choose a map result first",
        description: "Select the correct delivery venue from the address suggestions to save its map pin.",
        variant: "destructive",
      });
      return;
    }

    setSavingVenuePin(true);
    try {
      const { data, error } = await supabase
        .from("orders")
        .update({ venue_address: address.trim(), venue_lat: lat, venue_lng: lng })
        .eq("id", pinEditOrder.id)
        .eq("company_id", user.company_id)
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("The order was not updated. Refresh and try again.");

      toast({
        title: "Venue pin saved",
        description: `${pinEditOrder.client_name}'s order is now ready for route planning.`,
      });
      emitOrderUpdated([pinEditOrder.id], "venue-pin-update");
      setPinEditOrder(null);
      setVenuePinDraft(null);
      await Promise.all([loadDispatchData(), loadBatchPairs()]);
    } catch (error: any) {
      console.error("Could not save venue pin:", error);
      toast({
        title: "Could not save venue pin",
        description: error?.message || "Check the venue address and try again.",
        variant: "destructive",
      });
    } finally {
      setSavingVenuePin(false);
    }
  };

  // RP-B (route-planning audit, RP-5): realtime channel scoped to the
  // caller's company so two ops admins planning routes in parallel
  // see each other's assignments without a manual Refresh. Without
  // this the unassigned queue could include orders another admin had
  // already taken, leading to "no eligible driver" toasts when the
  // gated assign attempt collided with the optimistic-lock check in
  // dispatchService. Subscribes to orders (assignment changes) and
  // driver_assignments (the audit row insert that lands when an
  // assignment lands through the gated path).
  useEffect(() => {
    const companyId = user?.company_id;
    if (!companyId) return;
    const channelKey = `admin-route-planning-realtime:${companyId}`;
    const channel = (supabase as any)
      .channel(channelKey)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders", filter: `company_id=eq.${companyId}` },
        () => { loadDispatchData(); loadBatchPairs(); setSavedRouteRefresh((revision) => revision + 1); },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "driver_assignments", filter: `company_id=eq.${companyId}` },
        () => { loadDispatchData(); loadBatchPairs(); setSavedRouteRefresh((revision) => revision + 1); },
      )
      .subscribe();
    return () => {
      (supabase as any).removeChannel(channel);
    };
  }, [user?.company_id, loadDispatchData, loadBatchPairs]);

  /**
   * Auto-assign drivers to every unassigned order. For each order, runs the
   * dispatch matcher to find the top-scored driver, then commits the
   * assignment via the gated service. Returns counts so we can toast a
   * single summary rather than one toast per assignment.
   */
  const autoAssignAll = async () => {
    if (!user?.company_id) return;
    const routeableOrders = unassignedOrders.filter(hasValidVenueCoordinates);
    if (drivers.length === 0) {
      toast({ title: "No active drivers", variant: "destructive" });
      return;
    }
    if (routeableOrders.length === 0) {
      toast({ title: "No route-ready orders", description: "Add valid venue pins before auto-assigning these orders." });
      return;
    }
    setAutoAssigning(true);
    let assigned = 0;
    let skipped = 0;
    const assignedIds: string[] = [];
    try {
      for (const order of routeableOrders) {
        const o: any = order;
        const suggestions = await dispatchService.suggestDriversForOrder(user.company_id, {
          id: o.order_id || o.id,
          event_date: o.event_date,
          event_time: o.event_time,
          venue_lat: o.venue_lat ?? o.delivery_lat ?? null,
          venue_lng: o.venue_lng ?? o.delivery_lng ?? null,
          region_id: o.region_id ?? null,
          requires_refrigeration: !!o.requires_refrigeration,
        }, 1);
        const top = suggestions.find(s => s.capacity.ok && s.feasibility.ok && s.vehicle.ok);
        if (!top) { skipped += 1; continue; }
        const orderId = o.order_id || o.id;
        const r = await dispatchService.assignDriverWithGate({
          companyId: user.company_id,
          orderId,
          driverId: top.driver.id,
          performedBy: user.id,
          score: top.score.total,
          reason: "Auto-assigned from route planning",
        });
        if (r.ok) {
          assigned += 1;
          assignedIds.push(orderId);
        } else {
          skipped += 1;
        }
      }
      toast({
        title: `Auto-assigned ${assigned} order${assigned === 1 ? "" : "s"}`,
        description: [
          skipped > 0 ? `${skipped} skipped (no eligible driver).` : null,
          missingLocationOrders.length > 0 ? `${missingLocationOrders.length} still need venue pins before routing.` : null,
        ].filter(Boolean).join(" ") || "All route-ready orders now have a driver.",
      });
      emitOrderUpdated(assignedIds, "auto-assign");
      loadDispatchData();
      loadBatchPairs();
    } catch (error: any) {
      // Same unhandled-rejection trap as handleBatchAssign: a mid-loop
      // failure previously froze the button in "Matching..." forever.
      console.error("Auto-assign failed:", error);
      toast({
        title: "Auto-assign failed",
        description: error?.message || `Assigned ${assigned} before the failure. Refresh and try again.`,
        variant: "destructive",
      });
    } finally {
      setAutoAssigning(false);
    }
  };

  const optimizeAllRoutes = async () => {
    if (!user?.company_id) return;
    if (drivers.length === 0) {
      toast({
        title: "No active drivers",
        description: "Add at least one driver before running the optimiser.",
        variant: "destructive",
      });
      return;
    }
    const routeableOrders = unassignedOrders.filter(hasValidVenueCoordinates);
    if (routeableOrders.length === 0) {
      toast({
        title: "No route-ready orders",
        description: "Add valid venue pins to the unassigned orders before optimising routes.",
      });
      return;
    }

    setOptimising(true);
    try {
      const routes = await routeOptimizationService.optimizeAllDriverRoutes(user.company_id, daysAhead, activeCustomDateRange ?? undefined);

      // The service returns routes keyed by driver_id only; weave the
      // driver name in so the UI can label cards correctly.
      const named = routes.map((route) => {
        const driver = drivers.find((d) => d.id === route.driver_id);
        return { ...route, driver_name: driver?.full_name || "Driver" };
      });

      setOptimizedRoutes(named);
      if (named.length > 0) {
        if (named[0].route_date) setRouteViewDate(named[0].route_date);
        setSelectedRoute(named[0]);
        toast({
          title: "Routes optimised",
          description: `Built ${named.length} route${named.length === 1 ? "" : "s"} across ${named.reduce((sum, r) => sum + r.stops.length, 0)} stops.${unassignedOrders.length > routeableOrders.length ? ` ${unassignedOrders.length - routeableOrders.length} order${unassignedOrders.length - routeableOrders.length === 1 ? " needs" : "s need"} a venue pin and were left out.` : ""}`,
        });
      } else {
        toast({
          title: "Optimiser returned no routes",
          description: "Drivers may be missing GPS coordinates. Check driver profiles.",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Error optimizing routes:", error);
      toast({
        title: "Optimisation failed",
        description: "Could not build routes. Try again or check the console.",
        variant: "destructive",
      });
    } finally {
      setOptimising(false);
    }
  };

  const applyRoute = async (route: OptimizedRoute) => {
    try {
      const success = await routeOptimizationService.saveOptimizedRoute(route);
      if (!success) {
        throw new Error("saveOptimizedRoute returned false");
      }

      toast({
        title: "Route applied",
        description: `${route.driver_name} now sees ${route.stops.length} stops in the driver portal.`,
      });

      // Drop the applied route's stops from the optimisation panel and
      // refresh unassigned orders so the dispatcher sees the queue shrink.
      setOptimizedRoutes((prev) => prev.filter((r) =>
        r.driver_id !== route.driver_id || r.route_date !== route.route_date,
      ));
      setSelectedRoute(null);
      setSavedRouteRefresh((revision) => revision + 1);
      emitOrderUpdated(route.stops.map((stop) => stop.order_id), "route-apply");
      loadDispatchData();
    } catch (error) {
      console.error("Error applying route:", error);
      toast({
        title: "Could not apply route",
        description: "Route was not saved. Try again.",
        variant: "destructive",
      });
    }
  };

  const filteredOrders = unassignedOrders.filter((order) => {
    if (statusFilter !== "all" && order.status !== statusFilter) return false;
    return true;
  });
  const routeableOrders = unassignedOrders.filter(hasValidVenueCoordinates);
  const missingLocationOrders = unassignedOrders.filter((order) => !hasValidVenueCoordinates(order));
  const venuePinIsReady = !!venuePinDraft
    && venuePinDraft.address.trim().length > 0
    && venuePinDraft.lat != null && venuePinDraft.lng != null
    && Number.isFinite(venuePinDraft.lat) && Number.isFinite(venuePinDraft.lng)
    && venuePinDraft.lat >= -90 && venuePinDraft.lat <= 90
    && venuePinDraft.lng >= -180 && venuePinDraft.lng <= 180;

  const datePreviewRoutes = optimizedRoutes.filter((route) => route.route_date === routeViewDate);
  const savedRoutesForSelectedDate = savedRoutes.filter((route) => route.route_date === routeViewDate);
  const previewRoutesWithoutSaved = datePreviewRoutes.filter((preview) =>
    !savedRoutesForSelectedDate.some((saved) => saved.driver_id === preview.driver_id && saved.route_date === preview.route_date),
  );
  const routesForSelectedDate = [...savedRoutesForSelectedDate, ...previewRoutesWithoutSaved];
  const routeDriverOptions = Array.from(new Map([
    ...drivers.map((driver) => [driver.id, { id: driver.id, full_name: driver.full_name || "Driver" }] as const),
    ...savedRoutesForSelectedDate.map((route) => [route.driver_id, { id: route.driver_id, full_name: route.driver_name || "Driver" }] as const),
  ]).values()).sort((a, b) => a.full_name.localeCompare(b.full_name));
  const filteredRoutes = routesForSelectedDate.filter((route) => {
    if (driverFilter !== "all" && route.driver_id !== driverFilter) return false;
    return true;
  });

  const getRouteStats = (route: OptimizedRoute) => {
    return routeOptimizationService.calculateRouteStats(route);
  };

  return (
    <>
      <NoIndexMeta />
      <Head>
        <title>Route planning - CateringMS</title>
      </Head>

      <AdminNav />

      <div className="admin-page-shell">
        <PortalShell className="min-h-0 bg-transparent dark:bg-transparent">
          {/* Page Header */}
          <PortalHeader
            variant="hero"
            className="mb-3 px-3 py-3 sm:px-5 sm:py-4"
            title="Route planning"
            icon={Route}
            subtitle={
              /* RP-B (route-planning audit, RP-3): honest copy. Pre-
                 RP-B this claimed "for tomorrow" but no date filter
                 was applied anywhere - the queue surfaces every
                 unassigned confirmed order regardless of date. And
                 "Capacity, time-conflict, and vehicle gates run
                 before any assignment lands" is only true for the
                 Auto-assign + Batch paths (both go through
                 dispatchService.assignDriverWithGate). The Apply
                 path on optimised routes still bypasses every
                 gate; that refactor is its own PR. New copy
                 describes what's actually true today. */
              "Assign drivers and optimise delivery routes for upcoming orders."
            }
            meta={
              !loading && !loadError ? (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                    <span className={`h-1.5 w-1.5 rounded-full ${unassignedOrders.length === 0 ? "bg-emerald-400" : "bg-amber-400"}`} />
                    {unassignedOrders.length} awaiting a driver
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                    {drivers.length} active driver{drivers.length === 1 ? "" : "s"}
                  </span>
                  {batchPairs.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                      {batchPairs.length} batchable pair{batchPairs.length === 1 ? "" : "s"}
                    </span>
                  )}
                </>
              ) : undefined
            }
            actions={
            <div className="col-span-full flex w-full items-center justify-end gap-1.5 sm:flex-wrap xl:w-auto">
                <Button
                  type="button"
                  onClick={autoAssignAll}
                  disabled={autoAssigning || routeableOrders.length === 0 || drivers.length === 0}
                  size="sm"
                  variant="outline"
                  className="h-10 w-10 shrink-0 border-brand-primary/80 p-0 text-brand-primary hover:bg-brand-primary/10 md:w-auto md:px-3"
                  title="Score route-ready orders and assign the top-matched driver"
                  aria-label="Auto-assign drivers"
                >
                  {autoAssigning ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  <span className="sr-only md:not-sr-only">{autoAssigning ? "Matching..." : "Auto-assign drivers"}</span>
                </Button>
                <Button
                  type="button"
                  onClick={optimizeAllRoutes}
                  disabled={optimising || routeableOrders.length === 0 || drivers.length === 0}
                  size="sm"
                  className="h-10 w-10 shrink-0 bg-brand-primary p-0 hover:opacity-90 md:w-auto md:px-3"
                  title="Optimise routes"
                  aria-label="Optimise routes"
                >
                  {optimising ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Navigation className="h-4 w-4" />
                  )}
                  <span className="sr-only md:not-sr-only">{optimising ? "Optimising..." : "Optimise routes"}</span>
                </Button>
            </div>
            }
          />
          <PageWorkbench />

          {/* Surfaced load failure with a Retry, instead of a queue that
              silently reads 0 and looks like an empty dispatch day. */}
          {loadError && (
            <div className="mb-6 rounded-lg border border-rose-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-bold text-rose-900 mb-1">Couldn&apos;t load dispatch data</h2>
              <p className="text-sm text-slate-600 mb-3">{loadError}</p>
              <Button onClick={loadDispatchData} size="sm" disabled={loading} className="bg-brand-primary hover:bg-brand-primary/90">
                <RefreshCw className="w-4 h-4 mr-2" /> Retry
              </Button>
            </div>
          )}

          {/* Stats Overview - command-centre StatTile row, live values
              from loaded state. Unassigned count stays semantic amber
              while orders wait on a driver. */}
          <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatTile
              label={<span className="inline-flex items-center gap-1">Awaiting a driver <InfoTooltip content={`Upcoming orders without an active delivery assignment in the ${dateRangePreset === "custom" ? "selected date range" : `next ${daysAhead} days`}. Orders with missing venue pins are included but cannot be routed yet.`} /></span>}
              value={
                loading ? "-" : (
                  <span className={unassignedOrders.length > 0 ? "text-amber-600 dark:text-amber-400" : undefined}>
                    {unassignedOrders.length}
                  </span>
                )
              }
              hint={unassignedOrders.length > 0 && planningWindow
                ? `${formatLocalDate(tenantDateTime(planningWindow.fromDate, "12:00"))} – ${formatLocalDate(tenantDateTime(planningWindow.toDate, "12:00"))}`
                : "Queue is clear"}
              icon={AlertCircle}
              compact
              className="px-3 py-3 sm:px-4 sm:py-3.5"
            />
            <StatTile
              label={<span className="inline-flex items-center gap-1">Active drivers <InfoTooltip content={"Drivers with role=driver on your team. Drivers without an explicit is_active flag count as active."} /></span>}
              value={loading ? "-" : drivers.length}
              hint="Eligible for assignment"
              icon={Truck}
              compact
              className="px-3 py-3 sm:px-4 sm:py-3.5"
            />
            <StatTile
              label={<span className="inline-flex items-center gap-1">Optimised routes <InfoTooltip content={"How many routes the optimiser has built so far in this session."} /></span>}
              value={optimizedRoutes.length}
              hint="Built this session"
              icon={Route}
              compact
              className="px-3 py-3 sm:px-4 sm:py-3.5"
            />
            <StatTile
              label={<span className="inline-flex items-center gap-1">Total distance <InfoTooltip content={"Total kilometres across every route built in this session."} /></span>}
              value={`${optimizedRoutes.reduce((sum, r) => sum + r.total_distance, 0).toFixed(1)} km`}
              hint="Across every built route"
              icon={TrendingUp}
              compact
              className="px-3 py-3 sm:px-4 sm:py-3.5"
            />
          </div>

          {/* Empty state (suppressed while a load failure is showing,
              zeros from a failed fetch are not a clear dispatch day) */}
          {!loading && !loadError && unassignedOrders.length === 0 && optimizedRoutes.length === 0 && (
            <Card className="mb-6 border-dashed">
              <CardContent className="py-12 text-center">
                <CheckCircle className="h-12 w-12 text-brand-primary mx-auto mb-3" />
                <h3 className="text-lg font-semibold text-slate-900">No orders awaiting a driver</h3>
                <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
                  There are no unassigned confirmed orders in the {dateRangePreset === "custom" ? "selected date range" : `next ${daysAhead} days`}.
                </p>
                <Button asChild size="sm" variant="outline" className="mt-4">
                  <Link href={withSlug("/admin/orders")}>View orders</Link>
                </Button>
              </CardContent>
            </Card>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Unassigned + Routes column */}
            <div className="lg:col-span-1 space-y-4">
              {/* Phase 3: batch suggestions */}
              {batchPairs.length > 0 && (
                <Card collapsible defaultOpen={false} collapseLabel="Batch suggestions" className="border-brand-primary/20 bg-brand-primary/5">
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Sparkles className="h-4 w-4 text-brand-primary" />
                      Batch suggestions
                      <InfoTooltip content={"Two unassigned orders close in distance and time. Sending them to one driver saves a trip. Click Batch to auto-assign the top-scored driver to both."} />
                    </CardTitle>
                    <CardDescription>
                      {batchPairs.length} pair{batchPairs.length === 1 ? "" : "s"} can ride together
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {batchPairs.slice(0, 5).map(pair => {
                      const isAssigning = batchAssigning === pair.primary.id;
                      return (
                        <div key={`${pair.primary.id}-${pair.secondary.id}`} className="rounded-md border border-brand-primary/20 bg-white p-2.5">
                          <div className="text-xs space-y-1">
                            <p className="font-medium text-slate-900 truncate">{pair.primary.client_name}</p>
                            <p className="font-medium text-slate-900 truncate">+ {pair.secondary.client_name}</p>
                            <p className="text-slate-500 tabular-nums">
                              {pair.distance_km}km apart · {pair.minutes_apart}m gap
                            </p>
                          </div>
                          <Button
                            size="sm"
                            disabled={isAssigning}
                            onClick={() => handleBatchAssign(pair)}
                            className="w-full mt-2 h-7 text-xs bg-brand-primary hover:bg-brand-primary/90 gap-1.5"
                          >
                            <Sparkles className="w-3 h-3" />
                            {isAssigning ? "Assigning..." : "Batch to one driver"}
                          </Button>
                        </div>
                      );
                    })}
                    {batchPairs.length > 5 && (
                      <p className="text-xs text-slate-500 text-center pt-1">
                        + {batchPairs.length - 5} more pair{batchPairs.length - 5 === 1 ? "" : "s"}
                      </p>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Orders awaiting a driver */}
              <Card id="route-planning-unassigned" data-chat-section="admin.route-planning.unassigned" data-chat-section-label="Orders awaiting a driver">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <AlertCircle className="h-5 w-5 text-orange-500" />
                        Orders awaiting a driver
                        <InfoTooltip content={`Confirmed orders with no active delivery assignment in the ${dateRangePreset === "custom" ? "selected date range" : `next ${daysAhead} days`}. Orders missing map pins remain visible but are excluded from route optimisation.`} />
                      </CardTitle>
                  <CardDescription>
                    {filteredOrders.length} shown · {unassignedOrders.length} awaiting a driver
                    {planningWindow && (
                      <span className="mt-0.5 block">
                        {formatLocalDate(tenantDateTime(planningWindow.fromDate, "12:00"))} – {formatLocalDate(tenantDateTime(planningWindow.toDate, "12:00"))}
                      </span>
                    )}
                  </CardDescription>
                    </div>
                    {/* Phase 22 #3: unassigned queue CSV. Dispatch
                        leads working from a phone or handing the
                        queue off to a colleague needed a flat list. */}
                    <Button
                      variant="outline"
                      size="sm"
                      title="Export orders awaiting a driver to CSV"
                      aria-label="Export orders awaiting a driver to CSV"
                      disabled={filteredOrders.length === 0}
                      onClick={() => {
                        const esc = (v: any) => {
                          if (v == null) return "";
                          const s = String(v).replace(/"/g, '""');
                          return /[",\n]/.test(s) ? `"${s}"` : s;
                        };
                        const headers = [
                          "Client", "Event date", "Event time", "Venue",
                          "Guests", "Status", "Venue pin",
                        ];
                        const lines = [headers.join(",")];
                        for (const o of filteredOrders as any[]) {
                          lines.push([
                            esc(o.client_name || ""),
                            esc(o.event_date || ""),
                            esc(o.event_time || ""),
                            esc(o.venue_address || o.venue_name || ""),
                            esc(o.guest_count ?? ""),
                            esc(o.status || ""),
                            hasValidVenueCoordinates(o) ? "Ready to route" : "Missing venue pin",
                          ].join(","));
                        }
                        // RP-B (route-planning audit, RP-4): leading
                        // BOM so Excel-ZA renders ZAR + accented
                        // venue names correctly. Same fix shipped on
                        // /admin/calendar (task #116).
                        const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `awaiting-driver-${toLocalISO(new Date())}.csv`;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                      }}
                      className="h-9 w-9 shrink-0 gap-1.5 p-0 md:h-9 md:w-auto md:px-3"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span className="sr-only md:not-sr-only">CSV</span>
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
                    <div className="min-w-0 space-y-1.5">
                      <label id="route-planning-window-label" htmlFor="route-planning-window" className="block text-xs font-semibold text-slate-700">Planning date range</label>
                      <Select value={String(dateRangePreset)} onValueChange={handleDateRangePresetChange}>
                        <SelectTrigger id="route-planning-window" aria-labelledby="route-planning-window-label" className="h-10 w-full bg-white text-sm">
                          <SelectValue placeholder="Next 30 days" />
                        </SelectTrigger>
                        <SelectContent align="start" className="w-[min(24rem,calc(100vw-2rem))]">
                          <SelectItem value="14">Next 14 days</SelectItem>
                          <SelectItem value="30">Next 30 days</SelectItem>
                          <SelectItem value="90">Next 90 days</SelectItem>
                          <SelectItem value="custom">Custom dates</SelectItem>
                        </SelectContent>
                      </Select>
                      {dateRangePreset === "custom" && customPlanningRange && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <label className="min-w-0 space-y-1 text-xs font-medium text-slate-600">
                            <span className="block">From</span>
                            <input
                              type="date"
                              aria-label="Planning start date"
                              value={customPlanningRange.fromDate}
                              onChange={(event) => handleCustomDateChange("fromDate", event.target.value)}
                              className="h-10 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 text-sm font-normal text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/30"
                            />
                          </label>
                          <label className="min-w-0 space-y-1 text-xs font-medium text-slate-600">
                            <span className="block">To</span>
                            <input
                              type="date"
                              aria-label="Planning end date"
                              min={customPlanningRange.fromDate}
                              value={customPlanningRange.toDate}
                              onChange={(event) => handleCustomDateChange("toDate", event.target.value)}
                              className="h-10 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 text-sm font-normal text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/30"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <label id="unassigned-status-filter-label" htmlFor="unassigned-status-filter" className="block text-xs font-semibold text-slate-700">Order status</label>
                      <Select value={statusFilter} onValueChange={setStatusFilter}>
                        <SelectTrigger id="unassigned-status-filter" aria-labelledby="unassigned-status-filter-label" className="h-10 w-full bg-white text-sm">
                          <SelectValue placeholder="All statuses" />
                        </SelectTrigger>
                        <SelectContent align="start" className="w-[min(24rem,calc(100vw-2rem))]">
                          <SelectItem value="all">All statuses</SelectItem>
                          <SelectItem value="confirmed">Confirmed</SelectItem>
                          <SelectItem value="preparing">Preparing</SelectItem>
                          <SelectItem value="ready">Ready</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {missingLocationOrders.length > 0 && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900" role="status">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                      <p><strong>{missingLocationOrders.length} order{missingLocationOrders.length === 1 ? " needs" : "s need"} a venue pin.</strong> Choose <strong>Set pin</strong> beside an order, search for its delivery venue, select the matching address, then save the pin. Route optimisation will include it after the location is saved.</p>
                    </div>
                  )}

                  {loading ? (
                    /* Skeleton renders inside the shell so the nav +
                       hero never disappear during a load. */
                    <div className="space-y-2 py-1" aria-hidden="true">
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="h-16 rounded-md border border-slate-200 bg-slate-100/70 animate-pulse" />
                      ))}
                    </div>
                  ) : filteredOrders.length === 0 ? (
                    unassignedOrders.length > 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center">
                        <p className="text-sm font-medium text-slate-800">No orders match this status.</p>
                        <p className="mt-1 text-xs text-slate-500">There are {unassignedOrders.length} orders awaiting a driver with other statuses.</p>
                        <Button type="button" variant="outline" size="sm" className="mt-3 h-9" onClick={() => setStatusFilter("all")}>
                          Show all statuses
                        </Button>
                      </div>
                    ) : (
                      <p className="py-6 text-center text-sm text-slate-500">
                        No unassigned orders are in this planning window.
                      </p>
                    )
                  ) : (
                    <div className="space-y-2 max-h-[400px] overflow-y-auto">
                      {filteredOrders.map((order) => {
                        const o: any = order;
                        const clientName = order.client_name;
                        const hasVenuePin = hasValidVenueCoordinates(order);
                        const slack = o.event_date
                          ? minutesUntilSlaBreach(o.event_date, o.event_time, slaMinutes)
                          : Number.POSITIVE_INFINITY;
                        const atRisk = slack <= 0;
                        const eventDt = o.event_date && o.event_time
                          ? (tenantDateTime(o.event_date, o.event_time) ?? new Date(NaN))
                          : o.event_date ? (tenantDateTime(o.event_date, "12:00") ?? new Date(NaN)) : null;
                        const minsToEvent = eventDt && !isNaN(eventDt.getTime())
                          ? (eventDt.getTime() - Date.now()) / 60_000
                          : null;
                        return (
                          <div
                            key={order.id}
                            className={`rounded-md border p-3 text-sm ${
                              atRisk             ? "border-rose-300 bg-rose-50/50" :
                              minsToEvent && minsToEvent < 1440 ? "border-amber-300 bg-amber-50/40" :
                                                                   "border-slate-200 bg-white"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <p className="font-medium text-slate-900 truncate">{order.client_name}</p>
                                  {atRisk && (
                                    <Badge className="bg-rose-100 text-rose-800 border-0 text-[9px] font-bold tracking-wide">URGENT</Badge>
                                  )}
                                </div>
                                <p className="text-xs text-slate-500 truncate">{order.venue_address}</p>
                                <p className={`text-xs mt-1 tabular-nums ${
                                  atRisk             ? "text-rose-700 font-semibold" :
                                  minsToEvent && minsToEvent < 1440 ? "text-amber-700 font-medium" :
                                                                       "text-slate-500"
                                }`}>
                                  {o.event_date} {formatClock(o.event_time)}
                                  {minsToEvent != null && (
                                    <span> · {formatMinutesAsCountdown(minsToEvent).replace("-", "in ")}</span>
                                  )}
                                </p>
                              </div>
                              <div className="flex shrink-0 flex-col items-end gap-1.5">
                                <Badge variant="outline" className="text-xs capitalize">{order.status}</Badge>
                                {!hasVenuePin && <Badge className="border-0 bg-amber-100 text-[10px] text-amber-900">Needs venue pin</Badge>}
                                {!hasVenuePin && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 gap-1 border-amber-300 px-2 text-xs text-amber-900 hover:bg-amber-50"
                                    aria-label={`Set venue pin for ${clientName}`}
                                    onClick={() => openVenuePinEditor(order)}
                                  >
                                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                                    Set pin
                                  </Button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Optimised driver routes */}
              <Card id="route-planning-optimized" data-chat-section="admin.route-planning.optimized" data-chat-section-label="Optimised driver routes">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Truck className="h-5 w-5" />
                    Driver Routes
                    <InfoTooltip content={"One card per route. Click Apply to lock the route in, the driver gets a notification and the orders move to their portal."} />
                  </CardTitle>
                  <CardDescription>
                    {routesForSelectedDate.length} route{routesForSelectedDate.length === 1 ? "" : "s"} for {routeViewDate || "selected day"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="min-w-0 space-y-1.5">
                      <label htmlFor="driver-route-date" className="text-xs font-semibold text-slate-700">Route day</label>
                      <Input
                        id="driver-route-date"
                        type="date"
                        value={routeViewDate || planningWindow?.fromDate || ""}
                        onChange={(event) => {
                          setRouteViewDate(event.target.value);
                          setDriverFilter("all");
                          setSelectedRoute(null);
                        }}
                        className="h-10 bg-white text-sm"
                      />
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <label id="driver-route-filter-label" htmlFor="driver-route-filter" className="text-xs font-semibold text-slate-700">Driver</label>
                      <Select value={driverFilter} onValueChange={(value) => {
                        setDriverFilter(value);
                        const nextRoute = value === "all"
                          ? routesForSelectedDate[0] || null
                          : routesForSelectedDate.find((route) => route.driver_id === value) || null;
                        setSelectedRoute(nextRoute);
                      }}>
                        <SelectTrigger id="driver-route-filter" aria-labelledby="driver-route-filter-label" className="h-10 w-full bg-white text-sm sm:max-w-xs">
                          <SelectValue placeholder="All drivers" />
                        </SelectTrigger>
                        <SelectContent align="start" className="w-[min(24rem,calc(100vw-2rem))]">
                          <SelectItem value="all">All drivers</SelectItem>
                          {routeDriverOptions.map((d) => (
                            <SelectItem key={d.id} value={d.id}>
                              {d.full_name || "Driver"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {filteredRoutes.length === 0 ? (
                    routesForSelectedDate.length > 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                        <p className="text-sm font-medium text-slate-800">No routes for this driver.</p>
                        <p className="mt-1 text-xs text-slate-500">Choose another driver or show every route for this day.</p>
                        <Button type="button" variant="outline" size="sm" className="mt-3 h-9" onClick={() => { setDriverFilter("all"); setSelectedRoute(null); }}>
                          Show all drivers
                        </Button>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                        <Route className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
                        <p className="mt-2 text-sm font-medium text-slate-800">{savedRoutesLoading ? "Loading routes…" : `No saved or assigned routes for ${routeViewDate || "this day"}.`}</p>
                        <p className="mt-1 text-xs text-slate-500">Choose another day, or optimise the unassigned deliveries to preview routes.</p>
                        <Button type="button" variant="outline" size="sm" className="mt-3 h-9" onClick={optimizeAllRoutes} disabled={optimising || routeableOrders.length === 0 || drivers.length === 0}>
                          {optimising ? <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Route className="mr-1.5 h-3.5 w-3.5" />}
                          {optimising ? "Optimising…" : "Optimise routes"}
                        </Button>
                      </div>
                    )
                  ) : (
                    filteredRoutes.map((route, index) => {
                      const stats = getRouteStats(route);
                      return (
                        <Card
                          key={route.saved_route_id || `${route.driver_id}:${route.route_date || "undated"}`}
                          className={`cursor-pointer transition-all ${
                            selectedRoute?.saved_route_id
                              ? selectedRoute.saved_route_id === route.saved_route_id
                              : selectedRoute?.driver_id === route.driver_id && selectedRoute?.route_date === route.route_date
                              ? "ring-2 ring-brand-primary/60 bg-brand-primary/5"
                              : "hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                          }`}
                          onClick={() => setSelectedRoute(route)}
                        >
                          <CardContent className="p-3 sm:p-4">
                            <div className="flex items-start justify-between mb-3">
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="w-8 h-8 rounded-full bg-brand-primary text-white flex items-center justify-center font-semibold flex-shrink-0">
                                  {index + 1}
                                </div>
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 truncate">{route.driver_name || "Driver"}</p>
                                  <p className="text-xs text-slate-500">{route.route_date ? formatLocalDate(tenantDateTime(route.route_date, "12:00")) : "Date unavailable"} · {route.stops.length} stop{route.stops.length === 1 ? "" : "s"}</p>
                                </div>
                              </div>
                              {route.route_source === "saved" ? (
                                <Badge className="bg-emerald-100 text-emerald-800 flex-shrink-0">
                                  Saved{route.route_status ? ` · ${route.route_status.replace(/_/g, " ")}` : ""}
                                </Badge>
                              ) : route.route_source === "assigned" ? (
                                <Badge className="bg-blue-100 text-blue-800 flex-shrink-0">Assigned</Badge>
                              ) : route.infeasible_count != null && route.infeasible_count > 0 ? (
                                <Badge className="bg-rose-100 text-rose-800 flex-shrink-0 gap-1">
                                  <AlertCircle className="w-3 h-3" />
                                  {route.infeasible_count} late
                                </Badge>
                              ) : (
                                <Badge className="bg-brand-primary/15 text-brand-primary flex-shrink-0">
                                  <CheckCircle className="w-3 h-3 mr-1" />
                                  Ready
                                </Badge>
                              )}
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs sm:text-sm">
                              <div className="flex items-center gap-1 text-slate-600">
                                <Route className="w-3 h-3" />
                                <span>{stats.totalStops} stops</span>
                              </div>
                              <div className="flex items-center gap-1 text-slate-600">
                                <Navigation className="w-3 h-3" />
                                <span>~{route.total_distance.toFixed(1)} km planned</span>
                              </div>
                              <div className="flex items-center gap-1 text-slate-600">
                                <Clock className="w-3 h-3" />
                                <span>~{route.total_duration} min planned</span>
                              </div>
                              <div className="flex items-center gap-1 text-slate-600">
                                <Fuel className="w-3 h-3" />
                                <span>R{stats.estimatedFuelCost}</span>
                              </div>
                            </div>

                            {!route.saved_route_id && route.route_source !== "assigned" && (
                              <Button
                                size="sm"
                                className="mt-3 h-9 w-full text-xs sm:text-sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  applyRoute(route);
                                }}
                              >
                                <Save className="w-3 h-3 mr-1" />
                                Apply &amp; notify driver
                              </Button>
                            )}
                          </CardContent>
                        </Card>
                      );
                    })
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Map & Details */}
            <div className="lg:col-span-2">
              {selectedRoute && user?.company_id && selectedRoute.route_date && (selectedRoute.route_source === "saved" || selectedRoute.route_source === "assigned") && (
                <DriverDayItinerary key={`${selectedRoute.driver_id}:${selectedRoute.route_date}`} driverId={selectedRoute.driver_id} companyId={user.company_id} date={selectedRoute.route_date} driverName={selectedRoute.driver_name} />
              )}
              <Card className="flex h-[520px] flex-col sm:h-[620px] lg:h-[700px]">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <MapPin className="h-5 w-5" />
                    Route Visualisation
                  </CardTitle>
                  <CardDescription>
                    {selectedRoute
                      ? `Showing ${selectedRoute.route_source === "saved" ? "saved" : selectedRoute.route_source === "assigned" ? "assigned" : "optimised preview"} route · ${selectedRoute.stops.length} stops${selectedRoute.route_date ? ` · ${selectedRoute.route_date}` : ""}`
                      : "Select a route to view on map"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="min-h-0 flex-1">
                  {selectedRoute ? (
                    user?.company_id && (selectedRoute.route_source === "saved" || selectedRoute.route_source === "assigned") ? (
                      <LiveDriverRouteMap key={selectedRoute.driver_id} route={selectedRoute} companyId={user.company_id} driverId={selectedRoute.driver_id} />
                    ) : <RouteMap route={selectedRoute} companyId={user?.company_id} />
                  ) : (
                    <div className="h-full flex items-center justify-center bg-slate-100 rounded-lg">
                      <div className="text-center">
                        <MapPin className="h-16 w-16 text-slate-400 mx-auto mb-4" />
                        <p className="text-slate-500">
                          {routesForSelectedDate.length === 0
                            ? "No route is available for this day"
                            : "Select a driver route from the list"}
                        </p>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Route Details */}
              {selectedRoute && (
                <Card className="mt-6">
                  <CardHeader>
                    <CardTitle>Scheduled stops</CardTitle>
                    <CardDescription>{selectedRoute.driver_name || "Driver"} ? {selectedRoute.route_date} ? {selectedRoute.stops.filter((stop) => ["delivered", "completed"].includes(stop.status)).length} of {selectedRoute.stops.length} delivered. Distances and route duration are estimates.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {selectedRoute.infeasible_count != null && selectedRoute.infeasible_count > 0 && (
                      <div className="mb-4 p-3 rounded-md border border-rose-200 bg-rose-50 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 border-rose-200 mt-0.5 shrink-0" />
                        <div className="text-sm">
                          <p className="font-semibold text-rose-800">
                            {selectedRoute.infeasible_count} of {selectedRoute.stops.length} stop{selectedRoute.stops.length === 1 ? "" : "s"} will breach the time window
                          </p>
                          <p className="text-xs text-rose-700 mt-0.5">
                            Predicted arrival is later than the delivery deadline. Reassign or split the route.
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="space-y-4">
                      {selectedRoute.stops.map((stop: any, index: number) => (
                        <div
                          key={stop.id}
                          className={`flex items-start gap-4 pb-4 border-b last:border-0 ${
                            stop.time_window_breach ? "bg-rose-50/40 -mx-2 px-2 rounded" : ""
                          }`}
                        >
                          <div className="flex-shrink-0">
                            <div className={`w-8 h-8 rounded-full text-white flex items-center justify-center font-semibold text-sm ${
                              stop.time_window_breach ? "bg-rose-600" : "bg-brand-primary"
                            }`}>
                              {index + 1}
                            </div>
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between mb-1 gap-2 flex-wrap">
                              <h4 className="font-semibold text-slate-900 truncate">{stop.client_name}</h4>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <Badge variant="outline" className={["delivered", "completed"].includes(stop.status) ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "text-slate-700"}>{(stop.status || "Scheduled").replace(/_/g, " ")}</Badge>
                                {stop.time_window_breach && (
                                  <Badge className="bg-rose-100 text-rose-800 border-0 text-[10px] gap-1">
                                    <AlertCircle className="w-3 h-3" />
                                    Will be late
                                  </Badge>
                                )}
                                <Badge className={
                                  stop.priority === 1 ? "bg-rose-100 text-rose-800" :
                                  stop.priority === 3 ? "bg-gray-100 text-gray-800" :
                                  "bg-yellow-100 text-yellow-800"
                                }>
                                  {stop.priority === 1 ? "High" : stop.priority === 3 ? "Low" : "Normal"} priority
                                </Badge>
                              </div>
                            </div>
                            <p className="text-sm text-slate-600 mb-2 break-words">{stop.venue_address}</p>
                            <div className="flex items-center gap-4 text-xs text-slate-500 flex-wrap">
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                Scheduled delivery {stop.delivery_time ? new Date(stop.delivery_time).toLocaleString("en-ZA", { dateStyle: "short", timeStyle: "short" }) : "-"}
                              </span>
                              {stop.picked_up_at && <span>Picked up {new Date(stop.picked_up_at).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}</span>}
                              {stop.delivered_at && <span className="text-emerald-800">Delivered {new Date(stop.delivered_at).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}</span>}
                              {stop.picked_up_at && stop.delivered_at && Date.parse(stop.delivered_at) >= Date.parse(stop.picked_up_at) && <span>Pickup to delivery: {Math.round((Date.parse(stop.delivered_at) - Date.parse(stop.picked_up_at)) / 60000)} min</span>}
                              {stop.predicted_arrival_at && (
                                <span className={`flex items-center gap-1 tabular-nums ${
                                  stop.time_window_breach ? "text-rose-700 font-medium" : "text-brand-primary"
                                }`}>
                                  <Clock className="w-3 h-3" />
                                  Estimated arrival {new Date(stop.predicted_arrival_at).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}
                                  {stop.slack_minutes != null && (
                                    <span className="text-slate-500">
                                      {" "}({stop.slack_minutes >= 0 ? `${stop.slack_minutes}m slack` : `${Math.abs(stop.slack_minutes)}m late`})
                                    </span>
                                  )}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Environmental Impact */}
                    <div className="mt-6 p-4 bg-brand-primary/10 rounded-lg">
                      <h4 className="font-semibold text-brand-primary mb-2 flex items-center gap-2">
                        <Leaf className="h-4 w-4" />
                        Environmental impact
                      </h4>
                      <p className="text-sm text-brand-primary">
                        This optimised route will produce approximately{" "}
                        <span className="font-semibold">
                          {routeOptimizationService.calculateRouteStats(selectedRoute).carbonFootprint.toFixed(2)} kg CO₂
                        </span>
                        . Route optimisation helps cut emissions by up to 30%.
                      </p>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </PortalShell>
      </div>

      <Dialog
        open={!!pinEditOrder}
        onOpenChange={(open) => { if (!open) closeVenuePinEditor(); }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Set venue pin</DialogTitle>
            <DialogDescription>
              Search for the exact delivery venue and select the matching address. The saved map location is used to build the driver route.
            </DialogDescription>
          </DialogHeader>

          {pinEditOrder && (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                <p className="font-medium text-slate-900">{pinEditOrder.client_name}</p>
                <p className="mt-0.5 text-xs text-slate-600">
                  {pinEditOrder.event_date} · {pinEditOrder.venue_address || "No venue address saved"}
                </p>
              </div>

              <div className="space-y-2">
                <label htmlFor="route-planning-venue-pin-address" className="text-sm font-medium text-slate-800">
                  Delivery venue address
                </label>
                <AddressAutocomplete
                  id="route-planning-venue-pin-address"
                  value={venuePinDraft?.address || ""}
                  onChange={setVenuePinDraft}
                  countryCode="za"
                  disabled={savingVenuePin}
                  hint="Select the correct address suggestion to save its map coordinates."
                  className="w-full"
                />
              </div>

              {venuePinIsReady ? (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900" role="status">
                  <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Map pin selected: {venuePinDraft!.lat!.toFixed(5)}, {venuePinDraft!.lng!.toFixed(5)}</span>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900" role="status">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Typing an address alone will not set a pin. Choose a result from the suggestions before saving.</span>
                </div>
              )}

              <DialogFooter className="gap-2 sm:gap-2">
                <Button type="button" variant="outline" onClick={closeVenuePinEditor} disabled={savingVenuePin}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={saveVenuePin}
                  disabled={!venuePinIsReady || savingVenuePin}
                  className="bg-brand-primary hover:bg-brand-primary/90"
                >
                  {savingVenuePin ? "Saving pin…" : "Save venue pin"}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Footer />
      <ChatBot userRole="admin" companyId={user?.company_id} />
    </>
  );
}

// RTE-A (route-planning audit, RTE-1 + RTE-2): defense-in-depth +
// admit sales_admin (visibility for client calls) and region_admin
// (RLS-narrowed regional queue). Command-centre audit: OWNER added,
// it was missing from the baseline admin tier with no documented reason.
export default function RoutePlanning() {
  return (
    <ProtectedRoute allowedRoles={[UserRole.SUPER_ADMIN, UserRole.OWNER, UserRole.COMPANY_ADMIN, UserRole.ADMIN, UserRole.SALES_ADMIN, UserRole.REGION_ADMIN]}>
      <RoutePlanningInner />
    </ProtectedRoute>
  );
}
