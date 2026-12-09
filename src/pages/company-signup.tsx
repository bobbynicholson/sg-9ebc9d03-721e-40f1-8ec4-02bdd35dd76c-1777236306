import Head from "next/head";
import type { GetServerSideProps } from "next";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Building2, CheckCircle2, MailCheck } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { PLATFORM_TRIAL_DAYS } from "@/lib/platformBilling";

const fieldClass = "min-h-11 border-[var(--linen-200)] bg-[var(--linen-50)] text-base";
const linkClass = "font-semibold text-[var(--brand-link)] underline underline-offset-4";
const buttonClass = "min-h-11 w-full rounded-xl bg-brand-primary font-semibold text-primary-foreground hover:bg-[var(--brand-primary-hover)]";
const defaultSetupError = "We couldn't finish setting up your workspace. Try again in a moment.";
const signInError = "Couldn't sign in. Check your email and password, and confirm your email first.";


type Workspace = { url: string; trialEndsAt: string | null };

async function provisionTrial(): Promise<Workspace> {
  const response = await fetch("/api/auth/provision-company", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    credentials: "same-origin",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof result?.error === "string" ? result.error : defaultSetupError);
  if (typeof result?.workspaceUrl !== "string" || !/^\/[a-z0-9-]+\/admin\/onboarding$/.test(result.workspaceUrl)) {
    throw new Error(defaultSetupError);
  }
  return { url: result.workspaceUrl, trialEndsAt: result.trialEndsAt ?? null };
}

type SignupProps = { trialDays?: number };

export const getServerSideProps: GetServerSideProps<SignupProps> = async () => {
  try {
    const [{ getServiceSupabase }, { readPlatformTrialDays }] = await Promise.all([
      import("@/lib/supabase/service"), import("@/lib/platformTrialSettings.server"),
    ]);
    return { props: { trialDays: await readPlatformTrialDays(getServiceSupabase()) } };
  } catch {
    return { props: { trialDays: PLATFORM_TRIAL_DAYS } };
  }
};

export default function CompanySignupPage({ trialDays = PLATFORM_TRIAL_DAYS }: SignupProps) {
  const trialLabel = trialDays + "-day free trial";
  const [mode, setMode] = useState<"signup" | "verify" | "resume" | "ready">("signup");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const handledCallback = useRef(false);
  const inFlight = useRef(false);

  function showWorkspace(result: Workspace) {
    setWorkspace(result);
    setError("");
    setMode("ready");
  }

  useEffect(() => {
    if (handledCallback.current || new URLSearchParams(window.location.search).get("confirm") !== "1") return;
    handledCallback.current = true;
    setMode("resume");
    inFlight.current = true;
    setPending(true);
    void (async () => {
      try {
        // getSession waits for the browser auth client to finish its PKCE
        // exchange. On a different device the user can sign in below instead.
        const { data: { session } } = await supabase.auth.getSession();
        if (session) showWorkspace(await provisionTrial());
      } catch (e) {
        setError(e instanceof Error ? e.message : defaultSetupError);
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    })();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const values = new FormData(event.currentTarget);
    const read = (key: string) => String(values.get(key) ?? "").trim();
    const signupEmail = read("email").toLowerCase();
    const password = String(values.get("password") ?? "");
    if (!signupEmail || !password) {
      setError("Enter your email and password.");
      return;
    }
    if (mode === "signup" && (read("name").length < 2 || read("company").length < 2)) {
      setError("Enter your full name and company name.");
      return;
    }

    inFlight.current = true;
    setPending(true);
    setError("");
    setEmail(signupEmail);
    let authDone = false;
    try {
      if (mode === "resume") {
        const { error: authError } = await supabase.auth.signInWithPassword({ email: signupEmail, password });
        if (authError) throw new Error(signInError);
        authDone = true;
        showWorkspace(await provisionTrial());
        return;
      }
      const { data, error: authError } = await supabase.auth.signUp({
        email: signupEmail,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/company-signup?confirm=1`,
          data: {
            cateringms_signup: "trial_v1",
            full_name: read("name"),
            trial_company_name: read("company"),
            trial_phone: read("phone"),
          },
        },
      });
      if (authError) {
        if (authError.status === 429) throw new Error("Too many attempts. Wait a moment before trying again.");
        if (authError.code === "weak_password") throw new Error("Choose a stronger password and try again.");
        throw new Error("Couldn't start signup. If you already have an account, sign in or contact support.");
      }
      if (!data.session) {
        setMode("verify");
        return;
      }
      authDone = true;
      showWorkspace(await provisionTrial());
    } catch (e) {
      if (authDone) setMode("resume");
      setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : defaultSetupError);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <AuthShell
      formHasTitle
      headline="Get your catering team set up."
      subcopy="Create your company workspace, confirm your email, and start your trial. No payment details are needed to get started."
      pills={[trialLabel, "No card required", "Invite your team when you're ready"]}
    >
      <Head>
        <title>Start a company trial | CateringMS</title>
        <meta name="robots" content="noindex, nofollow" />
        <meta name="referrer" content="no-referrer" />
      </Head>
      <div className="portal-auth-form w-full max-w-lg rounded-2xl border border-[var(--linen-200)] bg-white p-5 sm:p-7">
        {mode === "ready" && workspace ? (
          <div role="status">
            <CheckCircle2 size={28} aria-hidden="true" className="mb-4 text-[var(--green-700)]" />
            <h1 className="font-display text-2xl font-bold tracking-tight">Your workspace is ready</h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--linen-600)]">You can now set up your business and invite your team.</p>
            {workspace.trialEndsAt && <p className="mt-2 text-sm leading-relaxed text-[var(--linen-600)]">
              <span className="font-semibold">Trial end: </span>
              <time dateTime={workspace.trialEndsAt}>{new Date(workspace.trialEndsAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}</time>
            </p>}
            <Button asChild className={buttonClass + " mt-5"}>
              <a href={workspace.url}>Set up my workspace <ArrowRight size={16} aria-hidden="true" /></a>
            </Button>
          </div>
        ) : mode === "verify" ? (
          <div role="status">
            <MailCheck size={28} aria-hidden="true" className="mb-4 text-[var(--brand-link)]" />
            <h1 className="font-display text-2xl font-bold tracking-tight">Check your email</h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--linen-600)]">
              Open the confirmation link sent to <strong>{email}</strong> to finish setup. Your trial starts when your workspace is created.
            </p>
            <p className="mt-2 text-sm text-[var(--linen-600)]">If you can't find it, check spam or try again with the correct address.</p>
            <button type="button" onClick={() => setMode("resume")} className={linkClass + " mt-3 inline-flex min-h-11 items-center"}>I confirmed my email</button>
            <button type="button" onClick={() => setMode("signup")} className={linkClass + " ml-4 mt-3 inline-flex min-h-11 items-center"}>Back to signup</button>
          </div>
        ) : (
          <>
            <div className="mb-4 grid size-10 place-items-center rounded-xl bg-[var(--linen-100)] text-[var(--brand-link)]">
              <Building2 size={20} aria-hidden="true" />
            </div>
            <h1 id="trial-signup-heading" className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              {mode === "resume" ? "Finish workspace setup" : `Start your ${trialLabel}`}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--linen-600)]">
              {mode === "resume" ? "Use the email and password you chose at signup." : "Personal and business email addresses are both welcome. Confirm your email to start the trial."}
            </p>
            <form key={mode} method="post" aria-labelledby="trial-signup-heading" aria-busy={pending} onSubmit={submit} className="mt-5 space-y-4">
              {mode === "signup" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0 space-y-2">
                    <Label htmlFor="trial-name">Full name</Label>
                    <Input id="trial-name" name="name" autoComplete="name" minLength={2} maxLength={120} required className={fieldClass} />
                  </div>
                  <div className="min-w-0 space-y-2">
                    <Label htmlFor="trial-company">Company name</Label>
                    <Input id="trial-company" name="company" autoComplete="organization" minLength={2} maxLength={120} required className={fieldClass} />
                  </div>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="trial-email">Email address</Label>
                <Input id="trial-email" type="email" name="email" defaultValue={email} autoComplete="email" maxLength={200} required className={fieldClass} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="trial-password">Password</Label>
                <Input id="trial-password" type="password" name="password" autoComplete={mode === "resume" ? "current-password" : "new-password"} minLength={mode === "signup" ? 12 : undefined} maxLength={72} aria-describedby={mode === "signup" ? "trial-password-hint" : undefined} required className={fieldClass} />
                {mode === "signup" && <p id="trial-password-hint" className="text-xs text-[var(--linen-600)]">Use at least 12 characters.</p>}
              </div>
              {mode === "signup" && (
                <div className="space-y-2">
                  <Label htmlFor="trial-phone">Phone <span className="font-normal text-[var(--linen-600)]">(optional)</span></Label>
                  <Input id="trial-phone" type="tel" name="phone" autoComplete="tel" maxLength={50} className={fieldClass} />
                </div>
              )}
              {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
              <Button type="submit" disabled={pending} className={buttonClass}>
                {pending ? "Please wait…" : mode === "resume" ? "Finish setup" : "Create trial account"} <ArrowRight size={16} aria-hidden="true" />
              </Button>
              <p className="text-xs leading-relaxed text-[var(--linen-600)]">Read our <Link href="/privacy" className={linkClass}>Privacy Policy</Link> and <Link href="/terms" className={linkClass}>Terms</Link>.</p>
            </form>
            <div className="mt-5 space-y-3 border-t border-[var(--linen-200)] pt-5">
              <Link href="/auth/login" className="group flex min-h-16 items-center justify-between gap-3 rounded-xl border border-[var(--linen-200)] bg-[var(--linen-50)] px-4 py-3 transition-colors hover:border-brand-primary hover:bg-brand-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary">
                <span>
                  <span className="block text-sm font-semibold text-ink-950">Already a team member?</span>
                  <span className="block text-xs text-[var(--linen-600)]">Sign in to your workspace</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[var(--brand-link)] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
              <button type="button" disabled={pending} onClick={() => { setMode(mode === "signup" ? "resume" : "signup"); setError(""); }} className={linkClass + " inline-flex min-h-11 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"}>
                {mode === "signup" ? "Already confirmed your email? Finish setup" : "Back to signup"}
              </button>
            </div>
          </>
        )}
      </div>
    </AuthShell>
  );
}
