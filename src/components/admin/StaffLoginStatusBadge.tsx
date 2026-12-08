import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type StaffLoginStatus = "linked" | "unlinked" | "none" | "ambiguous";

const statusDisplay = {
  none: { label: "No login · roster tracked", className: "border-sky-200 bg-sky-50 text-sky-800" },
  unlinked: { label: "Profile unlinked", className: "border-amber-200 bg-amber-50 text-amber-800" },
  ambiguous: { label: "Email shared · review identity", className: "border-rose-200 bg-rose-50 text-rose-800" },
} as const;

export function StaffLoginStatusBadge({
  status,
  className,
}: {
  status?: StaffLoginStatus | null;
  className?: string;
}) {
  if (!status || status === "linked") return null;
  const display = statusDisplay[status];
  return <Badge variant="outline" className={cn("text-xs", display.className, className)}>{display.label}</Badge>;
}
