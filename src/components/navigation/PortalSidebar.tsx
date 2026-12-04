/**
 * Shared sidebar for the staff portals (kitchen, driver, shopping,
 * cleaning). Each role hands in a `config` describing its branding,
 * sections, and mobile quick actions; everything else - mobile drawer,
 * desktop sidebar, collapse state, scroll restoration, slug-aware
 * hrefs, active-route matching - is identical.
 *
 * Replaces 4 ~390-line per-role nav files (KitchenNav, DriverNav,
 * ShoppingNav, CleaningNav) that diverged only in icons, accent
 * colours, and section data.
 */
import { CateringMark } from "@/components/CateringMark";
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import {
  Bell,
  Menu,
  ChevronRight,
  ChevronLeft,
  Download,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useTenantHref } from "@/lib/tenantUrl";
import { useNavScrollRestore } from "@/hooks/useNavScrollRestore";
import { useCloseOnDesktop, useSyncSidebarCollapsed } from "@/lib/useCloseOnDesktop";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { SignOutButton } from "@/components/navigation/SignOutButton";
import { MobileSearchTrigger, MobileQuickActions } from "@/components/portal/MobileDrawerExtras";
import { CollapsibleNavSection } from "@/components/navigation/CollapsibleNavSection";
import { buildIsActive } from "@/lib/navActiveMatcher";
import { useBrandingRow } from "@/lib/branding/useBranding";
import { RoleSwitcher } from "@/components/RoleSwitcher";
import { useAuth } from "@/contexts/AuthContext";
import { StaffViewSwitcher } from "@/components/admin/StaffViewSwitcher";

export interface PortalSidebarNavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  description?: string;
  /** Optional compact subgroup heading, shown immediately before this item. */
  groupHeading?: string;
  /** Optional badge text shown on the right of the row. The value is
   *  read from this function so the badge can be live (e.g. count of
   *  overdue tasks) without the config object having to know how to
   *  fetch state. Return null to hide the badge. Wave 70.7. */
  badge?: (() => { text: string; tone?: "default" | "warning" | "critical" | "info"; pulse?: boolean } | null);
  /** Optional first-load spinner for a live section. */
  loading?: () => boolean;
  /** Optional dynamic description override. Lets the nav item show
   *  "Nothing on today" instead of the static description when count
   *  is zero. Wave 70.7. */
  liveDescription?: (() => string | null);
  /** Optional icon overlay - e.g. small flame badge on top-right of
   *  the base icon during service hours. Wave 70.7. */
  iconOverlay?: (() => React.ReactNode);
}

export interface PortalSidebarSection {
  /** Stable id for localStorage section-open persistence - never change once shipped. */
  id: string;
  title: string;
  defaultOpen: boolean;
  items: PortalSidebarNavItem[];
  /** Render these links directly without an expandable section header. */
  alwaysVisible?: boolean;
  /** When true, this section renders as a footer treatment: no
   *  collapsible header, smaller items, muted styling, sits below
   *  the main sections separated by a divider. Used for "less
   *  frequent" items like Notifications + Settings. Wave 70.7. */
  footerTreatment?: boolean;
}

export interface PortalSidebarMobileQuickAction {
  href: string;
  label: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}

export interface PortalSidebarConfig {
  /** Stable role key. Used as the localStorage prefix for collapse +
   *  per-section open state + scroll restore. Never change once
   *  shipped or every operator loses their saved nav state. */
  role: string;
  title: string;
  mobileSubtitle: string;
  brandIcon: React.ComponentType<{ className?: string }>;
  /** Tailwind gradient for the mobile drawer header + active link
   *  background, usually the full tenant palette. */
  accentGradient: string;
  /** Same gradient for the desktop logo tile. */
  accentGradientDark: string;
  /** Hover classes for nav links, usually brand-token based. */
  hoverClasses: string;
  /** Active-link hover override. */
  activeHoverClasses: string;
  /** Mobile drawer subtitle text colour. */
  mobileSubtitleClasses: string;
  /** Mobile search accent classes + hint copy. */
  searchAccent: string;
  searchHint: string;
  mobileQuickActions: PortalSidebarMobileQuickAction[];
  dashboardHref: string;
  sections: PortalSidebarSection[];
  /** Wave 70.7 - optional render slot for "live state" content
   *  (mode badge + count strip) that mounts above the nav sections
   *  on both desktop + mobile. Kept as a render function so the
   *  config can be statically declared and the live-fetching
   *  components mount inside the sidebar's React tree. */
  renderTopSlot?: () => React.ReactNode;
  /** Wave 70.7 - optional smart quick action provider for the
   *  mobile drawer. When supplied, overrides the static
   *  mobileQuickActions list with a context-aware set (e.g.
   *  rotating by service mode). Receives `onNavigate` so the
   *  custom component can close the drawer after a tap. */
  renderMobileQuickActions?: (ctx: { onNavigate: () => void }) => React.ReactNode;
  /** Which brand token this portal uses for small chrome accents. Drives the
   *  shared `--portal-accent-rgb` var so portal chrome that isn't in
   *  the nav (PortalHeader icon tile, etc.) matches the nav colour.
   *  Defaults to "primary" so admin-selected primary remains the lead
   *  colour across every portal. */
  leadToken?: "primary" | "accent" | "secondary";
  /** "dark" renders the rail, mobile top bar and drawer in forced dark
   *  chrome regardless of the page theme, by scoping Tailwind's `dark`
   *  class to the nav subtree. Every dark: style in the tree already
   *  exists, so the rail stays pixel-identical to the dark-mode nav.
   *  Used by the platform (super admin) portal to visually separate the
   *  SaaS command centre from tenant surfaces.
   *
   *  "brand" paints the rail, mobile top bar and drawer in the TENANT'S
   *  own colours (a primary→secondary gradient from the white-label
   *  palette, softly deepened for contrast) with white-glass rows - the
   *  same command-centre structure as the platform rail, but wearing the
   *  colours the admin chose instead of fixed slate. Repaints live when
   *  branding changes because it reads the --brand-*-rgb vars.
   *  Default: follow theme. */
  appearance?: "light" | "dark" | "brand";
}

const ALERT_PREFERENCES_ITEM: PortalSidebarNavItem = {
  title: "Alert preferences",
  href: "/account/settings#notifications",
  icon: Bell,
  description: "Your email, push and WhatsApp alerts",
};

interface PortalSidebarProps {
  config: PortalSidebarConfig;
}

export function PortalLogoTile({
  config,
  platform,
  logoUrl,
  size,
}: {
  config: PortalSidebarConfig;
  platform: boolean;
  logoUrl: string | null;
  size: "sm" | "lg";
}) {
  const [loadedLogoUrl, setLoadedLogoUrl] = useState<string | null>(null);
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  const box = size === "sm" ? "h-8 w-8 rounded-lg" : "h-9 w-9 rounded-lg shadow-sm";
  const BrandIcon = config.brandIcon;
  const glyph = size === "sm" ? "h-4 w-4" : "h-5 w-5";
  if (!platform && !logoUrl) return <div className={cn("flex shrink-0 items-center justify-center bg-gradient-to-br", box, config.accentGradientDark)}><BrandIcon className={cn(glyph, "text-white")} /></div>;
  const showLogo = Boolean(logoUrl && failedLogoUrl !== logoUrl);
  return (
    <div className={cn("relative flex shrink-0 items-center justify-center overflow-hidden border border-[var(--linen-200)] bg-white dark:border-[var(--ink-800)]", box)}>
      {platform ? <CateringMark className={cn(size === "sm" ? "size-5" : "size-6", showLogo && loadedLogoUrl === logoUrl && "opacity-0")} /> : <BrandIcon className={cn(glyph, "text-brand-primary", showLogo && loadedLogoUrl === logoUrl && "opacity-0")} />}
      {showLogo && logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt=""
          aria-hidden="true"
          onLoad={() => setLoadedLogoUrl(logoUrl)}
          onError={() => setFailedLogoUrl(logoUrl)}
          className={cn("absolute inset-0 h-full w-full object-contain p-0.5", loadedLogoUrl === logoUrl ? "opacity-100" : "opacity-0")}
        />
      )}
    </div>
  );
}

export function PortalSidebar({ config }: PortalSidebarProps) {
  const router = useRouter();
  const { withSlug } = useTenantHref();
  const [open, setOpen] = useState(false);
  useCloseOnDesktop(open, setOpen);
  const [isCollapsed, setIsCollapsed] = useState(false);
  useSyncSidebarCollapsed(isCollapsed);
  const { userRoles, activeRole, profile, companySlug, staffPreview } = useAuth();
  const hasSeveralRoles = !staffPreview && (userRoles?.length ?? 0) > 1;
  const canSwitchWorkspace = Boolean(staffPreview) || [profile?.role, activeRole, profile?.active_role, ...userRoles].some((role) =>
    ["company_admin", "admin", "owner", "super_admin"].includes(String(role || "")),
  );
  const workspaceCompanySlug = String(companySlug || profile?.company_slug || "");

  const requestPwaInstall = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("cms:pwa-install-request"));
    }
  };

  // Wave 70.7c - external open trigger. The kitchen service FAB
  // sits at the bottom-left during service hours and dispatches
  // this event to open the same drawer the top-burger opens. Other
  // portal-specific FABs can use the same pattern.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handler = () => setOpen(true);
    const eventName = `${config.role}-fab:open-nav`;
    window.addEventListener(eventName, handler);
    const closeHandler = () => setOpen(false);
    window.addEventListener("cms:portal-nav-close", closeHandler);
    return () => {
      window.removeEventListener(eventName, handler);
      window.removeEventListener("cms:portal-nav-close", closeHandler);
    };
  }, [config.role]);

  // Publish this portal's lead accent to a shared CSS var so
  // portal chrome rendered outside the nav (PortalHeader icon tile, page
  // accents that opt into `portal-accent`) matches the nav colour. The
  // value points at the existing brand-*-rgb triplet, so it tracks
  // white-label re-theming live. Reset to primary on unmount so neutral
  // portal chrome keeps using the admin-selected lead colour.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const token = config.leadToken ?? "primary";
    const ref =
      token === "accent" ? "var(--brand-accent-rgb)" :
      token === "secondary" ? "var(--brand-secondary-rgb)" :
      "var(--brand-primary-rgb)";
    root.style.setProperty("--portal-accent-rgb", ref);
    return () => { root.style.setProperty("--portal-accent-rgb", "var(--brand-primary-rgb)"); };
  }, [config.leadToken]);

  const collapseKey = `${config.role}Nav-collapsed`;
  const forceDark = config.appearance === "dark";
  const forceBrand = config.appearance === "brand";
  // Brand rail paint: tenant primary→secondary gradient under a soft
  // slate scrim so white type is legible on ANY admin-chosen hue while
  // the surface still clearly reads as the brand colour (never generic
  // dark). Written as full literals so Tailwind JIT emits them.
  const BRAND_SURFACE =
    "portal-brand-band portal-sidebar-brand";
  // On the brand rail the config's brand-tinted hover/search classes are
  // tone-on-tone (invisible); swap them for white-glass equivalents.
  const searchAccent = forceBrand
    ? "bg-white/10 hover:bg-white/15 text-white"
    : config.searchAccent;
  const signOutBrandClass = forceBrand
    ? "border-transparent bg-transparent text-white/75 hover:border-white/15 hover:bg-white/10 hover:text-white"
    : undefined;

  useEffect(() => {
    try {
      setIsCollapsed(localStorage.getItem(collapseKey) === "true");
    } catch { setIsCollapsed(false); }
  }, [collapseKey]);

  const toggleCollapse = () => {
    const newState = !isCollapsed;
    setIsCollapsed(newState);
    try { localStorage.setItem(collapseKey, JSON.stringify(newState)); } catch { /* Storage may be unavailable. */ }
  };

  const allHrefs = [...config.sections.flatMap((s) => s.items.map((i) => i.href)), ALERT_PREFERENCES_ITEM.href];
  const isActive = buildIsActive(allHrefs, { router, withSlug });

  // Route-specific platform handling, tenant scoping, and local-dev query
  // preservation all live in one helper so sidebar links and chat links
  // cannot drift apart.
  const hrefForItem = (href: string) => withSlug(href);

  // Sidebar clicks get a small explicit navigation assist. If the operator is
  // already on the same URL (for example, /kitchen/duty#clock), clicking the
  // item again does not fire a route or hash change, so the browser has
  // nothing to do. The destination page still owns the post-load retry;
  // this handles same-page and cross-page clicks for every portal.
  const handleNavClick = (
    item: PortalSidebarNavItem,
    onClickAfterNav?: () => void,
  ) => (event: ReactMouseEvent<HTMLAnchorElement>) => {
    onClickAfterNav?.();

    const hashIndex = item.href.indexOf("#");
    if (typeof window === "undefined") return;

    // Preserve standard browser behaviour for modified clicks (new tab,
    // middle click, etc.). Only a normal primary click is handled here.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const rawHash = hashIndex >= 0 ? item.href.slice(hashIndex + 1) : "";
    let targetId = rawHash;
    try {
      targetId = decodeURIComponent(rawHash);
    } catch {
      // Keep the raw id if a malformed fragment was supplied.
    }

    const align = () => {
      if (targetId) document.getElementById(targetId)?.scrollIntoView({ block: "start" });
    };
    const alignSoon = () => {
      window.setTimeout(align, 0);
      window.requestAnimationFrame(() => window.requestAnimationFrame(align));
    };

    const href = hrefForItem(item.href);
    const destination = new URL(href, window.location.href);
    const current = new URL(window.location.href);
    const sameDocument = destination.pathname === current.pathname
      && destination.search === current.search
      && destination.hash === current.hash;

    if (sameDocument) {
      // Clicking the already-selected /duty#clock item still needs to do
      // something useful when the operator has scrolled away from it.
      if (hashIndex >= 0) alignSoon();
      return;
    }

    // Take control of every primary sidebar navigation. Normal links usually
    // work through Next's anchor handler, but an open mobile Sheet or a
    // rapidly changing role context can unmount that anchor before the
    // default navigation completes. One explicit tenant-aware push keeps
    // normal pages and fragment destinations deterministic alike.
    event.preventDefault();
    void router.push(href).then(() => { if (hashIndex >= 0) alignSoon(); });
  };

  const desktopScrollRef = useNavScrollRestore<HTMLDivElement>(`${config.role}-nav`);
  const mobileScrollRef = useNavScrollRestore<HTMLDivElement>(`${config.role}-nav-mobile`, open);
  const desktopScrollTopRef = useRef(0);
  const mobileScrollTopRef = useRef(0);
  const attachDesktopScrollRef = useCallback((node: HTMLDivElement | null) => {
    desktopScrollRef.current = node;
    if (node) {
      node.scrollTop = Math.min(desktopScrollTopRef.current, Math.max(0, node.scrollHeight - node.clientHeight));
    }
  }, [desktopScrollRef]);
  const attachMobileScrollRef = useCallback((node: HTMLDivElement | null) => {
    mobileScrollRef.current = node;
    if (node) {
      node.scrollTop = Math.min(mobileScrollTopRef.current, Math.max(0, node.scrollHeight - node.clientHeight));
    }
  }, [mobileScrollRef]);
  // Tenant logo. When the company has uploaded a white-label logo we
  // show it in the brand tile instead of the generic role glyph, so the
  // admin + team portals carry the tenant's identity (not just colour).
  // The Platform Owner always uses CateringMS, never a cached tenant logo.
  const branding = useBrandingRow();
  const portalBranding = config.role === "platform" ? null : branding;
  const logoUrl = portalBranding?.logoUrl || null;
  const companyName = portalBranding?.companyName || config.mobileSubtitle || "Workspace";

  // Wave 70.7 - shared row renderer so the same row treatment is
  // used in the mobile drawer + desktop expanded + desktop collapsed
  // modes. Honours per-item badge, live description, icon overlay,
  // and footer treatment (smaller font, muted, no description).
  const renderNavRow = (
    item: PortalSidebarNavItem,
    {
      active,
      collapsed = false,
      footer = false,
      onClickAfterNav,
    }: { active: boolean; collapsed?: boolean; footer?: boolean; onClickAfterNav?: () => void },
  ) => {
    const Icon = item.icon;
    const badge = item.badge ? item.badge() : null;
    const loading = item.loading?.() ?? false;
    const liveDesc = item.liveDescription ? item.liveDescription() : null;
    const overlay = item.iconOverlay ? item.iconOverlay() : null;
    const description = liveDesc !== null ? liveDesc : (item.description || null);

    const badgeTone = forceBrand
      ? (
        // Glass badges for the brand-painted rail. Semantic hues survive
        // (rose = critical, amber = warning) but as light tints that stay
        // readable on any brand colour.
        badge?.tone === "critical" ? "bg-rose-400/25 text-rose-50 border-rose-200/40" :
        badge?.tone === "warning"  ? "bg-amber-300/25 text-amber-50 border-amber-200/40" :
        badge?.tone === "info"     ? "bg-white/15 text-white border-white/25" :
        "bg-white/10 text-white/85 border-white/20"
      )
      : (
        badge?.tone === "critical" ? "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30" :
        badge?.tone === "warning"  ? "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30" :
        badge?.tone === "info"     ? "bg-brand-accent/10 text-[var(--brand-accent-text)] border-brand-accent/20" :
        "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
      );

    return (
      <div key={item.href}>
        {item.groupHeading && !collapsed && !footer && (
          <div className={cn(
            "mb-1 mt-3 border-t pt-3 px-2.5 text-[13px] font-semibold uppercase tracking-[0.12em] lg:text-xs",
            forceBrand ? "border-white/15 text-white/65" : "border-slate-200/70 text-slate-500 dark:border-slate-700/60 dark:text-slate-400",
          )}>
            {item.groupHeading}
          </div>
        )}
        <Link
        href={hrefForItem(item.href)}
        onClick={handleNavClick(item, onClickAfterNav)}
        aria-current={active ? "page" : undefined}
        className={cn(
          // Wave 70.41b - overflow-hidden so long badges + descriptions
          // never bleed outside the sidebar's right edge. Matches the
          // AdminNav fix Bobby flagged on "1 gap" badge overflow.
          // Keep nav rows easy to tap while the text and icon columns stay
          // compact. Specific transition properties avoid animating layout.
          "group relative flex min-h-11 items-center gap-2.5 overflow-hidden rounded-lg border border-transparent transition-[color,background-color,border-color,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset active:scale-[0.99] motion-reduce:transform-none",
          footer ? "px-3 py-2 text-[15px] font-medium lg:text-sm" : "px-2.5 py-2 text-[15px] font-medium lg:px-3 lg:py-2.5 lg:text-sm",
          // Brand rail: white-glass rows (brand-tinted states would be
          // tone-on-tone against the brand-painted surface).
          forceBrand
            ? active
              ? "border-white/25 bg-white/15 text-white shadow-sm"
              : footer ? "text-white/70" : "text-white/85"
            : active
              ? "border-brand-primary/20 bg-brand-primary/[0.07] text-slate-950 shadow-sm dark:border-brand-primary/30 dark:bg-brand-primary/10 dark:text-white"
              : footer ? "text-slate-600 dark:text-slate-400" : "text-slate-700 dark:text-slate-300",
          !active && (forceBrand ? "hover:bg-white/10 hover:text-white" : config.hoverClasses),
          forceBrand || forceDark ? "focus-visible:ring-white/80" : "focus-visible:ring-brand-primary",
          collapsed ? "justify-center" : "",
        )}
        aria-label={collapsed ? item.title : undefined}
        title={collapsed ? item.title : ""}
      >
        {/* Icon chip: a small rounded tile behind every nav glyph. Gives the
            rail a consistent visual anchor column and makes the active route
            read instantly (brand-tinted chip) without shouting. Footer rows
            stay chip-less so the deprioritised block keeps its lighter feel. */}
        <span
          className={cn(
            "relative flex flex-shrink-0 items-center justify-center transition-colors duration-150",
            footer
              ? ""
              : cn(
                  "h-7 w-7 rounded-lg border lg:h-8 lg:w-8",
                  forceBrand
                    ? active
                      ? "border-white/30 bg-white/20"
                      : "border-white/10 bg-white/10 group-hover:border-white/20 group-hover:bg-white/15"
                    : active
                      ? "border-brand-primary/25 bg-brand-primary/10"
                      : "border-slate-200/70 bg-slate-100/70 group-hover:border-slate-300/80 group-hover:bg-slate-100 dark:border-slate-700/70 dark:bg-slate-800/70 dark:group-hover:border-slate-600/80 dark:group-hover:bg-slate-800",
                ),
          )}
        >
          <Icon
            className={cn(
              footer ? "h-4 w-4" : "h-4 w-4 lg:h-[18px] lg:w-[18px]",
              forceBrand
                ? active
                  ? "text-white"
                  : "text-white/80 group-hover:text-white"
                : active
                  ? "text-brand-primary"
                  : "text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200",
            )}
          />
          {overlay && (
            <span className="absolute -top-1 -right-1 pointer-events-none">{overlay}</span>
          )}
        </span>
        {!collapsed && (
          <>
            <div className="flex-1 min-w-0">
              <div className="truncate">{item.title}</div>
              {description && !active && !footer && (
                <div className={cn(
                  "truncate text-[13px] lg:text-xs",
                  forceBrand ? "text-white/60" : "text-slate-500/90 dark:text-slate-400",
                )}>{description}</div>
              )}
            </div>
            {loading && (
              <Loader2
                aria-hidden="true"
                className={cn("h-3.5 w-3.5 shrink-0 animate-spin", forceBrand ? "text-white/80" : "text-brand-primary")}
              />
            )}
            {badge && !active && !loading && (
              <span
                className={cn(
                  // Wave 70.41b - max-width + truncate so long badge
                  // text doesn't push the row past the sidebar edge.
                  // flex-shrink-0 keeps the badge from being squashed
                  // when the title is short; max-w + truncate cap it
                  // when the title is long.
                  "inline-flex items-center justify-center px-1.5 py-0.5 rounded-md border text-[13px] font-semibold tabular-nums flex-shrink-0 max-w-[80px] truncate lg:text-xs",
                  badgeTone,
                  badge.pulse ? "motion-safe:animate-pulse" : "",
                )}
                aria-label={badge.text}
                title={badge.text}
              >
                {badge.text}
              </span>
            )}
            {active && (
              <ChevronRight
                className={cn(
                  "h-4 w-4 flex-shrink-0",
                  forceBrand ? "text-white" : "text-brand-primary",
                )}
              />
            )}
          </>
        )}
        {active && !collapsed && (
          <span
            className={cn(
              "absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full",
              forceBrand ? "bg-white" : "bg-brand-primary",
            )}
            aria-hidden="true"
          />
        )}
        </Link>
      </div>
    );
  };

  const NavBody = ({
    mobile = false,
    hideSignOut = false,
  }: { mobile?: boolean; hideSignOut?: boolean } = {}) => (
    // A native vertical scroller deliberately lives here instead of the
    // Radix ScrollArea. Its viewport reserves scrollbar space but its
    // generated content wrapper stayed at the pre-scrollbar width, clipping
    // roughly 25px of the admin drawer at tablet / split-screen widths.
    <div className={cn(
      "portal-scrollbar h-full min-w-0 overflow-x-hidden overflow-y-auto overscroll-none px-3 py-4",
      forceBrand && "portal-scrollbar-brand",
    )}
      ref={mobile ? attachMobileScrollRef : undefined}
      onScroll={mobile ? (event) => { mobileScrollTopRef.current = event.currentTarget.scrollTop; } : undefined}
    >
      <div className={mobile ? "space-y-3 sm:space-y-4" : "space-y-4"}>
        {mobile && (
          <div className="space-y-3">
            {canSwitchWorkspace && workspaceCompanySlug && (
              <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">Switch workspace</p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">Preview a staff portal</p>
                </div>
                <StaffViewSwitcher companySlug={workspaceCompanySlug} />
              </div>
            )}
            <MobileSearchTrigger accent={searchAccent} hint={config.searchHint} />
            {config.renderMobileQuickActions ? (
              config.renderMobileQuickActions({ onNavigate: () => setOpen(false) })
            ) : (
              <MobileQuickActions
                onNavigate={() => setOpen(false)}
                actions={config.mobileQuickActions.map((a) => ({
                  ...a,
                  href: withSlug(a.href),
                }))}
              />
            )}
          </div>
        )}
        {/* Wave 70.7 - top slot (service mode + live state strip) */}
        {config.renderTopSlot && (
          <div>{config.renderTopSlot()}</div>
        )}
        {config.sections.map((section) => {
          const containsActive = section.items.some((i) => isActive(i.href));
          if (section.alwaysVisible) {
            return (
              <div key={section.id} className="space-y-0.5">
                {section.items.map((item) => renderNavRow(item, {
                  active: isActive(item.href),
                  onClickAfterNav: () => setOpen(false),
                }))}
              </div>
            );
          }
          if (section.footerTreatment) {
            // Footer sections render flat with a top divider, no
            // accordion. Visually deprioritised relative to main nav.
            return (
              <div key={section.id} className={cn(
                "pt-3 mt-2 border-t space-y-0.5",
                forceBrand ? "border-white/15" : "border-slate-200/80 dark:border-slate-700/60",
              )}>
                {renderNavRow(ALERT_PREFERENCES_ITEM, {
                  active: isActive(ALERT_PREFERENCES_ITEM.href),
                  footer: true,
                  onClickAfterNav: () => setOpen(false),
                })}
                {section.items.map((item) => renderNavRow(item, {
                  active: isActive(item.href),
                  footer: true,
                  onClickAfterNav: () => setOpen(false),
                }))}
              </div>
            );
          }
          return (
            <CollapsibleNavSection
              key={`${section.id}:${router.asPath.split(/[?#]/)[0]}`}
              title={section.title}
              storageKey={`${config.role}:${section.id}`}
              defaultOpen={section.defaultOpen}
              containsActiveRoute={containsActive}
              brandMode={forceBrand}
            >
              {section.items.map((item) => renderNavRow(item, {
                active: isActive(item.href),
                onClickAfterNav: () => setOpen(false),
              }))}
            </CollapsibleNavSection>
          );
        })}
        {!hideSignOut && (
          <div className={cn(
            "pt-4 border-t",
            forceBrand ? "border-white/15" : "border-slate-100 dark:border-slate-800",
          )}>
            <SignOutButton
              className={signOutBrandClass}
            />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Wave 70.7c - skip-to-content link for keyboard / screen
          reader users. Visible only on focus. Targets #main-content
          which page layouts can opt into by adding the id to their
          main wrapper. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:bg-brand-primary focus:text-white focus:px-3 focus:py-2 focus:rounded-md focus:shadow-lg focus:outline-none"
      >
        Skip to content
      </a>

      {/* Mobile header */}
      <div
        className={cn(
          "lg:hidden fixed top-0 left-0 right-0 z-50 border-b border-slate-200 bg-white text-slate-900 dark:border-slate-200 dark:bg-white dark:text-slate-900",
        )}
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <div className="flex items-center justify-between gap-1.5 px-3 py-2.5 sm:gap-2 sm:px-4 sm:py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Open navigation menu"
                  className={cn(
                    "h-11 w-11 shrink-0 text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-700 dark:hover:bg-slate-100 dark:hover:text-slate-950",
                  )}
                >
                  <Menu className="h-6 w-6" />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                closeButtonClassName={cn(
                  "right-[max(1rem,env(safe-area-inset-right,1rem))] top-[max(1rem,env(safe-area-inset-top,1rem))] border opacity-100",
                  forceBrand
                    ? "rounded-xl border-white/25 bg-white/10 text-white shadow-sm hover:bg-white/20 hover:text-white data-[state=open]:bg-white/20 focus:ring-white"
                    : forceDark
                      ? "border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 hover:text-white data-[state=open]:bg-slate-700 focus:ring-slate-300"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white",
                )}
                className={cn(
                  // A full admin rail needs enough room for the company
                  // controls, quick actions and long section names. Use a
                  // wider sheet in the split-screen/DevTools range while
                  // keeping a small viewport from exceeding its width.
                  "w-[min(22rem,88vw)] sm:w-[min(26rem,88vw)] max-w-none min-w-0 overflow-x-hidden p-0 flex flex-col",
                  forceDark && "dark border-white/10 portal-brand-command text-slate-100",
                  forceBrand && cn("dark border-black/10 text-white", BRAND_SURFACE),
                )}
              >
                <div
                  className={cn(
                    "flex-shrink-0 border-b px-4 py-3",
                    forceBrand
                      ? "border-white/15 bg-white/10"
                      : "border-slate-200 bg-[linear-gradient(180deg,rgb(var(--portal-accent-rgb)/0.07),rgb(var(--portal-accent-rgb)/0.02))] dark:border-slate-700 dark:bg-[linear-gradient(180deg,rgb(var(--portal-accent-rgb)/0.12),transparent)]",
                  )}
                  style={{ paddingTop: "max(1rem, env(safe-area-inset-top, 1rem))" }}
                >
                  <Link
                    href={withSlug(config.dashboardHref)}
                    onClick={() => setOpen(false)}
                    className="flex min-w-0 items-center gap-3 pr-16"
                  >
                    <PortalLogoTile config={config} platform={config.role === "platform"} logoUrl={logoUrl} size="lg" />
                    <div className="min-w-0">
                      <h2 className={cn("truncate text-[15px] font-semibold lg:text-sm", forceBrand ? "text-white" : "text-slate-950 dark:text-white")}>{config.title}</h2>
                    </div>
                  </Link>
                </div>
                <div className="flex-1 min-h-0 min-w-0 overflow-hidden">
                  {/* Render this as a helper, not a nested React component.
                      A nested component gets a new type every parent render;
                      React remounts its scroll node when live badges/API state
                      updates and the mobile drawer jumps back to the top. */}
                  {NavBody({ mobile: true, hideSignOut: true })}
                </div>
                {/* Pinned sign-out so the operator can always leave --
                    not buried under the nav scroll. */}
                <div
                  className={cn(
                    "border-t px-4 py-3 flex-shrink-0",
                    forceBrand
                      ? "border-white/15 bg-black/10"
                      : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900",
                  )}
                  style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0.75rem))" }}
                >
                  <Button
                    variant="ghost"
                    className={cn(
                      "w-full min-h-11 justify-start",
                      forceBrand
                        ? "text-white/85 hover:bg-white/10 hover:text-white"
                        : "text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white",
                    )}
                    onClick={() => { setOpen(false); requestPwaInstall(); }}
                  >
                    <Download className="mr-3 h-4 w-4" />
                    Install app
                  </Button>
                  <SignOutButton
                    className={signOutBrandClass}
                  />
                </div>
              </SheetContent>
            </Sheet>
            <Link href={withSlug(config.dashboardHref)} className="flex min-w-0 shrink-0 items-center gap-2" aria-label={`${config.title} home`}>
              <PortalLogoTile config={config} platform={config.role === "platform"} logoUrl={logoUrl} size="lg" />
              <span className="truncate text-[15px] font-bold text-slate-900 lg:text-sm">{config.title}</span>
            </Link>
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <RoleSwitcher
              variant="compact"
              showLabel={false}
              className="text-slate-700 hover:bg-slate-100 hover:text-slate-950 focus-visible:ring-slate-400 dark:text-slate-700 dark:hover:bg-slate-100 dark:hover:text-slate-950"
            />
            <NotificationBell />
            <ThemeSwitch />
          </div>
        </div>
      </div>

      {/* Desktop sidebar. Width MUST match the team-portal page
          wrappers' lg:pl-72 xl:pl-80 offset - the old lg:w-64 xl:w-72
          left a permanent 32px dead gutter between nav and content. */}
      <div
        className={cn(
          // Only the collapse width should animate. Branding variables are
          // refreshed asynchronously; transition-all made the rail's
          // background, text, and borders visibly fade from the defaults to
          // the company colours after the page had already appeared.
          "hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:border-r transition-[width] duration-200 ease-out",
          // Same descendant-selector caveat as the mobile bar: the rail's
          // own surface needs explicit dark classes when forced dark.
          forceDark
            ? "dark lg:border-white/10 portal-brand-command"
            : forceBrand
              ? cn("dark lg:border-black/10 text-white", BRAND_SURFACE)
              : "lg:border-slate-200 dark:lg:border-slate-700 lg:bg-white dark:lg:bg-slate-900",
          isCollapsed ? "lg:w-20" : "lg:w-72 xl:w-80",
        )}
      >
        <div className="flex flex-col flex-1 min-h-0">
          {/* Brand wash: the header block opens with a soft tint of the
              portal's lead colour (tracks white-label re-theming via the
              --portal-accent-rgb var) so the rail carries identity without
              a loud gradient. */}
          <div
            className={cn(
              "flex flex-col gap-3 border-b px-4 py-3",
              forceBrand
                ? "border-white/15 bg-white/10"
                : "border-slate-200 bg-[linear-gradient(180deg,rgb(var(--portal-accent-rgb)/0.07),rgb(var(--portal-accent-rgb)/0.02))] dark:border-slate-700 dark:bg-[linear-gradient(180deg,rgb(var(--portal-accent-rgb)/0.12),transparent)]",
            )}
          >
            {!isCollapsed ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <Link href={withSlug(config.dashboardHref)} className="flex items-center gap-3 min-w-0 flex-1">
                    <PortalLogoTile config={config} platform={config.role === "platform"} logoUrl={logoUrl} size="lg" />
                    <div className="min-w-0">
                      <h1 className={cn("font-bold truncate", forceBrand ? "text-white" : "text-slate-900 dark:text-white")}>{config.title}</h1>
                      <p className={cn("text-[13px] truncate lg:text-xs", forceBrand ? "text-white/70" : "text-slate-600 dark:text-slate-400")}>{companyName}</p>
                    </div>
                  </Link>
                  {/* The labelled role picker sits right below this row, so
                      no compact copy here - it only squeezed the title. */}
                  <div className="flex items-center gap-2 shrink-0">
                    {canSwitchWorkspace && workspaceCompanySlug && (
                      <StaffViewSwitcher companySlug={workspaceCompanySlug} />
                    )}
                    <NotificationBell />
                    <ThemeSwitch />
                  </div>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center gap-3 w-full">
                <PortalLogoTile config={config} platform={config.role === "platform"} logoUrl={logoUrl} size="lg" />
                {canSwitchWorkspace && workspaceCompanySlug && (
                  <StaffViewSwitcher companySlug={workspaceCompanySlug} />
                )}
                {/* Keep role switching available even when the rail is
                    collapsed; cross-trained staff must be able to return
                    to their manager portal without signing in again. */}
                <RoleSwitcher
                  variant="compact"
                  showLabel={false}
                  className={forceBrand ? "rounded-lg border border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white focus-visible:ring-white" : undefined}
                />
                <NotificationBell />
                <ThemeSwitch />
              </div>
            )}
          </div>

          {/* Every portal exposes assigned roles at the top of the rail.
              RoleSwitcher only renders when multiple roles exist. */}
          {/* Only for multi-role accounts: RoleSwitcher renders nothing
              for one role, which left an empty bordered strip. */}
          {!isCollapsed && hasSeveralRoles && (
            <div
              className={cn(
                "border-b px-4 py-2",
                forceBrand
                  ? "border-white/15 bg-black/5"
                  : "border-slate-200/80 bg-white/70 dark:border-slate-700 dark:bg-slate-900/60",
              )}
            >
              <RoleSwitcher variant="default" showLabel />
            </div>
          )}

          {/* desktopScrollRef MUST live on this real desktop ScrollArea.
              It used to be wired only to NavBody's ScrollArea, which is
              rendered for mobile (ref={mobile ? undefined : ...}) so the
              ref always resolved to undefined and useNavScrollRestore
              attached to nothing - the desktop menu reset to the top on
              every navigation. */}
          <div
            ref={attachDesktopScrollRef}
            onScroll={(event) => { desktopScrollTopRef.current = event.currentTarget.scrollTop; }}
            className={cn(
              "portal-scrollbar flex-1 min-w-0 overflow-x-hidden overflow-y-auto overscroll-none px-3 py-4",
              forceBrand && "portal-scrollbar-brand",
            )}
          >
            <div className="space-y-4">
              {/* Wave 70.7 - desktop top slot (service mode + live state) */}
              {config.renderTopSlot && !isCollapsed && (
                <div>{config.renderTopSlot()}</div>
              )}
              {config.sections.map((section) => {
                const containsActive = section.items.some((i) => isActive(i.href));
                const linkRows = section.items.map((item) =>
                  renderNavRow(item, {
                    active: isActive(item.href),
                    collapsed: isCollapsed,
                  }),
                );
                if (section.alwaysVisible) {
                  return <div key={section.id} className="space-y-0.5">{linkRows}</div>;
                }
                if (section.footerTreatment) {
                  return (
                    <div
                      key={section.id}
                      className={cn(
                        "pt-3 mt-2 border-t space-y-0.5",
                        forceBrand ? "border-white/15" : "border-slate-200/80 dark:border-slate-700/60",
                        isCollapsed ? "" : "",
                      )}
                    >
                      {renderNavRow(ALERT_PREFERENCES_ITEM, {
                        active: isActive(ALERT_PREFERENCES_ITEM.href),
                        collapsed: isCollapsed,
                        footer: true,
                      })}
                      {linkRows}
                    </div>
                  );
                }
                return (
                  <CollapsibleNavSection
                    key={`${section.id}:${router.asPath.split(/[?#]/)[0]}`}
                    title={section.title}
                    storageKey={`${config.role}:${section.id}`}
                    defaultOpen={section.defaultOpen}
                    containsActiveRoute={containsActive}
                    flatMode={isCollapsed}
                    brandMode={forceBrand}
                  >
                    {linkRows}
                  </CollapsibleNavSection>
                );
              })}
            </div>
          </div>

          <div
            className={cn(
              "p-4 border-t space-y-2",
              forceBrand ? "border-white/15" : "border-slate-200 dark:border-slate-700",
            )}
          >
            <Button
              variant="ghost"
              className={cn(
                "w-full min-h-11",
                forceBrand
                  ? "text-white/75 hover:bg-white/10 hover:text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white",
                isCollapsed ? "justify-center px-2" : "justify-start",
              )}
              onClick={requestPwaInstall}
              title="Install CateringMS"
              aria-label="Install CateringMS"
            >
              <Download className={isCollapsed ? "h-5 w-5" : "mr-3 h-4 w-4"} />
              {!isCollapsed && "Install app"}
            </Button>
            <SignOutButton
              collapsed={isCollapsed}
              className={cn("min-h-11", signOutBrandClass)}
            />
            <Button
              variant="ghost"
              className={cn(
                "w-full min-h-11",
                forceBrand
                  ? "text-white/75 hover:bg-white/10 hover:text-white"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800",
                isCollapsed ? "justify-center px-2" : "justify-start",
              )}
              onClick={toggleCollapse}
              title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!isCollapsed}
            >
              {isCollapsed ? (
                <ChevronRight className="w-5 h-5" />
              ) : (
                <>
                  <ChevronLeft className="w-5 h-5 mr-3" />
                  Collapse
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
