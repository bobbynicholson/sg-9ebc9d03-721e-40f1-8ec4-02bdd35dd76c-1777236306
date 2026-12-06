import { isLocalAuthBypassEnabled } from "@/lib/localAuthBypass";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { createClient } from "@/lib/supabase/client";
import { Session, User } from "@supabase/supabase-js";
import type { Tables } from "@/integrations/supabase/types";
import { UserRole } from "@/types/app";
import { profileService } from "@/services/profileService";
import { deriveUserRoles } from "@/lib/roleDerivation";
import { shouldExitStaffPreview } from "@/lib/staffPreviewRoute";
import { getTenantSlugFromPathname } from "@/lib/tenantRoute";
import { AuthContext, type AuthContextType, type AuthenticatedUser, type StaffPreviewIdentity } from "./authContextCore";

type Company = Tables<"companies">;
type DbProfile = Tables<"profiles">;

// The context object, its types and useAuth live in authContextCore so
// light public pages can read auth without bundling the Supabase client.
// Re-exported here so every existing import keeps working.
export type { AuthenticatedUser } from "./authContextCore";
export { useAuth } from "./authContextCore";

// Last signed-in identity, kept on this device so a reopened app can show the
// page straight away instead of the logo loader. It is only a head start for
// the UI: the full profile/role lookup still runs in the background and
// replaces it, and middleware + RLS enforce access on every request.
const AUTH_SNAPSHOT_KEY = "cms-auth-snapshot-v1";
const AUTH_SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const STAFF_PREVIEW_STORAGE_KEY = "cms-staff-preview-v1";

interface StoredStaffPreview {
  adminUserId: string;
  companyId: string | null;
  targetUserId: string;
  activeRole?: UserRole;
}

interface StaffPreviewState {
  adminUserId: string;
  companyId: string | null;
  profile: DbProfile;
  roles: UserRole[];
}

interface AuthSnapshot {
  sessionKey: string;
  savedAt: number;
  user: AuthenticatedUser;
  profile: unknown;
  company: unknown;
  userRoles: UserRole[];
  activeRole: UserRole;
}

function readAuthSnapshot(sessionKey: string): AuthSnapshot | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(AUTH_SNAPSHOT_KEY) || "null") as AuthSnapshot | null;
    if (!parsed || parsed.sessionKey !== sessionKey) return null;
    if (Date.now() - parsed.savedAt > AUTH_SNAPSHOT_MAX_AGE_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeAuthSnapshot(snapshot: AuthSnapshot | null) {
  try {
    if (snapshot) window.localStorage.setItem(AUTH_SNAPSHOT_KEY, JSON.stringify(snapshot));
    else window.localStorage.removeItem(AUTH_SNAPSHOT_KEY);
  } catch {
    // Storage blocked (private mode): the normal lookup still works.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [supabase] = useState(() => createClient());
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [profile, setProfile] = useState<DbProfile | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  // A platform owner keeps their real super-admin identity while browsing a
  // tenant URL. This separate route context lets every existing tenant page
  // read the selected company's id/name/settings without changing platform
  // permissions or the persisted profile row.
  const [routeCompany, setRouteCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userRoles, setUserRoles] = useState<UserRole[]>([]);
  const [activeRole, setActiveRole] = useState<string>(UserRole.ADMIN);
  const [staffPreviewState, setStaffPreviewState] = useState<StaffPreviewState | null>(null);
  const [isStaffPreviewLoading, setIsStaffPreviewLoading] = useState(false);
  // "user id + tenant slug" of the last SUCCESSFUL hydration. Used to
  // no-op duplicate auth events for the already-hydrated user (token
  // refresh on tab refocus) so the app never unmounts mid-flow. Null
  // until first hydration succeeds and after sign-out, so failed
  // hydrations retry on the next auth event.
  const hydratedSessionKeyRef = useRef<string | null>(null);
  const hydratingSessionKeyRef = useRef<string | null>(null);
  const hydrationRequestRef = useRef(0);
  const staffPreviewRequestRef = useRef(0);

  useEffect(() => {
    // Dev shortcut. Only honoured outside production builds. The
    // ?dev=true query escape hatch on production used to grant client-side
    // super_admin to anyone with the URL [P0-03].
    const isDevEnvironment = typeof window !== "undefined"
      && isLocalAuthBypassEnabled(window.location.hostname);

    if (isDevEnvironment) {
      // A REAL session in the browser always wins over the dev
      // shortcut. Otherwise every locally signed-in tenant (and every
      // Playwright run with a minted cookie) is silently replaced by
      // the fake DEV TEST COMPANY identity and pages render day-zero
      // states instead of the real account's data.
      let cancelled = false;
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (cancelled) return;
        if (session?.user) {
          handleSessionChange(session);
          return;
        }
        applyDevBypass();
      });
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((_event, session) => {
        if (session?.user) handleSessionChange(session);
      });
      return () => {
        cancelled = true;
        subscription.unsubscribe();
      };
    }

    function applyDevBypass() {
      console.log("🔧 DEV MODE ACTIVE: Creating fake super admin user (no login required)");
      
      // Create a fake super admin user for dev mode with full access
      const devUser: AuthenticatedUser = {
        id: "00000000-0000-0000-0000-000000000000",
        email: "dev@localhost",
        full_name: "DEV MODE - Super Admin",
        role: UserRole.SUPER_ADMIN,
        active_role: UserRole.SUPER_ADMIN,
        currency: "ZAR",
        company_id: "11111111-1111-1111-1111-111111111111",
        company_name: "DEV TEST COMPANY",
        company_slug: "dev-test",
        created_at: new Date().toISOString(),
      };

      const devCompany = {
        id: "11111111-1111-1111-1111-111111111111",
        company_name: "DEV TEST COMPANY",
        slug: "dev-test",
        owner_id: "00000000-0000-0000-0000-000000000000",
        email: "dev@localhost",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        is_active: true,
        trial_ends_at: null,
        subscription_status: "active",
        subscription_plan: "pro",
        currency: "ZAR",
      } as unknown as Company;

      setUser(devUser);
      // Fake profile to match the fake user - pages that gate on
      // profile.role/active_role (e.g. platform/company-database)
      // otherwise dead-end in dev because profile stays null forever.
      setProfile({
        id: devUser.id,
        email: devUser.email,
        full_name: devUser.full_name,
        role: "super_admin",
        active_role: "super_admin",
        company_id: devUser.company_id,
        currency: "ZAR",
        created_at: devUser.created_at,
      } as unknown as DbProfile);
      setCompany(devCompany);
      setUserRoles([UserRole.SUPER_ADMIN]);
      setActiveRole(UserRole.SUPER_ADMIN);
      setLoading(false);
      return;
    }

    // Skip the auth round-trip on public marketing + tokenised routes
    // [P2-14]. AuthProvider always wraps the tree (so shared chrome
    // that calls useAuth() doesn't bomb on prerender) but on routes
    // where there's no authenticated user to surface, we don't pay
    // the supabase.auth.getSession() + profile hydration cost.
    // setLoading(false) so consumers don't sit on a stuck loader.
    const PUBLIC_ROUTES = [
      /^\/$/,
      /^\/pricing$/,
      /^\/features(\/.*)?$/,
      /^\/blog(\/.*)?$/,
      /^\/page\//,
      /^\/(contact|support|security|terms|privacy|demo|404)$/,
      /^\/(uk|us|eu)(\/.*)?$/,
      /^\/q\//,
      /^\/pay\/i\//,
      /^\/c\/order\//,
    ];
    const pathname = typeof window !== "undefined" ? window.location.pathname : "";
    const isPublicRoute = PUBLIC_ROUTES.some((re) => re.test(pathname));
    if (isPublicRoute) {
      setLoading(false);
      // Still subscribe to auth state so a sign-in elsewhere in the
      // tab (rare) hydrates the context, but we don't fetch eagerly.
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((_event, session) => {
        if (session?.user) handleSessionChange(session);
      });
      return () => subscription.unsubscribe();
    }

    // Normal auth flow for production
    supabase.auth.getSession().then(({ data: { session } }) => {
      handleSessionChange(session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      handleSessionChange(session);
    });

    return () => subscription.unsubscribe();
  }, []); // Only run once on mount

  const routeTenantSlug = getTenantSlugFromPathname(router.asPath);
  const isSuperAdmin = String(profile?.role || user?.role || "") === UserRole.SUPER_ADMIN;

  // A platform owner must not render a tenant page from a bare /admin URL.
  // Those pages need a company slug to resolve branding and company data;
  // without one they showed "no company linked" while the assistant still
  // operated with platform-wide permissions. Keep the few shared admin
  // surfaces that already understand platform context, and canonicalise
  // every other bare admin URL to its platform equivalent or dashboard.
  useEffect(() => {
    if (!router.isReady || !isSuperAdmin || routeTenantSlug) return;
    const pathname = (router.asPath || "").split(/[?#]/)[0];
    if (!pathname.startsWith("/admin") || pathname.startsWith("/admin/platform")) return;

    // These pages deliberately support both platform and company contexts.
    if (pathname === "/admin/ai-brain" || pathname.startsWith("/admin/ai-brain/") || pathname === "/admin/payment-gateways") return;

    const platformAliases: Record<string, string> = {
      "/admin": "/admin/platform/dashboard",
      "/admin/dashboard": "/admin/platform/dashboard",
      "/admin/audit-logs": "/admin/platform/audit-logs",
      "/admin/users": "/admin/platform/user-management",
      "/admin/subscription": "/admin/platform/subscription-management",
      "/admin/financial-dashboard": "/admin/platform/financial-dashboard",
      "/admin/settings": "/admin/platform/settings",
      "/admin/notifications": "/admin/platform/dashboard",
    };
    const destination = platformAliases[pathname] || "/admin/platform/dashboard";
    if (destination !== pathname) void router.replace(destination);
  }, [isSuperAdmin, routeTenantSlug, router]);

  // Resolve the company selected by a platform owner's tenant URL. The
  // middleware deliberately permits this navigation, but previously the
  // client continued carrying a company-less platform context. That made
  // the tenant dashboard use default branding and caused company queries to
  // short-circuit on a missing company_id.
  useEffect(() => {
    let cancelled = false;
    setRouteCompany(null);

    if (!routeTenantSlug || !isSuperAdmin || !user) return;

    (async () => {
      try {
        const { data: brandData, error: brandError } = await (supabase.rpc as any)(
          "get_company_branding",
          { p_slug: routeTenantSlug },
        );
        const brand = Array.isArray(brandData) ? brandData[0] : brandData;
        if (brandError || !brand?.id) {
          console.warn("[AuthContext] tenant browse company lookup failed:", brandError);
          return;
        }

        // Platform admins can read the full company row. Keep the safe RPC
        // result as a fallback so branding/name still work if a deployment
        // has a stricter companies SELECT policy.
        const { data: fullCompany } = await supabase
          .from("companies")
          .select("*")
          .eq("id", brand.id)
          .maybeSingle();

        if (cancelled) return;
        setRouteCompany((fullCompany || {
          id: brand.id,
          slug: brand.slug || routeTenantSlug,
          company_name: brand.company_name || null,
          logo_url: brand.logo_url || null,
          primary_color: brand.primary_color || null,
          secondary_color: brand.secondary_color || null,
          accent_color: brand.accent_color || null,
        }) as Company);
      } catch (error) {
        if (!cancelled) console.warn("[AuthContext] tenant browse company lookup failed:", error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin, routeTenantSlug, supabase, user]);

  const handleSessionChange = async (session: Session | null) => {
    // Same-user auth events must be silent. supabase-js emits
    // TOKEN_REFRESHED / SIGNED_IN whenever a backgrounded tab comes
    // back to the foreground (driver returning from the native camera
    // during POD capture, staff switching apps, phone unlock). The old
    // behaviour re-entered loading=true on every such event, which
    // makes ProtectedRoute swap the whole page for its spinner -
    // unmounting the page and destroying live UI state (open dialogs,
    // half-captured POD photos, form input). If the context is already
    // hydrated for this exact user + tenant slug, there is nothing to
    // redo. The key includes last_company_slug so a client following a
    // DIFFERENT tenant's magic link in the same tab still triggers a
    // full tenant re-resolution (see client-portal tenant fix).
    const sessionKey = session?.user?.id
      ? `${session.user.id}:${String((session.user.user_metadata as any)?.last_company_slug || "")}`
      : null;
    if (sessionKey && (
      sessionKey === hydratedSessionKeyRef.current ||
      sessionKey === hydratingSessionKeyRef.current
    )) {
      return;
    }

    const hydrationRequest = ++hydrationRequestRef.current;
    if (sessionKey) hydratingSessionKeyRef.current = sessionKey;
    // Reopened app, same user: show the page from the saved identity and
    // refresh it in the background instead of holding the logo loader.
    const snapshot = sessionKey && !hydratedSessionKeyRef.current ? readAuthSnapshot(sessionKey) : null;
    if (snapshot) {
      setUser(snapshot.user);
      setProfile(snapshot.profile as DbProfile);
      setCompany(snapshot.company as any);
      setUserRoles(snapshot.userRoles);
      setActiveRole(snapshot.activeRole);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      if (session?.user) {
        // Profile and role assignments are independent reads. Start the
        // roles query now so it overlaps the profile/company lookups below
        // instead of adding another full database round-trip to sign-in.
        const departmentLookup = (async () => {
          try {
            return await supabase
              .from("user_departments")
              .select("department, is_primary")
              .eq("user_id", session.user.id)
              .order("is_primary", { ascending: false });
          } catch (lookupError) {
            return { data: null, error: lookupError };
          }
        })();

        const userProfile = await profileService.getProfile(session.user.id);
        if (hydrationRequest !== hydrationRequestRef.current) return;
        
        if (userProfile) {
          // Fetch company if user has company_id
          let userCompany = null;

          // Clients belong to tenants through the `clients` table, not
          // profiles.company_id - that column only records the FIRST
          // company the client ever signed in through (and is null for
          // older client accounts). The same person can be a customer
          // of several catering companies, so for client profiles we
          // resolve the tenant from their own clients rows FIRST,
          // preferring the slug they signed in through
          // (user_metadata.last_company_slug, written by the auth
          // callback). Without this, a client of company A clicking
          // company B's magic link got company A's portal context and
          // saw none of B's orders. Falls through to the plain
          // company_id branch when nothing resolves.
          const isClientProfile = String(userProfile.role) === "client";
          if (isClientProfile) {
            try {
              const { data: clientRows } = await supabase
                .from("clients")
                .select("company_id")
                .eq("user_id", session.user.id);
              const companyIds = Array.from(
                new Set((clientRows || []).map((r: any) => r.company_id).filter(Boolean)),
              ) as string[];
              if (companyIds.length > 0) {
                const wantSlug = String(
                  (session.user.user_metadata as any)?.last_company_slug || "",
                );
                // Run the company lookup and safe branding fallback together.
                // Client RLS commonly hides company rows, so waiting for that
                // empty result before asking the SECURITY DEFINER RPC added a
                // full network round-trip to client sign-in.
                const [companyResult, brandingResult] = await Promise.all([
                  supabase
                    .from("companies")
                    .select("*")
                    .in("id", companyIds),
                  wantSlug
                    ? (supabase.rpc as any)("get_company_branding", { p_slug: wantSlug })
                    : Promise.resolve({ data: null }),
                ]);
                const companyRows = companyResult.data;
                const brandData = brandingResult.data;
                let chosen: any =
                  (wantSlug &&
                    (companyRows || []).find((c: any) => c.slug === wantSlug)) ||
                  null;
                // The sign-in slug didn't resolve to a readable row.
                // Map slug -> id via the SECURITY DEFINER branding RPC
                // and verify membership, so the portal scopes to the
                // right tenant even while clients can't SELECT
                // companies under RLS - and never picks an arbitrary
                // company when the client belongs to several.
                if (!chosen && wantSlug) {
                  const brand = Array.isArray(brandData) ? brandData[0] : brandData;
                  if (brand?.id && companyIds.includes(brand.id)) {
                    chosen = {
                      id: brand.id,
                      slug: brand.slug || wantSlug,
                      company_name: brand.company_name,
                      logo_url: brand.logo_url,
                      primary_color: brand.primary_color,
                      secondary_color: brand.secondary_color,
                    } as unknown as Company;
                  }
                }
                // No sign-in slug to honour (or it isn't one of their
                // memberships): prefer the profile's own company when
                // it is a membership, then any readable row.
                if (!chosen) {
                  chosen =
                    (userProfile.company_id &&
                      (companyRows || []).find(
                        (c: any) => c.id === userProfile.company_id,
                      )) ||
                    (companyRows || [])[0] ||
                    null;
                }
                // Last resort: minimal context - `id` is all the portal
                // needs to scope orders. Only pair the sign-in slug
                // with the id when the client has exactly one tenant
                // (otherwise the slug/id pairing could be wrong).
                if (!chosen) {
                  const fallbackId =
                    userProfile.company_id && companyIds.includes(userProfile.company_id)
                      ? userProfile.company_id
                      : companyIds[0];
                  chosen = {
                    id: fallbackId,
                    slug: companyIds.length === 1 && wantSlug ? wantSlug : undefined,
                    company_name: undefined,
                  } as unknown as Company;
                }
                userCompany = chosen;
              }
            } catch (clientCompanyErr) {
              console.error(
                "[AuthContext] client tenant resolve failed:",
                clientCompanyErr,
              );
            }
          }

          if (!userCompany && userProfile.company_id) {
            const { data: companyData, error: companyError } = await supabase
              .from("companies")
              .select("*")
              .eq("id", userProfile.company_id)
              .maybeSingle();
            if (companyError) {
              console.error("[AuthContext] companies fetch failed:", companyError);
            }

            if (companyData) {
              userCompany = companyData;
            }
            // Prewarm the messaging-template cache so customisations
            // saved on /admin/messaging-templates show up the first
            // time the operator opens a compose drawer in this
            // session, not on the second open. Fire-and-forget --
            // failures are non-fatal (the renderers fall back to
            // hardcoded defaults).
            // Loaded on demand: the template registry is large and only
            // needed after sign-in, so it stays out of every page's bundle.
            const prewarmCompanyId = userProfile.company_id;
            void import("@/services/messageTemplateService")
              .then(({ prewarmCompanyTemplates }) => prewarmCompanyTemplates(prewarmCompanyId))
              .catch(() => {});
          } else if (!userCompany) {
            // Company-less profiles that didn't take the client branch
            // above (e.g. role drift where the profile row isn't marked
            // client but the person only exists as a customer). Same
            // clients-table resolution, kept as a safety net so the
            // portal never gates out on `company?.id` when RLS would
            // return their orders.
            try {
              const { data: clientRows } = await supabase
                .from("clients")
                .select("company_id")
                .eq("user_id", session.user.id);
              const companyIds = Array.from(
                new Set((clientRows || []).map((r: any) => r.company_id).filter(Boolean)),
              ) as string[];
              if (companyIds.length > 0) {
                const wantSlug = String(
                  (session.user.user_metadata as any)?.last_company_slug || "",
                );
                // Try the real rows first (works for staff-visible tenants
                // and once the companies client-read policy lands).
                const { data: companyRows } = await supabase
                  .from("companies")
                  .select("*")
                  .in("id", companyIds);
                let chosen: any = null;
                if (companyRows && companyRows.length > 0) {
                  chosen =
                    (wantSlug && companyRows.find((c: any) => c.slug === wantSlug)) ||
                    companyRows[0];
                }
                if (!chosen) {
                  chosen = {
                    id: companyIds[0],
                    slug: wantSlug || undefined,
                    company_name: undefined,
                  } as unknown as Company;
                }
                userCompany = chosen;
              }
            } catch (clientCompanyErr) {
              console.error(
                "[AuthContext] client tenant resolve failed:",
                clientCompanyErr,
              );
            }
          }

          const { data: departmentRows, error: departmentError } = await departmentLookup;
          if (departmentError) {
            console.error("[AuthContext] user_departments fetch failed:", departmentError);
          }

          // The browser query is normally enough, but a deployment with an
          // older/missing user_departments SELECT policy can return no rows
          // even though the authenticated account has multiple portals.
          // Hydrate the picker from the same authenticated server session so
          // switching into one portal never hides the way back to another.
          let resolvedDepartmentRows = departmentRows || [];
          if (departmentError || resolvedDepartmentRows.length === 0) {
            try {
              const roleHeaders: Record<string, string> = {};
              if (session.access_token) roleHeaders.Authorization = `Bearer ${session.access_token}`;
              const roleResponse = await fetch("/api/auth/roles", {
                headers: roleHeaders,
                credentials: "same-origin",
              });
              const rolePayload = await roleResponse.json().catch(() => ({}));
              if (roleResponse.ok && Array.isArray(rolePayload?.roles)) {
                resolvedDepartmentRows = rolePayload.roles.map((role: UserRole) => ({
                  department: role,
                  is_primary: role === rolePayload.active_role,
                }));
              }
            } catch (roleFallbackError) {
              console.warn("[AuthContext] server role fallback failed:", roleFallbackError);
            }
          }

          const derivedRoles = deriveUserRoles({
            profileRole: userProfile.role,
            activeRole: userProfile.active_role,
            departments: resolvedDepartmentRows,
          });
          const roleValue = derivedRoles.roles[0] || UserRole.CLIENT;

          // Strip email-as-name: some client accounts were created with
          // the email address stored in full_name. Detect by checking if
          // the stored value looks like an email and fall back to empty
          // so the UI shows the placeholder / email fallback instead.
          const rawName = userProfile.full_name || "";
          const nameIsEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawName.trim());
          const resolvedFullName = nameIsEmail ? "" : rawName;

          const authenticatedUser: AuthenticatedUser = {
            id: session.user.id,
            email: session.user.email || "",
            full_name: resolvedFullName,
            role: roleValue,
            active_role: derivedRoles.activeRole,
            avatar_url: userProfile.avatar_url || "",
            currency: userProfile.currency || "ZAR",
            company_id: userProfile.company_id || undefined,
            company_name: userCompany?.company_name || undefined,
            company_slug: userCompany?.slug || undefined,
            phone_number: userProfile.phone_number || undefined,
            user_metadata: session.user.user_metadata,
            app_metadata: session.user.app_metadata,
            created_at: session.user.created_at,
          };

          if (hydrationRequest !== hydrationRequestRef.current) return;
          setUser(authenticatedUser);
          // Clean the profile's full_name the same way we cleaned
          // the authenticatedUser above — so profile?.full_name
          // call sites (dashboard, my-orders, etc.) also get the
          // sanitised value rather than the raw email-as-name.
          const cleanedProfile = nameIsEmail
            ? { ...userProfile, full_name: "" }
            : userProfile;
          setProfile(cleanedProfile as DbProfile);
          setCompany(userCompany);
          setUserRoles(derivedRoles.roles);
          setActiveRole(derivedRoles.activeRole);
          hydratedSessionKeyRef.current = sessionKey;
          if (sessionKey) {
            writeAuthSnapshot({
              sessionKey,
              savedAt: Date.now(),
              user: authenticatedUser,
              profile: cleanedProfile,
              company: userCompany,
              userRoles: derivedRoles.roles,
              activeRole: derivedRoles.activeRole,
            });
          }

          // Phase 6 follow-up: bind tenant tags to the observability
          // scope so every subsequent captureException carries company
          // + user + role context. No-op when Sentry isn't wired in;
          // becomes live the moment SENTRY_DSN lands. See
          // src/lib/observability.ts.
          void import("@/lib/observability").then(({ setGlobalTags }) => {
            setGlobalTags({
              companyId: userProfile.company_id || null,
              userId: session.user.id,
              role: derivedRoles.activeRole,
            });
          }).catch(() => {});
        }
      } else {
        setUser(null);
        setProfile(null);
        setCompany(null);
        setUserRoles([]);
        setActiveRole(UserRole.CLIENT);
        hydratedSessionKeyRef.current = null;
        writeAuthSnapshot(null);

        void import("@/lib/observability").then(({ setGlobalTags }) => {
          setGlobalTags({ companyId: null, userId: null, role: null });
        }).catch(() => {});
      }
    } catch (err) {
      console.error("Auth error:", err);
      if (hydrationRequest === hydrationRequestRef.current) {
        setError(err instanceof Error ? err.message : "Authentication error");
      }
    } finally {
      if (hydrationRequest === hydrationRequestRef.current) {
        hydratingSessionKeyRef.current = null;
        setLoading(false);
      }
    }
  };

  const switchRole = async (newRole: UserRole) => {
    if (staffPreviewState) {
      throw new Error("Exit the staff preview before switching your account role.");
    }
    if (!userRoles.includes(newRole)) {
      throw new Error("That portal is not assigned to your account. Ask an administrator to add it.");
    }
    // Choosing the already-persisted portal needs no API round-trip. The
    // selector uses this path for the common single-portal login case.
    if (newRole === activeRole && String(profile?.active_role || "") === newRole) {
      return;
    }

    // Passwords are account-wide; switching roles must reuse the current
    // Supabase session. Some login paths have the session in the browser
    // client before SSR cookies are refreshed, so pass the short-lived
    // access token to the same-origin API as a fallback credential.
    const { data: sessionData } = await supabase.auth.getSession();
    const switchHeaders: Record<string, string> = { "Content-Type": "application/json" };
    if (sessionData.session?.access_token) {
      switchHeaders.Authorization = `Bearer ${sessionData.session.access_token}`;
    }
    const response = await fetch("/api/auth/switch-role", {
      method: "POST",
      headers: switchHeaders,
      credentials: "same-origin",
      body: JSON.stringify({ role: newRole }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result?.ok) {
      throw new Error(result?.error || "We could not save your portal choice. Please try again.");
    }

    setActiveRole(newRole);
    // The server session is the source of truth. The React user object can
    // briefly be null while AuthContext rehydrates after navigation, so do
    // not block a valid session-backed role switch on that transient state.
    if (user) setUser({ ...user, active_role: newRole });
    setProfile((current) => current ? { ...current, active_role: newRole } : current);
  };

  const requestStaffPreview = async (targetUserId: string, requestedRole?: UserRole) => {
    if (!user?.id) throw new Error("Sign in again before opening a staff preview.");
    const requestId = ++staffPreviewRequestRef.current;
    const { data: sessionData } = await supabase.auth.getSession();
    const headers: Record<string, string> = {};
    if (sessionData.session?.access_token) {
      headers.Authorization = `Bearer ${sessionData.session.access_token}`;
    }
    const params = new URLSearchParams({ target_user_id: targetUserId });
    const tenantSlug = getTenantSlugFromPathname(router.asPath);
    if (tenantSlug) params.set("company_slug", tenantSlug);

    const response = await fetch(`/api/admin/staff-preview?${params.toString()}`, {
      headers,
      credentials: "same-origin",
    });
    const result = await response.json().catch(() => ({}));
    if (requestId !== staffPreviewRequestRef.current) {
      throw new Error("The staff preview was cancelled.");
    }
    if (!response.ok || !result?.ok || !result?.profile) {
      throw new Error(result?.error || "We could not open that staff dashboard.");
    }

    const targetProfile = {
      ...(result.profile as DbProfile),
      active_role: String(result.active_role || result.profile.active_role || result.profile.role || "client"),
    } as DbProfile;
    const targetRoles = Array.isArray(result.roles)
      ? result.roles.filter((role: unknown): role is UserRole =>
          Object.values(UserRole).includes(role as UserRole),
        )
      : [];
    if (!targetProfile.id || targetRoles.length === 0) {
      throw new Error("That account does not have an active portal to preview.");
    }
    const selectedRole = requestedRole && targetRoles.includes(requestedRole)
      ? requestedRole
      : String(targetProfile.active_role || "") as UserRole;
    if (selectedRole && targetRoles.includes(selectedRole)) {
      targetProfile.active_role = selectedRole;
    }

    const preview: StaffPreviewState = {
      adminUserId: user.id,
      companyId: targetProfile.company_id || profile?.company_id || null,
      profile: targetProfile,
      roles: targetRoles,
    };
    setStaffPreviewState(preview);
    try {
      window.sessionStorage.setItem(STAFF_PREVIEW_STORAGE_KEY, JSON.stringify({
        adminUserId: user.id,
        companyId: preview.companyId,
        targetUserId: String(targetProfile.id),
        activeRole: String(targetProfile.active_role || "") as UserRole,
      } satisfies StoredStaffPreview));
    } catch {
      // The current tab still previews correctly if storage is unavailable.
    }
  };

  const switchStaffPreviewRole = async (newRole: UserRole) => {
    if (!staffPreviewState || !staffPreviewState.roles.includes(newRole)) {
      throw new Error("That portal is not assigned to the selected staff account.");
    }
    setStaffPreviewState((current) => current
      ? { ...current, profile: { ...current.profile, active_role: newRole } }
      : current,
    );
    try {
      const stored = JSON.parse(window.sessionStorage.getItem(STAFF_PREVIEW_STORAGE_KEY) || "null") as StoredStaffPreview | null;
      if (stored && stored.adminUserId === staffPreviewState.adminUserId && stored.targetUserId === String(staffPreviewState.profile.id)) {
        window.sessionStorage.setItem(STAFF_PREVIEW_STORAGE_KEY, JSON.stringify({ ...stored, activeRole: newRole } satisfies StoredStaffPreview));
      }
    } catch {
      // The selected portal remains active for this tab if storage is unavailable.
    }
  };

  const clearStaffPreview = useCallback(() => {
    staffPreviewRequestRef.current += 1;
    setStaffPreviewState(null);
    setIsStaffPreviewLoading(false);
    try {
      window.sessionStorage.removeItem(STAFF_PREVIEW_STORAGE_KEY);
    } catch {
      // The preview ends in memory even when browser storage is unavailable.
    }
  }, []);

  // Keep a staff preview active while the administrator moves between
  // portal pages or refreshes. The target is always revalidated by the
  // server against the current authenticated admin and tenant.
  useEffect(() => {
    if (loading || !user?.id || typeof window === "undefined") return;
    let stored: StoredStaffPreview | null = null;
    try {
      stored = JSON.parse(window.sessionStorage.getItem(STAFF_PREVIEW_STORAGE_KEY) || "null");
    } catch {
      clearStaffPreview();
      return;
    }
    if (!stored) return;
    if (stored.adminUserId !== user.id || shouldExitStaffPreview(router.asPath, stored.activeRole)) {
      clearStaffPreview();
      return;
    }

    let cancelled = false;
    setIsStaffPreviewLoading(true);
    const restoreRequest = requestStaffPreview(stored.targetUserId, stored.activeRole);
    const requestId = staffPreviewRequestRef.current;
    void restoreRequest
      .catch((error) => {
        console.warn("[AuthContext] staff preview could not be restored:", error);
        if (!cancelled && requestId === staffPreviewRequestRef.current) clearStaffPreview();
      })
      .finally(() => {
        if (!cancelled) setIsStaffPreviewLoading(false);
      });
    return () => { cancelled = true; };
    // requestStaffPreview intentionally reads the authenticated session and
    // current tenant at the time this single restore begins.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user?.id]);

  const signIn = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setError(error.message);
    }

    return { user: data.user, error };
  };

  const signOut = async () => {
    writeAuthSnapshot(null);
    clearStaffPreview();
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
    setCompany(null);
    setUserRoles([]);
    hydratedSessionKeyRef.current = null;
  };

  const updateProfile = async (updates: Partial<DbProfile>) => {
    if (staffPreviewState) {
      const updated = await profileService.updateProfile(String(staffPreviewState.profile.id), updates);
      if (updated) {
        setStaffPreviewState((current) => current
          ? { ...current, profile: updated as DbProfile }
          : current,
        );
      }
      return;
    }
    if (user && profile) {
      await profileService.updateProfile(user.id, updates);
      setProfile({ ...profile, ...updates });
    }
  };

  const browsingTenant = isSuperAdmin && Boolean(routeTenantSlug) && Boolean(routeCompany);
  const contextCompany = browsingTenant ? routeCompany : company;
  const contextUser = browsingTenant && user && routeCompany
    ? {
        ...user,
        company_id: routeCompany.id,
        company_name: routeCompany.company_name || undefined,
        company_slug: routeCompany.slug || routeTenantSlug,
      }
    : user;
  const authenticatedContextProfile = browsingTenant && profile && routeCompany
    ? { ...profile, company_id: routeCompany.id }
    : profile;
  // A direct admin link or Browser Back exits an operational preview.
  // Resolve the signed-in identity on the first render of the destination,
  // then drop the preview after navigation. Don't clear it while the user
  // is launching a preview from the admin page that is still on screen.
  const previewLeavesForAdmin = Boolean(staffPreviewState && shouldExitStaffPreview(
    router.asPath,
    staffPreviewState.profile.active_role || staffPreviewState.profile.role,
  ));
  const previousPreviewPathRef = useRef(router.asPath);
  useEffect(() => {
    if (previousPreviewPathRef.current === router.asPath) return;
    previousPreviewPathRef.current = router.asPath;
    if (previewLeavesForAdmin) clearStaffPreview();
  }, [router.asPath, previewLeavesForAdmin, clearStaffPreview]);

  const activeStaffPreview = staffPreviewState?.adminUserId === user?.id && !previewLeavesForAdmin
    ? staffPreviewState
    : null;
  const previewRole = String(
    activeStaffPreview?.profile.active_role || activeStaffPreview?.profile.role || "",
  );
  const previewUser = activeStaffPreview && contextUser
    ? {
        ...contextUser,
        id: String(activeStaffPreview.profile.id),
        email: activeStaffPreview.profile.email || "",
        full_name: activeStaffPreview.profile.full_name || "",
        role: (previewRole || UserRole.CLIENT) as UserRole,
        active_role: previewRole || UserRole.CLIENT,
        avatar_url: activeStaffPreview.profile.avatar_url || undefined,
        phone_number: activeStaffPreview.profile.phone_number || undefined,
        company_id: activeStaffPreview.profile.company_id || contextUser.company_id,
      }
    : contextUser;
  const contextProfile = activeStaffPreview?.profile || authenticatedContextProfile;
  const previewIdentity: StaffPreviewIdentity | null = activeStaffPreview
    ? {
        userId: String(activeStaffPreview.profile.id),
        fullName: activeStaffPreview.profile.full_name || "Team member",
        email: activeStaffPreview.profile.email || "",
        role: (previewRole || UserRole.CLIENT) as UserRole,
      }
    : null;

  const contextValue: AuthContextType = {
    user: previewUser,
    authenticatedUser: contextUser,
    profile: contextProfile,
    company: contextCompany,
    companySlug: contextCompany?.slug || (browsingTenant ? routeTenantSlug : null),
    loading,
    error,
    userRoles: activeStaffPreview ? activeStaffPreview.roles : userRoles,
    activeRole: activeStaffPreview ? previewRole : activeRole,
    staffPreview: previewIdentity,
    isStaffPreview: Boolean(activeStaffPreview),
    isStaffPreviewLoading,
    startStaffPreview: requestStaffPreview,
    switchStaffPreviewRole,
    clearStaffPreview,
    switchRole,
    signIn,
    signOut,
    updateProfile,
  };

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}
