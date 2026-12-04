import { deriveUserRoles, type RoleDepartmentInput } from "@/lib/roleDerivation";

export function fieldStaffRoles(profile: { role?: string | null; active_role?: string | null }, departments: RoleDepartmentInput[]) {
  const { roles } = deriveUserRoles({ profileRole: profile.role, activeRole: profile.active_role, departments });
  return { driver: roles.some((role: string) => role === "driver"), waiter: roles.some((role: string) => role === "waiter") };
}
