import brand from "@/components/landing/CateringHomeBrand.module.css";
import { cn } from "@/lib/utils";

export function CateringMark({ className = "" }: { className?: string }) {
  return (
    <span aria-hidden="true" data-cateringms-brand-mark className={cn("inline-grid size-8 shrink-0 place-items-center", className)}>
      <span className={brand.ringMark + " " + brand.scalableRingMark} />
    </span>
  );
}
