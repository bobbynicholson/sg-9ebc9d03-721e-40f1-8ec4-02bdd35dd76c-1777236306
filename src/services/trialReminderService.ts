import type { SupabaseClient } from "@supabase/supabase-js";
import { trialReminderWindow } from "@/lib/trialLifecycle";

type TrialCompany = { id: string; owner_id: string; trial_ends_at: string };
type SendReminder = (company: TrialCompany, days: number, key: string) => Promise<boolean>;

export async function sendDueTrialReminders(db: SupabaseClient, now: Date, send: SendReminder) {
  const { after, through } = trialReminderWindow(now);
  const staleClaim = new Date(now.getTime() - 30 * 60 * 1000).toISOString();
  const { data: due, error } = await db.from("companies")
    .select("id, owner_id, trial_ends_at")
    .eq("subscription_status", "trial").eq("is_active", true)
    .is("deleted_at", null).not("owner_id", "is", null)
    .gt("trial_ends_at", after).lte("trial_ends_at", through)
    .order("trial_ends_at").order("id");
  if (error) throw error;

  let sent = 0;
  let failed = 0;
  for (const company of (due || []) as TrialCompany[]) {
    const log = () => db.from("trial_expiry_notifications");
    try {
      const { error: insertError } = await log().upsert({
        company_id: company.id, notification_type: "2_days", trial_ends_at: company.trial_ends_at,
        sent_at: null,
      }, { onConflict: "company_id,notification_type,trial_ends_at", ignoreDuplicates: true });
      if (insertError) throw insertError;
      const { data: claim, error: claimError } = await log()
        .update({ claimed_at: after }).eq("company_id", company.id)
        .eq("notification_type", "2_days").eq("trial_ends_at", company.trial_ends_at)
        .is("sent_at", null).or("claimed_at.is.null,claimed_at.lt." + staleClaim)
        .select("id").maybeSingle();
      if (claimError) throw claimError;
      if (!claim) continue;

      // Recheck the exact cycle; a payment or extension may have landed
      // after the initial scan. Do not deliver obsolete reminders.
      const { data: current, error: currentError } = await db.from("companies")
        .select("id").eq("id", company.id).eq("owner_id", company.owner_id)
        .eq("subscription_status", "trial").eq("is_active", true).is("deleted_at", null)
        .eq("trial_ends_at", company.trial_ends_at).maybeSingle();
      if (currentError) throw currentError;
      if (!current) continue;

      const remaining = Math.max(1, Math.ceil((Date.parse(company.trial_ends_at) - now.getTime()) / 86400000));
      const key = "trial-ending:" + company.id + ":" + new Date(company.trial_ends_at).toISOString();
      if (!await send(company, remaining, key)) {
        failed++;
        continue;
      }
      const { error: markError } = await log()
        .update({ sent_at: new Date().toISOString() }).eq("id", claim.id).eq("claimed_at", after);
      if (markError) throw markError;
      sent++;
    } catch (failure) {
      failed++;
      console.warn("[trial-reminder] company reminder failed", company.id, failure);
    }
  }
  return { sent, failed };
}
