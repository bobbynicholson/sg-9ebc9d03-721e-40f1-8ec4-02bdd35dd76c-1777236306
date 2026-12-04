import { formatTrackingTime } from "@/lib/trackingSync";
import { MapPin } from "lucide-react";
import { isLocalTrackingMode } from "@/lib/localTrackingMode";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function FieldTrackingStatus({ tracking, driverPortal = false, pinned = false }: {
  tracking: {
    isTracking: boolean; isHistoryRecording: boolean; activeWorkShiftId: string | null;
    activeTrip: unknown; lastError: string | null; historyWarning: string | null;
    lastPingAt: number | null; wakeLockHeld: boolean; retryLocation: () => void;
  };
  driverPortal?: boolean;
  pinned?: boolean;
}) {
  const live = tracking.isTracking && !tracking.lastError;
  const recording = live && tracking.isHistoryRecording;
  const attention = !!tracking.lastError || !!tracking.historyWarning || (!!tracking.activeWorkShiftId && live && !recording);
  const title = attention ? "Check location" : isLocalTrackingMode() && live ? recording ? "Test trip recording" : "Test location live" : recording ? "Trip recording" : live ? "Location live" : "Location off";
  return <section aria-label="Location sharing" className={`${pinned ? "w-full border-b" : "mb-4 w-full rounded-lg border"} border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900`}>
    <div className={`flex min-h-[76px] items-center justify-between gap-2 py-2 sm:gap-4 ${pinned ? "px-4 sm:px-6 lg:px-9" : "px-3 sm:px-4"}`}>
      <div className="min-w-0">
        <p role="status" className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${attention ? "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300" : live ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"}`}><MapPin aria-hidden="true" className="h-4 w-4" /></span>{title}
        </p>
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className="ml-10 inline-flex min-h-7 items-center rounded-sm text-xs text-slate-600 underline underline-offset-4 hover:text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-slate-300 dark:hover:text-white" aria-label="Location details and help">Details &amp; help</button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 text-sm leading-6">
        <p className="font-semibold">Location sharing</p>
        {tracking.lastPingAt && <p className="mt-1 text-xs tabular-nums">Last saved {formatTrackingTime(tracking.lastPingAt)}</p>}
        {tracking.lastError && <p className="mt-2 text-sm">{tracking.lastError}</p>}
        {tracking.historyWarning && <p className="mt-2 text-sm">{tracking.historyWarning}</p>}
        {!live && <p className="mt-2 text-sm leading-6">Select Enable location, then choose Allow when your browser asks.</p>}
        {!live && <details className="mt-2 text-xs leading-5">
          <summary className="cursor-pointer rounded-sm font-medium underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">No location prompt?</summary>
          <p className="mt-2 max-w-prose">Open the site controls beside the address bar, set Location to Allow, then reload this page. On your phone, also turn on Location Services and allow location access for your browser. Keep the driver portal open.</p>
        </details>}
        <p className="mt-2 max-w-prose text-xs leading-5">{recording
          ? `Keep this portal visible while driving so GPS points can be saved. ${tracking.wakeLockHeld ? "Your screen is being kept awake." : "If you lock the phone or switch apps, recording may pause."}`
          : driverPortal && !tracking.activeWorkShiftId
            ? "Clock in before driving to record your journey. Start each delivery from its assigned stop to link the journey to that order."
            : "Allow location access and keep this portal visible. Your live position can be shared from either the driver or waiter portal."}</p>
        {!recording && driverPortal && live && <p className="mt-1 text-xs leading-5">Current location is shared; driving history is not recording yet.</p>}
          </PopoverContent>
        </Popover>
      </div>
      <Button type="button" variant={live ? "outline" : "default"} size="sm" className="h-11 w-32 shrink-0 px-2 sm:w-36" onClick={tracking.retryLocation}>
        {live ? "Refresh location" : "Enable location"}
      </Button>
    </div>
  </section>;
}
