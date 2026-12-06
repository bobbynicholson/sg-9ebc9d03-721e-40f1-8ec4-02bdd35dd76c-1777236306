import { shouldExitStaffPreview } from "@/lib/staffPreviewRoute";

describe("staff preview workspace boundaries", () => {
  it.each(["driver", "kitchen_staff", "cleaning_manager", "waiter", undefined])(
    "exits %s preview at a tenant admin deep link",
    (role) => expect(shouldExitStaffPreview("/spit-braai-delivery/admin/order-assignments?section=collections#equipment-collections", role)).toBe(true),
  );

  it("exits a driver preview at a bare admin route", () => {
    expect(shouldExitStaffPreview("/admin", "driver")).toBe(true);
  });

  it("keeps the preview within operational pages and shared order detail", () => {
    expect(shouldExitStaffPreview("/spit-braai-delivery/team-portal/driver/dashboard", "driver")).toBe(false);
    expect(shouldExitStaffPreview("/spit-braai-delivery/order/example?role=driver", "driver")).toBe(false);
    expect(shouldExitStaffPreview("/page/admin", "driver")).toBe(false);
  });

  it("preserves an explicitly selected administrator preview", () => {
    expect(shouldExitStaffPreview("/spit-braai-delivery/admin/dashboard", "region_admin")).toBe(false);
  });
});
