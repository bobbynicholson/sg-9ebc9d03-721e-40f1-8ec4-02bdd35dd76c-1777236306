import type { NextApiRequest, NextApiResponse } from "next";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
import { extendedTrialEnd } from "@/lib/trialLifecycle";
import { withApiLogging } from "@/lib/withApiLogging";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const { companyId, days, expectedEndsAt, endsAt } = req.body || {};
  const directDate = typeof endsAt === "string" && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(endsAt) && Number.isFinite(Date.parse(endsAt));
  if (typeof companyId !== "string" || !UUID.test(companyId) || (!directDate && (days !== 7 && days !== 30))
      || typeof expectedEndsAt !== "string" || !Number.isFinite(Date.parse(expectedEndsAt))) {
    return res.status(400).json({ error: "Choose a valid company, trial end date and extension." });
  }
  try {
    const session = createPagesServerClient({ req, res });
    const { data: { user } } = await session.auth.getUser();
    if (!user) return res.status(401).json({ error: "Sign in again to continue." });
    const { data: caller, error: roleError } = await session.from("profiles")
      .select("role").eq("id", user.id).maybeSingle();
    if (roleError || caller?.role !== "super_admin") {
      return res.status(403).json({ error: "Only platform owners can extend a trial." });
    }
    const now = new Date();
    const expected = new Date(expectedEndsAt).toISOString();
    if (Date.parse(expected) <= now.getTime()) {
      return res.status(409).json({ error: "This trial has expired. The company owner can choose a paid plan." });
    }
    const trialEndsAt = directDate ? new Date(endsAt).toISOString() : extendedTrialEnd(expected, days, now);
    if (Date.parse(trialEndsAt) <= now.getTime()) {
      return res.status(400).json({ error: "Choose a trial end date and time in the future." });
    }
    const db = getServiceSupabase();
    const { data: mandate, error: mandateError } = await db.from("platform_billing_credentials")
      .select("company_id").eq("company_id", companyId).eq("provider", "payfast").maybeSingle();
    if (mandateError) throw mandateError;
    if (mandate) {
      return res.status(409).json({ error: "PayFast already has a billing schedule for this company. Review that schedule before changing the trial end." });
    }
    const { data, error } = await db.from("companies")
      .update({ trial_ends_at: trialEndsAt, updated_at: now.toISOString() })
      .eq("id", companyId).eq("subscription_status", "trial")
      .eq("trial_ends_at", expected).gt("trial_ends_at", now.toISOString())
      .eq("is_active", true).is("deleted_at", null)
      .select("id").maybeSingle();
    if (error) throw error;
    if (!data) return res.status(409).json({ error: "This trial has changed or is no longer eligible. Refresh the list." });
    return res.status(200).json({ trialEndsAt });
  } catch (error) {
    console.error("[extend-trial] update failed", error);
    return res.status(500).json({ error: "The trial could not be extended. Try again." });
  }
}

export default withApiLogging(handler);
