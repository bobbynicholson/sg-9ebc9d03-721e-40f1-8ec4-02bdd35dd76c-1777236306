export type CloseoutCheck = { label: string; state: "complete" | "open" | "unverified" | "not_applicable"; detail: string };
export type CloseoutReport = {
  recordedAt: string;
  checks: CloseoutCheck[];
  source?: "snapshot" | "reconstructed";
  closedAt?: string | null;
  /** Current follow-up destinations, resolved on read and never saved in a snapshot. */
  followUp?: { collectionTripId?: string; cleaningHandoverId?: string };
};
export const needsCloseoutFollowUp = (check: CloseoutCheck) => check.state === "open" || check.state === "unverified";

type Rows = { data?: any[] | null; error?: unknown };
const status = (row: any) => String(row?.status || "").toLowerCase();
const count = (n: number, singular: string, plural: string) => n + " " + (n === 1 ? singular : plural);

export function buildCloseoutReport(input: {
  recordedAt: string; order: { delivered_at?: string | null; equipment_return_method?: string | null };
  trips: Rows; equipment: Rows; prep: Rows; cleaning: Rows;
  source?: CloseoutReport["source"];
}): CloseoutReport {
  const checks: CloseoutCheck[] = [];
  const reconstructed = input.source === "reconstructed";
  function add(label: string, source: Rows, decide: (rows: any[]) => Omit<CloseoutCheck, "label">) {
    checks.push({ label, ...(source.error || !source.data
      ? { state: "unverified" as const, detail: reconstructed ? "The available records could not be read." : "The records could not be read at closeout." }
      : decide(source.data)) });
  }
  add("Delivery", input.trips, rows => input.order.delivered_at || rows.some(row => row.assignment_type === "delivery" && (row.delivered_at || status(row) === "completed"))
    ? { state: "complete", detail: "A delivery confirmation was recorded." }
    : { state: "unverified", detail: "No delivery confirmation was recorded." });
  add("Driver collection", input.trips, rows => {
    const collections = rows.filter(row => row.assignment_type === "collection" && !["cancelled", "canceled", "rejected"].includes(status(row)));
    const open = collections.filter(row => status(row) !== "completed" && !row.completed_at);
    if (open.length) return { state: "open", detail: count(open.length, "collection trip", "collection trips") + " not completed." };
    if (collections.length) return { state: "complete", detail: "All recorded collection trips were completed." };
    const method = input.order.equipment_return_method;
    if (method === "waiter" || method === "none") return { state: "not_applicable", detail: "This order did not require a driver collection." };
    return { state: "unverified", detail: "No completed or active collection trip was found." };
  });
  add("Equipment return", input.equipment, rows => {
    const booked = rows.filter(row => !["cancelled", "canceled"].includes(status(row)) && Number(row.quantity) > 0);
    if (!booked.length) return { state: "not_applicable", detail: "No active equipment bookings." };
    const unreturned = booked.reduce((sum, row) => sum + Math.max(0, Number(row.quantity) - Number(row.returned_quantity ?? (status(row) === "returned" ? row.quantity : 0))), 0);
    return unreturned ? { state: "open", detail: count(unreturned, "unit", "units") + " not recorded as returned." }
      : { state: "complete", detail: "All booked equipment was recorded as returned." };
  });
  add("Kitchen prep", input.prep, rows => {
    const tasks = rows.filter(row => !["cancelled", "canceled"].includes(status(row)));
    const pending = tasks.filter(row => !["done", "completed"].includes(status(row)) && !row.completed_at);
    return pending.length ? { state: "open", detail: count(pending.length, "prep task", "prep tasks") + (reconstructed ? " still open in the available records." : " still open before the admin override.") }
      : tasks.length ? { state: "complete", detail: reconstructed ? "The available records mark prep tasks as complete." : "Recorded prep tasks were complete." }
      : { state: "unverified", detail: "No recorded prep tasks were found." };
  });
  add("Cleaning handover", input.cleaning, rows => rows.some(row => !["complete", "completed", "cancelled", "canceled"].includes(status(row)) && !row.completed_at)
    ? { state: "open", detail: "At least one cleaning handover was still open." }
    : rows.some(row => ["complete", "completed"].includes(status(row)) || row.completed_at)
      ? { state: "complete", detail: "Cleaning handover completion was recorded." }
      : { state: "unverified", detail: "No completed or active cleaning handover was found." });
  return { recordedAt: input.recordedAt, checks, ...(input.source ? { source: input.source } : {}) };
}
