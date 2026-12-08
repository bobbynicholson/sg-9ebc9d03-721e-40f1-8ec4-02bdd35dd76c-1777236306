import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { cn } from "@/lib/utils";

type Tone = "default" | "brand" | "amber" | "rose" | "paid";

const toneStyles: Record<Tone, { card?: string; label: string; value: string; detail: string }> = {
  default: { label: "text-slate-500", value: "text-slate-900", detail: "text-slate-500" },
  brand: { card: "bg-brand-primary/10", label: "text-brand-primary", value: "text-brand-primary", detail: "text-brand-primary" },
  amber: { card: "border-amber-300 bg-amber-50", label: "text-amber-900", value: "text-amber-800", detail: "text-amber-900" },
  rose: { label: "text-slate-500", value: "text-rose-700", detail: "text-slate-500" },
  paid: { label: "text-emerald-700", value: "text-emerald-800", detail: "text-slate-500" },
};

export function WageMetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tooltip,
  tone = "default",
  children,
  className,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  icon?: LucideIcon;
  tooltip?: string;
  tone?: Tone;
  children?: ReactNode;
  className?: string;
}) {
  const styles = toneStyles[tone];
  return (
    <Card className={cn(styles.card, className)}>
      <CardContent className="p-3 sm:p-4">
        <div className={cn("mb-1 inline-flex items-center gap-1 text-xs uppercase tracking-wider", styles.label)}>
          {Icon && <Icon className="h-3 w-3" aria-hidden="true" />}
          {label}
          {tooltip && <InfoTooltip content={tooltip} />}
        </div>
        <div className={cn("text-lg font-bold tabular-nums sm:text-xl", styles.value)}>{value}</div>
        {detail && <div className={cn("mt-1 text-xs", styles.detail)}>{detail}</div>}
        {children}
      </CardContent>
    </Card>
  );
}
