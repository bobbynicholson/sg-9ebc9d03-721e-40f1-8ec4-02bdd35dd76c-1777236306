/**
 * AdminNav - tenant (company) admin sidebar.
 *
 * Wave 72 redesign: rebuilt on the shared PortalSidebar primitive (the
 * same component the kitchen / driver / shopping / cleaning portals and
 * the platform admin now use) so the tenant admin matches the rest of the
 * product - item descriptions, live badges, footer treatment, collapse,
 * notification bell + theme switch + clock, mobile drawer - all for free.
 *
 * What's preserved from the bespoke 895-line implementation:
 *   - the full Wave 70.31 information architecture (Today, Pipeline,
 *     Operations, Money[gated], Catalogue, People[+payroll gated],
 *     Settings[gated], Platform[super_admin], Account)
 *   - the live badges + liveDescriptions wired to useAdminLiveCounts
 *   - the admin-specific top-slot extras: identity strip, command-palette
 *     hint, region filter, staff-view switcher, mode badge + live strip
 *   - mode-driven smart quick actions in the mobile drawer
 *
 * role:"admin" keeps the same localStorage keys (adminNav-collapsed,
 * admin-nav scroll) the old nav used, so operators don't lose state.
 * All hrefs are bare /admin/* and PortalSidebar's withSlug() prefixes the
 * tenant slug at render time; /admin/platform/* + /account/* are global
 * prefixes so they stay un-prefixed.
 */

import {
  MessageCircle,
  LayoutDashboard,
  Users,
  Settings,
  Mail,
  MapPin,
  Map,
  ClipboardList,
  CreditCard,
  FileText,
  Globe,
  Package,
  Building2,
  Banknote,
  Clock,
  TrendingUp,
  Briefcase,
  MessageSquare,
  Truck,
  Layers,
  CalendarHeart,
  UserPlus,
  FileSpreadsheet,
  Route,
  User,
  ShoppingBag,
  Zap,
  BarChart3,
  ChefHat,
  BookOpen,
  Wand2,
  Palette,
  Code2,
  Sparkles,
  Receipt,
  Wallet,
  Star,
  HardHat,
  Activity,
  Shield,
  CookingPot,
  Brain,
  AlertTriangle,
} from "lucide-react";
import { useRouter } from "next/router";
import { useAuth } from "@/contexts/AuthContext";
import { canAccessFinance, canManagePayroll } from "@/lib/authGuards";
import { UserRole } from "@/types/app";
import { PortalSidebar, type PortalSidebarConfig, type PortalSidebarSection } from "@/components/navigation/PortalSidebar";
import { BRAND_PORTAL_PALETTE, BRAND_ACCENT } from "@/lib/branding/portalPalette";
import { RegionFilterDropdown } from "@/components/admin/RegionFilterDropdown";
import { CommandPaletteHint } from "@/components/CommandPaletteHint";
import { AdminSmartQuickActions } from "@/components/admin/AdminSmartQuickActions";
import { useAdminLiveCounts } from "@/hooks/useAdminLiveCounts";
import { useAdminPortalMode } from "@/hooks/useAdminPortalMode";
import { useAdminModeToast } from "@/hooks/useAdminModeToast";
import { getTenantSlugFromPathname } from "@/lib/tenantRoute";

interface AdminNavProps {
  className?: string;
}

// ---------------------------------------------------------------------------
// Top slot: identity strip + command-palette hint + region filter.
// Mounts above the nav sections on both desktop expanded + mobile drawer,
// mirroring PlatformNav's renderTopSlot pattern.
// ---------------------------------------------------------------------------

function AdminTopSlot() {
  const { profile, company } = useAuth() as any;
  const companyName = company?.company_name || "Admin Portal";
  const initials =
    (companyName as string)
      .split(" ")
      .map((s: string) => s[0])
      .filter(Boolean)
      .slice(0, 2)
      .join("")
      .toUpperCase() || "CM";

  return (
    <div className="min-w-0 max-w-full space-y-3 overflow-hidden">
      <div className="hidden lg:block">
        <CommandPaletteHint block className="w-full justify-center" />
      </div>

      {/* Company identity - white-glass card so it sits on the
          brand-painted rail instead of reading as a generic dark tile. */}
      <div className="flex min-w-0 max-w-full items-center gap-2.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2.5">
        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full border border-white/35 bg-white/15">
          <span className="text-[11px] font-bold text-white">{initials}</span>
        </div>
        <div className="min-w-0 flex-1 overflow-hidden">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-white">
              {companyName}
            </span>
          </div>
          <div className="truncate text-xs leading-tight text-white/80">
            {profile?.full_name || profile?.email || ""}
          </div>
        </div>
      </div>

      {/* Compact utility row: region scope. Matched to the platform sidebar's restraint - the mode
          badge + 2x3 live-state pill grid that used to sit here were
          dropped from the nav (that live intelligence lives on the
          dashboard) so the navigation isn't pushed down the rail. */}
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <RegionFilterDropdown />
      </div>
    </div>
  );
}

export function AdminNav(_: AdminNavProps = {}) {
  const router = useRouter();
  const { profile, activeRole, companySlug: authCompanySlug } = useAuth() as any;
  const baseRole = String(profile?.role || "");
  const tenantBrowseSlug = getTenantSlugFromPathname(router.asPath);
  // A super-admin is still a super-admin for server authorization, but the
  // visible chrome must become the selected company's admin chrome while on
  // a tenant URL. Without this split the platform sections stayed visible.
  const isTenantBrowseView = baseRole === UserRole.SUPER_ADMIN && Boolean(tenantBrowseSlug);
  // The selected portal controls its visible navigation. The profile role
  // remains the account's authority ceiling; activeRole is the user's
  // deliberate choice from the role picker.
  const effectiveRole = (isTenantBrowseView
    ? UserRole.COMPANY_ADMIN
    : String(activeRole || profile?.active_role || baseRole)) as UserRole;

  // Live intelligence hooks - badges + liveDescriptions below close over
  // these so the operator sees urgency inline without opening a page.
  const liveCounts = useAdminLiveCounts();
  const portalMode = useAdminPortalMode();
  useAdminModeToast();

  const companySlug =
    tenantBrowseSlug || profile?.company_slug || authCompanySlug || (router.query.company_slug as string) || "";

  // Wave 70.31 information architecture (signed off May 2026). Section ids
  // are stable - never rename or operators lose saved open/closed state.
  const sections: PortalSidebarSection[] = [
    {
      id: "onboarding",
      title: "Onboarding",
      defaultOpen: true,
      alwaysVisible: true,
      items: [
        { title: "Onboarding", href: "/admin/onboarding", icon: Wand2, description: "Company setup and data imports" },
      ],
    },
    {
      id: "today",
      title: "Today",
      defaultOpen: false,
      items: [
        {
          title: "Dashboard",
          href: "/admin/dashboard",
          icon: LayoutDashboard,
          groupHeading: "Overview",
          description: "Daily overview",
          liveDescription: () => {
            const bits: string[] = [];
            if (liveCounts.eventsToday > 0) bits.push(`${liveCounts.eventsToday} event${liveCounts.eventsToday === 1 ? "" : "s"}`);
            if (liveCounts.inTransitNow > 0) bits.push(`${liveCounts.inTransitNow} live`);
            return bits.length ? bits.join(" · ") : "Quiet - catch up";
          },
        },
        {
          title: "Attention center",
          href: "/admin/exceptions",
          icon: AlertTriangle,
          description: "Items needing action",
          loading: () => liveCounts.loading && liveCounts.refreshedAt === null,
          badge: () => (liveCounts.dispatchGaps + liveCounts.quotesOverdue + liveCounts.alertsTotal) > 0
            ? { text: `${liveCounts.dispatchGaps + liveCounts.quotesOverdue + liveCounts.alertsTotal}`, tone: "critical" as const, pulse: portalMode.mode === "ops" }
            : null,
        },
        {
          title: "Delivery assignments",
          href: "/admin/order-assignments",
          icon: ClipboardList,
          description: "Assign drivers and staff",
          groupHeading: "Deliveries & team work",
          loading: () => liveCounts.loading && liveCounts.refreshedAt === null,
          badge: () => liveCounts.dispatchGaps > 0
            ? { text: `${liveCounts.dispatchGaps} gap${liveCounts.dispatchGaps === 1 ? "" : "s"}`, tone: "critical" as const, pulse: portalMode.mode === "ops" }
            : null,
        },
        {
          title: "Equipment collections",
          href: "/admin/order-assignments?section=collections",
          icon: Package,
          description: "Review pickup requests and plan returns",
        },
        {
          title: "Live operations",
          href: "/admin/tracking",
          icon: MapPin,
          description: "Today + GPS",
          badge: () => liveCounts.inTransitNow > 0
            ? { text: `${liveCounts.inTransitNow} driving`, tone: "default" as const, pulse: true }
            : null,
        },
        {
          title: "Opportunity Lab",
          href: "/admin/quotes?view=opportunity",
          icon: Sparkles,
          description: "Quote opportunities by date",
          groupHeading: "Planning",
        },
        {
          title: "Tasks & schedules",
          href: "/admin/daily-operations",
          icon: ClipboardList,
          description: "Cleaning schedules and team tasks",
        },
      ],
    },
    {
      id: "pipeline",
      title: "Sales",
      defaultOpen: false,
      items: [
        { title: "Contacts",      href: "/admin/contacts",      icon: MessageSquare,    description: "Inbox and follow-ups", groupHeading: "Enquiries & quotes" },
        {
          title: "Leads",
          href: "/admin/leads",
          icon: UserPlus,
          description: "New enquiries",
          badge: () => liveCounts.newLeadsToday > 0
            ? { text: `${liveCounts.newLeadsToday} today`, tone: "info" as const }
            : null,
        },
        {
          title: "Quotes",
          href: "/admin/quotes",
          icon: FileSpreadsheet,
          description: "Build and send quotes",
          badge: () => liveCounts.quotesOverdue > 0
            ? { text: `${liveCounts.quotesOverdue} overdue`, tone: "warning" as const }
            : null,
        },
        {
          title: "Orders",
          href: "/admin/orders",
          icon: Package,
          description: "Booked events",
          groupHeading: "Bookings & payments",
          liveDescription: () => liveCounts.eventsToday > 0
            ? `${liveCounts.eventsToday} today`
            : "Booked events",
        },
        {
          title: "Invoices",
          href: "/admin/invoices",
          icon: Receipt,
          description: "Payments and status",
          badge: () => liveCounts.unpaidValue > 0
            ? { text: "overdue", tone: "critical" as const }
            : null,
        },
        { title: "Reviews",       href: "/admin/reviews",       icon: Star,             description: "Client ratings + comments" },
      ],
    },
    {
      id: "operations",
      title: "Operations",
      defaultOpen: false,
      items: [
        { title: "Routes",          href: "/admin/route-planning",  icon: Route,         description: "Assign drivers and plan upcoming deliveries", groupHeading: "Delivery planning" },
        { title: "Vehicles",        href: "/admin/vehicles",        icon: Truck,         description: "Fleet and cold chain" },
        { title: "Regions",         href: "/admin/regions",         icon: Map,           description: "Manage service regions", groupHeading: "Service coverage" },
      ],
    },
    // MONEY - finance nucleus, gated to finance-bearing roles.
    ...(profile && canAccessFinance(effectiveRole) ? [{
      id: "money",
      title: "Finance",
      defaultOpen: false,
      items: [
        { title: "Finance overview", href: "/admin/financial-dashboard", icon: Banknote, description: "Revenue, collections, costs and margin", groupHeading: "Overview" },
        { title: "Cashflow & costs", href: "/admin/cashflow-dashboard", icon: TrendingUp, description: "Forecast, supplier payables and fixed costs", groupHeading: "Planning & costs" },
        { title: "Balances", href: "/admin/outstanding-balances", icon: Wallet, description: "Unpaid client invoices" },
        { title: "Refunds", href: "/admin/refunds", icon: CreditCard, description: "Cancellation refunds and payouts" },
        ...(profile && canManagePayroll(effectiveRole) ? [
          { title: "Wages", href: "/admin/wages", icon: Wallet, description: "Staff hours, rates and earnings", groupHeading: "Staff pay" },
          { title: "Staff rates", href: "/admin/staff", icon: Users, description: "Set staff pay rates" },
          { title: "Driver settlement", href: "/admin/driver-settlement", icon: Banknote, description: "Driver hours, distance and callouts" },
          { title: "Kitchen, cleaning & shopping pay", href: "/admin/kitchen-settlement", icon: Banknote, description: "Shared operations staff pay" },
        ] : []),
        { title: "Event profitability", href: "/admin/event-profitability", icon: BarChart3, description: "Actual cost and profit per event", groupHeading: "Reports & tax" },
        { title: "Tax & purchases", href: "/admin/tax-purchases", icon: FileText, description: "VAT and deductible purchases" },
      ],
    } as PortalSidebarSection] : []),
    ...(profile && canAccessFinance(effectiveRole) ? [{
      id: "health",
      title: "Health",
      defaultOpen: false,
      items: [
        { title: "System health", href: "/admin/money-health", icon: Activity, description: "Payments, email and WhatsApp status", groupHeading: "Service status" },
        { title: "Scheduled tasks", href: "/admin/cron-tasks", icon: Activity, description: "Cron status, failures and next runs" },
      ],
    } as PortalSidebarSection] : []),
    ...(profile && canAccessFinance(effectiveRole) ? [{
      id: "whatsapp",
      title: "WhatsApp",
      defaultOpen: false,
      items: [
        { title: "WhatsApp settings", href: "/admin/whatsapp", icon: MessageCircle, description: "Connect the business number and automate messages", groupHeading: "Business account" },
        { title: "Replies", href: "/admin/whatsapp/replies", icon: MessageCircle, description: "Read and answer client replies", groupHeading: "Messages & delivery" },
        { title: "Activity", href: "/admin/whatsapp/activity", icon: Activity, description: "Delivery status and failures" },
      ],
    } as PortalSidebarSection] : []),
    {
      id: "catalogue",
      title: "Catalogue",
      defaultOpen: false,
      items: [
        { title: "Offering",            href: "/admin/offering",            icon: Sparkles,    description: "Menu and equipment hub", groupHeading: "What you offer" },
        { title: "Menu",                href: "/admin/menu",                icon: BookOpen,    description: "Items and recipes" },
        { title: "Stock",               href: "/admin/stock",               icon: BarChart3,   description: "Low and committed stock", groupHeading: "Stock & equipment" },
        { title: "Inventory",           href: "/admin/inventory",           icon: Package,     description: "Pantry and chiller" },
        { title: "Equipment",           href: "/admin/equipment",           icon: Layers,      description: "Availability and hire-in" },
        { title: "Suppliers",           href: "/admin/suppliers",           icon: Building2,   description: "Contacts, products, spend", groupHeading: "Supply & fulfilment" },
        { title: "Outsource",           href: "/admin/outsource-providers", icon: HardHat,     description: "External event help" },
        { title: "Shopping",            href: "/admin/shopping",            icon: ShoppingBag, description: "Buy lists and slips" },
      ],
    },
    {
      id: "people",
      title: "Team",
      defaultOpen: false,
      items: [
        { title: "Teams hub",      href: "/admin/teams",             icon: Briefcase, description: "All teams at a glance", groupHeading: "Team setup" },
        { title: "Users & roles",  href: "/admin/users",             icon: Users,     description: "Access and permissions" },
        { title: "Kitchen",        href: "/admin/teams/kitchen",     icon: ChefHat,   description: "Prep staff and duties", groupHeading: "Operations teams" },
        { title: "Shopping team",  href: "/admin/teams/shopping",    icon: ShoppingBag, description: "Shoppers and assigned work" },
        { title: "Cleaning",       href: "/admin/teams/cleaning",    icon: Sparkles,  description: "Roster and workflows" },
        { title: "Drivers",        href: "/admin/teams/drivers",     icon: Truck,     description: "Roster, routes and schedule" },
        { title: "Staff overview", href: "/admin/hr-solutions",      icon: Users,     description: "Team profiles and invitations", groupHeading: "People" },
        ...((profile && [
          UserRole.SUPER_ADMIN,
          UserRole.OWNER,
          UserRole.COMPANY_ADMIN,
          UserRole.ADMIN,
        ].includes(effectiveRole)) ? [
          { title: "Holiday calendar", href: "/admin/public-holidays", icon: CalendarHeart, description: "Payroll rate dates" },
        ] : []),
      ],
    },
    // SETTINGS - config nucleus, gated to full-company owners/admins.
    ...(profile && [
      UserRole.SUPER_ADMIN,
      UserRole.OWNER,
      UserRole.COMPANY_ADMIN,
      UserRole.ADMIN,
    ].includes(effectiveRole) ? [{
      id: "settings",
      title: "Settings",
      defaultOpen: false,
      items: [
        { title: "Company profile",       href: "/admin/company-profile",       icon: Building2,     description: "Company details, tax and documents", groupHeading: "Company" },
        { title: "Branding",              href: "/admin/white-label",           icon: Palette,       description: "Logo, colours and fonts" },
        { title: "Kitchen rules",         href: "/admin/kitchen-settings",      icon: CookingPot,    description: "Prep and dietary rules", groupHeading: "Business rules" },
        { title: "Cleaning schedules",    href: "/admin/daily-operations",      icon: Sparkles,      description: "Recurring kitchen and equipment cleaning" },
        { title: "Business defaults",     href: "/admin/settings",              icon: Settings,      description: "Finance, pricing, dispatch and policies" },
        { title: "Email delivery",        href: "/admin/email-settings",        icon: Mail,          description: "Sender details and delivery provider", groupHeading: "Customer messages" },
        { title: "Message templates",     href: "/admin/email-templates",       icon: MessageSquare, description: "Email and WhatsApp wording" },
        { title: "Integrations",          href: "/admin/integrations",          icon: Zap,           description: "Accounting apps, webhooks and API access", groupHeading: "Connections" },
        { title: "Lead forms",            href: "/admin/integrations/embed",    icon: Code2,         description: "Public enquiry forms" },
        { title: "Audit log",             href: "/admin/audit-logs",            icon: Shield,        description: "Who changed what and when", groupHeading: "Access & records" },
        ...((profile && [UserRole.SUPER_ADMIN, UserRole.OWNER, UserRole.COMPANY_ADMIN].includes(effectiveRole)) ? [
          { title: "AI brain", href: "/admin/ai-brain", icon: Brain, description: "Manage approved assistant knowledge", groupHeading: "Assistant" },
          { title: "AI access", href: "/admin/ai-brain/access", icon: Shield, description: "Manage role live-data tools" },
        ] : []),
        ...(profile && canAccessFinance(effectiveRole)
          ? [
              { title: "Subscription", href: "/admin/subscription", icon: CreditCard, description: "Your CateringMS plan and billing", groupHeading: "Plan & payments" },
              // Payment gateways had NO tenant nav entry - the page
              // worked but only if the operator typed the URL, and the
              // Yoco webhook error message even pointed here.
              { title: "Payment gateways", href: "/admin/payment-gateways", icon: CreditCard, description: "PayFast, Yoco and Stripe credentials" },
            ]
          : []),
      ],
    } as PortalSidebarSection] : []),
    // PLATFORM - super_admin only. /admin/platform/* are global prefixes.
    ...(profile && effectiveRole === UserRole.SUPER_ADMIN ? [{
      id: "platform",
      title: "Platform",
      defaultOpen: false,
      items: [
        { title: "Platform Dashboard",      href: "/admin/platform/dashboard",              icon: LayoutDashboard, description: "Platform overview", groupHeading: "Overview" },
        { title: "Company Database",        href: "/admin/platform/company-database",       icon: Building2,       description: "Manage all companies", groupHeading: "Companies & accounts" },
        { title: "User Management",         href: "/admin/platform/user-management",        icon: Users,           description: "Platform-wide users" },
        { title: "Subscription Management", href: "/admin/platform/subscription-management", icon: CreditCard,      description: "Platform subscriptions" },
        { title: "Pricing Management",      href: "/admin/platform/pricing-management",     icon: Banknote,      description: "Manage pricing tiers", groupHeading: "Platform finance" },
        { title: "Trial Management",        href: "/admin/platform/trial-management",       icon: Clock,           description: "Manage trial periods" },
        { title: "Currency Monitoring",     href: "/admin/platform/currency-monitoring",    icon: TrendingUp,      description: "Monitor exchange rates" },
        { title: "CMS Blog",                href: "/admin/platform/cms-blog",               icon: FileText,        description: "Manage blog content", groupHeading: "Website & messaging" },
        { title: "CMS Pages",               href: "/admin/platform/cms-pages",              icon: Globe,           description: "Manage static pages" },
        { title: "SA Tax Rules",            href: "/admin/platform/tax-rules",              icon: FileText,        description: "Edit slip-scanner deductibility rules" },
      ],
    } as PortalSidebarSection] : []),
    {
      id: "account",
      title: "",
      defaultOpen: true,
      footerTreatment: true,
      items: [
        { title: "My Profile", href: "/account/settings", icon: User, description: "Personal settings" },
      ],
    },
  ];

  const config: PortalSidebarConfig = {
    role: "admin",
    title: "Admin",
    mobileSubtitle: "Operations & admin",
    brandIcon: LayoutDashboard,
    // The rail wears the TENANT'S own colours (primary→secondary gradient
    // with white-glass rows) - the same command-centre structure as the
    // super-admin rail, but never its fixed dark slate. Repaints live when
    // the admin changes the white-label palette.
    appearance: "brand",
    // Tenant brand accent - resolves to THIS company's colours via the
    // brand-* CSS vars (set by TenantBrandingApplier), falling back to
    // the CateringMS default for non-white-label tenants.
    ...BRAND_PORTAL_PALETTE,
    searchHint: "Search anywhere...",
    dashboardHref: "/admin/dashboard",
    mobileQuickActions: [
      { href: "/admin/dashboard", label: "Dashboard", sub: "Live metrics",   icon: LayoutDashboard, accent: BRAND_ACCENT },
      { href: "/admin/orders",    label: "Orders",    sub: "All orders",     icon: Package,         accent: BRAND_ACCENT },
      { href: "/admin/quotes",    label: "Quotes",    sub: "Create + manage", icon: FileSpreadsheet, accent: BRAND_ACCENT },
    ],
    // Mode-driven smart quick actions replace the static trio on mobile.
    renderMobileQuickActions: ({ onNavigate }) => <AdminSmartQuickActions onNavigate={onNavigate} />,
    renderTopSlot: () => <AdminTopSlot />,
    sections,
  };

  return <PortalSidebar config={config} />;
}

export default AdminNav;
