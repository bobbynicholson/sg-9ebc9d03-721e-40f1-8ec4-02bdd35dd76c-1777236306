import { useRouter } from "next/router";
import { createContext, useContext } from "react";
import { FieldTrackingStatus } from "./FieldTrackingStatus";
import { useAuth } from "@/contexts/AuthContext";
import { useDriverNetworkPresence } from "@/hooks/useDriverNetworkPresence";
import { useDriverGPSPing } from "@/hooks/useDriverGPSPing";
import type { DriverGPSPoint } from "@/hooks/useDriverGPSPing";
import type { ActiveDriverTrip } from "@/services/driver/gpsTracking";
import { DriverNav } from "@/components/navigation/DriverNav";
import { SittingTrips } from "./SittingTrips";
import {
  OperationalPortalPageShell,
  type OperationalPortalPageShellProps,
} from "@/components/portal/OperationalPortalPageShell";

type DriverPageShellProps = Omit<
  OperationalPortalPageShellProps,
  "navigation" | "switchBorderClassName" | "switchDescription"
> & { gpsEnabled?: boolean; collectionsOnly?: boolean };

export interface DriverGPSContextValue {
  activeTrip: ActiveDriverTrip | null;
  currentLocation: DriverGPSPoint | null;
  isTracking: boolean;
  lastError: string | null;
  lastPingAt: number | null;
}

const DriverGPSContext = createContext<DriverGPSContextValue | null>(null);

export function useDriverGPSState() {
  return useContext(DriverGPSContext);
}

/** The driver portal's branded adapter to the shared staff-page frame. */
export function DriverPageShell({ children, gpsEnabled = true, collectionsOnly = false, ...props }: DriverPageShellProps) {
  const router = useRouter();
  const { user, staffPreview } = useAuth();
  const shareLocation = gpsEnabled && !staffPreview;
  const tracking = useDriverGPSPing(shareLocation ? user?.id ?? null : null);
  const { activeTrip, currentLocation, isTracking, lastError, lastPingAt } = tracking;
  useDriverNetworkPresence(shareLocation ? user?.id : null, isTracking && !lastError);
  const showSittingTrips = /\/(dashboard|deliveries|routes|schedule|calendar)$/.test(router.pathname);

  return (
    <OperationalPortalPageShell
      {...props}
      topContent={shareLocation ? <FieldTrackingStatus tracking={tracking} driverPortal pinned /> : props.topContent}
      navigation={<DriverNav />}
      switchBorderClassName="border-blue-200/80 dark:border-slate-700"
      switchDescription="Move between your assigned portals without signing in again."
    >
      <DriverGPSContext.Provider value={{ activeTrip, currentLocation, isTracking, lastError, lastPingAt }}>
        <>
          {staffPreview && <p role="status" className="mx-auto mb-3 w-full max-w-screen-2xl px-3 text-sm text-slate-600 sm:px-5">Staff preview: location comes from the staff member's own signed-in device. This browser does not send location for them.</p>}
          {showSittingTrips && <SittingTrips collectionsOnly={collectionsOnly} />}
          {children}
        </>
      </DriverGPSContext.Provider>
    </OperationalPortalPageShell>
  );
}
