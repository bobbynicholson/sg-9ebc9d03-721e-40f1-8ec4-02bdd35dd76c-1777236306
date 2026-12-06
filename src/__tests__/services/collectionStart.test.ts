import { driverConfirmationService } from "@/services/driverConfirmationService";
import { supabase } from "@/integrations/supabase/client";
import { driverPayService } from "@/services/driverPayService";
import { emailService } from "@/services/emailService";
import { notificationService } from "@/services/notificationService";

jest.mock("@/integrations/supabase/client", () => ({ supabase: { from: jest.fn() } }));
jest.mock("@/services/driverPayService", () => ({ driverPayService: { autoClockIn: jest.fn(), autoClockOut: jest.fn() } }));
jest.mock("@/services/emailService", () => ({ emailService: { sendEmail: jest.fn() } }));
jest.mock("@/services/notificationService", () => ({ notificationService: { createNotification: jest.fn(), broadcastNotification: jest.fn() } }));
jest.mock("@/lib/customerLinksServer", () => ({ mintOrderCustomerLink: jest.fn() }));
jest.mock("@/services/order/orderContributors", () => ({ recordOrderContributor: jest.fn() }));

const initial = { id: "collection", company_id: "company", order_id: "order", driver_id: "driver", assignment_type: "collection", service_sitting_id: null, status: "assigned", en_route_at: null };
let assignment: any;
let updateError: Error | null;
let noUpdate: boolean;
let orderError: Error | null;
let queries: any[];
beforeEach(() => {
  jest.clearAllMocks();
  assignment = { ...initial }; updateError = null; noUpdate = false; orderError = null; queries = [];
  (driverPayService.autoClockIn as jest.Mock).mockResolvedValue({ ok: true, shiftId: "collection-clock" });
  (driverPayService.autoClockOut as jest.Mock).mockResolvedValue({ ok: true });
  (emailService.sendEmail as jest.Mock).mockResolvedValue({ success: true });
  (notificationService.broadcastNotification as jest.Mock).mockResolvedValue(undefined);
  (supabase.from as jest.Mock).mockImplementation((table: string) => {
    const call: any = { table, filters: [], changes: null }; queries.push(call);
    const q: any = {};
    for (const name of ["select", "eq", "is", "in"]) q[name] = jest.fn((...args: any[]) => { call.filters.push([name, ...args]); return q; });
    q.update = jest.fn((changes: any) => { call.changes = changes; return q; });
    q.maybeSingle = jest.fn(async () => {
      if (table === "orders") return { data: { company_id: "company", client_id: "client", client_email: "training@example.com", client_name: "Training client", order_number: "TRAINING", event_name: "Rehearsal" }, error: orderError };
      if (table === "clients") return { data: { user_id: "client-user" }, error: null };
      if (table !== "driver_assignments") throw new Error("Unexpected table " + table);
      const matches = assignment && call.filters.every(([name, key, value]: any[]) => name === "eq" ? assignment[key] === value : name === "is" ? assignment[key] === value : name === "in" ? value.includes(assignment[key]) : true);
      if (call.changes) {
        if (updateError) return { data: null, error: updateError };
        if (!matches || noUpdate) return { data: null, error: null };
        assignment = { ...assignment, ...call.changes };
      }
      return { data: matches ? { ...assignment } : null, error: null };
    });
    return q;
  });
  jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

it.each(["assigned", "accepted"])("persists %s to en_route before notifying and uses the collection timer", async status => {
  assignment.status = status;
  (emailService.sendEmail as jest.Mock).mockImplementation(async () => { expect(assignment.status).toBe("en_route"); return { success: true }; });
  const result = await driverConfirmationService.startCollection("order", "driver", "collection");
  expect(result).toMatchObject({ assignment: { id: "collection", status: "en_route" }, alreadyStarted: false });
  expect(driverPayService.autoClockIn).toHaveBeenCalledWith({ companyId: "company", driverId: "driver", orderId: "order", driverAssignmentId: "collection", assignmentType: "collection" });
  expect(emailService.sendEmail).toHaveBeenCalledTimes(1);
  expect(notificationService.createNotification).toHaveBeenCalledTimes(1);
  const update = queries.find(q => q.changes);
  for (const pair of [["id", "collection"], ["company_id", "company"], ["order_id", "order"], ["driver_id", "driver"], ["assignment_type", "collection"]]) expect(update.filters).toContainEqual(["eq", ...pair]);
});
it("surfaces a rejected status save without emailing or notifying anyone", async () => {
  updateError = new Error("Collection write denied");
  await expect(driverConfirmationService.startCollection("order", "driver")).rejects.toThrow("Collection write denied");
  expect(driverPayService.autoClockOut).toHaveBeenCalledWith({ companyId: "company", driverId: "driver", orderId: "order", driverAssignmentId: "collection", assignmentType: "collection" });
  expect(emailService.sendEmail).not.toHaveBeenCalled(); expect(notificationService.broadcastNotification).not.toHaveBeenCalled();
  expect(notificationService.createNotification).not.toHaveBeenCalled();
});
it("rejects a zero-row update that did not advance the trip", async () => {
  noUpdate = true;
  await expect(driverConfirmationService.startCollection("order", "driver")).rejects.toThrow("did not move to the next step");
  expect(driverPayService.autoClockOut).toHaveBeenCalledTimes(1);
  expect(emailService.sendEmail).not.toHaveBeenCalled();
});
it("does not update or notify when collection clock-in fails", async () => {
  (driverPayService.autoClockIn as jest.Mock).mockResolvedValue({ ok: false, error: "Timer unavailable" });
  await expect(driverConfirmationService.startCollection("order", "driver")).rejects.toThrow("Timer unavailable");
  expect(queries.some(q => q.changes)).toBe(false); expect(emailService.sendEmail).not.toHaveBeenCalled();
});
it("does not resend an email when Start is retried after the trip advanced", async () => {
  await driverConfirmationService.startCollection("order", "driver");
  expect((await driverConfirmationService.startCollection("order", "driver")).alreadyStarted).toBe(true);
  expect(emailService.sendEmail).toHaveBeenCalledTimes(1); expect(driverPayService.autoClockIn).toHaveBeenCalledTimes(1);
});
it("allows only one racing start to send the transition notifications", async () => {
  const results = await Promise.all([driverConfirmationService.startCollection("order", "driver"), driverConfirmationService.startCollection("order", "driver")]);
  expect(results.filter(r => !r.alreadyStarted)).toHaveLength(1); expect(emailService.sendEmail).toHaveBeenCalledTimes(1);
});
it.each(["another-driver", "missing"])("rejects an inaccessible or missing assignment for %s", async driver => {
  await expect(driverConfirmationService.startCollection("order", driver)).rejects.toThrow("No collection trip is assigned to you");
  expect(emailService.sendEmail).not.toHaveBeenCalled(); expect(driverPayService.autoClockIn).not.toHaveBeenCalled();
});
it("propagates order-load errors instead of returning false success", async () => {
  orderError = new Error("Connection unavailable");
  await expect(driverConfirmationService.startCollection("order", "driver")).rejects.toThrow("Connection unavailable");
  expect(emailService.sendEmail).not.toHaveBeenCalled();
});
it.each(["rejected", "cancelled"])("refuses to restart a %s collection or send its start notifications", async status => {
  assignment.status = status;
  await expect(driverConfirmationService.startCollection("order", "driver")).rejects.toThrow("no longer available to start");
  expect(driverPayService.autoClockIn).not.toHaveBeenCalled();
  expect(emailService.sendEmail).not.toHaveBeenCalled();
  expect(notificationService.createNotification).not.toHaveBeenCalled();
  expect(notificationService.broadcastNotification).not.toHaveBeenCalled();
});
it("keeps the saved transition successful when a notification provider fails", async () => {
  (emailService.sendEmail as jest.Mock).mockRejectedValue(new Error("Email unavailable"));
  expect((await driverConfirmationService.startCollection("order", "driver")).assignment.status).toBe("en_route");
});
it("does not hold an already saved trip indefinitely when the email provider hangs", async () => {
  jest.useFakeTimers();
  (emailService.sendEmail as jest.Mock).mockImplementation(() => new Promise(() => {}));
  const start = driverConfirmationService.startCollection("order", "driver");
  await jest.advanceTimersByTimeAsync(5001);
  expect((await start).assignment.status).toBe("en_route");
  expect(emailService.sendEmail).toHaveBeenCalledTimes(1);
});
