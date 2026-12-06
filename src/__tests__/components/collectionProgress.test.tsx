jest.mock("next/router", () => ({ useRouter: () => ({ query: {} }) }));
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DriverConfirmationPanel } from "@/components/driver/DriverConfirmationPanel";
import { driverConfirmationService } from "@/services/driverConfirmationService";
import { supabase } from "@/integrations/supabase/client";
import { mkdirSync, writeFileSync } from "node:fs";

function saveVisualFixture(name: string) {
  if (process.env.COLLECTION_QA_HTML !== "1") return;
  mkdirSync("tmp/app-fixes/collection-qa", { recursive: true });
  writeFileSync(`tmp/app-fixes/collection-qa/${name}.html`, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="collection-qa.css"><style>:root{--brand-primary:#3B82F6;--brand-secondary:#10B981}body{margin:0;background:#f8fafc;padding:16px;font-family:Arial,sans-serif}main{max-width:900px;margin:auto}</style></head><body><main>${document.body.innerHTML}</main></body></html>`);
}

const mockToast = jest.fn();
jest.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "driver", company_id: "company" } }) }));
jest.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mockToast }) }));
jest.mock("@/integrations/supabase/client", () => ({ supabase: { from: jest.fn() } }));
jest.mock("@/services/driverConfirmationService", () => ({ driverConfirmationService: { getOrderConfirmations: jest.fn(), startCollection: jest.fn() } }));
jest.mock("@/components/driver/PodCaptureDialog", () => ({ PodCaptureDialog: () => null }));
jest.mock("@/components/equipment/EquipmentReturnDialog", () => ({ EquipmentReturnDialog: () => null }));
const base = { id: "collection", status: "assigned", driver_id: "driver", en_route_at: null };
let trip: any;
let readError: Error | null;
let reads: number;
beforeEach(() => {
  jest.clearAllMocks(); trip = { ...base }; readError = null; reads = 0;
  (driverConfirmationService.getOrderConfirmations as jest.Mock).mockResolvedValue([]);
  (driverConfirmationService.startCollection as jest.Mock).mockResolvedValue({ assignment: { ...base, status: "en_route", en_route_at: "2026-12-01T10:00:00Z" }, alreadyStarted: false });
  (supabase.from as jest.Mock).mockImplementation((table: string) => {
    const q: any = {};
    for (const key of ["select", "eq", "neq", "not", "is"]) q[key] = jest.fn(() => q);
    q.maybeSingle = jest.fn(async () => {
      if (table === "orders") return { data: null, error: null };
      reads++;
      return { data: trip, error: readError };
    });
    return q;
  });
  jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());
const props = { orderId: "order", orderNumber: "TRAINING", eventTime: "10:00", venueAddress: "Training venue" };

it("allows a collection-only driver to start without someone else's delivery confirmations", async () => {
  render(<DriverConfirmationPanel {...props} collectionOnly />);
  expect(await screen.findByRole("button", { name: "Start" })).toBeEnabled();
  expect(screen.queryByText("En-Route to Kitchen")).not.toBeInTheDocument();
  expect(screen.getByText(/Collection Checklist/)).toBeInTheDocument();
  saveVisualFixture("ready");
});
it("enables the next action from the saved assignment without relying on another stale read", async () => {
  render(<DriverConfirmationPanel {...props} collectionOnly />);
  fireEvent.click(await screen.findByRole("button", { name: "Start" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Arrived" })).toBeEnabled());
  expect(screen.queryByRole("button", { name: "Start" })).not.toBeInTheDocument();
  expect(screen.getByText("Started")).toBeInTheDocument();
  expect(driverConfirmationService.startCollection).toHaveBeenCalledWith("order", "driver", "collection");
  expect(reads).toBe(1);
  saveVisualFixture("started");
});
it("keeps Start available and shows a persistent error after a failed save", async () => {
  (driverConfirmationService.startCollection as jest.Mock).mockRejectedValue(new Error("Collection save failed. Refresh and retry."));
  render(<DriverConfirmationPanel {...props} collectionOnly />);
  fireEvent.click(await screen.findByRole("button", { name: "Start" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Collection save failed");
  expect(screen.getByRole("button", { name: "Start" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Arrived" })).toBeDisabled();
  expect(mockToast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Collection started" }));
  saveVisualFixture("failed");
});
it("shows a collection load error instead of quietly hiding the trip", async () => {
  readError = new Error("Your collection could not be loaded. Refresh and retry.");
  render(<DriverConfirmationPanel {...props} collectionOnly />);
  expect(await screen.findByRole("alert")).toHaveTextContent("could not be loaded");
});
it("recognises an en-route status even when the legacy timestamp is absent", async () => {
  trip.status = "en_route";
  render(<DriverConfirmationPanel {...props} collectionOnly />);
  expect(await screen.findByText("Started")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Arrived" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Start" })).not.toBeInTheDocument();
});
it("retains the delivery return-to-base requirement for the original delivery driver", async () => {
  render(<DriverConfirmationPanel {...props} />);
  await waitFor(() => expect(driverConfirmationService.getOrderConfirmations).toHaveBeenCalled());
  expect(screen.queryByRole("button", { name: "Start" })).not.toBeInTheDocument();
  expect(screen.getByText(/Delivery Checklist/)).toBeInTheDocument();
});
it.each(["rejected", "cancelled"])("does not offer Start for a %s collection even if a stale response contains it", async status => {
  trip.status = status;
  render(<DriverConfirmationPanel {...props} collectionOnly />);
  await waitFor(() => expect(reads).toBe(1));
  expect(screen.queryByRole("button", { name: "Start" })).not.toBeInTheDocument();
  expect(screen.queryByText("Collection trip")).not.toBeInTheDocument();
  expect(driverConfirmationService.startCollection).not.toHaveBeenCalled();
});
