import { MapPin, Sparkles, Users, Truck, Clock, CheckCircle2, Loader2, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function WaiterPhaseRow({ label, iconKey, stampedAt, disabled, loading, onStamp, primary }: {
  label: string;
  iconKey: "arrived" | "setup" | "guests" | "service" | "ended" | "complete";
  stampedAt?: string | null;
  disabled: boolean;
  loading: boolean;
  onStamp: () => void;
  primary?: boolean;
}) {
  const Icon = { arrived: MapPin, setup: Sparkles, guests: Users, service: Truck, ended: Clock, complete: CheckCircle2 }[iconKey];
  if (stampedAt) return <div className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 py-2">
    <span className="inline-flex min-w-0 items-center gap-3 text-sm font-medium text-slate-800 dark:text-slate-200">
      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />{label}
    </span>
    <time dateTime={stampedAt} className="shrink-0 text-sm font-medium tabular-nums text-slate-600 dark:text-slate-400">{new Date(stampedAt).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}</time>
  </div>;
  if (disabled && !loading) return <div aria-disabled="true" className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 py-2 text-slate-500 dark:text-slate-400">
    <span className="inline-flex items-center gap-3 text-sm"><Icon className="h-5 w-5 shrink-0" aria-hidden="true" />{label}</span>
    <span className="text-xs">Waiting</span>
  </div>;
  return <Button variant={primary ? "default" : "outline"} onClick={onStamp} disabled={disabled || loading}
    className={`min-h-12 h-auto w-full justify-between gap-3 rounded-lg px-3 py-3 text-left ${primary ? "bg-brand-primary text-white hover:opacity-90" : "border-brand-primary/40 text-brand-primary hover:bg-brand-primary/5"}`}>
    <span className="inline-flex items-center gap-3 whitespace-normal"><Icon className="h-5 w-5 shrink-0" aria-hidden="true" />Record {label.toLowerCase()}</span>
    {loading ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-label="Saving" /> : <span className="inline-flex items-center gap-1 text-xs">Review<ChevronRight className="h-4 w-4" aria-hidden="true" /></span>}
  </Button>;
}
