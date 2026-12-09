import type { SupabaseClient } from "@supabase/supabase-js";
import { PLATFORM_TRIAL_DAYS, TRIAL_DAYS_CONFIG_KEY, parsePlatformTrialDays } from "@/lib/platformBilling";

export async function readPlatformTrialDays(client: SupabaseClient): Promise<number> {
  const { data, error } = await client.from("app_config").select("value")
    .eq("key", TRIAL_DAYS_CONFIG_KEY).maybeSingle();
  if (error) throw error;
  return parsePlatformTrialDays(data?.value) ?? PLATFORM_TRIAL_DAYS;
}
