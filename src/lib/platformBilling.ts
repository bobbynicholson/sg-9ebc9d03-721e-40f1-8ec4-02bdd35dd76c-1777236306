/** Single source of truth for the platform SaaS trial window. */
export const PLATFORM_TRIAL_DAYS = 30;

export function getPlatformTrialEndDate(from = new Date()): Date {
  return new Date(from.getTime() + PLATFORM_TRIAL_DAYS * 24 * 60 * 60 * 1000);
}

export const TRIAL_DAYS_CONFIG_KEY = "platform_trial_days";

export function parsePlatformTrialDays(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (!/^\d{1,3}$/.test(String(value).trim())) return null;
  const days = Number(value);
  return Number.isInteger(days) && days >= 1 && days <= 365 ? days : null;
}
