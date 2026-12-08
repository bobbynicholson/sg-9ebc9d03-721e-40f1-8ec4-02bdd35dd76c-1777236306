/** Links open the correct assignment without changing it. */
export function adminOrderCollectionsHref(orderId: string): string {
  return "/admin/order-assignments?" + new URLSearchParams({ section: "collections", orderId }) + "#collection-assignment";
}

export function adminCollectionHref(tripId: string, action: "review" | "manage" = "manage"): string {
  return "/admin/order-assignments?" + new URLSearchParams({ section: "collections", tripId, collectionAction: action }) + "#equipment-collections";
}

export function driverCollectionHref(tripId: string, orderId: string, isSitting: boolean, action: "request" | "view" = "view"): string {
  const params = new URLSearchParams({ collectionTripId: tripId, collectionAction: action });
  if (!isSitting) params.set("orderId", orderId);
  return "/team-portal/driver/deliveries?" + params + "#" + (isSitting ? "collection-trip-" + encodeURIComponent(tripId) : "collection-order-" + encodeURIComponent(orderId));
}

export function driverEquipmentReturnHref(orderId?: string): string {
  const params = new URLSearchParams({ section: "collections" });
  if (orderId) params.set("returnId", orderId);
  return "/team-portal/driver/deliveries?" + params + "#assigned-equipment-returns";
}

export function collectionNotificationAction(link?: string | null): string | null {
  const [path, query] = (link || "").split("?");
  if (!query) return null;
  const params = new URLSearchParams(query.split("#")[0]);
  if (path === "/admin/order-assignments" && params.get("section") === "collections" && params.get("tripId")) {
    return params.get("collectionAction") === "review" ? "Review pickup request" : "Manage collection";
  }
  if (params.get("returnId") && (path === "/team-portal/driver/routes" ||
    (path === "/team-portal/driver/deliveries" && params.get("section") === "collections"))) return "Open return order";
  if (path === "/team-portal/driver/deliveries" && params.get("collectionTripId")) {
    return params.get("collectionAction") === "request" ? "Request a new pickup time" : "View collection";
  }
  return null;
}
