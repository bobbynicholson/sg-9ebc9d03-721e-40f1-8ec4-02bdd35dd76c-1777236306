import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FeedbackSection } from "@/components/order/sections/FeedbackSection";

const mockRead = jest.fn();
const mockEq = jest.fn();
const mockToast = jest.fn();
const mockRemoveChannel = jest.fn();
let mockUpdate: () => void;
jest.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: () => {
    const query: any = { select: () => query, eq: (...args: any[]) => { mockEq(...args); return query; },
      order: () => query, limit: () => query, maybeSingle: () => mockRead() };
    return query;
  },
  channel: () => {
    const channel: any = { on: (_event: any, _filter: any, callback: () => void) => { mockUpdate = callback; return channel; }, subscribe: () => channel };
    return channel;
  },
  removeChannel: (...args: any[]) => mockRemoveChannel(...args),
} }));
jest.mock("@/lib/observability", () => ({ captureException: jest.fn() }));
jest.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mockToast }) }));
const props = { orderId: "order-a", companyId: "company-a", delivered: false, defaultOpen: true };
const originalFetch = global.fetch;

beforeEach(() => { jest.clearAllMocks(); mockRead.mockReset().mockResolvedValue({ data: null, error: null }); });
afterEach(() => { global.fetch = originalFetch; });

test("pending orders have a Reviews section without a premature request button", async () => {
  render(<FeedbackSection {...props} canSendReviewRequest />);
  expect(await screen.findByText("Reviews available after delivery")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Send thank-you/ })).not.toBeInTheDocument();
  expect(mockEq).toHaveBeenCalledWith("order_id", "order-a");
  expect(mockEq).toHaveBeenCalledWith("company_id", "company-a");
});

test("cancelled orders keep Reviews visible without allowing a request even with a delivery timestamp", async () => {
  render(<FeedbackSection {...props} orderStatus="cancelled" delivered canSendReviewRequest />);
  expect(await screen.findByText("Review requests are unavailable for cancelled orders.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Send thank-you/ })).not.toBeInTheDocument();
});

test("staff can read saved ratings and comments and receive live updates", async () => {
  render(<FeedbackSection {...props} delivered />);
  await screen.findByText("No rating yet");
  mockRead.mockResolvedValue({ data: { id: "feedback", overall_rating: 5, food_quality_rating: 4, comments: "Wonderful meal" }, error: null });
  await act(async () => { mockUpdate(); });
  expect(await screen.findByText("Wonderful meal")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Overall rating" })).toBeInTheDocument();
  expect(screen.getByText("Food quality")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Send thank-you/ })).not.toBeInTheDocument();
});

test("load failures show a retry instead of pretending the order has no rating", async () => {
  mockRead.mockResolvedValueOnce({ data: null, error: new Error("Offline") });
  render(<FeedbackSection {...props} delivered />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Reviews could not be loaded");
  expect(screen.queryByText("No rating yet")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry reviews" }));
  expect(await screen.findByText("No rating yet")).toBeInTheDocument();
});

test("eligible office users can send the review request for the selected order", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
  render(<FeedbackSection {...props} delivered canSendReviewRequest />);
  fireEvent.click(await screen.findByRole("button", { name: "Send thank-you & review request" }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Review request sent" })));
  expect(global.fetch).toHaveBeenCalledWith("/api/orders/order-a/request-review", { method: "POST", credentials: "include" });
});

test("late reads from a previous order cannot overwrite the selected order's review", async () => {
  let finishOldRead: (value: any) => void = () => {};
  mockRead.mockReturnValueOnce(new Promise((resolve) => { finishOldRead = resolve; }));
  const view = render(<FeedbackSection {...props} delivered />);
  mockRead.mockResolvedValue({ data: { id: "new", overall_rating: 4, comments: "New order review" }, error: null });
  view.rerender(<FeedbackSection {...props} orderId="order-b" delivered />);
  expect(await screen.findByText("New order review")).toBeInTheDocument();
  await act(async () => { finishOldRead({ data: { id: "old", comments: "Wrong order review" }, error: null }); });
  expect(screen.queryByText("Wrong order review")).not.toBeInTheDocument();
  expect(screen.getByText("New order review")).toBeInTheDocument();
  expect(mockRemoveChannel).toHaveBeenCalled();
});
