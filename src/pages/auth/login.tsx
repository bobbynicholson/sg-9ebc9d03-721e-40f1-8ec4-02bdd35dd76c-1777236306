import { isLocalAuthBypassEnabled } from "@/lib/localAuthBypass";
import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Mail, Lock, Loader2, Crown, UserCog, Shield, ChefHat, Truck, ShoppingCart, SprayCan, Users, Eye, EyeOff, ArrowRight, CircleHelp } from "lucide-react";
import Link from "next/link";
import { useToast } from "@/hooks/use-toast";
import { createClient } from "@/lib/supabase/client";
import { AuthShell } from "@/components/auth/AuthShell";
import { isValidEmail } from "@/lib/validation/authValidation";
import { LOCAL_DEV_LOGIN_USERS } from "@/lib/devLoginUsers";
import { navigateToRoleSelection } from "@/lib/authNavigation";

const DEV_USER_PRESENTATION: Record<string, { label: string; description: string; icon: typeof Crown; gradient: string }> = {
  super_admin: {
    label: "Super Admin",
    description: "Platform Administrator",
    icon: Crown,
    gradient: "from-amber-500 to-orange-500",
  },
  company_admin: {
    label: "Business Administrator",
    description: "Full company operations and management",
    icon: UserCog,
    gradient: "from-blue-500 to-slate-500",
  },
  admin: {
    label: "Operations Administrator",
    description: "Day-to-day orders, clients, dispatch, and staff",
    icon: Shield,
    gradient: "from-slate-500 to-rose-500",
  },
  kitchen_staff: {
    label: "Kitchen Staff",
    description: "Kitchen Operations",
    icon: ChefHat,
    gradient: "from-orange-500 to-rose-500",
  },
  driver: {
    label: "Driver",
    description: "Driver & Waiter",
    icon: Truck,
    gradient: "from-brand-primary to-brand-secondary",
  },
  shopping_staff: {
    label: "Shopping Staff",
    description: "Shopping Operations",
    icon: ShoppingCart,
    gradient: "from-rose-500 to-rose-500",
  },
  cleaning_staff: {
    label: "Cleaning Staff",
    description: "Cleaning Operations",
    icon: SprayCan,
    gradient: "from-brand-primary to-brand-secondary",
  },
  client: {
    label: "Client",
    description: "Tollie Le Roux, Tollies Marketing",
    icon: Users,
    gradient: "from-blue-500 to-blue-500",
  },
};
const DEV_USERS = LOCAL_DEV_LOGIN_USERS.map((user) => ({
  ...user,
  ...DEV_USER_PRESENTATION[user.role],
}));

// Route user after successful login. The authenticated session is sent to a
// role chooser first so accounts with several assigned portals are not forced
// into whichever role happens to be stored as active_role.
const routeAfterLogin = async (
  router: ReturnType<typeof useRouter>,
  redirectTo?: string,
) => {
  await navigateToRoleSelection(router, redirectTo);
};

export default function LoginPage() {
  const router = useRouter();
  const { message, redirect, redirectTo } = router.query;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [devMode, setDevMode] = useState(false);
  const { toast } = useToast();

  // Resume an existing session when the installed PWA is opened again. The
  // session is already persisted by the browser Supabase client; this page
  // should never clear it just because a login route was rendered.
  useEffect(() => {
    if (!router.isReady || message === "session_expired") return;
    let cancelled = false;
    const resume = async () => {
      try {
        const { data: { session } } = await createClient().auth.getSession();
        if (cancelled || !session?.user) return;
        const requestedRedirect =
          typeof redirectTo === "string" ? redirectTo :
          typeof redirect === "string" ? redirect : undefined;
        await routeAfterLogin(router, requestedRedirect);
      } catch {
        // A cold/offline launch may not be able to read or refresh the
        // session. Leave the form usable so the user can sign in normally.
      }
    };
    void resume();
    return () => {
      cancelled = true;
    };
  }, [router.isReady, message, redirect, redirectTo]);

  useEffect(() => {
    if (message === "session_expired") {
      toast({
        title: "Session Expired",
        description: "Your session has expired. Please sign in again.",
        variant: "destructive",
        duration: 5000,
      });
    } else if (message === "login_required") {
      toast({
        title: "Authentication Required",
        description: "Please sign in to access this page.",
        variant: "destructive",
        duration: 4000,
      });
    } else if (message === "account_created") {
      toast({
        title: "Account Created Successfully!",
        description: "Please check your email to sign in.",
        duration: 5000,
      });
    } else if (message === "company_not_found") {
      // Sent here by the tenant login page when the company slug in the
      // URL didn't exist. Reassure rather than alarm - they don't need
      // the URL, just their email + password.
      toast({
        title: "We couldn't find that company link",
        description: "No problem - just sign in with your email and we'll take you to the right place.",
        duration: 6000,
      });
    }
  }, [message, toast]);

  // Check if dev mode should be available
  const showDevMode = typeof window !== "undefined"
    && isLocalAuthBypassEnabled(window.location.hostname);

  const handleDevLogin = async (userEmail: string, userRole: string) => {
    if (!showDevMode) return;
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/auth/dev-login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: userEmail }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result?.error || "Dev login failed");

      toast({
        title: "Dev Login Successful",
        description: `Logged in as ${userRole}`,
        duration: 2000,
      });

      await routeAfterLogin(router, (redirectTo || redirect) as string);
    } catch (err: any) {
      console.error("Dev login error:", err);
      setError(err.message || "Dev login failed");
      setLoading(false);
    }
  };

  const handleNormalLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    // Collect all input problems together rather than stopping at the
    // first, and surface them as one summary.
    const problems: string[] = [];
    if (!email) {
      problems.push("Enter your email address.");
    } else if (!isValidEmail(email)) {
      problems.push("Enter a valid email address (e.g. name@company.co.za).");
    }
    if (!password) problems.push("Enter your password.");
    if (problems.length > 0) {
      setError(problems.join("\n"));
      setLoading(false);
      return;
    }

    try {
      const supabase = createClient();
      const { data: { user }, error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError || !user) {
        // Map the opaque Supabase auth errors to something a human can
        // act on, instead of "Invalid login credentials".
        const raw = (signInError?.message || "").toLowerCase();
        if (raw.includes("invalid login credentials")) {
          throw new Error("That email and password don't match. Check both and try again, or reset your password.");
        }
        if (raw.includes("email not confirmed")) {
          throw new Error("Your email isn't verified yet. Check your inbox for the confirmation link, then sign in.");
        }
        if (raw.includes("rate limit") || raw.includes("too many")) {
          throw new Error("Too many attempts. Please wait a minute and try again.");
        }
        throw new Error(signInError?.message || "Couldn't sign you in. Please try again.");
      }

      toast({
        title: "Login Successful",
        description: "Welcome back! We’ll show your assigned portals next.",
        duration: 2000,
      });

      await routeAfterLogin(router, (redirectTo || redirect) as string);
    } catch (err: any) {
      console.error("Login error:", err);
      setError(err.message || "Login failed");
      setLoading(false);
    }
  };

  // Dev mode keeps the old wide full-screen layout (the role grid needs
  // the space). Normal sign-in uses the AuthShell split-panel for a
  // polished, branded look. Brand gradient unchanged.
  if (devMode) {
    return (
      <div
        className="min-h-screen flex items-center justify-center px-4 py-10 relative"
        style={{
          background: "linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%)",
          paddingTop: "max(2.5rem, env(safe-area-inset-top, 2.5rem))",
          paddingBottom: "max(2.5rem, env(safe-area-inset-bottom, 2.5rem))",
        }}
      >
        {showDevMode && (
          <Button
            variant="default"
            onClick={() => setDevMode(false)}
            className="absolute top-4 right-4 bg-amber-500 hover:bg-amber-600"
          >
            Normal login
          </Button>
        )}
        <Card className="w-full max-w-4xl border-0 shadow-2xl rounded-3xl overflow-hidden">
          <div className="px-7 pt-7 pb-6 bg-gradient-to-br from-amber-500 to-orange-500">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-white/20 backdrop-blur flex items-center justify-center shadow-lg flex-shrink-0">
                <Mail className="w-6 h-6 text-white" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-bold text-white truncate">Welcome back</h1>
                <p className="text-xs sm:text-sm text-white/80">Sign in and we'll route you to your portal</p>
              </div>
            </div>
          </div>
          <CardContent className="p-7 sm:p-8">
            <div className="space-y-4">
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-2">
                  <p className="text-sm text-amber-900 font-semibold">
                    🔧 Dev mode active
                  </p>
                  <p className="text-xs text-amber-700 mt-1">
                    Use a role shortcut with the configured development login credentials.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  {DEV_USERS.map((user) => {
                    const Icon = user.icon;
                    return (
                      <button
                        key={user.email}
                        onClick={() => handleDevLogin(user.email, user.role)}
                        disabled={loading}
                        className="group relative overflow-hidden rounded-xl border-2 border-slate-200 hover:border-slate-300 bg-white p-6 text-left transition-all hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <div className={`w-12 h-12 rounded-lg bg-gradient-to-br ${user.gradient} flex items-center justify-center mb-3`}>
                          <Icon className="w-6 h-6 text-white" />
                        </div>
                        <h3 className="font-semibold text-slate-900 mb-1">
                          {user.label}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {user.description}
                        </p>
                        {loading && (
                          <div className="absolute inset-0 bg-white/80 flex items-center justify-center">
                            <Loader2 className="w-5 h-5 animate-spin text-slate-900" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                {error && (
                  <Alert variant="destructive" className="mt-4">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ── Normal sign-in: branded split-panel layout ──────────────────
  return (
    <AuthShell>
      <div className="w-full max-w-md">
        {showDevMode && (
          <div className="mb-3 flex justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDevMode(true)}
              className="text-xs"
            >
              Dev mode
            </Button>
          </div>
        )}
        <Card className="portal-auth-form w-full border border-stone-200/70 shadow-2xl shadow-stone-200/60 rounded-2xl">
          <CardContent className="p-6 sm:p-8">
            <div className="mb-7">
              <h1 className="font-display text-3xl font-semibold tracking-tight text-stone-900">Welcome back</h1>
              <p className="text-sm text-stone-500 mt-1.5">
                Use the email on your invitation. If you have more than one assigned role, you can choose a portal after signing in.
              </p>
            </div>
              <details className="mb-5 rounded-xl border border-linen-200 bg-linen-50 px-4 py-3 text-sm"><summary className="cursor-pointer font-semibold text-ink-950">Which portal should I choose?</summary><ul className="ml-4 mt-3 list-disc space-y-1 text-stone-700"><li>Admin: quotes, bookings and teams</li><li>Kitchen and shopping: prep lists and stock</li><li>Driver and service: deliveries and event tasks</li><li>Cleaning: equipment returns and closeout</li><li>Client: quotes, payments and event updates</li></ul></details>
              <form onSubmit={handleNormalLogin} className="space-y-5">
                {error && (() => {
                  const lines = error.split("\n").filter(Boolean);
                  return (
                    <Alert variant="destructive" className="text-sm">
                      <AlertDescription>
                        {lines.length > 1 ? (
                          <>
                            <p className="font-semibold mb-1">Please fix {lines.length} things:</p>
                            <ul className="list-disc list-inside space-y-0.5">
                              {lines.map((l, i) => <li key={i}>{l}</li>)}
                            </ul>
                          </>
                        ) : (
                          lines[0]
                        )}
                      </AlertDescription>
                    </Alert>
                  );
                })()}

                <div className="space-y-2">
                  <Label htmlFor="email" className="text-stone-700 font-medium text-sm">
                    Email address
                  </Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3.5 h-5 w-5 text-stone-400" />
                    <Input
                      id="email"
                      type="email"
                      placeholder="your.email@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="pl-10 h-12 text-base"
                      required
                      disabled={loading}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-x-2">
                    <Label htmlFor="password" className="text-stone-700 font-medium text-sm">
                      Password
                    </Label>
                    <Link
                      href="/auth/reset-password?request=1"
                      className="text-xs font-medium text-[var(--brand-link)] underline-offset-4 hover:underline"
                    >
                      Forgot password?
                    </Link>
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3.5 h-5 w-5 text-stone-400" />
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="pl-10 pr-12 h-12 text-base"
                      required
                      disabled={loading}
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-1 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-md text-stone-600 hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 disabled:pointer-events-none disabled:opacity-50"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      disabled={loading}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  className="w-full h-12 bg-brand-primary text-primary-foreground hover:bg-[var(--brand-primary-hover)] font-semibold text-base rounded-xl"
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                      Signing in...
                    </>
                  ) : (
                    "Sign in"
                  )}
                </Button>

                <div className="border-t border-stone-200 pt-5">
                  <Link href="/company-signup" className="group flex min-h-16 items-center justify-between gap-3 rounded-xl border border-stone-200 bg-linen-50 px-4 py-3 transition-colors hover:border-brand-primary hover:bg-brand-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary">
                    <span>
                      <span className="block text-sm font-semibold text-ink-950">New to CateringMS?</span>
                      <span className="block text-xs text-stone-600">Start a company trial</span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[var(--brand-link)] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </Link>
                  <p className="mt-3 text-xs leading-relaxed text-stone-600">Joining an existing company? Ask your administrator for an invitation.</p>
                  <Link href="/support" className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-[var(--brand-link)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary">
                    <CircleHelp className="h-4 w-4" aria-hidden="true" /> Contact support
                  </Link>
                </div>
              </form>
          </CardContent>
        </Card>
      </div>
    </AuthShell>
  );
}
