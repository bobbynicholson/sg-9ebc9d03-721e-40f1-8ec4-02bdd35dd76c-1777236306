/**
 * CleaningNav - Wave 70.28 redesign.
 *
 * Restructured from the original 3-section static list (Live now /
 * Equipment / Footer) into 4 sections plus a live-intelligence layer
 * that mirrors the kitchen portal pattern proven in Wave 70.7:
 *
 *   LIVE NOW   - Today, Returns, Washing, Task board (4 items, always open)
 *   INVENTORY  - Equipment, Supplies, Workflows     (3 items, closed by default)
 *   REPORTS    - Damages, Schedule plan             (2 items, closed by default)
 *   FOOTER     - Notifications, Settings            (footer treatment)
 *
 * The new live layer surfaces above the sections:
 *
 *   - CleaningModeBadge       - quiet / dispatch / returns / wrap
 *                                with subline copy + tap-to-override
 *   - CleaningLiveStateStrip  - 4 pills: Returns, Washing, Damages,
 *                                On duty - each is a deep-link
 *
 * Plus mobile-only:
 *
 *   - CleaningSmartQuickActions - 3 tiles that rotate by mode
 *   - useCleaningModeToast      - one-shot toast when returns mode
 *                                  first triggers
 *
 * Why the redesign:
 *   1. "Tasks" + "Schedules" + "Today" were three synonyms in the
 *      old nav. Collapsed and reframed around the handover lifecycle.
 *   2. Handovers are the strategic unit but had no nav slot --
 *      surfaced via Returns / Washing items.
 *   3. Verification was buried under Equipment; it's now reachable
 *      from a smart quick action that rotates to the top during
 *      returns mode.
 *   4. Icon set locked to match each page header (no more
 *      Sparkles-for-workflows / Package-for-verification mismatches).
 *
 * Live data wiring: counts + mode read in this component, passed
 * down via per-item badge / liveDescription closures so the config
 * stays declarative and the live-fetch components mount inside the
 * sidebar's React tree.
 */
import {
  LayoutDashboard,
  PackageOpen,
  Droplets,
  ClipboardCheck,
  Package,
  SprayCan,
  BookOpen,
  AlertTriangle,
  CalendarClock,
  Clock,
  Bell,
  Star,
  Settings,
  Users,
} from "lucide-react";
import { PortalSidebar, type PortalSidebarConfig } from "./PortalSidebar";
// Shared tenant palette: all role portals use the admin-selected brand
// tokens, with primary leading normal navigation chrome.
import { CLEANING_PORTAL_PALETTE as BRAND_PORTAL_PALETTE, CLEANING_ACCENT as BRAND_ACCENT } from "@/lib/branding/portalPalette";
import { useCleaningLiveCounts } from "@/hooks/useCleaningLiveCounts";
import { useCleaningPortalMode } from "@/hooks/useCleaningPortalMode";
import { CleaningModeBadge } from "@/components/cleaning/CleaningModeBadge";
import { CleaningSmartQuickActions } from "@/components/cleaning/CleaningSmartQuickActions";
import { useCleaningModeToast } from "@/hooks/useCleaningModeToast";
import { useAuth } from "@/contexts/AuthContext";

interface CleaningNavProps {
  className?: string;
  companySlug?: string;
}

export function CleaningNav(_: CleaningNavProps = {}) {
  // Hooks run unconditionally at the top so React's rules-of-hooks
  // contract is honoured (lesson from Wave 70.25). Order is stable
  // across renders.
  const counts = useCleaningLiveCounts();
  const mode = useCleaningPortalMode();
  const { user, profile } = useAuth() as any;

  // One-shot toast on auto-transition into returns mode. Mounted at
  // the nav level so it fires regardless of which cleaning page the
  // user happens to be on when the mode flips.
  useCleaningModeToast();

  const isReturnsActive = mode.mode === "returns";
  const activeRole = String(profile?.active_role || profile?.role || user?.active_role || user?.role || "").toLowerCase();
  const canSeeManagerLinks = [
    "cleaning_manager",
    "admin",
    "company_admin",
    "super_admin",
    "owner",
    "region_admin",
  ].includes(activeRole);

  const config: PortalSidebarConfig = {
    role: "cleaning",
    title: "Cleaning Portal",
    mobileSubtitle: "Returns, washing, stock",
    brandIcon: SprayCan,
    // Tenant brand palette via brand-* CSS vars. See portalPalette.ts.
    ...BRAND_PORTAL_PALETTE,
    leadToken: "primary",
    // Match the company-admin rail: the cleaning portal should wear the
    // tenant's own white-label colours, not the neutral app sidebar.
    appearance: "brand",
    searchHint: "Search equipment, supplies...",
    dashboardHref: "/team-portal/cleaning/dashboard",
    // Static fallback mobile quick actions - only used if the smart
    // renderer below somehow doesn't fire. Kept for safety.
    mobileQuickActions: [
      { href: "/team-portal/cleaning/dashboard#returns", label: "Returns",     sub: "Equipment coming back", icon: PackageOpen, accent: BRAND_ACCENT },
      { href: "/team-portal/cleaning/dashboard#washing", label: "Washing",     sub: "Active jobs",           icon: Droplets,    accent: BRAND_ACCENT },
      { href: "/team-portal/cleaning/equipment",         label: "Equipment",   sub: "Verify + catalogue",    icon: Package,     accent: BRAND_ACCENT },
    ],
    // Keep just the compact mode badge in the sidebar; the live-state
    // pill strip was dropped from the rail (it lives on the cleaning
    // dashboard) to match the slimmer admin + platform nav.
    renderTopSlot: () => <CleaningModeBadge />,
    renderMobileQuickActions: ({ onNavigate }) => (
      <CleaningSmartQuickActions onNavigate={onNavigate} />
    ),
    sections: [
      {
        id: "live-now",
        title: "Live now",
        defaultOpen: true,
        items: [
          {
            title: "Today",
            href: "/team-portal/cleaning/dashboard",
            icon: LayoutDashboard,
            description: "The full cleaning desk",
            groupHeading: "Shift & clock",
            liveDescription: () => {
              if (mode.outboundToday === 0 && mode.returnsDue === 0 && mode.activeHandovers === 0) {
                return "Nothing live";
              }
              const bits: string[] = [];
              if (mode.outboundToday > 0) bits.push(`${mode.outboundToday} out`);
              if (mode.returnsDue > 0) bits.push(`${mode.returnsDue} due`);
              if (mode.activeHandovers > 0) bits.push(`${mode.activeHandovers} in wash`);
              return bits.join(" - ");
            },
          },
          {
            title: "Clock",
            href: "/team-portal/cleaning/dashboard#clock",
            icon: Clock,
            description: "Clock in / out for your shift",
          },
          {
            title: "Returns",
            href: "/team-portal/cleaning/dashboard#returns",
            icon: PackageOpen,
            description: "Equipment coming back",
            groupHeading: "Equipment flow",
            badge: () => {
              if (counts.returnsDue > 0) {
                return { text: `${counts.returnsDue} due`, tone: "critical", pulse: isReturnsActive };
              }
              return null;
            },
            liveDescription: () => counts.returnsDue === 0 && !counts.loading
              ? "Nothing due in the next 4h"
              : null,
          },
          {
            title: "Washing",
            href: "/team-portal/cleaning/dashboard#washing",
            icon: Droplets,
            description: "Active handover jobs",
            badge: () => counts.inProgress > 0
              ? { text: `${counts.inProgress} active`, tone: "default" }
              : null,
            liveDescription: () => counts.inProgress === 0 && !counts.loading
              ? "Nothing in the wash"
              : null,
          },
          {
            title: "Task board",
            href: "/team-portal/cleaning/tasks",
            icon: ClipboardCheck,
            description: "Scheduled checklist work",
          },
        ],
      },
      {
        id: "inventory",
        title: "Inventory",
        defaultOpen: false,
        items: [
          { title: "Equipment", href: "/team-portal/cleaning/equipment", icon: Package,   description: "Catalogue + verify returns", groupHeading: "Equipment & supplies" },
          {
            title: "Supplies",
            href: "/team-portal/cleaning/supplies",
            icon: SprayCan,
            description: "Detergents + consumables",
          },
          { title: "Workflows", href: "/team-portal/cleaning/workflows", icon: BookOpen,  description: "Cleaning SOPs per item" },
        ],
      },
      {
        id: "reports",
        title: "Reports",
        defaultOpen: false,
        items: [
          {
            title: "Damages",
            href: "/team-portal/cleaning/damage",
            icon: AlertTriangle,
            description: "Broken + missing register",
            groupHeading: "Review & planning",
            badge: () => counts.openDamages > 0
              ? { text: `${counts.openDamages} open`, tone: "warning" }
              : null,
          },
          { title: "Schedule plan", href: "/team-portal/cleaning/schedules", icon: CalendarClock, description: "Area checklists by date" },
        ],
      },
      ...(canSeeManagerLinks ? [{
        id: "manager",
        title: "Manager",
        defaultOpen: true,
        items: [
          { title: "Manage team", href: "/team-portal/cleaning/management", icon: Users, description: "Roster, clock-ins and diary", groupHeading: "People & shifts" },
          { title: "Team overview", href: "/admin/teams/cleaning", icon: Users, description: "Live handovers and staffing" },
          { title: "Shift roster", href: "/admin/cleaning-schedule", icon: CalendarClock, description: "Plan staff shifts + duties" },
        ],
      }] : []),
      {
        id: "footer",
        title: "",
        defaultOpen: true,
        footerTreatment: true,
        items: [
          { title: "Reviews", href: "/team-portal/cleaning/reviews", icon: Star, description: "Client ratings and feedback" },
          {
            title: "Notifications",
            href: "/team-portal/cleaning/notifications",
            icon: Bell,
            badge: () => counts.notifications > 0
              ? { text: String(counts.notifications), tone: "critical" }
              : null,
          },
          { title: "Settings", href: "/team-portal/cleaning/settings", icon: Settings },
        ],
      },
    ],
  };

  return <PortalSidebar config={config} />;
}
