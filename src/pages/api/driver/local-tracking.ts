import type { NextApiRequest, NextApiResponse } from "next";
import { createClient } from "@supabase/supabase-js";
import { getServiceSupabase } from "@/lib/supabase/service";
import { isLocalTrackingMode, isLocalTrackingTable } from "@/lib/localTrackingMode";
import { readLocalTrackingRows } from "@/server/localTrackingStore";
import { deriveUserRoles } from "@/lib/roleDerivation";

/** Read-only local GPS, with the same verified identity and company boundary as live GPS. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (!isLocalTrackingMode()) return res.status(404).json({ error: "Not found" });
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const table = req.body?.table;
  if (!isLocalTrackingTable(table)) return res.status(400).json({ error: "Unknown tracking table" });
  const token = String(req.headers.authorization || "").match(/^Bearer (.+)$/)?.[1];
  if (!token) return res.status(401).json({ error: "Sign in required" });
  try {
    const db = getServiceSupabase();
    const { data: { user }, error } = await db.auth.getUser(token);
    if (error || !user) return res.status(401).json({ error: "Sign in required" });
    const [{ data: profile, error: profileError }, { data: departments, error: departmentError }] = await Promise.all([
      db.from("profiles").select("company_id, role, active_role, is_active").eq("id", user.id).maybeSingle(),
      db.from("user_departments").select("department, is_primary").eq("user_id", user.id),
    ]);
    if (profileError || departmentError) throw profileError || departmentError;
    if (!profile?.company_id || profile.is_active === false) return res.status(403).json({ error: "Active company account required" });
    const { roles } = deriveUserRoles({ profileRole: profile.role, activeRole: profile.active_role, departments: departments || [] });
    const admin = roles.some((role: string) => ["super_admin", "owner", "company_admin", "admin"].includes(role));
    let rows = await readLocalTrackingRows(profile.company_id, table);
    if (!admin) {
      // Clients may see only drivers on their own active deliveries. Use their
      // authenticated RLS context, never a service-role query for order ownership.
      if (profile.role === "client") {
        if (table === "driver_network_presence") return res.status(403).json({ error: "Staff access required" });
        const scoped = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
          auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } },
        });
        const { data: orders, error: ordersError } = await scoped.from("orders")
          .select("id, assigned_driver_id, driver_id, secondary_driver_id")
          .eq("company_id", profile.company_id).eq("status", "in_transit").is("deleted_at", null);
        if (ordersError) throw ordersError;
        rows = rows.filter((row) => (orders || []).some((order) =>
          [order.assigned_driver_id, order.driver_id, order.secondary_driver_id].includes(row.driver_id)
          && (table !== "gps_tracking" || row.order_id === order.id)));
      } else rows = rows.filter((row) => row.driver_id === user.id);
    }
    return res.status(200).json({ data: rows, source: "local-test" });
  } catch {
    return res.status(503).json({ error: "Local test GPS is unavailable. Live GPS has not been used as a fallback." });
  }
}
