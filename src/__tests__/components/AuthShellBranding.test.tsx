import { act } from "@testing-library/react";
import { setBrandingRow } from "@/lib/branding/store";
import { render } from "@testing-library/react";
import { AuthShell } from "@/components/auth/AuthShell";

test("tenant sign-in keeps the tenant's own logo", () => {
  const { container } = render(
    <AuthShell brandName="Acme Catering" brandLogoUrl="https://example.com/acme.png">
      Sign in
    </AuthShell>,
  );
  const logos = Array.from(container.querySelectorAll('img[alt="Acme Catering"]'));
  expect(logos).toHaveLength(2);
  expect(logos.every(logo => logo.getAttribute("src") === "https://example.com/acme.png")).toBe(true);
  expect(container.querySelector('img[src*="cateringms-mark"]')).toBeNull();
});

test("a tenant without a logo does not show the platform mark", () => {
  const { container } = render(<AuthShell brandName="Acme Catering">Sign in</AuthShell>);
  expect(container.querySelector('img[src*="cateringms-mark"]')).toBeNull();
});

test("general sign-in follows the active company and returns to platform defaults", () => {
  setBrandingRow(null);
  const { container, getByText } = render(<AuthShell>Sign in</AuthShell>);
  expect(getByText("Sign in")).toBeInTheDocument();
  const shell = container.querySelector<HTMLElement>("[style*='--brand-primary']")!;
  expect(shell.style.getPropertyValue("--brand-primary")).toBe("#c8500f");
  try {
    act(() => setBrandingRow({ id: "sample-co", companyName: "Sample Company", logoUrl: null,
      primaryColor: "#8731ce", secondaryColor: null, accentColor: "#ffdf10" }));
    expect(shell.style.getPropertyValue("--brand-primary")).toBe("#8731ce");
    expect(shell.style.getPropertyValue("--brand-secondary")).toBe("#4bb102");
    expect(shell.style.getPropertyValue("--brand-accent")).toBe("#ffdf10");
  } finally {
    act(() => setBrandingRow(null));
  }
  expect(shell.style.getPropertyValue("--brand-primary")).toBe("#c8500f");
});

test("company entry can use the approved CateringMS logo and palette", () => {
  act(() => setBrandingRow({ id: "sample-co", companyName: "Sample Company", logoUrl: "https://example.com/company.png",
    primaryColor: "#8731ce", secondaryColor: "#123456", accentColor: "#ffdf10" }));
  try {
    const { container } = render(
      <AuthShell platformPalette brandName="CateringMS" brandLogoUrl={null}>Sign in to Sample Company</AuthShell>,
    );
    const shell = container.querySelector<HTMLElement>(".portal-auth-platform-palette")!;
    expect(shell.style.getPropertyValue("--brand-primary")).toBe("#c8500f");
    expect(shell.style.getPropertyValue("--brand-secondary")).toBe("#4bb102");
    expect(container.querySelectorAll("[data-cateringms-brand-mark]")).toHaveLength(2);
    expect(container.querySelector('img[src="https://example.com/company.png"]')).toBeNull();
  } finally {
    act(() => setBrandingRow(null));
  }
});
