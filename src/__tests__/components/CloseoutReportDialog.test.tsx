/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CloseoutReportDialog } from "@/components/admin/orders/CloseoutReportDialog";

jest.mock("@/lib/tenantUrl", () => ({ useTenantHref: () => ({ withSlug: (href: string) => "/test-company" + href }) }));

const order = { id: "test-order", number: "ORD-918993" };
const originalFetch = global.fetch;
const onClose = jest.fn();
const restoreFocus = jest.fn(() => false);
const show = (target = order as typeof order | null) => (
  <CloseoutReportDialog order={target} onClose={onClose} restoreFocus={restoreFocus} />
);
const report = {
  recordedAt: "2026-12-05T18:00:00Z",
  closedAt: "2026-12-03T10:00:00Z",
  source: "reconstructed",
  checks: [{ label: "Driver collection", state: "open", detail: "1 collection trip not completed." }],
};
const success = () => ({ ok: true, json: async () => ({ report }) });

beforeEach(() => { global.fetch = jest.fn().mockResolvedValue(success()); });
afterEach(() => { global.fetch = originalFetch; });

test("loads a report only when the selected order's modal opens", async () => {
  const { rerender } = render(show(null));
  expect(global.fetch).not.toHaveBeenCalled();
  rerender(show());
  await screen.findByRole("dialog", { name: /closeout report.*ORD-918993/i });
  await screen.findByText("Reconstructed from available records");
  expect(screen.getByText("Open in available records")).toBeTruthy();
  expect(global.fetch).toHaveBeenCalledWith("/api/orders/test-order/force-close",
    expect.objectContaining({ cache: "no-store", signal: expect.any(AbortSignal) }));
});

test("retries in the dialog after a failed report request", async () => {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false });
  render(show());
  const retry = await screen.findByRole("button", { name: "Retry" });
  fireEvent.click(retry);
  await screen.findByText("1 collection trip not completed.");
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test("aborts a pending read when the modal is dismissed", async () => {
  (global.fetch as jest.Mock).mockImplementation(() => new Promise(() => {}));
  const { rerender } = render(show());
  await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
  const signal = (global.fetch as jest.Mock).mock.calls[0][1].signal;
  rerender(show(null));
  expect(signal.aborted).toBe(true);
});

test("links only unresolved checks, with the same tenant and exact work items", async () => {
  (global.fetch as jest.Mock).mockResolvedValueOnce({
    ok: true,
    json: async () => ({ report: {
      ...report,
      followUp: { collectionTripId: "pickup-1", cleaningHandoverId: "handover-1" },
      checks: [
        ...report.checks,
        { label: "Delivery", state: "complete", detail: "Recorded" },
        { label: "Equipment return", state: "open", detail: "Still due" },
        { label: "Kitchen prep", state: "unverified", detail: "Not recorded" },
        { label: "Cleaning handover", state: "open", detail: "Not complete" },
      ],
    } }),
  });
  render(show());
  const collection = await screen.findByRole("link", { name: "Manage collection" });
  expect(collection.getAttribute("href")).toBe("/test-company/admin/order-assignments?section=collections&tripId=pickup-1&collectionAction=manage#equipment-collections");
  expect(screen.getByRole("link", { name: "Open cleaning handover" }).getAttribute("href")).toBe("/test-company/team-portal/cleaning/handovers/handover-1");
  expect(screen.getByRole("link", { name: "Open kitchen prep" }).getAttribute("href")).toBe("/test-company/order/test-order?role=admin#section-kitchen");
  expect(screen.getByRole("link", { name: "Review equipment return" }).getAttribute("href")).toBe("/test-company/order/test-order?role=admin#order-equipment-return");
  expect(screen.queryByRole("link", { name: "Review delivery" })).toBeNull();
});

test("falls back to the exact order section when an old report has no action target", async () => {
  render(show());
  const collection = await screen.findByRole("link", { name: "Review collection" });
  expect(collection.getAttribute("href")).toBe("/test-company/order/test-order?role=admin#order-equipment-return");
});
