import type { NextApiRequest, NextApiResponse } from "next";
import { readPlatformTrialDays } from "@/lib/platformTrialSettings.server";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
import { withApiLogging } from "@/lib/withApiLogging";

type TrialWorkspace = { company_slug: string; trial_end: string | null; created: boolean };
type TrialRpc = {
  rpc(name: "provision_verified_company_trial", args: { p_user_id: string; p_trial_days: number }):
    Promise<{ data: TrialWorkspace[] | null; error: { code?: string } | null }>;
};

async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  // Reject cross-site form posts. No tenant or identity is accepted in the body.
  if (!req.headers["content-type"]?.startsWith("application/json") || req.headers["sec-fetch-site"] === "cross-site") {
    return res.status(415).json({ error: "This request must come from the signup page." });
  }

  const auth = createPagesServerClient({ req, res });
  const { data: { user }, error: authError } = await auth.auth.getUser();
  if (authError || !user || !user.email || !user.email_confirmed_at) {
    return res.status(401).json({ error: "Confirm your email and sign in to finish setup." });
  }
  if (user.user_metadata?.cateringms_signup !== "trial_v1" || user.invited_at) {
    return res.status(403).json({ error: "This sign-in isn't associated with a company trial." });
  }

  const db = getServiceSupabase();
  let trialDays: number;
  try {
    trialDays = await readPlatformTrialDays(db);
  } catch {
    return res.status(503).json({ error: "We couldn't load the trial settings. Try again in a moment." });
  }
  const service = db as unknown as TrialRpc;
  const { data, error } = await service.rpc("provision_verified_company_trial", {
    p_user_id: user.id,
    p_trial_days: trialDays,
  });
  if (error?.code === "23505") {
    return res.status(409).json({ error: "This account already belongs to a workspace or has used its trial. Use your existing workspace or contact support." });
  }
  if (error?.code === "42501") {
    return res.status(403).json({ error: "This sign-in isn't associated with a company trial." });
  }
  if (error?.code === "22023") {
    return res.status(400).json({ error: "Check your full name and company name, or contact support to finish setup." });
  }
  const workspace = data?.[0];
  if (error || !workspace || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(workspace.company_slug)) {
    return res.status(503).json({ error: "We couldn't finish setting up your workspace. Try again in a moment." });
  }
  return res.status(workspace.created ? 201 : 200).json({
    workspaceUrl: `/${workspace.company_slug}/admin/onboarding`,
    trialEndsAt: workspace.trial_end,
  });
}

export default withApiLogging(handler);
