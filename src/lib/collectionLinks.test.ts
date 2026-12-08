import { adminCollectionHref, adminOrderCollectionsHref, driverCollectionHref, driverEquipmentReturnHref, collectionNotificationAction } from "./collectionLinks";
import { notificationDestination } from "./notificationLinks";

test("collection alerts keep the exact assignment and tenant on navigation", () => {
  const link = adminCollectionHref("test-trip", "review");
  expect(collectionNotificationAction(link)).toBe("Review pickup request");
  expect(notificationDestination({ link }, "company_admin", "spit-braai-delivery"))
    .toBe("/spit-braai-delivery/admin/order-assignments?section=collections&tripId=test-trip&collectionAction=review#equipment-collections");
  const driver = driverCollectionHref("test-trip", "test-order", true, "request");
  expect(collectionNotificationAction(driver)).toBe("Request a new pickup time");
  expect(notificationDestination({ link: driver }, "driver", "spit-braai-delivery"))
    .toBe("/spit-braai-delivery/team-portal/driver/deliveries?collectionTripId=test-trip&collectionAction=request#collection-trip-test-trip");
  expect(driverCollectionHref("test-trip", "test-order", false)).toContain("orderId=test-order#collection-order-test-order");
  expect(collectionNotificationAction("/team-portal/driver/deliveries")).toBeNull();
});

test("driver return notifications open the exact return order in its tenant", () => {
  const link = driverEquipmentReturnHref("test-order");
  expect(collectionNotificationAction(link)).toBe("Open return order");
  expect(collectionNotificationAction("/team-portal/driver/routes?date=2026-12-05&returnId=test-order#assigned-equipment-returns")).toBe("Open return order");
  expect(notificationDestination({ link }, "driver", "spit-braai-delivery"))
    .toBe("/spit-braai-delivery/team-portal/driver/deliveries?section=collections&returnId=test-order#assigned-equipment-returns");
});

test("Admin collection notifications open the single collection editor", () => {
  const order = "68f0d09d-b081-4505-b075-dee667aac0ab";
  expect(notificationDestination({ link: adminCollectionHref("test-trip", "review"), related_entity_id: order }, "admin", "spit-braai-delivery"))
    .toBe("/spit-braai-delivery/admin/order-assignments?section=collections&tripId=test-trip&collectionAction=review#equipment-collections");
});

test("order links open collection assignment for the exact booking", () => {
  expect(adminOrderCollectionsHref("test-order")).toBe("/admin/order-assignments?section=collections&orderId=test-order#collection-assignment");
});
