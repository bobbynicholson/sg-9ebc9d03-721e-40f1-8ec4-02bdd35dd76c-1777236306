import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import CompanySignupPage from "@/pages/company-signup";
import { supabase } from "@/integrations/supabase/client";

jest.mock("@/components/auth/AuthShell", () => ({ AuthShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
jest.mock("@/integrations/supabase/client", () => ({ supabase: { auth: {
  signUp: jest.fn(),
  getSession: jest.fn(),
  signInWithPassword: jest.fn(),
} } }));

const signUp = jest.mocked(supabase.auth.signUp);
const getSession = jest.mocked(supabase.auth.getSession);
const signIn = jest.mocked(supabase.auth.signInWithPassword);
const fetchMock = jest.fn();
const originalFetch = global.fetch;

beforeEach(() => {
  jest.resetAllMocks();
  global.fetch = fetchMock;
  window.history.replaceState({}, "", "/company-signup");
});
afterEach(() => { global.fetch = originalFetch; });

function fillSignup(email = "TEST@example.test") {
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Test Owner" } });
  fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Demo Catering" } });
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "fixture-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Create trial account" }));
}

function mockWorkspace() {
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ workspaceUrl: "/demo-catering/admin/onboarding", trialEndsAt: "2027-01-08T09:00:00.000Z" }) });
}

test("signup form shows 30 days, registers the owner and does not provision while email is unconfirmed", async () => {
  signUp.mockResolvedValue({ data: { session: null, user: null }, error: null } as never);
  render(<CompanySignupPage />);
  expect(screen.getByRole("heading", { name: "Start your 30-day free trial" })).toBeInTheDocument();
  fillSignup();
  expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
  expect(signUp).toHaveBeenCalledWith(expect.objectContaining({
    email: "test@example.test",
    options: expect.objectContaining({
      emailRedirectTo: `${window.location.origin}/company-signup?confirm=1`,
      data: expect.objectContaining({ cateringms_signup: "trial_v1", trial_company_name: "Demo Catering", full_name: "Test Owner" }),
    }),
  }));
  expect(fetchMock).not.toHaveBeenCalled();
});

test("the confirmation callback finalizes setup and opens the actual workspace path", async () => {
  window.history.replaceState({}, "", "/company-signup?confirm=1");
  getSession.mockResolvedValue({ data: { session: { access_token: "fixture" } } } as never);
  mockWorkspace();
  render(<CompanySignupPage />);
  expect(await screen.findByRole("heading", { name: "Your workspace is ready" })).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith("/api/auth/provision-company", expect.objectContaining({ body: "{}", method: "POST" }));
  expect(screen.getByRole("link", { name: "Set up my workspace" })).toHaveAttribute("href", "/demo-catering/admin/onboarding");
});

test("the confirmation page can finish from another browser using the verified login", async () => {
  window.history.replaceState({}, "", "/company-signup?confirm=1");
  getSession.mockResolvedValue({ data: { session: null } } as never);
  signIn.mockResolvedValue({ error: null } as never);
  mockWorkspace();
  render(<CompanySignupPage />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Finish setup" })).toBeEnabled());
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "test@example.test" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "fixture-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Finish setup" }));
  expect(await screen.findByRole("link", { name: "Set up my workspace" })).toBeInTheDocument();
  expect(signIn).toHaveBeenCalled();
});

test("a signup error leaves the form available and never provisions a workspace", async () => {
  signUp.mockResolvedValue({ error: { status: 429 } } as never);
  render(<CompanySignupPage />);
  fillSignup();
  expect(await screen.findByRole("alert")).toHaveTextContent("Too many attempts");
  expect(screen.getByRole("button", { name: "Create trial account" })).toBeEnabled();
  expect(fetchMock).not.toHaveBeenCalled();
});

test.each(["sample.test.user@gmail.com", "another.test.user@outlook.com"])("public signup accepts %s without an invite, phone number or card", async (email) => {
  signUp.mockResolvedValue({ data: { session: null, user: null }, error: null } as never);
  render(<CompanySignupPage />);
  fillSignup(email);
  expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
  expect(signUp).toHaveBeenCalledWith(expect.objectContaining({
    email,
    options: expect.objectContaining({ data: expect.objectContaining({ trial_phone: "" }) }),
  }));
  expect(fetchMock).not.toHaveBeenCalled();
});

test("shows the platform owner's configured trial length", () => {
  render(<CompanySignupPage trialDays={45} />);
  expect(screen.getByRole("heading", { name: "Start your 45-day free trial" })).toBeInTheDocument();
});
