type Clock = { arrived_at?: string | null; work_started_at?: string | null; work_ended_at?: string | null };

/** Milestones must not restart a clock or replace its original start. */
export function waiterWorkClockPatch(phase: string, clock: Clock | undefined, now: string) {
  if (phase === "equipment_returned_at") return {};
  return {
    ...(!clock?.work_started_at ? { work_started_at: clock?.arrived_at || now } : {}),
    ...(phase === "event_complete_at" && !clock?.work_ended_at
      ? { work_ended_at: now, work_end_reason: "manual", work_end_note: "Service completed; no additional note supplied." }
      : {}),
  };
}
