import { VisitorMasthead } from "@/components/landing/VisitorMasthead";
import Head from "next/head";
import type { ReactNode } from "react";
import { LandingHeader } from "./LandingHeader";
import { LandingFooter } from "./LandingFooter";
import { MarketingBrand, LeadButtons } from "./MarketingBrand";
export function MarketingPage({ title, description, eyebrow, children, showActions = true }: { title: string; description: string; eyebrow: string; children: ReactNode; showActions?: boolean; }) {
  return <MarketingBrand><Head><title>{title + " | CateringMS"}</title><meta name="description" content={description} /></Head><LandingHeader branded />
    <main><VisitorMasthead title={title} eyebrow={eyebrow} description={description}>{showActions && <LeadButtons dark />}</VisitorMasthead>{children}</main><LandingFooter branded /></MarketingBrand>;
}
