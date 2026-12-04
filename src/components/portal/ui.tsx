import * as React from "react";
import { ArrowUpRight, ArrowDownRight, Route } from "lucide-react";
import { useRouter } from "next/router";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { getNavigationRefForPath } from "@/lib/chatbot/navigation";
import { isLocalTrackingMode } from "@/lib/localTrackingMode";

// Desk-panel shadow: layered and soft. A crisp 1px contact line plus a
// wide low-alpha ambient makes panels feel physically seated on the
// canvas without the floaty marketing-card look.
const SOFT_SHADOW =
  "shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_12px_-6px_rgba(15,23,42,0.08)]";

/**
 * Shared container primitives for the staff portals. One definition so every
 * page's shell, header, cards and stat tiles are identical - consistent AND
 * a touch more refined (rounded-2xl, hairline borders, soft shadow, generous
 * padding, brand-driven icon tile and route strip). Product-register restraint:
 * tenant branding is the accent, slate is the neutral, dark-mode aware throughout.
 */

/** Page wrapper: neutral ground + responsive container. */
export function PortalShell({
  children,
  className,
  width = "default",
}: {
  children: React.ReactNode;
  className?: string;
  /**
   * `default` = full desktop width (dashboards, lists, tables) - the shell
   * sits flush against the sidebar offset and uses the whole viewport so
   * there's no wasted empty rail; `narrow` = max-w-3xl, centred (settings
   * and single-column reading layouts that look wrong stretched wide).
   */
  width?: "default" | "narrow";
}) {
  return (
    <div
      className={cn(
        "relative min-h-screen w-full max-w-full min-w-0 overflow-x-hidden bg-[linear-gradient(180deg,#e9edf3_0%,#f6f8fb_320px,#f6f8fb_100%)] dark:bg-[linear-gradient(180deg,#020617_0%,#0f172a_320px,#0f172a_100%)]",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-slate-950/10 dark:bg-white/10"
      />
      {/* Brand wash: a soft top band in the tenant's colours so every
          page opens with a hint of their identity, fading to neutral
          before the content grid starts. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[linear-gradient(180deg,rgb(var(--brand-primary-rgb)/0.055),rgb(var(--brand-secondary-rgb)/0.02)_60%,transparent)] dark:opacity-20"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[radial-gradient(60%_120%_at_18%_0%,rgba(255,255,255,0.65),transparent_70%)] dark:hidden"
      />
      <div
        className={cn(
          "relative z-0 w-full min-w-0 px-4 py-5 sm:px-6 sm:py-6 lg:px-9",
          width === "narrow" ? "mx-auto max-w-3xl" : "max-w-none",
        )}
      >
        {isLocalTrackingMode() && <aside aria-label="Developer GPS test mode" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 print:hidden">
          <strong>Developer GPS test mode</strong>
          <p className="mt-1">Locations and GPS journeys stay on this development server. Live staff locations are untouched. Other order and account actions still use the connected database.</p>
        </aside>}
        {children}
      </div>
    </div>
  );
}

/** Page header: title, optional subtitle, icon, actions and live status chips.
 *
 * `variant="hero"` provides the compact title band shared by operational
 * pages. Two appearances:
 * - `"brand"` (default on tenant surfaces): the band is PAINTED in the
 *   tenant's own colours - a primary→secondary gradient (the admin-chosen
 *   white-label palette) with a soft contrast scrim so white type stays
 *   legible on any brand hue. No fixed dark slate anywhere.
 * - `"dark"` (default on /admin/platform): the slate-950 command band that
 *   pairs with the super-admin forced-dark rail.
 * `meta` is an optional chip row under the subtitle (live counts, badges). */
export function PortalHeader({
  title,
  subtitle,
  icon: Icon,
  actions,
  className,
  variant = "default",
  appearance,
  meta,
  compactActions = false,
  actionsAlign = "end",
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  actions?: React.ReactNode;
  className?: string;
  variant?: "default" | "hero";
  /** "brand" is the company workspace tone; "dark" is the platform tone. */
  appearance?: "brand" | "dark";
  meta?: React.ReactNode;
  compactActions?: boolean;
  /** Align action buttons beside the title when a page needs a tighter header. */
  actionsAlign?: "start" | "end";
}) {
  const router = useRouter();
  const actionsRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const actionElements = actionsRef.current?.querySelectorAll<HTMLElement>("button:has(> svg), a:has(> svg)");
    actionElements?.forEach((action) => {
      const label = action.getAttribute("aria-label") || action.textContent?.replace(/\s+/g, " ").trim() || "";
      if (label && !action.getAttribute("aria-label")) action.setAttribute("aria-label", label);
      if (label && !action.title) action.title = label;
    });
  }, [actions]);

  if (variant === "hero") {
    const pathname = router.pathname || "";
    const resolvedAppearance =
      appearance ?? (pathname.includes("/admin/platform") ? "dark" : "brand");
    const isBrand = resolvedAppearance === "brand";
    return (
      <header
        className={cn(
          "relative mb-4 overflow-hidden rounded-xl border px-3 py-3 text-white sm:px-5 sm:py-4",
          isBrand
            ? "border-white/15 bg-[linear-gradient(130deg,rgb(var(--brand-primary-rgb)),rgb(var(--brand-secondary-rgb)))]"
            : "border-slate-800 bg-slate-950",
          "shadow-sm",
          className,
        )}
      >
        {isBrand ? (
          <>
            {/* Contrast scrim: deepens the tenant colour just enough for
                white type without ever reading as a dark header. */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(2,6,23,0.14),rgba(2,6,23,0.32))]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_150%_at_0%_0%,rgba(255,255,255,0.16),transparent_55%)]"
            />
          </>
        ) : (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_150%_at_0%_0%,rgb(var(--brand-primary-rgb)/0.30),transparent_55%),radial-gradient(110%_140%_at_100%_0%,rgb(var(--brand-secondary-rgb)/0.18),transparent_60%)]"
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-white/20"
        />
        {/* Keep page actions beside the title when the content area allows;
            below that, stack them so labels stay readable. */}
        <div className={cn(
          "relative flex w-full min-w-0 flex-col gap-4 xl:flex-row xl:items-center",
          actionsAlign === "start" ? "xl:justify-start xl:gap-6" : "xl:justify-between",
        )}>
          <div className={cn(
            "flex min-w-0 items-start gap-3.5",
            actionsAlign === "start" ? "xl:max-w-[min(100%,48rem)] xl:flex-none" : "flex-1",
          )}>
            {Icon && (
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              <h1 className={cn("font-brand-display max-w-full break-words text-balance text-xl font-semibold leading-tight tracking-tight sm:text-2xl", compactActions && actions && "pr-24")}>
                {title}
              </h1>
              {subtitle && (
                <p
                  className={cn(
                    "mt-1 max-w-3xl text-pretty text-sm leading-5",
                    isBrand ? "text-white/85" : "text-slate-300",
                  )}
                >
                  {subtitle}
                </p>
              )}
              {meta && (
                <div className="mt-2 flex flex-wrap items-center gap-2">{meta}</div>
              )}
            </div>
          </div>
          {actions && (
            <div
              ref={actionsRef}
              className={cn(
                "portal-header-actions grid w-full min-w-0 max-w-full shrink-0 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] items-center gap-2 xl:flex xl:w-auto xl:flex-wrap xl:max-w-[60%] [&_button]:min-h-10 [&_button]:min-w-0 [&_button]:max-w-full [&_button]:text-sm [&_input]:min-w-0 [&_input]:max-w-full [&_select]:min-w-0 [&_select]:max-w-full [&_[role=combobox]]:min-w-0 [&_[role=combobox]]:max-w-full sm:[&_button]:min-h-9",
                actionsAlign === "start" ? "xl:justify-start" : "xl:justify-end",
                !isBrand && "dark",
                compactActions && "absolute right-0 top-0 flex w-auto max-w-none gap-0 xl:max-w-none",
              )}
            >
              {actions}
            </div>
          )}
        </div>
      </header>
    );
  }
  return (
    <header
      className={cn(
        "relative mb-4 grid gap-3 border-b border-slate-300/70 pb-4 dark:border-slate-800 sm:mb-7 sm:gap-4 sm:pb-6 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-end",
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-2.5 sm:gap-4">
        {Icon && (
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand-primary/20 bg-gradient-to-br from-brand-primary/12 via-white to-brand-secondary/10 text-brand-primary shadow-sm dark:border-brand-primary/30 dark:from-brand-primary/15 dark:via-slate-900 dark:to-brand-secondary/10 sm:h-11 sm:w-11">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0">
          <h1 className="font-brand-display text-balance text-2xl font-semibold leading-[1.15] tracking-tight text-slate-950 dark:text-white sm:text-3xl">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-2 max-w-4xl text-pretty text-sm leading-6 text-slate-600 dark:text-slate-400">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {actions && (
        <div ref={actionsRef} className="portal-header-actions grid w-full min-w-0 max-w-full grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] items-center gap-2 sm:flex sm:flex-wrap sm:justify-start xl:w-auto xl:justify-end [&_button]:min-h-10 [&_button]:min-w-0 [&_button]:max-w-full [&_button]:text-sm [&_input]:min-w-0 [&_input]:max-w-full [&_select]:min-w-0 [&_select]:max-w-full [&_[role=combobox]]:min-w-0 [&_[role=combobox]]:max-w-full">
          {actions}
        </div>
      )}
      {/* Short brand accent seated on the divider - the one flourish
          each page carries, everything else stays neutral. */}
      <span
        aria-hidden="true"
        className="absolute -bottom-px left-0 h-[2px] w-24 rounded-full bg-gradient-to-r from-brand-primary via-brand-primary/70 to-transparent"
      />
    </header>
  );
}

// Admin route slugs whose sidebar label differs from the URL, so the
// breadcrumb names the page the same way the navigation does.
const ADMIN_SEGMENT_LABELS: Record<string, string> = {
  "exceptions": "Attention center",
  "order-assignments": "Delivery assignments",
  "tracking": "Live operations",
  "daily-operations": "Tasks & schedules",
  "route-planning": "Routes",
  "financial-dashboard": "Finance overview",
  "cashflow-dashboard": "Cashflow",
  "outstanding-balances": "Balances",
  "tax-purchases": "Tax & purchases",
  "money-health": "Health checks",
  "outsource-providers": "Outsource",
  "users": "Users & roles",
  "hr-solutions": "Staff overview",
  "public-holidays": "Holiday calendar",
  "staff": "Staff rates",
  "company-profile": "Company",
  "white-label": "Branding",
  "embed": "Lead forms",
  "email-templates": "Messages",
  "notification-settings": "Notifications",
  "audit-logs": "Audit log",
  "ai-brain": "AI brain",
  "access": "AI access",
  "settings": "System",
};

/** Portal routes whose file name differs from the sidebar label, by portal. */
const PORTAL_SEGMENT_LABELS: Record<string, Record<string, string>> = {
  Shopping: {
    dashboard: "Today",
    orders: "Active shop",
    invoices: "Spend",
    "buy-list": "Buy list",
    "kitchen-demand": "Kitchen demand",
  },
  Kitchen: {
    dashboard: "Today",
    "prep-list": "Prep list",
    duty: "Team",
    menu: "Recipes",
    calendar: "Kitchen calendar",
    management: "Manage team",
  },
  Driver: {
    dashboard: "Today",
    deliveries: "All deliveries",
  },
  Waiter: {
    dashboard: "Service today",
  },
  Cleaning: {
    dashboard: "Today",
    tasks: "Task board",
    damage: "Damages",
    schedules: "Schedule plan",
    management: "Manage team",
    handovers: "Handover",
  },
  Team: {
    "job-progress": "Job progress",
  },
  Order: {
    order: "Order details",
  },
  Client: {
    "my-orders": "Bookings",
    tracking: "Live tracking",
    "subscription-invoices": "Subscription invoices",
  },
  Platform: {
    "tenant-health": "Company health",
    "payment-issues": "Payment issues",
    "audit-logs": "Activity log",
    "company-database": "Companies",
    "user-management": "Users",
    "subscription-management": "Subscriptions",
    "trial-management": "Trials",
    "financial-dashboard": "Revenue",
    "pricing-management": "Pricing",
    "tech-costs": "Tech costs",
    "currency-monitoring": "Currency",
    "tax-rules": "Tax rules",
    "cms-pages": "Pages",
    "cms-blog": "Blog",
    "messaging-templates": "Platform emails",
    settings: "Platform settings",
    "running-todo": "Running to-do",
  },
};

function humanizeSegment(segment: string, admin = false, labels?: Record<string, string>) {
  if (!segment || segment.startsWith("[") || segment === "index") return "";
  if (admin && ADMIN_SEGMENT_LABELS[segment]) return ADMIN_SEGMENT_LABELS[segment];
  if (labels?.[segment]) return labels[segment];
  return segment
    .replace(/\?.*$/, "")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

function visibleRouteSegments(pathname: string) {
  const hidden = new Set(["admin", "account", "client-portal", "team-portal", "c", "general"]);
  return pathname
    .split("/")
    .filter(Boolean)
    .filter((segment) => !hidden.has(segment) && !segment.startsWith("[") && segment !== "index");
}

function routeSurface(pathname: string) {
  if (pathname.includes("/admin/platform")) {
    return { scope: "Platform", area: "Internal" };
  }
  if (pathname.includes("/client-portal") || pathname.startsWith("/client/") || pathname.startsWith("/c/")) {
    return { scope: "Client", area: "Private" };
  }
  if (pathname.includes("/team-portal/kitchen")) {
    return { scope: "Kitchen", area: "Team" };
  }
  if (pathname.includes("/team-portal/driver")) {
    return { scope: "Driver", area: "Field" };
  }
  if (pathname.includes("/team-portal/waiter")) {
    return { scope: "Waiter", area: "Team" };
  }
  if (pathname.includes("/team-portal/shopping")) {
    return { scope: "Shopping", area: "Procurement" };
  }
  if (pathname.includes("/team-portal/cleaning")) {
    return { scope: "Cleaning", area: "Close-out" };
  }
  if (pathname.includes("/team-portal/general")) {
    return { scope: "Team", area: "Shared" };
  }
  if (pathname.includes("/admin")) {
    return { scope: "Admin", area: "Company" };
  }
  if (pathname.includes("/account/")) {
    return { scope: "Account", area: "Personal" };
  }
  if (pathname.includes("/order/")) {
    return { scope: "Order", area: "Shared" };
  }
  return { scope: "Workspace", area: "Page" };
}

/** Page-level workbench strip mounted by route files below PortalHeader. */
export function PageWorkbench({
  className,
}: {
  className?: string;
}) {
  const router = useRouter();
  const pathname = router.pathname || "";
  const surface = routeSurface(pathname);
  const segments = visibleRouteSegments(pathname);
  const tenantAdmin = surface.scope === "Admin";
  // Breadcrumb names match the sidebar, not the route file name.
  const labels = PORTAL_SEGMENT_LABELS[surface.scope];
  const page = humanizeSegment(segments[segments.length - 1] || "dashboard", tenantAdmin, labels) || "Dashboard";
  const parentCandidate = humanizeSegment(segments[segments.length - 2] || "", tenantAdmin, labels);
  const parent = parentCandidate === surface.scope ? "" : parentCandidate;

  return (
    <nav
      aria-label="Page context"
      data-chat-ref={getNavigationRefForPath(pathname) || undefined}
      data-chat-target-type="page"
      className={cn(
        "!mb-4 flex w-full min-w-0 items-center justify-between gap-3 text-xs",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden font-medium text-slate-600 dark:text-slate-400">
        <Route className="h-3.5 w-3.5 shrink-0 text-brand-primary/80" aria-hidden="true" />
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="truncate">{surface.scope}</span>
          {parent && <span className="text-slate-300 dark:text-slate-600">/</span>}
          {parent && <span className="truncate">{parent}</span>}
          <span className="text-slate-300 dark:text-slate-600">/</span>
          <span aria-current="page" className="truncate font-semibold text-slate-900 dark:text-white">{page}</span>
        </div>
      </div>
      {!tenantAdmin && (
        <span className="hidden shrink-0 font-medium text-slate-600 dark:text-slate-400 sm:inline-flex">
          {surface.area}
        </span>
      )}
    </nav>
  );
}

type PortalOverviewTone = "brand" | "neutral" | "success" | "warning" | "danger";

const OVERVIEW_TONES: Record<PortalOverviewTone, string> = {
  brand: "border-slate-300 bg-slate-50 text-slate-800 border-l-brand-primary dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:border-l-brand-primary",
  neutral: "border-slate-300 bg-slate-50 text-slate-700 border-l-slate-300 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:border-l-slate-600",
  success: "border-slate-300 bg-slate-50 text-slate-800 border-l-slate-300 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:border-l-slate-600",
  warning: "border-slate-300 bg-slate-50 text-slate-800 border-l-amber-400/70 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:border-l-amber-500/70",
  danger: "border-slate-300 bg-slate-50 text-slate-800 border-l-rose-400/70 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:border-l-rose-500/70",
};

export interface PortalOverviewItem {
  label: React.ReactNode;
  value: React.ReactNode;
  helper?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: PortalOverviewTone;
}

/** Consistent first-screen summary band for role portals. */
export function PortalOverview({
  eyebrow,
  title,
  description,
  items,
  actions,
  className,
  splitCards = false,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  items?: PortalOverviewItem[];
  actions?: React.ReactNode;
  className?: string;
  /** Render the heading/actions and metric cards as two separate cards. */
  splitCards?: boolean;
}) {
  const heading = (
    <div className="min-w-0">
      {eyebrow && (
        <p className="text-xs font-semibold uppercase tracking-normal text-slate-500 dark:text-slate-400">
          {eyebrow}
        </p>
      )}
      <h2 className="mt-0.5 text-base font-semibold leading-tight text-slate-950 dark:text-white sm:text-lg">
        {title}
      </h2>
      {description && (
        <p
          className="mt-1 max-w-3xl line-clamp-2 text-sm leading-6 text-slate-600 dark:text-slate-400"
          title={typeof description === "string" ? description : undefined}
        >
          {description}
        </p>
      )}
      {actions && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </div>
  );
  const metricCards = items && items.length > 0 ? (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item, index) => {
        const Icon = item.icon;
        const tone = item.tone || "neutral";
        return (
          <div key={index} className={cn("min-w-0 rounded-lg border border-l px-3 py-2.5", OVERVIEW_TONES[tone])}>
            <div className="flex items-center gap-2">
              {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
              <p className="truncate text-xs font-semibold">{item.label}</p>
            </div>
            <p className="mt-1.5 truncate text-lg font-semibold leading-none tabular-nums">{item.value}</p>
            {item.helper && <p className="mt-1 truncate text-xs leading-4 opacity-80" title={typeof item.helper === "string" ? item.helper : undefined}>{item.helper}</p>}
          </div>
        );
      })}
    </div>
  ) : null;

  if (splitCards) {
    return (
      <>
        <section className={cn("mb-4 rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/95 sm:p-5", SOFT_SHADOW, className)}>
          {heading}
        </section>
        {metricCards && (
          <section className={cn("mb-6 rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/95 sm:p-5", SOFT_SHADOW)}>
            {metricCards}
          </section>
        )}
      </>
    );
  }

  return (
    <section
      className={cn(
        "mb-5 rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/95",
        SOFT_SHADOW,
        className,
      )}
    >
      {/* Heading over tiles: side by side left each tile ~135px at
          1440 and truncated every label and hint. */}
      <div className="grid gap-4">
        {heading}
        {metricCards}
      </div>
    </section>
  );
}

/** Standard panel/card. Set `interactive` for clickable rows/cards (hover lift). */
export function PortalCard({
  children,
  className,
  padded = true,
  interactive = false,
  collapsible = false,
  defaultOpen = false,
  collapseLabel = "section",
  ...rest
}: {
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
  interactive?: boolean;
  collapsible?: boolean;
  defaultOpen?: boolean;
  collapseLabel?: string;
} & React.HTMLAttributes<HTMLDivElement>) {
  if (collapsible) {
    const items = React.Children.toArray(children);
    const header = items.find(item => React.isValidElement(item) && item.type === PortalCardHeader);
    if (React.isValidElement<React.ComponentProps<typeof PortalCardHeader>>(header)) {
      return (
        <Card {...rest} className={className} collapsible defaultOpen={defaultOpen} collapseLabel={collapseLabel}>
          <CardHeader>
            {React.cloneElement(header, { className: cn(header.props.className, "mb-0 border-0 pb-0") })}
          </CardHeader>
          <CardContent>{items.filter(item => item !== header)}</CardContent>
        </Card>
      );
    }
  }
  return (
    <div
      className={cn(
        "rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900/95",
        SOFT_SHADOW,
        interactive &&
          "cursor-pointer transition-[box-shadow,border-color,transform] duration-200 ease-standard hover:-translate-y-0.5 hover:border-brand-primary/30 hover:shadow-[0_2px_4px_rgba(15,23,42,0.06),0_16px_32px_-16px_rgba(15,23,42,0.18),0_32px_64px_-32px_rgba(15,23,42,0.22)] dark:hover:border-brand-primary/40",
        padded && "p-4 sm:p-5",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

/** Row at the top of a card: title + optional trailing action/link. */
export function PortalCardHeader({
  title,
  description,
  action,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-4 flex items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800",
        className,
      )}
    >
      <div className="min-w-0 flex-1">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold leading-5 tracking-tight text-slate-950 dark:text-white">
        {title}
      </h2>
      {description && <p className="mt-1 text-sm leading-5 text-slate-500 dark:text-slate-400">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export type StatTone = "good" | "warn" | "bad" | "info" | "brand";

const STAT_TONES: Record<StatTone, { icon: string; bar: string }> = {
  good: { icon: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400", bar: "bg-emerald-500/70" },
  warn: { icon: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400", bar: "bg-amber-500/70" },
  bad: { icon: "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400", bar: "bg-rose-500/70" },
  info: { icon: "bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400", bar: "bg-sky-500/70" },
  brand: { icon: "bg-brand-primary/10 text-brand-primary", bar: "bg-brand-primary/70" },
};

/** Consistent KPI / stat block. Optional `trend` shows a small up/down chip. */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  trend,
  tone,
  className,
  compact = false,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  /** Small trend chip, e.g. {label: "+12%", dir: "up"}. */
  trend?: { label: React.ReactNode; dir?: "up" | "down" | "flat" };
  /** Optional colour for the icon bubble and a thin top accent. Leave
   *  unset for the neutral tile. good = fine, warn = needs attention,
   *  bad = urgent, info = informational, brand = the company colour. */
  tone?: StatTone;
  className?: string;
  /** Smaller metric type for dense mobile dashboards. */
  compact?: boolean;
}) {
  const dir = trend?.dir ?? "up";
  const toneStyle = tone ? STAT_TONES[tone] : null;
  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-xl border border-slate-200/80 bg-white transition-[border-color,box-shadow] duration-200 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/95 dark:hover:border-slate-700",
        compact ? "px-3 py-3 sm:px-4 sm:py-3.5" : "px-4 py-3.5",
        SOFT_SHADOW,
        className,
      )}
    >
      {toneStyle && <span aria-hidden="true" className={cn("absolute inset-x-0 top-0 h-0.5", toneStyle.bar)} />}
      <div className="flex items-center justify-between gap-2">
        <p className={cn(compact ? "text-xs sm:text-sm" : "text-[13px]", "font-medium leading-5 text-slate-500 dark:text-slate-400")}>{label}</p>
        {Icon && (
          <span
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-full transition-colors",
              toneStyle
                ? toneStyle.icon
                : "bg-slate-100 text-slate-500 group-hover:bg-brand-primary/10 group-hover:text-brand-primary dark:bg-slate-800 dark:text-slate-400",
            )}
          >
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <p className={cn(compact ? "text-lg sm:text-2xl" : "text-[1.75rem]", "font-semibold leading-none tracking-tight tabular-nums text-slate-950 dark:text-white")}>
          {value}
        </p>
        {trend && (
          <span
            className={cn(
              cn("mb-0.5 inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-semibold tabular-nums", compact ? "text-[10px]" : "text-[11px]"),
              dir === "down"
                ? "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
                : dir === "flat"
                  ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                  : "bg-brand-primary/10 text-brand-primary dark:bg-brand-primary/10 dark:text-brand-primary",
            )}
          >
            {dir === "up" && <ArrowUpRight className="h-3 w-3" />}
            {dir === "down" && <ArrowDownRight className="h-3 w-3" />}
            {trend.label}
          </span>
        )}
      </div>
      {hint && <p className="mt-1.5 text-xs leading-4 text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}
