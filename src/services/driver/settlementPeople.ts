import { fieldStaffRoles } from "@/lib/fieldStaffRoles";

/** Include secondary duties and inactive/removed staff with historical pay.
 * A portal role switch never creates a second person in settlement. */
export async function listSettlementPeople(client: any, companyId: string, regionId?: string | null) {
  let query = client.from("profiles")
    .select("id,full_name,email,phone,phone_number,mobile_number,is_active,deleted_at,region_id,last_sign_in_at,role,active_role,hourly_rate,distance_rate_per_km,base_callout_fee")
    .eq("company_id", companyId);
  if (regionId) query = query.or(`region_id.eq.${regionId},region_id.is.null`);
  const { data: profiles, error } = await query;
  if (error) throw error;
  if (!profiles?.length) return [];
  const { data: departments, error: departmentError } = await client.from("user_departments")
    .select("user_id,department,is_primary").in("user_id", profiles.map((person: any) => person.id));
  if (departmentError) throw departmentError;
  const seen = new Set<string>();
  return profiles.filter((person: any) => {
    const roles = fieldStaffRoles(person, (departments || []).filter((department: any) => department.user_id === person.id));
    if (seen.has(person.id) || (!roles.driver && !roles.waiter)) return false;
    seen.add(person.id);
    return true;
  });
}
