import { canAccessRoute } from "@/lib/authGuards";
import { REVIEW_ROLES, canManageReviewFollowUp, reviewsHref, reviewOrderHref, reviewOrdersHref, reviewRoleForPath, REVIEW_PORTALS } from "@/lib/reviewAccess";
import { PAGE_NAVIGATION_REFS } from "@/lib/chatbot/pageCatalog";
import { UserRole } from "@/types/app";

test.each(Object.values(UserRole).filter((role) => role !== UserRole.CLIENT))("%s can open Reviews and find it through navigation", (role) => {
  expect(REVIEW_ROLES).toContain(role);
  const href = reviewsHref(role);
  expect(canAccessRoute(role, href)).toBe(true);
  expect(PAGE_NAVIGATION_REFS.find((page) => page.href === href)?.roles).toContain(role);
});

test.each(REVIEW_PORTALS.flatMap((entry) => entry.roles))("%s stays in its role's workspace when following Reviews links", (role) => {
  expect(reviewsHref(role)).toMatch(/^\/team-portal\/[^/]+\/reviews$/);
  expect(reviewOrdersHref(role)).toMatch(/^\/team-portal\//);
  expect(reviewOrderHref("order-id", role)).toBe(`/order/order-id?role=${role}`);
  expect(canAccessRoute(role, "/admin/reviews")).toBe(false);
});

test.each(REVIEW_PORTALS)("$portal review pages keep their own navigation when opened by an administrator", ({ portal, roles }) => {
  const role = reviewRoleForPath(`/team-portal/${portal}/reviews`, UserRole.COMPANY_ADMIN);
  expect(roles).toContain(role);
  expect(reviewsHref(role)).toBe(`/team-portal/${portal}/reviews`);
  expect(reviewOrdersHref(role)).toMatch(/^\/team-portal\//);
});

test("client access and unrelated admin permissions remain restricted", () => {
  expect(REVIEW_ROLES).not.toContain(UserRole.CLIENT);
  expect(canAccessRoute(UserRole.CLIENT, "/admin/reviews")).toBe(false);
  expect(canAccessRoute(UserRole.DRIVER, "/admin/invoices")).toBe(false);
  expect(canManageReviewFollowUp(UserRole.DRIVER)).toBe(false);
  expect(canManageReviewFollowUp(UserRole.COMPANY_ADMIN)).toBe(true);
});
