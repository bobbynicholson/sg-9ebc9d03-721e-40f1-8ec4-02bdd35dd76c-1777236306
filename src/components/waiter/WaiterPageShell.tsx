import { WaiterNav } from "@/components/navigation/WaiterNav";
import { useAuth } from "@/contexts/AuthContext";
import { useDriverNetworkPresence } from "@/hooks/useDriverNetworkPresence";
import { useDriverGPSPing } from "@/hooks/useDriverGPSPing";
import { FieldTrackingStatus } from "@/components/driver/FieldTrackingStatus";
import {
  OPERATIONAL_HERO_CHIP,
  OperationalPortalPageShell,
  type OperationalPortalPageShellProps,
} from "@/components/portal/OperationalPortalPageShell";

export const WAITER_HERO_CHIP = OPERATIONAL_HERO_CHIP;

type WaiterPageShellProps = Omit<
  OperationalPortalPageShellProps,
  "navigation" | "switchBorderClassName" | "switchDescription"
>;

/** The waiter portal's branded adapter to the shared staff-page frame. */
export function WaiterPageShell(props: WaiterPageShellProps) {
  const { user, staffPreview } = useAuth();
  const ownUserId = staffPreview ? null : user?.id;
  const tracking = useDriverGPSPing(ownUserId);
  const { isTracking, lastError } = tracking;
  useDriverNetworkPresence(ownUserId, isTracking && !lastError);
  return (
    <OperationalPortalPageShell
      {...props}
      navigation={<WaiterNav />}
      switchBorderClassName="border-cyan-200/80 dark:border-slate-700"
      switchDescription="Move between your assigned portals without signing in again."
    >
      {staffPreview ? <p role="status" className="mx-auto mb-3 w-full max-w-screen-2xl px-3 text-sm text-slate-600 sm:px-5">Staff preview: location comes from the staff member's own signed-in device. This browser does not send location for them.</p> : <FieldTrackingStatus tracking={tracking} />}
      {props.children}
    </OperationalPortalPageShell>
  );
}
