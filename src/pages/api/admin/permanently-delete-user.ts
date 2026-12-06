import type { NextApiRequest, NextApiResponse } from "next";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
import { withApiLogging } from "@/lib/withApiLogging";

async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });
  if (!req.headers["content-type"]?.startsWith("application/json")) return res.status(415).json({ error: "JSON is required." });
  const targetId = req.body?.userId;
  if (typeof targetId !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(targetId) || req.body?.confirmation !== "DELETE") {
    return res.status(400).json({ error: "Select one account and type DELETE to confirm." });
  }
  let pending = false;
  try {
    const ssr = createPagesServerClient({ req, res });
    const { data: { user } } = await ssr.auth.getUser();
    if (!user) return res.status(401).json({ error: "Sign in again before deleting an account." });
    if (user.id === targetId.toLowerCase()) return res.status(403).json({ error: "You cannot delete your own account." });
    const admin = getServiceSupabase();
    const step = (name: "begin" | "finish") => (admin as any).rpc("manage_tenant_account_removal", {
      p_actor: user.id, p_target: targetId, p_step: name,
    });
    const started = await step("begin");
    if (started.error) {
      const { code, message } = started.error;
      if (code === "42501") return res.status(403).json({ error: message });
      if (code === "55000") return res.status(409).json({ error: message });
      if (code === "PGRST202" || code === "42883") return res.status(503).json({ error: "The database update for permanent deletion is not installed. No account was changed." });
      console.error("[permanently-delete-user] begin failed", code);
      return res.status(500).json({ error: "Could not start deletion. Refresh the list before retrying." });
    }
    if (started.data === "removed") return res.status(200).json({ ok: true });
    if (started.data !== "pending") return res.status(500).json({ error: "Deletion was not confirmed. Refresh before retrying." });
    pending = true;
    // Supabase Auth's non-reversible soft delete retains the auth row for
    // foreign keys. Never fall back to a cascading hard delete.
    const { error: authError } = await admin.auth.admin.deleteUser(targetId, true);
    if (authError && authError.status !== 404 && authError.code !== "user_not_found") {
      console.error("[permanently-delete-user] Auth removal pending", authError.code);
      return res.status(502).json({ pending, error: "The account was deactivated, but sign-in removal could not be confirmed. Retry permanent deletion." });
    }
    const finished = await step("finish");
    if (finished.error || finished.data !== "removed") {
      console.error("[permanently-delete-user] finish pending", finished.error?.code);
      return res.status(502).json({ pending, error: "Deletion has not been finalized. The account remains deactivated; retry permanent deletion." });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("[permanently-delete-user] removal failed", err instanceof Error ? err.name : "Unknown");
    return res.status(500).json({ pending, error: pending
      ? "The account remains deactivated. Retry permanent deletion to finish."
      : "Deletion could not be confirmed. Refresh the user list before retrying." });
  }
}

export default withApiLogging(handler);
