
import { render, waitFor } from "@testing-library/react";
import { useRouter } from "next/router";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { TenantBrandingApplier } from "@/components/TenantBrandingApplier";
import { DEFAULT_PALETTE, EXISTING_COMPANY_PALETTE } from "@/lib/branding/themePalette";
import { setBrandingRow } from "@/lib/branding/store";

jest.mock("next/router", () => ({ useRouter: jest.fn() }));
jest.mock("@/contexts/AuthContext", () => ({ useAuth: jest.fn() }));
jest.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));

const route = (asPath: string) => jest.mocked(useRouter).mockReturnValue({ asPath, pathname: asPath } as ReturnType<typeof useRouter>);
const auth = () => jest.mocked(useAuth).mockReturnValue({ user: { company_id: "test-co", company_slug: "test-company" }, loading: false } as ReturnType<typeof useAuth>);
const raw = { id: "test-co", company_name: "Theme Fixture", primary_color: "#720bb2", secondary_color: "#0052ee", accent_color: "#ffff46" };
const one = jest.fn();
const current = (name: string) => document.documentElement.style.getPropertyValue("--brand-" + name);

beforeEach(() => {
  setBrandingRow(null);
  localStorage.clear();
  document.documentElement.removeAttribute("style");
  jest.clearAllMocks();
  auth();
  one.mockResolvedValue({ data: raw, error: null });
  jest.mocked(supabase.from).mockReturnValue({
    select: () => ({ eq: () => ({ maybeSingle: one }) }),
  } as unknown as ReturnType<typeof supabase.from>);
  (supabase.rpc as jest.Mock).mockResolvedValue({ data: [raw], error: null });
});

it("keeps all three tenant colours in staff and client portals and clears them in the owner panel", async () => {
  const roles = [
    "/test-company/admin/dashboard", "/test-company/admin/dispatch",
    "/test-company/team-portal/kitchen", "/test-company/team-portal/shopping",
    "/test-company/team-portal/driver", "/test-company/team-portal/waiter",
    "/test-company/team-portal/cleaning", "/test-company/client-portal/dashboard",
  ];
  route(roles[0]);
  const view = render(<TenantBrandingApplier />);
  for (const path of roles) {
    route(path);
    view.rerender(<TenantBrandingApplier />);
    await waitFor(() => expect(current("primary")).toBe(raw.primary_color));
    expect(current("secondary")).toBe(raw.secondary_color);
    expect(current("accent")).toBe(raw.accent_color);
  }
  const requestCount = jest.mocked(supabase.from).mock.calls.length;
  route("/admin/platform/dashboard");
  view.rerender(<TenantBrandingApplier />);
  expect(current("primary")).toBe(DEFAULT_PALETTE.primary);
  expect(current("secondary")).toBe(DEFAULT_PALETTE.secondary);
  expect(current("accent")).toBe(DEFAULT_PALETTE.accent);
  expect(supabase.from).toHaveBeenCalledTimes(requestCount);
  window.dispatchEvent(new CustomEvent("branding:updated", { detail: { id: raw.id, primaryColor: raw.primary_color } }));
  expect(current("primary")).toBe(DEFAULT_PALETTE.primary);

  route("/test-company/client-portal/dashboard");
  view.rerender(<TenantBrandingApplier />);
  await waitFor(() => expect(current("primary")).toBe(raw.primary_color));
});

it("uses the defaults for an unbranded company and applies a partial update without replacing missing channels", async () => {
  const noColors = { ...raw, primary_color: null, secondary_color: null, accent_color: null };
  one.mockResolvedValue({ data: noColors, error: null });
  (supabase.rpc as jest.Mock).mockResolvedValue({ data: [noColors], error: null });
  route("/test-company/team-portal/kitchen");
  render(<TenantBrandingApplier />);
  await waitFor(() => expect(current("primary")).toBe(EXISTING_COMPANY_PALETTE.primary));
  window.dispatchEvent(new CustomEvent("branding:updated", { detail: { id: raw.id, primaryColor: raw.primary_color } }));
  expect(current("primary")).toBe(raw.primary_color);
  expect(current("secondary")).toBe(EXISTING_COMPANY_PALETTE.secondary);
  expect(current("accent")).toBe(EXISTING_COMPANY_PALETTE.accent);
});
