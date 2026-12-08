/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { UserRole } from "@/types/app";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];

export interface UserWithDepartments extends Profile {
  departments: UserRole[];
  primary_department?: UserRole;
}

export type StaffDirectoryUser = Pick<
  Profile,
  | "id"
  | "full_name"
  | "email"
  | "phone_number"
  | "mobile_number"
  | "role"
  | "active_role"
  | "is_active"
  | "last_sign_in_at"
  | "created_at"
> & {
  departments: UserRole[];
  primary_department?: UserRole;
  account_removal_started_at?: string | null;
  account_removed_at?: string | null;
};

export interface DepartmentAssignment {
  department: UserRole;
  is_primary: boolean;
}

export const userManagementService = {
  /**
   * Check if a user profile exists
   */
  async userExists(userId: string): Promise<boolean> {
    try {
      const { data, error } = await supabase
        .from("profiles")
        .select("id")
        .eq("id", userId)
        .single();

      if (error) {
        console.error("Error checking if user exists:", error);
        return false;
      }

      return !!data;
    } catch (error) {
      console.error("Error in userExists:", error);
      return false;
    }
  },

  /**
   * Get all pending invitations for a company
   */
  async getPendingInvitations(companyId: string) {
    try {
      const { data, error } = await supabase
        .from("staff_invitations")
        .select("*")
        .eq("company_id", companyId)
        .eq("status", "pending")
        .order("created_at", { ascending: false });

      if (error) throw error;
      return data || [];
    } catch (error) {
      console.error("Error fetching pending invitations:", error);
      throw error;
    }
  },

  /**
   * Cancel/revoke an invitation
   */
  async cancelInvitation(invitationId: string): Promise<void> {
    try {
      const { error } = await supabase
        .from("staff_invitations")
        .update({ status: "cancelled" })
        .eq("id", invitationId);

      if (error) throw error;
    } catch (error) {
      console.error("Error cancelling invitation:", error);
      throw error;
    }
  },

  /**
   * Get all users with their assigned departments
  */
  async getAllUsers(companyId?: string, opts?: { excludeRoles?: string[] }): Promise<UserWithDepartments[]> {
    try {
      // This method is only used by tenant staff-management screens. Never
      // turn a missing company context into a platform-wide profiles scan.
      if (!companyId) return [];

      let profilesQuery = supabase
        .from("profiles")
        .select("*")
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });

      if (opts?.excludeRoles && opts.excludeRoles.length > 0) {
        profilesQuery = profilesQuery.not("role", "in", `(${opts.excludeRoles.map((r) => `"${r}"`).join(",")})`);
      }

      const { data: profiles, error: profilesError } = await profilesQuery;

      if (profilesError) throw profilesError;

      // USR-A (task #207 must-fix, 2026-05-24): scope the
      // user_departments fetch by the profile ids we just resolved.
      // Pre-fix this was a bare `.select("*")` with no filter, relying
      // entirely on RLS. If RLS ever loosens on user_departments
      // (a future tooling regression on a multi-tenant service-role
      // path) this leaks cross-tenant department assignments. The
      // `.in("user_id", ...)` adds belt-and-braces tenant scope.
      const profileIds = (profiles || []).map((p) => p.id);
      const { data: departments, error: deptError } = profileIds.length === 0
        ? { data: [], error: null as null | { message: string } }
        : await supabase
            .from("user_departments")
            .select("user_id, department, is_primary")
            .in("user_id", profileIds);

      if (deptError) throw deptError;

      const departmentsByUser = new Map<string, typeof departments>();
      for (const department of departments || []) {
        const assignments = departmentsByUser.get(department.user_id) || [];
        assignments.push(department);
        departmentsByUser.set(department.user_id, assignments);
      }

      const usersWithDepts: UserWithDepartments[] = profiles.map((profile) => {
        const userDepts = departmentsByUser.get(profile.id) || [];
        const deptList = userDepts.map((d) => d.department as UserRole);
        const primaryDept = userDepts.find((d) => d.is_primary)?.department as UserRole | undefined;

        return {
          ...profile,
          departments: deptList,
          primary_department: primaryDept || deptList[0],
        };
      });

      return usersWithDepts;
    } catch (error) {
      console.error("Error fetching users:", error);
      throw error;
    }
  },

  /**
   * Load only the fields used by the tenant staff directory. Kept separate
   * from getAllUsers because driver-management also relies on its full profile
   * rows for pay and vehicle details.
   */
  async getStaffDirectory(companyId?: string): Promise<StaffDirectoryUser[]> {
    if (!companyId) return [];

    const fields = "id, full_name, email, phone_number, mobile_number, role, active_role, is_active, last_sign_in_at, created_at";
    const query = (columns: string) => (supabase as any).from("profiles").select(columns)
      .eq("company_id", companyId).not("role", "in", '("client")')
      .order("created_at", { ascending: false });
    let result = await query(fields + ", account_removal_started_at, account_removed_at");
    // The roster remains usable while the migration is being rolled out.
    if (result.error?.code === "42703" || result.error?.code === "PGRST204") result = await query(fields);
    if (result.error) throw result.error;
    const profiles = (result.data || [] as StaffDirectoryUser[]) as StaffDirectoryUser[];
    const visibleProfiles = profiles.filter(profile => !profile.account_removed_at);
    const profileIds = visibleProfiles.map((profile) => profile.id);
    if (profileIds.length === 0) return [];

    const { data: departments, error: departmentsError } = await supabase
      .from("user_departments")
      .select("user_id, department, is_primary")
      .in("user_id", profileIds);

    if (departmentsError) throw departmentsError;

    const departmentsByUser = new Map<string, typeof departments>();
    for (const department of departments || []) {
      const assignments = departmentsByUser.get(department.user_id) || [];
      assignments.push(department);
      departmentsByUser.set(department.user_id, assignments);
    }

    return visibleProfiles.map((profile) => {
      const userDepartments = departmentsByUser.get(profile.id) || [];
      const departmentRoles = userDepartments.map((row) => row.department as UserRole);
      const primaryDepartment = userDepartments.find((row) => row.is_primary)?.department as UserRole | undefined;
      return {
        ...profile,
        departments: departmentRoles,
        primary_department: primaryDepartment || departmentRoles[0],
      };
    });
  },

  /**
   * Get a single user with departments
   */
  async getUserById(userId: string): Promise<UserWithDepartments | null> {
    try {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .single();

      if (profileError) {
        if (profileError.code === "PGRST116") {
          // No rows returned
          return null;
        }
        throw profileError;
      }
      
      if (!profile) return null;

      const { data: departments, error: deptError } = await supabase
        .from("user_departments")
        .select("*")
        .eq("user_id", userId);

      if (deptError) throw deptError;

      const deptList = departments?.map((d) => d.department as UserRole) || [];
      const primaryDept = departments?.find((d) => d.is_primary)?.department as UserRole | undefined;

      return {
        ...profile,
        departments: deptList,
        primary_department: primaryDept || deptList[0],
      };
    } catch (error) {
      console.error("Error fetching user:", error);
      throw error;
    }
  },

  /**
   * Assign departments to a user
   */
  async assignDepartments(
    userId: string,
    departments: DepartmentAssignment[],
    assignedBy: string
  ): Promise<void> {
    try {
      // CRITICAL: Verify the user exists before attempting to assign departments
      const exists = await this.userExists(userId);
      if (!exists) {
        throw new Error(`User with ID ${userId} does not exist in the profiles table. Cannot assign departments.`);
      }

      // Verify the assignedBy user also exists
      const assignerExists = await this.userExists(assignedBy);
      if (!assignerExists) {
        console.warn(`Assigner user ${assignedBy} does not exist, but proceeding with assignment`);
        // Don't throw here, just log - the assignment might still be valid
      }

      // USR-C (task #208, 2026-05-24): capture before-state for
      // the audit log. We need company_id + the existing
      // department list so the audit row can show the diff.
      const [{ data: beforeRow }, { data: beforeDepts }] = await Promise.all([
        supabase.from("profiles").select("company_id").eq("id", userId).maybeSingle(),
        supabase.from("user_departments").select("department, is_primary").eq("user_id", userId),
      ]);
      const beforeDeptList = ((beforeDepts || []) as Array<{ department: string; is_primary: boolean | null }>)
        .map((d) => ({ department: d.department, is_primary: !!d.is_primary }));

      // Delete existing departments for the user
      const { error: deleteError } = await supabase
        .from("user_departments")
        .delete()
        .eq("user_id", userId);

      if (deleteError) {
        console.error("Error deleting existing departments:", deleteError);
        throw new Error(`Failed to remove existing department assignments: ${deleteError.message}`);
      }

      // Insert new department assignments
      if (departments.length > 0) {
        const newDepartmentsData = departments.map(dept => ({
          user_id: userId,
          department: dept.department,
          is_primary: dept.is_primary,
          assigned_by: assignedBy,
        }));

        const { error: insertError } = await supabase
          .from("user_departments")
          .insert(newDepartmentsData as any);

        if (insertError) {
          console.error("Error inserting new departments:", insertError);

          // Provide more specific error messages
          if (insertError.code === "23503") {
            throw new Error("Foreign key constraint violation: User profile does not exist");
          } else if (insertError.code === "23505") {
            throw new Error("Duplicate department assignment detected");
          }

          throw new Error(`Failed to assign departments: ${insertError.message}`);
        }
      }

      // USR-C: audit log write. Best-effort so a Sentry blip on the
      // audit insert doesn't roll back the actual department change.
      if (beforeRow?.company_id) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (supabase as any).from("user_access_audit").insert({
            company_id: beforeRow.company_id,
            target_user_id: userId,
            actor_user_id: assignedBy,
            action: "departments_changed",
            details: {
              before: { departments: beforeDeptList },
              after: { departments: departments.map((d) => ({ department: d.department, is_primary: d.is_primary })) },
            },
          });
        } catch (auditErr) {
          console.warn("[user_access_audit] departments_changed write failed:", auditErr);
        }
      }

    } catch (error) {
      console.error("Error assigning departments:", error);
      throw error;
    }
  },

  /**
   * Get users by department
   */
  async getUsersByDepartment(department: UserRole): Promise<UserWithDepartments[]> {
    try {
      const { data: deptAssignments, error: deptError } = await supabase
        .from("user_departments")
        .select("user_id")
        .eq("department", department);

      if (deptError) throw deptError;

      const userIds = deptAssignments?.map((d) => d.user_id) || [];

      if (userIds.length === 0) return [];

      const { data: profiles, error: profilesError } = await supabase
        .from("profiles")
        .select("*")
        .in("id", userIds);

      if (profilesError) throw profilesError;

      const { data: allDepartments, error: allDeptError } = await supabase
        .from("user_departments")
        .select("*")
        .in("user_id", userIds);

      if (allDeptError) throw allDeptError;

      const usersWithDepts: UserWithDepartments[] = profiles.map((profile) => {
        const userDepts = allDepartments?.filter((d) => d.user_id === profile.id) || [];
        const deptList = userDepts.map((d) => d.department as UserRole);
        const primaryDept = userDepts.find((d) => d.is_primary)?.department as UserRole | undefined;

        return {
          ...profile,
          departments: deptList,
          primary_department: primaryDept || deptList[0],
        };
      });

      return usersWithDepts;
    } catch (error) {
      console.error("Error fetching users by department:", error);
      throw error;
    }
  },

  /**
   * Update user's active status
   *
   * USR-C (task #208, 2026-05-24): now takes `actorUserId` so we
   * can write the audit row alongside the profiles update.
   */
  async updateUserStatus(userId: string, isActive: boolean, actorUserId?: string): Promise<void> {
    try {
      // Verify user exists first
      const exists = await this.userExists(userId);
      if (!exists) {
        throw new Error(`User with ID ${userId} does not exist`);
      }

      // Pull the company_id + before-state so the audit row is
      // complete. If the lookup fails we still update; audit is
      // best-effort to avoid blocking the operator on a Sentry blip.
      const { data: priorRow, error: priorRowError } = await supabase
        .from("profiles")
        .select("company_id, email, is_active")
        .eq("id", userId)
        .maybeSingle();

      if (isActive && priorRowError) throw priorRowError;
      if (isActive && !priorRow) throw new Error("We couldn't verify this account before reactivating it. Refresh the page and try again.");

      if (isActive && priorRow?.company_id && priorRow.email) {
        const { data: sameEmailProfiles, error: sameEmailError } = await supabase
          .from("profiles")
          .select("id, email")
          .eq("company_id", priorRow.company_id)
          .neq("id", userId);
        if (sameEmailError) throw sameEmailError;

        const emailIsAlreadyReused = (sameEmailProfiles || []).some(
          (profile) => profile.email?.trim().toLowerCase() === priorRow.email.trim().toLowerCase(),
        );
        if (emailIsAlreadyReused) {
          throw new Error("This email is now assigned to another account. Keep this old profile inactive and use the current account.");
        }
      }

      const { error } = await supabase
        .from("profiles")
        .update({ is_active: isActive })
        .eq("id", userId);

      if (error) throw error;

      // Audit log write. Skipped on no priorRow (can't determine
      // company_id) or matching state (no-op update).
      if (priorRow?.company_id && priorRow.is_active !== isActive) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (supabase as any).from("user_access_audit").insert({
            company_id: priorRow.company_id,
            target_user_id: userId,
            actor_user_id: actorUserId || null,
            action: "status_changed",
            details: {
              before: { is_active: priorRow.is_active },
              after: { is_active: isActive },
            },
          });
        } catch (auditErr) {
          console.warn("[user_access_audit] status_changed write failed:", auditErr);
        }
      }
    } catch (error) {
      console.error("Error updating user status:", error);
      throw error;
    }
  },

  /**
   * Search users by name or email
   */
  async searchUsers(searchTerm: string, companyId?: string): Promise<UserWithDepartments[]> {
    try {
      let profilesQuery = supabase
        .from("profiles")
        .select("*")
        .or(`full_name.ilike.%${searchTerm}%,email.ilike.%${searchTerm}%`)
        .order("created_at", { ascending: false });

      if (companyId) {
        profilesQuery = profilesQuery.eq("company_id", companyId);
      }

      const { data: profiles, error: profilesError } = await profilesQuery;

      if (profilesError) throw profilesError;

      const userIds = profiles?.map((p) => p.id) || [];

      if (userIds.length === 0) return [];

      const { data: departments, error: deptError } = await supabase
        .from("user_departments")
        .select("*")
        .in("user_id", userIds);

      if (deptError) throw deptError;

      const usersWithDepts: UserWithDepartments[] = profiles.map((profile) => {
        const userDepts = departments?.filter((d) => d.user_id === profile.id) || [];
        const deptList = userDepts.map((d) => d.department as UserRole);
        const primaryDept = userDepts.find((d) => d.is_primary)?.department as UserRole | undefined;

        return {
          ...profile,
          departments: deptList,
          primary_department: primaryDept || deptList[0],
        };
      });

      return usersWithDepts;
    } catch (error) {
      console.error("Error searching users:", error);
      throw error;
    }
  },

  /**
   * Get department / role statistics for a company.
   * Counts profiles by their role + active_role, mapping legacy aliases
   * (kitchen_staff -> kitchen, shopping_staff -> shopping, etc).
   */
  async getDepartmentStats(companyId?: string, opts?: { excludeRoles?: string[] }) {
    try {
      let query = supabase.from("profiles").select("role, active_role, is_active");
      if (companyId) query = query.eq("company_id", companyId);
      if (opts?.excludeRoles && opts.excludeRoles.length > 0) {
        query = query.not("role", "in", `(${opts.excludeRoles.map((r) => `"${r}"`).join(",")})`);
      }
      const { data: profiles, error } = await query;
      if (error) throw error;

      const stats: Partial<Record<string, number>> = {};
      const normalise = (r: string) => {
        if (r === "kitchen_manager") return "kitchen";
        if (r === "kitchen_staff") return "kitchen";
        if (r === "shopping_staff") return "shopping";
        if (r === "cleaning_manager") return "cleaning";
        if (r === "cleaning_staff") return "cleaning";
        return r;
      };

      profiles?.forEach((p: any) => {
        const role = normalise(p.active_role || p.role || "");
        if (!role) return;
        stats[role] = (stats[role] || 0) + 1;
      });

      return stats as Partial<Record<UserRole, number>>;
    } catch (error) {
      console.error("Error fetching department stats:", error);
      throw error;
    }
  },

  /**
   * Create a new user (staff or driver) for a company
   */
  async createUser(payload: {
    email: string;
    password: string;
    full_name: string;
    phone?: string;
    role: UserRole;
    company_id: string;
    vehicle_details?: string;
    drive_time_to_kitchen_minutes?: number;
  }): Promise<any> {
    try {
      const response = await fetch("/api/admin/create-user", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to create user");
      }

      return data;
    } catch (error) {
      console.error("Error creating user:", error);
      throw error;
    }
  },
};
