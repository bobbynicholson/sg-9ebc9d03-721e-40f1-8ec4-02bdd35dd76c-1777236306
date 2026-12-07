import { UserRole } from "@/types/app";
import { staffOrderHref, type StaffOrderRole } from "@/lib/orderUrls";

export const REVIEW_PORTALS = [
  { portal: "driver", roles: [UserRole.DRIVER], ordersHref: "/team-portal/driver/deliveries" },
  { portal: "waiter", roles: [UserRole.WAITER], ordersHref: "/team-portal/waiter/history" },
  { portal: "kitchen", roles: [UserRole.KITCHEN_MANAGER, UserRole.KITCHEN_STAFF], ordersHref: "/team-portal/kitchen/today" },
  { portal: "shopping", roles: [UserRole.SHOPPING_STAFF], ordersHref: "/team-portal/shopping/orders" },
  { portal: "cleaning", roles: [UserRole.CLEANING_MANAGER, UserRole.CLEANING_STAFF], ordersHref: "/team-portal/cleaning/dashboard" },
];

export function reviewsHref(role: string): string {
  const workspace = REVIEW_PORTALS.find((entry) => (entry.roles as string[]).includes(role));
  return workspace ? `/team-portal/${workspace.portal}/reviews` : "/admin/reviews";
}

/** A portal page keeps its own navigation even when an admin opens it. */
export function reviewRoleForPath(pathname: string, activeRole: string): string {
  const portal = REVIEW_PORTALS.find((entry) => pathname.endsWith(`/team-portal/${entry.portal}/reviews`));
  if (!portal || (portal.roles as string[]).includes(activeRole)) return activeRole;
  return portal.roles[0];
}

export function reviewOrdersHref(role: string): string {
  return REVIEW_PORTALS.find((entry) => (entry.roles as string[]).includes(role))?.ordersHref || "/admin/orders";
}

export function reviewOrderHref(orderId: string, role: string): string {
  return staffOrderHref(orderId, role as StaffOrderRole);
}

/** Reviews are visible throughout the company's staff portals. */
export const REVIEW_ROLES = [
  UserRole.SUPER_ADMIN, UserRole.OWNER, UserRole.COMPANY_ADMIN, UserRole.ADMIN,
  UserRole.REGION_ADMIN, UserRole.SALES_ADMIN, UserRole.KITCHEN_MANAGER,
  UserRole.KITCHEN_STAFF, UserRole.SHOPPING_STAFF, UserRole.DRIVER,
  UserRole.WAITER, UserRole.CLEANING_MANAGER, UserRole.CLEANING_STAFF,
];

export function canManageReviewFollowUp(role: string | null | undefined): boolean {
  return ["super_admin", "owner", "company_admin", "admin"].includes(role || "");
}
