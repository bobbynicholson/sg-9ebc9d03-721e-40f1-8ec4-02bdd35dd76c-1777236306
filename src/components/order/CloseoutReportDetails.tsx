import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { needsCloseoutFollowUp, type CloseoutReport } from "@/lib/orderCloseoutReport";
import { adminCollectionHref } from "@/lib/collectionLinks";
import { useTenantHref } from "@/lib/tenantUrl";

function followUpFor(label: string, orderId: string, targets: CloseoutReport["followUp"]) {
  const orderUrl = `/order/${encodeURIComponent(orderId)}?role=admin`;
  switch (label) {
    case "Delivery":
      return { href: `${orderUrl}#section-driver`, text: "Review delivery" };
    case "Driver collection":
      return targets?.collectionTripId
        ? { href: adminCollectionHref(targets.collectionTripId), text: "Manage collection" }
        : { href: `${orderUrl}#order-equipment-return`, text: "Review collection" };
    case "Equipment return":
      return { href: `${orderUrl}#order-equipment-return`, text: "Review equipment return" };
    case "Kitchen prep":
      return { href: `${orderUrl}#section-kitchen`, text: "Open kitchen prep" };
    case "Cleaning handover":
      return targets?.cleaningHandoverId
        ? { href: `/team-portal/cleaning/handovers/${encodeURIComponent(targets.cleaningHandoverId)}`, text: "Open cleaning handover" }
        : { href: `${orderUrl}#section-cleaning`, text: "Review cleaning jobs" };
    default: return null;
  }
}

const badgeStyles = {
  complete: "bg-emerald-100 text-emerald-900",
  open: "bg-amber-100 text-amber-950",
  unverified: "bg-orange-100 text-orange-950",
  not_applicable: "bg-slate-100 text-slate-700",
};

export function CloseoutReportDetails({ report, orderId }: { report: CloseoutReport; orderId: string }) {
  const { withSlug } = useTenantHref();
  const reconstructed = report.source === "reconstructed";
  const labels = {
    complete: "Complete",
    open: reconstructed ? "Open in available records" : "Open at close",
    unverified: "Unverified",
    not_applicable: "Not applicable",
  };
  return (
    <div className="space-y-3">
      {reconstructed ? (
        <div className="space-y-1 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
          <p className="font-semibold">Reconstructed from available records</p>
          <p>This is not a snapshot from when the order closed. The records may include later updates.</p>
          <p>{report.closedAt ? `Order closed: ${new Date(report.closedAt).toLocaleString()}` : "Order close date was not recorded."}</p>
          <p>Report generated: {new Date(report.recordedAt).toLocaleString()}</p>
        </div>
      ) : (
        <p className="text-sm text-slate-600 dark:text-slate-300">Recorded before closing: {new Date(report.recordedAt).toLocaleString()}</p>
      )}
      <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 text-sm dark:divide-slate-700 dark:border-slate-700">
        {report.checks.map(check => {
          const action = needsCloseoutFollowUp(check) ? followUpFor(check.label, orderId, report.followUp) : null;
          return (
          <li key={check.label} className="space-y-1 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <strong>{check.label}</strong>
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badgeStyles[check.state]}`}>{labels[check.state]}</span>
            </div>
            <p className="text-slate-600 dark:text-slate-300">{check.detail}</p>
            {action && <Link href={withSlug(action.href)} prefetch={false}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-sm text-sm font-semibold text-brand-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary">
              {action.text}<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>}
          </li>
          );
        })}
      </ul>
    </div>
  );
}
