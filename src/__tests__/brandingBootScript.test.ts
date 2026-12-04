/** @jest-environment jsdom */
// The inline boot script paints a tenant's saved palette before the app
// loads. It must set exactly what applyBrandingToDOM sets, and keep a
// first-visit tenant page covered until the appropriate colours arrive.
import { applyBrandingToDOM } from "@/lib/branding/applyBranding";
import { DEFAULT_PALETTE, EXISTING_COMPANY_PALETTE, isCompanyThemeRoute, LEGACY_COMPANY_DEFAULT, CATERINGMS_ORANGE, isPlatformThemeRoute, tenantSlugFromLoginRedirect } from "@/lib/branding/themePalette";
import { BRANDING_BOOT_SCRIPT, BRAND_PENDING_ATTR } from "@/lib/branding/bootScript";

const VARS = [
  "--brand-primary", "--brand-secondary", "--brand-accent", "--brand-highlight",
  "--brand-primary-rgb", "--brand-secondary-rgb", "--brand-accent-rgb",
  "--primary", "--primary-foreground", "--ring",
  "--sidebar-primary", "--sidebar-primary-foreground", "--sidebar-ring",
];
const ROW = { id: "co-1", slug: "spit-braai-delivery", companyName: "Spit Braai Delivery", logoUrl: null,
  primaryColor: "#e11d48", secondaryColor: "#5b21b6", accentColor: "#fde047" };

const runBoot = (path: string) => {
  window.history.pushState({}, "", path);
  // eslint-disable-next-line no-new-func
  new Function(BRANDING_BOOT_SCRIPT)();
};
const snapshot = () => Object.fromEntries(VARS.map((v) => [v, document.documentElement.style.getPropertyValue(v)]));

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  document.documentElement.removeAttribute("style");
  document.documentElement.removeAttribute(BRAND_PENDING_ATTR);
  document.documentElement.removeAttribute("data-brand-custom");
  document.documentElement.removeAttribute("data-company-theme");
});
afterEach(() => jest.useRealTimers());

describe("branding boot script", () => {
  it("paints the saved palette for the company in the address, same values as the app", () => {
    applyBrandingToDOM(ROW, true);
    const expected = snapshot();
    document.documentElement.removeAttribute("style");

    localStorage.setItem("cms.branding.co-1", JSON.stringify(ROW));
    runBoot("/spit-braai-delivery/admin/dashboard");
    expect(snapshot()).toEqual(expected);
    expect(document.documentElement.hasAttribute(BRAND_PENDING_ATTR)).toBe(false);
  });

  it("first visit with nothing saved: shows a launch surface briefly", () => {
    runBoot("/spit-braai-delivery/admin/dashboard");
    expect(document.documentElement.hasAttribute(BRAND_PENDING_ATTR)).toBe(true);
    expect(document.documentElement.style.getPropertyValue("--brand-primary")).toBe("");
    jest.advanceTimersByTime(10000);
    expect(document.documentElement.hasAttribute(BRAND_PENDING_ATTR)).toBe(false);
  });

  it.each([
    ["missing", { primaryColor: null, secondaryColor: null, accentColor: null }, [EXISTING_COMPANY_PALETTE.primary, EXISTING_COMPANY_PALETTE.secondary, EXISTING_COMPANY_PALETTE.accent]],
    ["partial", { primaryColor: "#abc", secondaryColor: "bad CSS!", accentColor: null }, ["#aabbcc", EXISTING_COMPANY_PALETTE.secondary, EXISTING_COMPANY_PALETTE.accent]],
    ["stored company colours with the old pair", { primaryColor: LEGACY_COMPANY_DEFAULT.primary, secondaryColor: LEGACY_COMPANY_DEFAULT.secondary, accentColor: null }, [LEGACY_COMPANY_DEFAULT.primary, LEGACY_COMPANY_DEFAULT.secondary, EXISTING_COMPANY_PALETTE.accent]],
    ["explicit company colours with the old pair", { primaryColor: LEGACY_COMPANY_DEFAULT.primary, secondaryColor: LEGACY_COMPANY_DEFAULT.secondary, accentColor: "#6a0988" }, [LEGACY_COMPANY_DEFAULT.primary, LEGACY_COMPANY_DEFAULT.secondary, "#6a0988"]],
  ] as const)("uses consistent first-paint and hydrated results for %s", (_name, input, expected) => {
    const row = { ...ROW, ...input };
    applyBrandingToDOM(row, true);
    const values = snapshot();
    expect([values["--brand-primary"], values["--brand-secondary"], values["--brand-accent"]]).toEqual(expected);
    document.documentElement.removeAttribute("style");
    localStorage.setItem("cms.branding.co-1", JSON.stringify(row));
    runBoot("/spit-braai-delivery/team-portal/driver");
    expect(snapshot()).toEqual(values);
  });

  it("restores the platform palette and readable button text when leaving a company", () => {
    applyBrandingToDOM({ ...ROW, primaryColor: "#fbd301" });
    expect(snapshot()["--primary-foreground"]).toBe("0 0% 0%");
    applyBrandingToDOM(null);
    expect(snapshot()).toMatchObject({
      "--brand-primary": DEFAULT_PALETTE.primary,
      "--brand-secondary": DEFAULT_PALETTE.secondary,
      "--brand-accent": DEFAULT_PALETTE.accent,
      "--brand-highlight": CATERINGMS_ORANGE,
      "--primary-foreground": "0 0% 100%",
    });
  });

  it("uses the platform theme only for owner routes, not a tenant workspace", () => {
    for (const route of ["/admin/platform", "/admin/platform/company-database?tab=branding", "/super-admin"]) {
      expect(isPlatformThemeRoute(route)).toBe(true);
    }
    for (const route of ["/spit-braai-delivery/admin/dashboard", "/admin/dashboard", "/admin/platform-preview", "/clover/client-portal/dashboard"]) {
      expect(isPlatformThemeRoute(route)).toBe(false);
    }
  });

  it("never applies another company's saved colours", () => {
    localStorage.setItem("cms.branding.co-2", JSON.stringify({ ...ROW, id: "co-2", slug: "other-caterer" }));
    runBoot("/spit-braai-delivery/admin/dashboard");
    expect(document.documentElement.style.getPropertyValue("--brand-primary")).toBe("");
  });

  it("only uses local, tenant-scoped login destinations for company branding", () => {
    expect(tenantSlugFromLoginRedirect("/sample-co/admin/dashboard")).toBe("sample-co");
    expect(tenantSlugFromLoginRedirect("/sample-co/client-portal/dashboard?tab=quotes")).toBe("sample-co");
    expect(tenantSlugFromLoginRedirect("//outside.example/sample-co/admin/dashboard")).toBe("");
    expect(tenantSlugFromLoginRedirect("https://outside.example/sample-co/admin/dashboard")).toBe("");
    expect(tenantSlugFromLoginRedirect("/admin/platform/dashboard")).toBe("");
  });
  it("keeps company login and client pages separate from owner and general pages", () => {
    for (const path of ["/spit-braai-delivery/login", "/spit-braai-delivery/client/login", "/spit-braai-delivery/admin/dashboard", "/admin/dashboard", "/terms/spit-braai-delivery"]) {
      expect(isCompanyThemeRoute(path)).toBe(true);
    }
    for (const path of ["/", "/auth/login?redirect=/spit-braai-delivery/admin/dashboard", "/company-signup", "/admin/platform/dashboard"]) {
      expect(isCompanyThemeRoute(path)).toBe(false);
    }
    applyBrandingToDOM(ROW, true);
    expect(document.documentElement).toHaveAttribute("data-company-theme");
    applyBrandingToDOM(null);
    expect(document.documentElement).not.toHaveAttribute("data-company-theme");
    expect(snapshot()["--brand-primary"]).toBe(DEFAULT_PALETTE.primary);
  });
  it("leaves marketing and global pages alone", () => {
    localStorage.setItem("cms.branding.co-1", JSON.stringify(ROW));
    for (const path of ["/", "/pricing", "/auth/login", "/admin/platform/companies"]) runBoot(path);
    expect(document.documentElement.style.getPropertyValue("--brand-primary")).toBe("");
    expect(document.documentElement.hasAttribute(BRAND_PENDING_ATTR)).toBe(false);
  });
});
