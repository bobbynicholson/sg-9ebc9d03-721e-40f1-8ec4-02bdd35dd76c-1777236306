/**
 * Driver Service - Main Export Module
 * 
 * This service has been refactored into focused modules:
 * - routeManagement.ts - Route creation, optimization, stop management
 * - deliveryManagement.ts - Delivery status updates, confirmations
 * - gpsTracking.ts - Real-time location tracking and ETA calculations
 * 
 * Legacy file maintained for backward compatibility.
 * New code should import from specific modules.
 */

import * as routeOps from "./driver/routeManagement";
import * as deliveryOps from "./driver/deliveryManagement";
import * as gpsOps from "./driver/gpsTracking";
import { supabase } from "@/integrations/supabase/client";
import { fieldStaffRoles } from "@/lib/fieldStaffRoles";

// Re-export all functions for backward compatibility
export const {
  createDeliveryRoute,
  getDriverRoutes,
  updateStopStatus,
  optimizeRoute,
} = routeOps;

export const {
  updateDeliveryStatus,
  confirmDelivery,
  getDriverDeliveries,
  markOrderPickedUp,
} = deliveryOps;

export const {
  updateDriverLocation,
  getDriverLocation,
  getLocationHistory,
  calculateETA,
} = gpsOps;

// Export types
export type {
  RouteStop,
  DeliveryRoute,
} from "./driver/routeManagement";

export type {
  DeliveryUpdate,
} from "./driver/deliveryManagement";

export type {
  GPSLocation,
  ActiveDriverTrip,
} from "./driver/gpsTracking";

const calculateDepartureTimes = async (assignmentId: string) => {
  return {
    leaveForKitchenTime: new Date(Date.now() + 10 * 60000).toISOString(),
    collectionTime: new Date(Date.now() + 25 * 60000).toISOString(),
    leaveForVenueTime: new Date(Date.now() + 30 * 60000).toISOString()
  };
};

const startTripToKitchen = async (assignmentId: string) => {
  return { success: true };
};

const trackGPS = async (driverId: string, orderId: string, assignmentId: string, location: any) => {
  const { data: shift, error } = await (supabase as any)
    .from("driver_shifts")
    .select("id,order_id,driver_assignment_id,service_sitting_id,assignment_type,actual_start")
    .eq("driver_id", driverId)
    .eq("order_id", orderId)
    .eq("driver_assignment_id", assignmentId)
    .is("actual_end", null)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) return { success: false, error: error.message };
  if (!shift) return { success: false, error: "There is no active timer for this delivery." };
  return gpsOps.updateDriverLocation(driverId, location, {
    shiftId: shift.id,
    orderId: shift.order_id,
    driverAssignmentId: shift.driver_assignment_id || null,
    serviceSittingId: shift.service_sitting_id || null,
    assignmentType: shift.assignment_type === "collection" ? "collection" : "delivery",
    startedAt: shift.actual_start || null,
  });
};

const notifyDriverOfRouteAssignment = async (driverId: string, details: any) => {
  return { success: true };
};

export const getAllFieldStaff = async (companyId: string) => {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('company_id', companyId)
    .eq('is_active', true)
    .is('deleted_at', null);
  if (error) throw error;
  if (!data?.length) return [];
  const { data: departments, error: departmentsError } = await supabase.from("user_departments")
    .select("user_id, department, is_primary").in("user_id", data.map((profile) => profile.id));
  if (departmentsError) throw departmentsError;
  return data.map((profile) => ({ ...profile, field_roles: fieldStaffRoles(profile, (departments || []).filter((department) => department.user_id === profile.id)) }))
    .filter((profile) => !profile.deleted_at && profile.is_active === true && (profile.field_roles.driver || profile.field_roles.waiter));
};

const getAllDrivers = async (companyId: string) => (await getAllFieldStaff(companyId)).filter((profile) => profile.field_roles.driver);

const startJob = async (orderId: string, driverId?: string) => {
  // Resolve the calling driver if the caller didn't pass one. Without a
  // driverId the underlying update would fail because deliveryManagement
  // scopes the write by `assigned_driver_id`.
  let resolvedDriverId = driverId;
  if (!resolvedDriverId) {
    const { data } = await supabase.auth.getUser();
    resolvedDriverId = data.user?.id ?? '';
  }
  return deliveryOps.updateDeliveryStatus(orderId, 'in_transit', resolvedDriverId);
};

const completeJob = async (orderId: string, driverId?: string) => {
  let resolvedDriverId = driverId;
  if (!resolvedDriverId) {
    const { data } = await supabase.auth.getUser();
    resolvedDriverId = data.user?.id ?? '';
  }
  return deliveryOps.updateDeliveryStatus(orderId, 'delivered', resolvedDriverId);
};

// Default export for convenience
export default {
  routes: routeOps,
  deliveries: deliveryOps,
  gps: gpsOps,
  calculateDepartureTimes,
  startTripToKitchen,
  trackGPS,
  notifyDriverOfRouteAssignment,
  getAllDrivers,
  getAllFieldStaff,
  startJob,
  completeJob
};
