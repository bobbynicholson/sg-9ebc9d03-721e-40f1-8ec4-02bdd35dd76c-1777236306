import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";

/** Independent of GPS permissions; only runs while the driver portal is open. */
export function useDriverNetworkPresence(driverId: string | null | undefined, gpsAvailable: boolean) {
  const gps = useRef(gpsAvailable);
  gps.current = gpsAvailable;
  useEffect(() => {
    if (!driverId) return;
    let stopped = false;
    const controller = new AbortController();
    const ping = async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (stopped || !session?.access_token || session.user.id !== driverId) return;
        await fetch("/api/driver/network-presence", { method: "POST", headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify({ gps_available: gps.current }), signal: controller.signal });
      } catch { /* A failed network estimate must not interrupt delivery work. */ }
    };
    void ping();
    const timer = setInterval(() => void ping(), 120_000);
    document.addEventListener("visibilitychange", ping);
    window.addEventListener("online", ping);
    return () => { stopped = true; controller.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", ping); window.removeEventListener("online", ping); };
  }, [driverId]);
}
