export const TRIAL_REMINDER_MS = 48 * 60 * 60 * 1000;

export function trialReminderWindow(now: Date) {
  return { after: now.toISOString(), through: new Date(now.getTime() + TRIAL_REMINDER_MS).toISOString() };
}

export function extendedTrialEnd(currentEnd: string, days: number, now: Date): string {
  if (days !== 7 && days !== 30) throw new Error("Choose a 7- or 30-day extension.");
  const current = Date.parse(currentEnd);
  if (!Number.isFinite(current) || current <= now.getTime()) throw new Error("Only an active trial can be extended.");
  return new Date(current + days * 24 * 60 * 60 * 1000).toISOString();
}
