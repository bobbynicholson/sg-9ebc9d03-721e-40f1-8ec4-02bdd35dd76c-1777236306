import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CloseoutReportDetails } from "@/components/order/CloseoutReportDetails";
import type { CloseoutReport } from "@/lib/orderCloseoutReport";

export type CloseoutReportTarget = { id: string; number: string | null };
type ReportState =
  | { status: "loading" | "empty" | "error" }
  | { status: "ready"; report: CloseoutReport };

function ReportLoader({ orderId }: { orderId: string }) {
  const [state, setState] = useState<ReportState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      active = false;
      controller.abort();
      setState({ status: "error" });
    }, 45000);
    setState({ status: "loading" });
    void (async () => {
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/force-close`, {
          signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) throw new Error("Report unavailable");
        const { report } = await response.json();
        if (active) setState(report ? { status: "ready", report } : { status: "empty" });
      } catch {
        if (active) setState({ status: "error" });
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [orderId, attempt]);

  if (state.status === "ready") return <CloseoutReportDetails report={state.report} orderId={orderId} />;
  if (state.status === "empty") return <p role="status">No closeout report is available for this order.</p>;
  if (state.status === "error") return (
    <div className="space-y-2">
      <p role="alert">Could not load the closeout report.</p>
      <Button type="button" variant="outline" onClick={() => setAttempt(value => value + 1)}>Retry</Button>
    </div>
  );
  return <p role="status">Loading closeout report…</p>;
}

export function CloseoutReportDialog({
  order, onClose, restoreFocus,
}: {
  order: CloseoutReportTarget | null;
  onClose: () => void;
  restoreFocus: () => boolean;
}) {
  return (
    <Dialog open={!!order} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-xl" onCloseAutoFocus={event => {
        if (restoreFocus()) event.preventDefault();
      }}>
        <DialogHeader className="pr-10">
          <DialogTitle>{order?.number ? `Closeout report · ${order.number}` : "Closeout report"}</DialogTitle>
          <DialogDescription>What was completed, what remained open, and what could not be verified.</DialogDescription>
        </DialogHeader>
        {order && <ReportLoader key={order.id} orderId={order.id} />}
      </DialogContent>
    </Dialog>
  );
}
