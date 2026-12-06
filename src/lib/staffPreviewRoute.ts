import { isAdmin } from "@/lib/authGuards";
import { normalizeRoleValue } from "@/lib/roleDerivation";
import { getTenantSlugFromPathname } from "@/lib/tenantRoute";

/** An operational preview must not take over the signed-in admin workspace. */
export function shouldExitStaffPreview(path: string, previewRole?: string | null): boolean {
  const slug = getTenantSlugFromPathname(path);
  const pathname = path.split(/[?#]/)[0].slice(slug ? slug.length + 1 : 0);
  const inAdminWorkspace = pathname === "/admin" || pathname.startsWith("/admin/");
  const role = normalizeRoleValue(previewRole);
  return inAdminWorkspace && (!role || !isAdmin(role));
}
