import { fieldStaffRoles } from "@/lib/fieldStaffRoles";

test("includes both roles on a shared driver/waiter account", () => {
  expect(fieldStaffRoles({ role: "driver", active_role: "waiter" }, [{ department: "waiter" }])).toEqual({ driver: true, waiter: true });
});

test("recognizes driving assigned to a waiter or manager", () => {
  expect(fieldStaffRoles({ role: "waiter" }, [{ department: "driver" }])).toEqual({ driver: true, waiter: true });
  expect(fieldStaffRoles({ role: "kitchen_manager" }, [{ department: "driver" }])).toEqual({ driver: true, waiter: false });
});

test("a portal preference alone does not grant a field role", () => {
  expect(fieldStaffRoles({ role: "client", active_role: "driver" }, [])).toEqual({ driver: false, waiter: false });
});
