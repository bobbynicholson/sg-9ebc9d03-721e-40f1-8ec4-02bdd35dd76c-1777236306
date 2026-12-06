import type { NextApiRequest, NextApiResponse } from "next";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
import { withApiLogging } from "@/lib/withApiLogging";

async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });
  if (!req.headers["content-type"]?.startsWith("application/json")) {
    return res.status(415).json({ error: "JSON is required." });
  }
  const userId = req.body?.userId;
  if (typeof userId !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(userId) || req.body?.confirmation !== "DELETE") {
    return res.status(400).json({ error: "Select one staff account and type DELETE to confirm." });
  }
  const ssr = createPagesServerClient({ req, res });
  const { data: { user } } = await ssr.auth.getUser();
  if (!user) return res.status(401).json({ error: "Sign in again before deleting a staff account." });
  if (user.id === userId.toLowerCase()) return res.status(403).json({ error: "You cannot delete your own account." });
  try {
    const admin = getServiceSupabase();
    // The SQL transaction rechecks the actor and the target before doing any write.
    const { error } = await (admin as any).rpc("delete_unused_staff_account", { p_actor: user.id, p_target: userId });
    if (!error) return res.status(200).json({ ok: true });
    if (error.code === "42501") return res.status(403).json({ error: error.message });
    if (error.code === "55000") return res.status(409).json({ error: error.message });
    if (error.code === "23503") return res.status(409).json({ error: "The account is linked to other records. No changes were made." });
    if (error.code === "PGRST202" || error.code === "42883") {
      return res.status(503).json({ error: "Permanent deletion is not enabled yet. The staff account was not changed." });
    }
    console.error("[delete-unused-user] database error", error.code);
    return res.status(500).json({ error: "Permanent deletion could not be confirmed. Refresh the user list before retrying." });
  } catch {
    return res.status(500).json({ error: "Permanent deletion could not be confirmed. Refresh the user list before retrying." });
  }
}

export default withApiLogging(handler);
