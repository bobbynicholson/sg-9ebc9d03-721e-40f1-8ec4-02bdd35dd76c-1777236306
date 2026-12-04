/** @jest-environment node */
import { navigateToRoleSelection } from "@/lib/authNavigation";
const router = () => ({ asPath: "/auth/login", replace: jest.fn(async () => true) });
afterEach(() => { delete (globalThis as any).window; });
test("login loads a fresh document instead of using the stale Next router", async () => {
  const replace = jest.fn();
  (globalThis as any).window = { location: { pathname: "/auth/login", replace } };
  const route = router();
  await navigateToRoleSelection(route, "/spit-braai-delivery/admin/dashboard");
  expect(replace).toHaveBeenCalledWith("/auth/select-role?redirectTo=%2Fspit-braai-delivery%2Fadmin%2Fdashboard");
  expect(route.replace).not.toHaveBeenCalled();
});
test("session restore and submit cannot navigate twice with different router instances", async () => {
  const replace = jest.fn();
  (globalThis as any).window = { location: { pathname: "/auth/login", replace } };
  await Promise.all([navigateToRoleSelection(router()), navigateToRoleSelection(router(), "/admin/dashboard")]);
  expect(replace).toHaveBeenCalledTimes(1);
});
test("a delayed login callback never navigates the chooser to itself", async () => {
  const replace = jest.fn();
  (globalThis as any).window = { location: { pathname: "/auth/select-role", replace } };
  await navigateToRoleSelection(router(), "/admin/dashboard");
  expect(replace).not.toHaveBeenCalled();
});
test("a failed document navigation can be retried", async () => {
  const replace = jest.fn().mockImplementationOnce(() => { throw new Error("navigation failed"); });
  (globalThis as any).window = { location: { pathname: "/auth/login", replace } };
  await expect(navigateToRoleSelection(router())).rejects.toThrow("navigation failed");
  await navigateToRoleSelection(router());
  expect(replace).toHaveBeenCalledTimes(2);
});
