import { getAllFieldStaff } from "@/services/driverService";

// The map, operations board and presence list share one tenant-scoped lookup.
// Keep only one entry so switching companies also discards the previous roster.
let cached: { companyId: string; expiresAt: number; request: ReturnType<typeof getAllFieldStaff> } | undefined;
export function getTrackingFieldStaff(companyId: string) {
  if (cached?.companyId === companyId && cached.expiresAt > Date.now()) return cached.request;
  const entry = { companyId, expiresAt: Date.now() + 60_000, request: getAllFieldStaff(companyId) };
  cached = entry;
  void entry.request.catch(() => { if (cached === entry) cached = undefined; });
  return entry.request;
}
