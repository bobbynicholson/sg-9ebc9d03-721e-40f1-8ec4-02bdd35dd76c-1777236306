/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import { googleMapsService } from "./googleMapsService";
import { notificationService } from "./notificationService";
import { UserRole } from "@/types/app";
import { DEFAULT_TENANT_TIMEZONE, tenantToday, toLocalISO } from "@/lib/localDate";
import { tenantDateTime } from "@/lib/portalTime";
import { isAutomatedTestOrder } from "@/lib/testDataDetection";
import { getOperationalAnchors, isFreshDriverLocation, isNearOperationalArea, isValidGeoPoint } from "@/lib/liveDriverLocation";

const ACTIVE_DELIVERY_ASSIGNMENT_STATUSES = [
  "assigned",
  "accepted",
  "en_route",
  "picked_up",
  "at_venue",
  "delivered",
  "completed",
];

const DELIVERY_ASSIGNMENT_OR_LEGACY_FILTER = "assignment_type.eq.delivery,assignment_type.is.null";

function resolveDeliveryInstant(order: any, timezone: string): string | null {
  const raw = String(order?.delivery_time || "").trim();
  if (raw && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
    const absolute = new Date(raw);
    if (!Number.isNaN(absolute.getTime())) return absolute.toISOString();
  }

  const localDateTime = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2}(?::\d{2})?)/.exec(raw);
  const localTime = /^(\d{1,2}:\d{2}(?::\d{2})?)/.exec(raw);
  const date = localDateTime?.[1] || order?.event_date;
  const time = localDateTime?.[2] || localTime?.[1] || order?.event_time || "12:00";
  if (!date) return null;
  const instant = tenantDateTime(String(date), String(time), "12:00", timezone);
  return instant && !Number.isNaN(instant.getTime()) ? instant.toISOString() : null;
}

export interface DeliveryStop {
  id: string;
  order_id: string;
  client_name: string;
  event_date?: string | null;
  event_time?: string | null;
  region_id?: string | null;
  dispatch_origin_address?: string | null;
  dispatch_origin_lat?: number | null;
  dispatch_origin_lng?: number | null;
  requires_refrigeration?: boolean | null;
  venue_address: string;
  venue_lat: number;
  venue_lng: number;
  delivery_time: string;
  /** Wall-clock HH:MM the driver leaves the kitchen with the food.
   *  Distinct from delivery_time (when they arrive at venue) - the
   *  driver's first question is "when do I collect?" not "when do
   *  I drop?". Optional because not every tenant fills it in. */
  pickup_time?: string | null;
  priority: number;
  status: string;
  picked_up_at?: string | null;
  delivered_at?: string | null;
  /** Phase 2B: arrival buffer in minutes used to check feasibility. */
  arrival_buffer_minutes?: number;
  /** Phase 2B: filled by the optimiser. ISO string. */
  predicted_arrival_at?: string;
  /** Phase 2B: filled by the optimiser. True when predicted arrival is past delivery_time - buffer. */
  time_window_breach?: boolean;
  /** Phase 2B: filled by the optimiser. Slack in minutes; negative means breach. */
  slack_minutes?: number;
}

export type UnassignedQueueOrder = Omit<DeliveryStop, "venue_lat" | "venue_lng"> & {
  venue_lat: number | null;
  venue_lng: number | null;
};

export function hasValidVenueCoordinates(
  order: Pick<UnassignedQueueOrder, "venue_lat" | "venue_lng">,
): order is { venue_lat: number; venue_lng: number } {
  return Number.isFinite(order.venue_lat)
    && Number.isFinite(order.venue_lng)
    && order.venue_lat! >= -90
    && order.venue_lat! <= 90
    && order.venue_lng! >= -180
    && order.venue_lng! <= 180;
}

export interface OptimizedRoute {
  driver_id: string;
  /** Tenant-local service date. Routes never combine stops from different days. */
  route_date?: string;
  /** Present when this route was loaded from delivery_routes. */
  saved_route_id?: string;
  route_status?: string | null;
  route_source?: "saved" | "assigned" | "preview";
  driver_name?: string;
  stops: DeliveryStop[];
  total_distance: number;
  total_duration: number;
  estimated_completion: string;
  /** Phase 2B: how many stops in the route would breach their time window. */
  infeasible_count?: number;
  /** Phase 2B: false when one or more stops breach. */
  feasible?: boolean;
}

interface RouteSegment {
  from: DeliveryStop;
  to: DeliveryStop;
  distance: number;
  duration: number;
}

/**
 * Route Optimization Service
 * Implements intelligent route planning using:
 * 1. Nearest Neighbor algorithm (greedy approach)
 * 2. Time window constraints
 * 3. Priority weighting
 * 4. Real-time traffic considerations
 */
export const routeOptimizationService = {
  /**
   * Calculate distance between two points using Haversine formula
   * Returns distance in kilometers
   */
  calculateDistance(
    lat1: number,
    lng1: number,
    lat2: number,
    lng2: number
  ): number {
    const R = 6371; // Earth's radius in km
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  },

  /**
   * Calculate estimated travel time based on distance
   * Assumes average speed of 40 km/h in urban areas
   */
  estimateTravelTime(distanceKm: number): number {
    const avgSpeedKmh = 40;
    return (distanceKm / avgSpeedKmh) * 60; // Returns minutes
  },

  /** Load saved route plans and manually assigned delivery stops for one service day. */
  async getRoutesForDate(companyId: string, routeDate: string): Promise<OptimizedRoute[]> {
    if (!companyId || !routeDate) return [];
    const { data: routeRows, error: routeError } = await (supabase as any)
      .from("delivery_routes")
      .select(`
        id, company_id, driver_id, route_date, status, total_distance, estimated_duration,
        stops:delivery_route_stops(
          id, order_id, stop_name, stop_address, stop_lat, stop_lng, latitude, longitude,
          sequence_number, estimated_arrival_time, status, reason, stop_type
        )
      `)
      .eq("company_id", companyId)
      .eq("route_date", routeDate)
      .order("created_at", { ascending: false });
    if (routeError) throw routeError;
    const { data: company } = await supabase
      .from("companies")
      .select("timezone")
      .eq("id", companyId)
      .maybeSingle();
    const timezone = company?.timezone || DEFAULT_TENANT_TIMEZONE;
    const [year, month, day] = routeDate.split("-").map(Number);
    const nextDate = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
    const dayStart = tenantDateTime(routeDate, "00:00", "00:00", timezone);
    const dayEnd = tenantDateTime(nextDate, "00:00", "00:00", timezone);
    if (!dayStart || !dayEnd) throw new Error("Could not resolve the selected route day.");

    const [assignmentsResult, assignedOrdersResult] = await Promise.all([
      (supabase as any).from("driver_assignments")
        .select("id, order_id, driver_id, assignment_type, status, scheduled_for, service_sitting_id, picked_up_at, delivered_at")
        .eq("company_id", companyId)
        .in("status", ACTIVE_DELIVERY_ASSIGNMENT_STATUSES)
        .gte("scheduled_for", dayStart.toISOString())
        .lt("scheduled_for", dayEnd.toISOString())
        .or("assignment_type.eq.delivery,assignment_type.is.null"),
      (supabase as any).from("orders")
        .select("*")
        .eq("company_id", companyId)
        .eq("event_date", routeDate)
        .is("deleted_at", null)
        .is("cancelled_at", null)
        .in("status", ["confirmed", "preparing", "ready", "in_transit", "delivered", "completed"])
        .or("assigned_driver_id.not.is.null,driver_id.not.is.null,secondary_driver_id.not.is.null"),
    ]);
    if (assignmentsResult.error) throw assignmentsResult.error;
    if (assignedOrdersResult.error) throw assignedOrdersResult.error;
    const assignmentRows = (assignmentsResult.data || []) as any[];
    const directOrders = (assignedOrdersResult.data || []) as any[];
    const allRouteRows = (routeRows || []) as any[];
    const orderIds = Array.from(new Set([
      ...allRouteRows.flatMap((route) => (route.stops || []).map((stop: any) => stop.order_id).filter(Boolean)),
      ...assignmentRows.map((assignment) => assignment.order_id).filter(Boolean),
      ...directOrders.map((order) => order.id),
    ]));
    const [ordersResult, sittingsResult] = await Promise.all([
      orderIds.length
        ? (supabase as any).from("orders").select("*").eq("company_id", companyId).in("id", orderIds)
        : Promise.resolve({ data: [], error: null }),
      assignmentRows.some((assignment) => assignment.service_sitting_id)
        ? (supabase as any).from("service_sittings")
          .select("id, order_id, sequence_number, service_time, venue_name, venue_address, venue_lat, venue_lng")
          .eq("company_id", companyId)
          .in("id", assignmentRows.map((assignment) => assignment.service_sitting_id).filter(Boolean))
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (ordersResult.error) throw ordersResult.error;
    if (sittingsResult.error) throw sittingsResult.error;
    const ordersById = new Map<string, any>((ordersResult.data || []).map((order: any) => [order.id, order]));
    const sittingsById = new Map<string, any>((sittingsResult.data || []).map((sitting: any) => [sitting.id, sitting]));
    const driverIds = Array.from(new Set([
      ...allRouteRows.map((route) => route.driver_id),
      ...assignmentRows.map((assignment) => assignment.driver_id),
      ...directOrders.flatMap((order) => [order.assigned_driver_id, order.driver_id, order.secondary_driver_id]),
    ].filter(Boolean)));
    const { data: driverRows, error: driversError } = driverIds.length
      ? await supabase.from("profiles").select("id, full_name").eq("company_id", companyId).in("id", driverIds)
      : { data: [], error: null };
    if (driversError) throw driversError;
    const driversById = new Map<string, string>((driverRows || []).map((driver: any) => [driver.id, driver.full_name || "Driver"]));

    const savedRoutes = allRouteRows
      .map((route) => {
        const stops = [...(route.stops || [])]
          .sort((a: any, b: any) => Number(a.sequence_number || 0) - Number(b.sequence_number || 0))
          .map((savedStop: any) => {
            const order = savedStop.order_id ? ordersById.get(savedStop.order_id) : null;
            const lat = Number(savedStop.stop_lat ?? savedStop.latitude ?? order?.venue_lat);
            const lng = Number(savedStop.stop_lng ?? savedStop.longitude ?? order?.venue_lng);
            return {
              id: savedStop.id || savedStop.order_id || `${route.id}:${savedStop.sequence_number}`,
              order_id: savedStop.order_id || savedStop.id,
              client_name: savedStop.stop_name || order?.client_name || "Delivery stop",
              event_date: order?.event_date || route.route_date,
              event_time: order?.event_time || null,
              region_id: order?.region_id || null,
              dispatch_origin_address: order?.dispatch_origin_address || null,
              dispatch_origin_lat: order?.dispatch_origin_lat == null ? null : Number(order.dispatch_origin_lat),
              dispatch_origin_lng: order?.dispatch_origin_lng == null ? null : Number(order.dispatch_origin_lng),
              requires_refrigeration: !!order?.requires_refrigeration,
              venue_address: savedStop.stop_address || order?.venue_address || "",
              venue_lat: Number.isFinite(lat) ? lat : Number.NaN,
              venue_lng: Number.isFinite(lng) ? lng : Number.NaN,
              delivery_time: savedStop.estimated_arrival_time || resolveDeliveryInstant(order, timezone) || `${route.route_date}T12:00:00`,
              pickup_time: order?.pickup_time || null,
              priority: Number(order?.priority || 2),
              status: ["delivered", "completed"].includes(order?.status) ? order.status : savedStop.status || order?.status || "assigned",
              picked_up_at: assignmentRows.find((a) => a.driver_id === route.driver_id && a.order_id === order?.id)?.picked_up_at || null,
              delivered_at: assignmentRows.find((a) => a.driver_id === route.driver_id && a.order_id === order?.id)?.delivered_at || null,
            } as DeliveryStop;
          });
        return {
          driver_id: route.driver_id,
          route_date: route.route_date,
          saved_route_id: route.id,
          route_status: route.status,
          route_source: "saved" as const,
          driver_name: driversById.get(route.driver_id) || "Driver",
          stops,
          total_distance: Number(route.total_distance || 0),
          total_duration: Number(route.estimated_duration || 0),
          estimated_completion: stops[stops.length - 1]?.delivery_time || `${route.route_date}T12:00:00`,
        } as OptimizedRoute;
      })
      .filter((route) => route.stops.length > 0);

    const savedOrderKeys = new Set(savedRoutes.flatMap((route) => route.stops.map((stop) => `${route.driver_id}:${stop.order_id}`)));
    const assignedByDriver = new Map<string, DeliveryStop[]>();
    const assignedOrderKeys = new Set<string>();
    for (const assignment of assignmentRows) {
      const order = ordersById.get(assignment.order_id);
      if (!order || !assignment.driver_id) continue;
      const orderKey = `${assignment.driver_id}:${assignment.order_id}`;
      if (savedOrderKeys.has(orderKey)) continue;
      const sitting = assignment.service_sitting_id ? sittingsById.get(assignment.service_sitting_id) : null;
      const lat = Number(sitting?.venue_lat ?? order.venue_lat);
      const lng = Number(sitting?.venue_lng ?? order.venue_lng);
      const stop: DeliveryStop = {
        id: assignment.id,
        order_id: order.id,
        client_name: order.client_name || "Delivery stop",
        event_date: routeDate,
        event_time: sitting?.service_time || order.event_time || null,
        region_id: order.region_id || null,
        dispatch_origin_address: order.dispatch_origin_address || null,
        dispatch_origin_lat: order.dispatch_origin_lat == null ? null : Number(order.dispatch_origin_lat),
        dispatch_origin_lng: order.dispatch_origin_lng == null ? null : Number(order.dispatch_origin_lng),
        requires_refrigeration: !!order.requires_refrigeration,
        venue_address: sitting?.venue_address || order.venue_address || "",
        venue_lat: Number.isFinite(lat) ? lat : Number.NaN,
        venue_lng: Number.isFinite(lng) ? lng : Number.NaN,
        delivery_time: assignment.scheduled_for || resolveDeliveryInstant(order, timezone) || `${routeDate}T12:00:00`,
        pickup_time: order.pickup_time || null,
        priority: Number(order.priority || 2),
        status: assignment.status || order.status || "assigned",
        picked_up_at: assignment.picked_up_at || null,
        delivered_at: assignment.delivered_at || null,
      };
      const stops = assignedByDriver.get(assignment.driver_id) || [];
      stops.push(stop);
      assignedByDriver.set(assignment.driver_id, stops);
      assignedOrderKeys.add(orderKey);
    }
    for (const order of directOrders) {
      const driverId = order.assigned_driver_id || order.driver_id || order.secondary_driver_id;
      if (!driverId) continue;
      const orderKey = `${driverId}:${order.id}`;
      if (savedOrderKeys.has(orderKey) || assignedOrderKeys.has(orderKey)) continue;
      const lat = Number(order.venue_lat);
      const lng = Number(order.venue_lng);
      const stop: DeliveryStop = {
        id: order.id,
        order_id: order.id,
        client_name: order.client_name || "Delivery stop",
        event_date: routeDate,
        event_time: order.event_time || null,
        region_id: order.region_id || null,
        dispatch_origin_address: order.dispatch_origin_address || null,
        dispatch_origin_lat: order.dispatch_origin_lat == null ? null : Number(order.dispatch_origin_lat),
        dispatch_origin_lng: order.dispatch_origin_lng == null ? null : Number(order.dispatch_origin_lng),
        requires_refrigeration: !!order.requires_refrigeration,
        venue_address: order.venue_address || "",
        venue_lat: Number.isFinite(lat) ? lat : Number.NaN,
        venue_lng: Number.isFinite(lng) ? lng : Number.NaN,
        delivery_time: resolveDeliveryInstant(order, timezone) || `${routeDate}T12:00:00`,
        pickup_time: order.pickup_time || null,
        priority: Number(order.priority || 2),
        status: order.status || "assigned",
      };
      const stops = assignedByDriver.get(driverId) || [];
      stops.push(stop);
      assignedByDriver.set(driverId, stops);
      assignedOrderKeys.add(orderKey);
    }

    const assignedRoutes: OptimizedRoute[] = Array.from(assignedByDriver.entries()).map(([driverId, stops]) => {
      stops.sort((a, b) => Date.parse(a.delivery_time) - Date.parse(b.delivery_time));
      const origin = stops.find((stop) => Number.isFinite(stop.dispatch_origin_lat) && Number.isFinite(stop.dispatch_origin_lng));
      let distance = 0;
      let duration = 0;
      let from = origin && Number.isFinite(origin.dispatch_origin_lat) && Number.isFinite(origin.dispatch_origin_lng)
        ? [origin.dispatch_origin_lat, origin.dispatch_origin_lng] as [number, number]
        : null;
      for (const stop of stops) {
        if (!Number.isFinite(stop.venue_lat) || !Number.isFinite(stop.venue_lng)) continue;
        if (from) {
          const leg = this.calculateDistance(from[0], from[1], stop.venue_lat, stop.venue_lng);
          distance += leg;
          duration += this.estimateTravelTime(leg);
        }
        from = [stop.venue_lat, stop.venue_lng];
      }
      return {
        driver_id: driverId,
        driver_name: driversById.get(driverId) || "Driver",
        route_date: routeDate,
        route_source: "assigned",
        route_status: "assigned",
        stops,
        total_distance: Math.round(distance * 100) / 100,
        total_duration: Math.round(duration),
        estimated_completion: stops[stops.length - 1]?.delivery_time || `${routeDate}T12:00:00`,
      };
    });

    return [...savedRoutes, ...assignedRoutes];
  },

  /**
   * Optimize route using Nearest Neighbor algorithm with constraints
   * Enhanced with priority weighting and time windows
   */
  async optimizeRoute(
    driverId: string,
    stops: DeliveryStop[],
    startLat?: number,
    startLng?: number
  ): Promise<OptimizedRoute | null> {
    if (stops.length === 0) {
      return null;
    }

    // Get driver's current location or use first stop
    let currentLat = startLat || stops[0].venue_lat;
    let currentLng = startLng || stops[0].venue_lng;

    const unvisited = [...stops];
    const optimizedStops: DeliveryStop[] = [];
    let totalDistance = 0;
    let totalDuration = 0;
    // RP-B (route-planning audit, RP-2): anchor the cursor at the
    // earliest stop deadline minus a 90-minute lead, not the wall
    // clock. Pre-RP-B `new Date()` produced bogus slack: a tomorrow-
    // for-tomorrow plan run at 14:00 today predicted arrivals
    // starting 14:00 today against deadlines 28 hours later, so 2-opt
    // saw zero infeasibility incentive and optimised on raw distance.
    // Now slack is meaningful relative to each stop's deadline, and
    // the 2-opt penalty kicks in for risky orderings.
    const ROUTE_START_LEAD_MINUTES = 90;
    const _routeStartFromStops = (xs: DeliveryStop[]): Date => {
      let earliest = Number.POSITIVE_INFINITY;
      for (const s of xs) {
        const d = new Date(s.delivery_time).getTime();
        if (!isNaN(d) && d < earliest) earliest = d;
      }
      if (!isFinite(earliest)) return new Date();
      return new Date(earliest - ROUTE_START_LEAD_MINUTES * 60_000);
    };
    let currentTime = _routeStartFromStops(stops);

    // Nearest Neighbor algorithm with priority weighting
    while (unvisited.length > 0) {
      let nearestStop: DeliveryStop | null = null;
      let nearestDistance = Infinity;
      let nearestIndex = -1;

      // Find the nearest unvisited stop considering priority
      unvisited.forEach((stop, index) => {
        const distance = this.calculateDistance(
          currentLat,
          currentLng,
          stop.venue_lat,
          stop.venue_lng
        );

        // Priority weighting: high priority (1) gets 0.5x distance, normal (2) gets 1x, low (3) gets 1.5x
        const priorityWeight = stop.priority === 1 ? 0.5 : stop.priority === 3 ? 1.5 : 1;
        const weightedDistance = distance * priorityWeight;

        // Time window consideration: if delivery time is soon, reduce weighted distance
        const deliveryTime = new Date(stop.delivery_time);
        const timeUntilDelivery = deliveryTime.getTime() - currentTime.getTime();
        const hoursUntilDelivery = timeUntilDelivery / (1000 * 60 * 60);

        let timeWeight = 1;
        if (hoursUntilDelivery < 1) {
          timeWeight = 0.3; // Very urgent
        } else if (hoursUntilDelivery < 2) {
          timeWeight = 0.6; // Somewhat urgent
        }

        const finalWeight = weightedDistance * timeWeight;

        if (finalWeight < nearestDistance) {
          nearestDistance = distance; // Use actual distance for totals
          nearestStop = stop;
          nearestIndex = index;
        }
      });

      if (nearestStop) {
        // Estimate travel time
        const travelTime = this.estimateTravelTime(nearestDistance);
        totalDuration += travelTime;
        totalDistance += nearestDistance;

        // Update current time (travel time + 15 min stop time)
        const arrivalTime = new Date(currentTime.getTime() + travelTime * 60000);

        // Phase 2B: time-window feasibility per stop.
        // Slack = (delivery_time - arrival_buffer) - predicted_arrival.
        // Negative slack means we'll be late.
        const buffer = nearestStop.arrival_buffer_minutes ?? 0;
        const deliveryDeadline = new Date(nearestStop.delivery_time);
        let slackMinutes: number | undefined;
        let timeWindowBreach = false;
        if (!isNaN(deliveryDeadline.getTime())) {
          const deadlineMs = deliveryDeadline.getTime() - buffer * 60000;
          slackMinutes = Math.round((deadlineMs - arrivalTime.getTime()) / 60000);
          timeWindowBreach = slackMinutes < 0;
        }

        // Add stop to optimised route with predicted arrival info
        optimizedStops.push({
          ...nearestStop,
          predicted_arrival_at: arrivalTime.toISOString(),
          time_window_breach: timeWindowBreach,
          slack_minutes: slackMinutes,
        });

        // Update current time and position (travel + 15 min service)
        currentTime = new Date(arrivalTime.getTime() + 15 * 60000);
        currentLat = nearestStop.venue_lat;
        currentLng = nearestStop.venue_lng;

        // Remove from unvisited
        unvisited.splice(nearestIndex, 1);
      }
    }

    // Phase 2 #10: 2-opt improvement pass. Greedy nearest-neighbour
    // routinely produces routes with crossing edges (the classic NN
    // weakness). 2-opt walks every pair of non-adjacent edges and
    // reverses the sub-tour between them when the swap cuts total
    // cost (distance + a heavy time-window penalty). Repeats until
    // no improving swap exists. Cost function:
    //   cost = sum(distance_km) + INFEASIBILITY_PENALTY * breaches
    // The penalty (10000 km) means the optimiser will gladly take a
    // dramatically longer drive to remove a single time-window
    // breach - which is exactly what we want for catering. Skipped
    // when fewer than 4 stops because there's nothing to swap.
    let bestStops = optimizedStops;
    if (optimizedStops.length >= 4) {
      bestStops = this._twoOptImprove(
        optimizedStops,
        startLat ?? optimizedStops[0].venue_lat,
        startLng ?? optimizedStops[0].venue_lng,
      );
    }

    // Recompute the journey totals against the (possibly reordered)
    // sequence so the response numbers match the actual stop order.
    let recomputedDistance = 0;
    let recomputedDuration = 0;
    // RP-B (RP-2): mirror the anchor used by the nearest-neighbour
    // pass so the recompute pass produces consistent timestamps.
    let cursorTime = _routeStartFromStops(bestStops);
    let cursorLat = startLat ?? bestStops[0].venue_lat;
    let cursorLng = startLng ?? bestStops[0].venue_lng;
    let recomputedInfeasible = 0;
    const finalStops: DeliveryStop[] = bestStops.map((s) => {
      const leg = this.calculateDistance(cursorLat, cursorLng, s.venue_lat, s.venue_lng);
      const travel = this.estimateTravelTime(leg);
      recomputedDistance += leg;
      recomputedDuration += travel;
      const arrival = new Date(cursorTime.getTime() + travel * 60_000);
      const buffer = s.arrival_buffer_minutes ?? 0;
      const deadline = new Date(s.delivery_time);
      let slack: number | undefined;
      let breach = false;
      if (!isNaN(deadline.getTime())) {
        slack = Math.round((deadline.getTime() - buffer * 60_000 - arrival.getTime()) / 60_000);
        breach = slack < 0;
      }
      if (breach) recomputedInfeasible += 1;
      cursorTime = new Date(arrival.getTime() + 15 * 60_000);
      cursorLat = s.venue_lat;
      cursorLng = s.venue_lng;
      return {
        ...s,
        predicted_arrival_at: arrival.toISOString(),
        time_window_breach: breach,
        slack_minutes: slack,
      };
    });

    return {
      driver_id: driverId,
      stops: finalStops,
      total_distance: Math.round(recomputedDistance * 100) / 100,
      total_duration: Math.round(recomputedDuration),
      estimated_completion: cursorTime.toISOString(),
      infeasible_count: recomputedInfeasible,
      feasible: recomputedInfeasible === 0,
    };
  },

  /**
   * Phase 2 #10: 2-opt local-search improvement on a sequenced route.
   * Returns the best-cost sequence found. Pure - doesn't mutate the
   * input array. Cost penalises time-window breaches heavily so the
   * solver prefers a longer feasible route over a shorter infeasible
   * one.
   *
   * Complexity: O(n^3) worst case (n^2 pairs * n cost evaluation),
   * which is fine for the realistic catering route size of < 30
   * stops. Caps at 200 outer iterations so we can't pathologically
   * loop on a flat-cost landscape.
   */
  _twoOptImprove(
    stops: DeliveryStop[],
    startLat: number,
    startLng: number,
  ): DeliveryStop[] {
    const INFEASIBILITY_PENALTY = 10_000;
    const SERVICE_MIN = 15;

    // RP-B (RP-2): anchor the 2-opt cost cursor at the earliest
    // deadline in the route minus a 90-minute lead, so swapping in a
    // later-deadline stop earlier in the sequence registers as a
    // breach in the cost function. Pre-RP-B `new Date()` made every
    // realistic tomorrow-route show zero breaches and 2-opt only
    // minimised raw distance.
    const _twoOptStartFromSeq = (xs: DeliveryStop[]): Date => {
      let earliest = Number.POSITIVE_INFINITY;
      for (const s of xs) {
        const d = new Date(s.delivery_time).getTime();
        if (!isNaN(d) && d < earliest) earliest = d;
      }
      if (!isFinite(earliest)) return new Date();
      return new Date(earliest - 90 * 60_000);
    };

    const routeCost = (seq: DeliveryStop[]): number => {
      let dist = 0;
      let breaches = 0;
      let lat = startLat;
      let lng = startLng;
      let cursor = _twoOptStartFromSeq(seq);
      for (const s of seq) {
        const leg = this.calculateDistance(lat, lng, s.venue_lat, s.venue_lng);
        dist += leg;
        const travel = this.estimateTravelTime(leg);
        const arrival = new Date(cursor.getTime() + travel * 60_000);
        const buffer = s.arrival_buffer_minutes ?? 0;
        const deadline = new Date(s.delivery_time);
        if (!isNaN(deadline.getTime())) {
          if (arrival.getTime() > deadline.getTime() - buffer * 60_000) breaches += 1;
        }
        cursor = new Date(arrival.getTime() + SERVICE_MIN * 60_000);
        lat = s.venue_lat;
        lng = s.venue_lng;
      }
      return dist + INFEASIBILITY_PENALTY * breaches;
    };

    let best = [...stops];
    let bestCost = routeCost(best);
    let improved = true;
    let outer = 0;
    while (improved && outer < 200) {
      improved = false;
      outer += 1;
      for (let i = 0; i < best.length - 1; i++) {
        for (let j = i + 1; j < best.length; j++) {
          // Reverse the slice [i, j] - classic 2-opt swap.
          const candidate = [
            ...best.slice(0, i),
            ...best.slice(i, j + 1).reverse(),
            ...best.slice(j + 1),
          ];
          const cost = routeCost(candidate);
          if (cost < bestCost - 1e-6) {
            best = candidate;
            bestCost = cost;
            improved = true;
          }
        }
      }
    }
    return best;
  },

  /**
   * Get all pending orders for a driver
   */
  async getDriverPendingOrders(driverId: string, companyId: string): Promise<DeliveryStop[]> {
    // Tenant scoping (driver portal restructure audit): every other
    // driver query filters on company_id; this one previously matched
    // only on the driver columns + status, so it leaned entirely on
    // RLS for isolation. Filter explicitly and refuse to run without
    // a tenant - defence in depth, and it keeps a driver profile that
    // somehow spans tenants from pulling another company's orders
    // onto the route board.
    if (!driverId || !companyId) return [];

    // This powers the driver's "Today's Routes" board, so it must use the
    // same bounded work window as the driver dashboard. The old query only
    // filtered by driver + status, which pulled every historical assigned
    // order into the route (including July jobs on an August route). Keep a
    // 14-day forward window for delivery work. Past event dates belong in
    // history; collections have their own assignment dates and workflow.
    // Use the tenant timezone so the boundary follows the
    // company's calendar rather than the operator's browser/UTC day.
    const { data: companyDateConfig, error: companyDateConfigError } = await supabase
      .from("companies")
      .select("timezone")
      .eq("id", companyId)
      .maybeSingle();
    if (companyDateConfigError) {
      console.warn("[routeOptimizationService] company timezone lookup failed; using default:", companyDateConfigError.message);
    }
    const timezone = companyDateConfig?.timezone || DEFAULT_TENANT_TIMEZONE;
    const today = tenantToday(timezone);
    const lowerDate = new Date(today);
    const upperDate = new Date(today);
    upperDate.setDate(upperDate.getDate() + 14);
    // orders.event_date is a date column. Compare date strings rather than
    // full timestamps so a tenant timezone offset cannot move the boundary
    // across a day and hide an otherwise valid assigned stop.
    const lowerISO = toLocalISO(lowerDate);
    const upperISO = toLocalISO(upperDate);

    // Orders may have either `driver_id` (legacy), `assigned_driver_id`
    // (primary), or `secondary_driver_id` (supporting driver) populated.
    // Keep all three paths visible to the driver who is actually assigned.
    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .eq("company_id", companyId)
      .or(`assigned_driver_id.eq.${driverId},driver_id.eq.${driverId},secondary_driver_id.eq.${driverId}`)
      .is("deleted_at", null)
      .is("cancelled_at", null)
      // Keep this in sync with the driver's assignment flow. Once dispatch
      // assigns a job, its order can remain `confirmed`/`ready` or move
      // through the driver states before the route board is opened.
      .in("status", [
        "pending",
        "confirmed",
        "preparing",
        "ready",
        "in_transit",
        "paused",
      ])
      .gte("event_date", lowerISO)
      .lte("event_date", upperISO)
      .not("venue_lat", "is", null)
      .not("venue_lng", "is", null);

    if (error) {
      console.error("Error fetching driver orders:", error);
      return [];
    }

    // A rejected/cancelled trip must not reappear through a stale legacy
    // orders.driver_id. The driver's latest whole-order delivery assignment
    // takes precedence over that fallback field.
    const candidateOrders = (data as any[]) || [];
    const { data: ownAssignments, error: ownAssignmentsError } = candidateOrders.length
      ? await (supabase as any).from("driver_assignments")
        .select("order_id, status, assigned_at")
        .eq("company_id", companyId).eq("driver_id", driverId)
        .in("order_id", candidateOrders.map((order) => order.id))
        .or(DELIVERY_ASSIGNMENT_OR_LEGACY_FILTER)
        .is("service_sitting_id", null)
        .order("assigned_at", { ascending: false })
      : { data: [], error: null };
    if (ownAssignmentsError) throw ownAssignmentsError;
    return candidateOrders.filter((order) => {
      if (isAutomatedTestOrder(order)) return false;
      const latest = ((ownAssignments || []) as any[]).find((assignment) => assignment.order_id === order.id);
      return !latest || !["rejected", "cancelled", "delivered", "completed"].includes(String(latest.status || "").toLowerCase());
    }).map((order) => {
      const deliveryTime = resolveDeliveryInstant(order, timezone);
      return {
        id: order.id,
        order_id: order.id,
        client_name: order.client_name,
        event_date: order.event_date ?? null,
        event_time: order.event_time ?? null,
        region_id: order.region_id ?? null,
        dispatch_origin_address: order.dispatch_origin_address ?? null,
        dispatch_origin_lat: order.dispatch_origin_lat == null ? null : Number(order.dispatch_origin_lat),
        dispatch_origin_lng: order.dispatch_origin_lng == null ? null : Number(order.dispatch_origin_lng),
        requires_refrigeration: !!order.requires_refrigeration,
        venue_address: order.venue_address,
        venue_lat: order.venue_lat,
        venue_lng: order.venue_lng,
        delivery_time: deliveryTime,
        pickup_time: order.pickup_time ?? null,
        priority: order.priority || 2,
        status: order.status,
      };
    });
  },

  /**
   * Get unassigned orders in the same selectable date window as Dispatch.
   * Keep orders without coordinates in the queue so they are visible, but
   * let the route optimiser use only orders with valid venue pins.
   */
  async getUnassignedOrderQueue(
    companyId: string,
    daysAhead: 14 | 30 | 90 = 30,
    customDateRange?: { fromDate: string; toDate: string },
  ): Promise<{
    orders: UnassignedQueueOrder[];
    fromDate: string;
    toDate: string;
  }> {
    // An order is unassigned only when both legacy `driver_id` and the
    // canonical `assigned_driver_id` are empty.
    const { data: company, error: companyErr } = await supabase
      .from("companies")
      .select("timezone, dispatch_settings")
      .eq("id", companyId)
      .maybeSingle();
    if (companyErr) console.error("[routeOptimizationService] company route settings lookup failed:", companyErr);
    const timezone = (company as any)?.timezone || DEFAULT_TENANT_TIMEZONE;
    const todayLocal = tenantToday(timezone);
    const today = customDateRange?.fromDate || toLocalISO(todayLocal);
    const horizonLocal = new Date(todayLocal);
    horizonLocal.setDate(horizonLocal.getDate() + daysAhead);
    const horizon = customDateRange?.toDate || toLocalISO(horizonLocal);
    if (today > horizon) throw new Error("The end date must be on or after the start date.");
    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .is("cancelled_at", null)
      .is("driver_id", null)
      .is("assigned_driver_id", null)
      .in("status", ["confirmed", "preparing", "ready"])
      .gte("event_date", today)
      .lte("event_date", horizon);

    if (error) {
      console.error("Error fetching unassigned orders:", error);
      throw error;
    }

    // Pull the arrival buffer from dispatch_settings so each stop carries it
    // through the optimiser. Falls back to 30 minutes when unset.
    const configuredBuffer = Number(
      (company as any)?.dispatch_settings?.arrival_buffer_minutes ?? 30,
    );
    const arrivalBufferMinutes = Number.isFinite(configuredBuffer) ? Math.max(0, configuredBuffer) : 30;

    const now = Date.now();
    const scheduledOrders = ((data as any[]) || [])
      .filter((order) => !isAutomatedTestOrder(order))
      .map((order) => ({ order, deliveryTime: resolveDeliveryInstant(order, timezone) }))
      // Same-day jobs whose service deadline has passed need operational
      // follow-up; they must not be offered as an upcoming delivery route.
      .filter(({ deliveryTime }) => !!deliveryTime && new Date(deliveryTime).getTime() >= now);

    const candidateOrderIds = scheduledOrders.map(({ order }) => order.id);
    if (candidateOrderIds.length === 0) return { orders: [], fromDate: today, toDate: horizon };

    // Multi-sitting dispatch writes the canonical driver assignment against
    // each sitting. Those assignments do not necessarily populate
    // orders.assigned_driver_id / orders.driver_id, so the order-only query
    // above can otherwise count an already-dispatched booking as unassigned.
    // Keep legacy rows with a null assignment_type in scope as deliveries.
    const { data: activeDeliveryAssignments, error: assignmentError } = await (supabase as any)
      .from("driver_assignments")
      .select("order_id")
      .eq("company_id", companyId)
      .in("order_id", candidateOrderIds)
      .in("status", ACTIVE_DELIVERY_ASSIGNMENT_STATUSES)
      .or(DELIVERY_ASSIGNMENT_OR_LEGACY_FILTER);

    if (assignmentError) {
      console.error("Error checking active delivery assignments:", assignmentError);
      throw assignmentError;
    }

    const assignedOrderIds = new Set(
      ((activeDeliveryAssignments as Array<{ order_id: string }> | null) || []).map((assignment) => assignment.order_id),
    );

    const orders = scheduledOrders
      .filter(({ order }) => !assignedOrderIds.has(order.id))
      .map(({ order, deliveryTime }) => {
        const venueLat = order.venue_lat == null ? null : Number(order.venue_lat);
        const venueLng = order.venue_lng == null ? null : Number(order.venue_lng);
        const hasCoordinates = venueLat !== null && venueLng !== null
          && Number.isFinite(venueLat) && Number.isFinite(venueLng)
          && venueLat >= -90 && venueLat <= 90
          && venueLng >= -180 && venueLng <= 180;
        return {
          id: order.id,
          order_id: order.id,
          client_name: order.client_name,
          event_date: order.event_date ?? null,
          event_time: order.event_time ?? null,
          region_id: order.region_id ?? null,
          dispatch_origin_address: order.dispatch_origin_address ?? null,
          dispatch_origin_lat: order.dispatch_origin_lat == null ? null : Number(order.dispatch_origin_lat),
          dispatch_origin_lng: order.dispatch_origin_lng == null ? null : Number(order.dispatch_origin_lng),
          requires_refrigeration: !!order.requires_refrigeration,
          venue_address: order.venue_address,
          venue_lat: hasCoordinates ? venueLat : null,
          venue_lng: hasCoordinates ? venueLng : null,
          delivery_time: deliveryTime,
          pickup_time: order.pickup_time ?? null,
          priority: order.priority || 2,
          status: order.status,
          arrival_buffer_minutes: arrivalBufferMinutes,
        };
      });
    return { orders, fromDate: today, toDate: horizon };
  },

  /** Route-ready subset of the dispatch queue for optimisation. */
  async getUnassignedOrders(
    companyId: string,
    daysAhead: 14 | 30 | 90 = 30,
    customDateRange?: { fromDate: string; toDate: string },
  ): Promise<DeliveryStop[]> {
    return (await this.getUnassignedOrderQueue(companyId, daysAhead, customDateRange)).orders
      .filter(hasValidVenueCoordinates);
  },

  /**
   * Optimize routes for all available drivers
   * Distributes orders evenly and optimizes each driver's route
   *
   * RP-B (route-planning audit, RP-1): pre-RP-B this queried
   * `profiles.available` + `profiles.current_lat/current_lng` which do
   * not exist on the table. The select silently errored, the catch
   * block toasted "No available drivers found", and the page's primary
   * CTA ("Optimise routes") was DOA - it had never produced output.
   * Now: GPS is sourced from `driver_locations` (the canonical single-
   * row-per-driver table dispatchService.ts already uses), driver-
   * activity is gated on `profiles.is_active`, and missing GPS is
   * tolerated (drivers without a recent ping are still included; the
   * optimiser falls back to the first stop's location as the anchor).
   */
  async optimizeAllDriverRoutes(
    companyId: string,
    daysAhead: 14 | 30 | 90 = 30,
    customDateRange?: { fromDate: string; toDate: string },
  ): Promise<OptimizedRoute[]> {
    // Active drivers on the company. is_active is the live flag;
    // missing values are treated as active to match the page's own
    // loadDispatchData filter.
    const { data: driverRows, error: driverError } = await (supabase as any)
      .from("profiles")
      .select("id, full_name, is_active")
      .eq("company_id", companyId)
      .eq("role", "driver")
      .is("deleted_at", null);

    if (driverError || !driverRows || driverRows.length === 0) {
      console.error("[routeOptimizationService] no drivers found:", driverError);
      return [];
    }

    const drivers = (driverRows as any[]).filter(
      (d) => d.is_active === null || d.is_active === undefined || d.is_active === true,
    );
    if (drivers.length === 0) return [];

    // Current GPS coordinates from the canonical driver_locations
    // table. Drivers without a ping fall back to the first stop's
    // location at optimiseRoute time, so they still get routed.
    const driverIds = drivers.map((d) => d.id);
    const { data: gpsRows } = await (supabase as any)
      .from("driver_locations")
      .select("driver_id, latitude, longitude")
      .in("driver_id", driverIds);
    const gpsByDriver: Record<string, { lat: number; lng: number }> = {};
    for (const row of ((gpsRows as any[]) || [])) {
      if (typeof row.latitude === "number" && typeof row.longitude === "number") {
        gpsByDriver[row.driver_id] = { lat: row.latitude, lng: row.longitude };
      }
    }

    // Get all orders that need delivery
    const orders = await this.getUnassignedOrders(companyId, daysAhead, customDateRange);
    const driverOrders: Map<string, { driver: any; routeDate: string; stops: DeliveryStop[] }> = new Map();

    // Simple distribution: assign orders to nearest driver with a
    // known GPS ping; drivers without a ping share the remainder
    // round-robin so they aren't starved of work.
    let roundRobinCursor = 0;
    orders.forEach((order) => {
      let nearestDriver = drivers[0];
      let nearestDistance = Infinity;
      let foundGpsMatch = false;

      drivers.forEach((driver) => {
        const gps = gpsByDriver[driver.id];
        if (!gps) return;
        const distance = this.calculateDistance(
          gps.lat,
          gps.lng,
          order.venue_lat,
          order.venue_lng,
        );
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestDriver = driver;
          foundGpsMatch = true;
        }
      });

      if (!foundGpsMatch) {
        nearestDriver = drivers[roundRobinCursor % drivers.length];
        roundRobinCursor += 1;
      }

      const routeDate = order.event_date || order.delivery_time.slice(0, 10);
      const routeKey = `${nearestDriver.id}:${routeDate}`;
      const routeGroup = driverOrders.get(routeKey) || { driver: nearestDriver, routeDate, stops: [] };
      routeGroup.stops.push(order);
      driverOrders.set(routeKey, routeGroup);
    });

    // Optimize route for each driver
    const optimizedRoutes: OptimizedRoute[] = [];
    for (const group of driverOrders.values()) {
      const gps = gpsByDriver[group.driver.id];
      const route = await this.optimizeRoute(
        group.driver.id,
        group.stops,
        gps?.lat,
        gps?.lng,
      );
      if (route) {
        optimizedRoutes.push({
          ...route,
          route_date: group.routeDate,
          driver_name: group.driver.full_name || "Driver",
        });
      }
    }

    return optimizedRoutes;
  },

  /**
   * Save optimized route to database
   */
  async saveOptimizedRoute(route: OptimizedRoute): Promise<boolean> {
    let createdRouteId: string | null = null;
    try {
      const orderIds = Array.from(new Set(route.stops.map((stop) => stop.order_id).filter(Boolean)));
      if (orderIds.length === 0) throw new Error("Route has no order stops.");

      const { data: orderRows, error: orderErr } = await (supabase as any)
        .from("orders")
        .select("id, company_id, assigned_driver_id, driver_id, event_date, status, cancelled_at, deleted_at, internal_notes, order_number, event_name, client_name")
        .in("id", orderIds);
      if (orderErr) throw orderErr;

      const ordersById = new Map<string, any>();
      for (const row of ((orderRows as any[]) || [])) ordersById.set(row.id, row);
      const missing = orderIds.filter((id) => !ordersById.has(id));
      if (missing.length > 0) throw new Error(`Route contains ${missing.length} order that no longer exists.`);

      const companyId = (orderRows as any[])?.[0]?.company_id;
      if (!companyId) throw new Error("Could not resolve company for route.");
      if (((orderRows as any[]) || []).some((row) => row.company_id !== companyId)) {
        throw new Error("Route contains orders from more than one company.");
      }
      const routeDates = new Set(((orderRows as any[]) || []).map((row) => String(row.event_date || "").slice(0, 10)));
      if (routeDates.size !== 1 || routeDates.has("")) {
        throw new Error("A saved route must contain orders from one service date only. Rebuild the routes and try again.");
      }
      const routeDate = routeDates.values().next().value as string;
      const { data: companyConfig } = await (supabase as any)
        .from("companies")
        .select("timezone")
        .eq("id", companyId)
        .maybeSingle();
      if (routeDate < toLocalISO(tenantToday(companyConfig?.timezone || DEFAULT_TENANT_TIMEZONE))) {
        throw new Error("This route date has passed. Refresh route planning before saving.");
      }
      const invalidOrders = ((orderRows as any[]) || []).filter((row) =>
        row.deleted_at
        || row.cancelled_at
        || !["confirmed", "preparing", "ready"].includes(String(row.status || "").toLowerCase())
        || isAutomatedTestOrder(row),
      );
      if (invalidOrders.length > 0) {
        throw new Error("Some route stops were cancelled, removed, test data, or are no longer waiting for dispatch. Refresh and rebuild the route.");
      }

      const conflicts = ((orderRows as any[]) || []).filter((row) => {
        const assigned = row.assigned_driver_id || row.driver_id;
        return !!assigned;
      });
      if (conflicts.length > 0) {
        throw new Error(`${conflicts.length} stop${conflicts.length === 1 ? " was" : "s were"} already assigned. Refresh route planning.`);
      }

      // Recheck canonical trip assignments at save time as well as load time.
      // A sitting-level assignment can be created after this route was built
      // without updating the legacy driver columns on its parent order.
      const { data: activeDeliveryAssignments, error: assignmentError } = await (supabase as any)
        .from("driver_assignments")
        .select("order_id")
        .eq("company_id", companyId)
        .in("order_id", orderIds)
        .in("status", ACTIVE_DELIVERY_ASSIGNMENT_STATUSES)
        .or(DELIVERY_ASSIGNMENT_OR_LEGACY_FILTER);
      if (assignmentError) throw assignmentError;

      const alreadyAssignedOrderIds = new Set(
        ((activeDeliveryAssignments as Array<{ order_id: string }> | null) || []).map((assignment) => assignment.order_id),
      );
      if (alreadyAssignedOrderIds.size > 0) {
        throw new Error(`${alreadyAssignedOrderIds.size} stop${alreadyAssignedOrderIds.size === 1 ? " has" : "s have"} an active delivery assignment. Refresh route planning.`);
      }

      const { error: deleteErr } = await (supabase as any)
        .from("delivery_routes")
        .delete()
        .eq("company_id", companyId)
        .eq("driver_id", route.driver_id)
        .eq("route_date", routeDate)
        .eq("status", "planned");
      if (deleteErr) throw deleteErr;

      const { data: createdRoute, error: routeErr } = await (supabase as any)
        .from("delivery_routes")
        .insert({
          company_id: companyId,
          driver_id: route.driver_id,
          route_date: routeDate,
          status: "planned",
          total_distance: route.total_distance,
          estimated_duration: route.total_duration,
        })
        .select("id")
        .single();
      if (routeErr) throw routeErr;
      createdRouteId = createdRoute?.id || null;
      if (!createdRouteId) throw new Error("Route was not created.");

      const { error: stopsErr } = await (supabase as any)
        .from("delivery_route_stops")
        .insert(route.stops.map((stop, index) => ({
          route_id: createdRouteId,
          order_id: stop.order_id,
          driver_id: route.driver_id,
          stop_type: "delivery",
          stop_name: stop.client_name,
          stop_address: stop.venue_address,
          stop_lat: stop.venue_lat,
          stop_lng: stop.venue_lng,
          latitude: stop.venue_lat,
          longitude: stop.venue_lng,
          sequence_number: index + 1,
          estimated_arrival_time: stop.predicted_arrival_at || stop.delivery_time || null,
          status: "pending",
          reason: stop.time_window_breach
            ? `Predicted ${Math.abs(stop.slack_minutes || 0)}m late`
            : null,
        })));
      if (stopsErr) throw stopsErr;

      // Update orders in one statement. Stop order lives on
      // delivery_route_stops.sequence_number; the order row only needs
      // the driver and "route optimised" flag.
      const { error: updateErr } = await (supabase as any)
        .from("orders")
        .update({
          driver_id: route.driver_id,
          assigned_driver_id: route.driver_id,
          assigned_at: new Date().toISOString(),
          delivery_route_optimized: true,
        })
        .in("id", orderIds);
      if (updateErr) throw updateErr;

      // Trigger automated real-time notification to the driver. The
      // routes page surfaces all stops; we don't have a single
      // related_entity_id since a route covers many orders - leave
      // it null and let the bell render the generic "Open" button
      // pointed at /team-portal/driver/routes.
      await notificationService.createNotification({
        recipient_id: route.driver_id,
        notification_type: "route_assigned",
        title: "New route assigned",
        message: `You have a new optimized route with ${route.stops.length} stops (${route.total_distance.toFixed(1)} km). Tap here to view.`,
        link: "/team-portal/driver/routes",
        priority: "high",
        target_role: UserRole.DRIVER
      });

      return true;
    } catch (error) {
      console.error("Error saving optimized route:", error);
      if (createdRouteId) {
        try {
          await (supabase as any).from("delivery_routes").delete().eq("id", createdRouteId);
        } catch (cleanupError) {
          console.error("Error cleaning up failed route:", cleanupError);
        }
      }
      return false;
    }
  },

  /**
   * Get optimized route for a specific driver.
   * companyId is required - the pending-orders read is tenant scoped
   * (see getDriverPendingOrders). Returns null when either id is
   * missing rather than running an unscoped query.
   */
  async getDriverOptimizedRoute(driverId: string, companyId: string, selectedDate?: string): Promise<OptimizedRoute | null> {
    if (!driverId || !companyId) return null;
    const stops = await this.getDriverPendingOrders(driverId, companyId);

    // Never substitute next week's work for an empty Today board.
    const { data: company, error: dateError } = await supabase.from("companies")
      .select("timezone").eq("id", companyId).maybeSingle();
    if (dateError) throw dateError;
    const routeDate = selectedDate || toLocalISO(tenantToday(company?.timezone || DEFAULT_TENANT_TIMEZONE));
    const routeStops = stops.filter((stop) => stop.event_date?.slice(0, 10) === routeDate);
    // Today is also a record of work done. Keep delivered stops on the map
    // after they leave the pending queue; never substitute a future route.
    const { data: finished, error: finishedError } = await supabase.from("orders")
      .select("*").eq("company_id", companyId).eq("event_date", routeDate)
      .or(`assigned_driver_id.eq.${driverId},driver_id.eq.${driverId},secondary_driver_id.eq.${driverId}`)
      .in("status", ["delivered", "completed"]).is("deleted_at", null).is("cancelled_at", null);
    if (finishedError) throw finishedError;
    for (const order of (finished || []) as any[]) {
      if (isAutomatedTestOrder(order) || routeStops.some((stop) => stop.order_id === order.id)) continue;
      if (!hasValidVenueCoordinates({ venue_lat: order.venue_lat, venue_lng: order.venue_lng })) continue;
      routeStops.push({
        id: order.id, order_id: order.id, client_name: order.client_name || "Delivery stop",
        event_date: routeDate, event_time: order.event_time, region_id: order.region_id,
        dispatch_origin_address: order.dispatch_origin_address,
        dispatch_origin_lat: order.dispatch_origin_lat, dispatch_origin_lng: order.dispatch_origin_lng,
        venue_address: order.venue_address || "", venue_lat: order.venue_lat, venue_lng: order.venue_lng,
        delivery_time: resolveDeliveryInstant(order, company?.timezone || DEFAULT_TENANT_TIMEZONE) || `${routeDate}T12:00:00`,
        pickup_time: order.pickup_time, priority: order.priority || 2, status: order.status,
        picked_up_at: order.picked_up_at, delivered_at: order.delivered_at,
      });
    }
    if (!routeStops.length) return null;

    // RP-B (route-planning audit, RP-1): GPS coordinates come from
    // driver_locations (single-row-per-driver table) not profiles.
    // Pre-RP-B this selected `current_lat/current_lng` from profiles,
    // which don't exist - the query errored, the catch logged it, and
    // every per-driver route fell back to "start at first stop".
    const { data: gpsRow, error: driverErr } = await (supabase as any)
      .from("driver_locations")
      .select("latitude, longitude, updated_at")
      .eq("company_id", companyId)
      .eq("driver_id", driverId)
      .maybeSingle();
    if (driverErr) console.error("[routeOptimizationService] driver_locations lookup failed:", driverErr);

    const currentGps = routeDate === toLocalISO(tenantToday(company?.timezone || DEFAULT_TENANT_TIMEZONE))
      && gpsRow && isValidGeoPoint(gpsRow.latitude, gpsRow.longitude) && isFreshDriverLocation(gpsRow.updated_at)
      && isNearOperationalArea({ lat: Number(gpsRow.latitude), lng: Number(gpsRow.longitude) }, getOperationalAnchors(routeStops))
      ? gpsRow : null;
    const optimized = await this.optimizeRoute(
      driverId,
      routeStops,
      currentGps?.latitude,
      currentGps?.longitude
    );
    return optimized ? { ...optimized, route_date: routeDate } : null;
  },

  /**
   * Calculate route statistics
   */
  calculateRouteStats(
    route: OptimizedRoute,
    opts?: { fuelCostPerLiter?: number; consumptionPer100km?: number },
  ): {
    totalStops: number;
    avgDistanceBetweenStops: number;
    estimatedFuelCost: number;
    carbonFootprint: number;
  } {
    const totalStops = route.stops.length;
    const avgDistance = route.total_distance / Math.max(totalStops - 1, 1);

    // Defaults reflect ZA market reality (May 2026): inland petrol
    // ~R23/L, light commercial vehicle averaging 8 L/100km. Pass
    // overrides via opts when the tenant currency is not ZAR or the
    // fleet has known consumption figures.
    const fuelConsumptionPer100km = opts?.consumptionPer100km ?? 8;
    const fuelCostPerLiter = opts?.fuelCostPerLiter ?? 23;
    const estimatedFuelCost = (route.total_distance / 100) * fuelConsumptionPer100km * fuelCostPerLiter;
    
    // Carbon footprint (kg CO2)
    const carbonFootprint = route.total_distance * 0.12; // 120g CO2 per km

    return {
      totalStops,
      avgDistanceBetweenStops: Math.round(avgDistance * 100) / 100,
      estimatedFuelCost: Math.round(estimatedFuelCost * 100) / 100,
      carbonFootprint: Math.round(carbonFootprint * 100) / 100,
    };
  },
};
