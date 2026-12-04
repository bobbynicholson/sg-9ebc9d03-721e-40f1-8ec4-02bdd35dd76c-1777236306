import { useBrandingRow } from "@/lib/branding/useBranding";
import { useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/router";
import { ArrowRight, Menu, Moon, X } from "lucide-react";
import brand from "./CateringHomeBrand.module.css";
import { CateringMark } from "@/components/CateringMark";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/authContextCore";
import { useAfterIdle } from "@/hooks/useAfterIdle";
import { UserRole } from "@/types/app";

// The header is on every public page, so its dropdown/tooltip-based controls
// load after the page instead of in its first bundle: once the browser is
// idle, or straight away when someone points at, focuses or touches one.
// Each placeholder is the exact markup the control renders on the server, so
// nothing moves when the real one takes over.
function RegionSwitcherPlaceholder() {
  return (
    <Button variant="ghost" size="icon" className="relative group">
      <span className="text-2xl">🇿🇦</span>
      <span className="sr-only">Change region</span>
      <div className="absolute bottom-full mb-2 hidden group-hover:block px-2 py-1 bg-gray-800 text-white text-xs rounded-md">
        South Africa
      </div>
    </Button>
  );
}
function ThemeSwitchPlaceholder() {
  return (
    <Button variant="ghost" size="icon" disabled className="h-11 w-11 cursor-not-allowed opacity-60" aria-label="Theme switching">
      <Moon className="h-5 w-5 text-slate-500" />
    </Button>
  );
}
const RegionSwitcher = dynamic(
  () => import("@/components/RegionSwitcher").then((module) => module.RegionSwitcher),
  { ssr: false, loading: RegionSwitcherPlaceholder },
);
const ThemeSwitch = dynamic(
  () => import("@/components/ThemeSwitch").then((module) => module.ThemeSwitch),
  { ssr: false, loading: ThemeSwitchPlaceholder },
);

function LoadWhenIdle({ placeholder, children }: { placeholder: ReactNode; children: ReactNode }) {
  const idle = useAfterIdle();
  const [wanted, setWanted] = useState(false);
  if (idle || wanted) return <>{children}</>;
  const want = () => setWanted(true);
  return (
    <span className="contents" onPointerEnter={want} onFocus={want} onTouchStart={want}>
      {placeholder}
    </span>
  );
}

function HeaderSwitchers() {
  return (
    <>
      <LoadWhenIdle placeholder={<RegionSwitcherPlaceholder />}><RegionSwitcher /></LoadWhenIdle>
      <LoadWhenIdle placeholder={<ThemeSwitchPlaceholder />}><ThemeSwitch /></LoadWhenIdle>
    </>
  );
}
const LandingAccountMenu = dynamic(
  () => import("./LandingAccountMenu").then((module) => module.LandingAccountMenu),
  { ssr: false, loading: () => null },
);

function getDashboardPath(role: UserRole, companySlug?: string) {
  const adminPath = companySlug ? "/" + companySlug + "/admin/dashboard" : "/admin/dashboard";
  switch (role) {
    case UserRole.SUPER_ADMIN:
      return "/admin/platform/dashboard";
    case UserRole.COMPANY_ADMIN:
    case UserRole.ADMIN:
    case UserRole.OWNER:
    case UserRole.REGION_ADMIN:
    case UserRole.SALES_ADMIN:
      return adminPath;
    case UserRole.DRIVER:
      return "/team-portal/driver/dashboard";
    case UserRole.WAITER:
      return "/team-portal/waiter/dashboard";
    case UserRole.KITCHEN_MANAGER:
    case UserRole.KITCHEN_STAFF:
      return "/team-portal/kitchen/today";
    case UserRole.SHOPPING_STAFF:
      return "/team-portal/shopping/dashboard";
    case UserRole.CLEANING_MANAGER:
    case UserRole.CLEANING_STAFF:
      return "/team-portal/cleaning/dashboard";
    case UserRole.CLIENT:
      return "/client-portal/dashboard";
    default:
      return "/";
  }
}

/** Shared public header used by the landing pages, product pages, and regional routes. */
export function LandingHeader({ branded = false }: { branded?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const { user, profile, activeRole, signOut } = useAuth();
  const brandRow = useBrandingRow();
  const tenant = user?.company_id && brandRow?.id === user.company_id ? brandRow : null;
  const displayName = tenant?.companyName || "CateringMS";
  const currentPath = (router.asPath || router.pathname || "").split(/[?#]/)[0];
  const localePrefix = /^(\/(?:us|uk|eu))(?:\/|$)/.exec(currentPath)?.[1] || "";
  const homeHref = localePrefix || "/";
  const pricingHref = localePrefix ? localePrefix + "/pricing" : "/pricing";
  const role = (activeRole || user?.active_role || user?.role || UserRole.CLIENT) as UserRole;
  const dashboardPath = getDashboardPath(role, profile?.company_slug);
  const nav = [
    { name: "How it works", href: homeHref + "#process" },
    { name: "Features", href: "/features" },
    ...(branded ? [{ name: "How-to", href: "/page/how-to" }] : []),
    { name: "Pricing", href: pricingHref },
    ...(!branded ? [{ name: "Try the demo", href: "/demo" }] : []),
  ];

  useEffect(() => {
    setOpen(false);
  }, [router.asPath]);

  const handleSignOut = async () => {
    await signOut();
    await router.push(homeHref);
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b border-stone-200/70 bg-stone-50/95 backdrop-blur-md" onKeyDown={(event) => {
      if (branded && open && event.key === "Escape" && !event.defaultPrevented) {
        setOpen(false);
        menuButton.current?.focus();
      }
    }}>
      <nav aria-label="Main navigation" className={"mx-auto flex max-w-7xl items-center justify-between px-4 lg:px-8 " + (branded ? "gap-2 py-2.5 sm:gap-4 xl:py-3.5" : "gap-4 py-3.5")}>
        <Link href={homeHref} onClick={() => setOpen(false)} className={"flex min-w-0 items-center gap-2 " + (branded ? "min-h-11" : "")}>
          {tenant?.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={tenant.logoUrl} alt="" className="h-9 w-9 shrink-0 rounded-md object-contain" />
          ) : tenant && displayName !== "CateringMS" ? (
            <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand-primary text-sm font-bold text-primary-foreground">{displayName.trim().charAt(0).toUpperCase()}</span>
          ) : branded ? <span className={brand.ringMark} aria-hidden="true" /> : <CateringMark className="h-10 w-10 shrink-0" />}
          {branded && !tenant ? (
            <span className={brand.publicHeaderWordmark}><span className="sr-only">CateringMS</span></span>
          ) : (
            <span className={"truncate font-display font-semibold tracking-tight text-stone-900 sm:text-2xl " + (branded ? "text-lg min-[360px]:text-xl" : "text-xl")}>{displayName}</span>
          )}
        </Link>

        <div className="hidden items-center gap-1 xl:flex">
          {nav.map((item) => (
            <Link
              key={item.name}
              href={item.href}
              className="rounded-full px-4 py-2 text-sm font-medium text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900"
            >
              {item.name}
            </Link>
          ))}
        </div>

        <div className={"hidden shrink-0 items-center gap-2 " + (branded ? "xl:flex" : "lg:flex")}>
          <HeaderSwitchers />
          {user ? (
            <LandingAccountMenu email={user.email} dashboardPath={dashboardPath} onSignOut={handleSignOut} />
          ) : (
            <>
              <Button asChild variant="ghost" className="rounded-full text-stone-700 hover:bg-stone-100">
                <Link href="/auth/login">Sign in</Link>
              </Button>
              {branded && <Button asChild variant="outline" className="rounded-xl"><Link href="/contact?subject=demo#contact-form">Book a live demo</Link></Button>}
              <Button asChild className={"rounded-full bg-brand-primary px-5 font-semibold text-primary-foreground shadow-sm hover:bg-[var(--brand-primary-hover)] " + (branded ? brand.primary : "")}>
                <Link href={branded ? "/company-signup" : "/contact"}>{branded ? "Start free trial" : "Talk to our team"} <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
              </Button>
            </>
          )}
        </div>

        {branded && !user && <Link href="/company-signup" onClick={() => setOpen(false)} className={brand.primary + " ml-auto inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-xl px-2.5 text-xs font-semibold sm:px-4 sm:text-sm xl:hidden"}><span className="hidden min-[360px]:inline">Start free trial</span><span className="min-[360px]:hidden">Free trial</span></Link>}
        <button
          type="button"
          ref={menuButton}
          onClick={() => setOpen((value) => !value)}
          className={"inline-flex shrink-0 items-center justify-center rounded-lg text-stone-700 hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary xl:hidden " + (branded ? "size-11" : "size-10")}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="landing-navigation"
        >
          {open ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
        </button>
      </nav>

      <nav aria-label="Mobile navigation" id="landing-navigation" hidden={!open} onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a[href]")) setOpen(false);
      }} className={"border-t border-stone-200/70 bg-stone-50 xl:hidden " + (branded ? "absolute inset-x-0 top-full max-h-[calc(100dvh-4.125rem)] overflow-y-auto overscroll-contain shadow-xl" : "")}>
        <div className="mx-auto max-w-7xl space-y-1 px-4 pb-5 pt-3 sm:px-6 lg:px-8">
          {nav.map((item) => (
            <Link
              key={item.name}
              href={item.href}
              className="block rounded-lg px-3 py-2.5 text-base font-medium text-stone-700 hover:bg-stone-100"
            >
              {item.name}
            </Link>
          ))}
          {branded && <Link href="/contact?subject=demo#contact-form" className="block rounded-lg px-3 py-2.5 font-medium text-stone-700">Book a live demo</Link>}
          <div className="mt-2 flex items-center justify-between gap-3 border-t border-stone-200 pt-4">
            <HeaderSwitchers />
          </div>
          {user ? (
            <div className="grid grid-cols-1 gap-2 pt-3">
              <Button asChild className="w-full rounded-full bg-brand-primary font-semibold text-primary-foreground hover:bg-[var(--brand-primary-hover)]">
                <Link href={dashboardPath}>Open dashboard</Link>
              </Button>
              <Button asChild variant="outline" className="w-full rounded-full">
                <Link href="/account/settings">Account settings</Link>
              </Button>
              <Button type="button" variant="ghost" className="w-full rounded-full text-rose-700" onClick={handleSignOut}>Sign out</Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 pt-3">
              <Button asChild className={"w-full rounded-full bg-brand-primary font-semibold text-primary-foreground hover:bg-[var(--brand-primary-hover)] " + (branded ? brand.primary : "")}>
                <Link href={branded ? "/company-signup" : "/contact"}>{branded ? "Start free trial" : "Talk to our team"} <ArrowRight className="size-4" aria-hidden="true" /></Link>
              </Button>
              <Button asChild variant="ghost" className="w-full rounded-full text-stone-700 hover:bg-stone-100">
                <Link href="/auth/login">Sign in</Link>
              </Button>
            </div>
          )}
        </div>
      </nav>
    </header>
  );
}
