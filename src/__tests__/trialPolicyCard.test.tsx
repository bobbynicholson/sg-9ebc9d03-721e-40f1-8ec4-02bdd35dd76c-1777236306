import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { TrialPolicyCard } from "@/components/admin/platform/TrialPolicyCard";

jest.mock("@/components/portal/ui", () => ({
  PortalCard: ({ children }: { children: ReactNode }) => <section>{children}</section>,
  PortalCardHeader: ({ title }: { title: string }) => <h2>{title}</h2>,
}));

const originalFetch = global.fetch;
const fetchMock = jest.fn();
const mockResponse = (ok: boolean, data: object) => ({ ok, json: async () => data });

beforeEach(() => { fetchMock.mockReset(); global.fetch = fetchMock; });
afterEach(() => { global.fetch = originalFetch; });

test("shows the effective default inline and saves it without navigating away", async () => {
  fetchMock.mockResolvedValueOnce(mockResponse(true, { entries: [] })).mockResolvedValueOnce(mockResponse(true, { ok: true }));
  render(<TrialPolicyCard />);
  const field = screen.getByRole("spinbutton", { name: "Default length for new signups" });
  await waitFor(() => expect(field).toHaveValue(30));
  expect(fetchMock).toHaveBeenCalledWith("/api/platform/app-config?key=platform_trial_days", { cache: "no-store" });
  expect(screen.getByText(/two days before expiry/i)).toBeInTheDocument();
  expect(screen.getByText(/after payment is confirmed/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save trial length" })).toBeDisabled();
  fireEvent.change(field, { target: { value: "45" } });
  fireEvent.click(screen.getByRole("button", { name: "Save trial length" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Saved for new signups");
  expect(fetchMock).toHaveBeenLastCalledWith("/api/platform/app-config", expect.objectContaining({
    method: "PUT", body: JSON.stringify({ key: "platform_trial_days", value: "45" }),
  }));
});

test("can retry a failed settings load and keeps edits when a save fails", async () => {
  fetchMock.mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(mockResponse(true, { entries: [{ value: "21" }] }))
    .mockResolvedValueOnce(mockResponse(false, { error: "Save failed" }));
  render(<TrialPolicyCard />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  const field = screen.getByRole("spinbutton", { name: "Default length for new signups" });
  await waitFor(() => expect(field).toHaveValue(21));
  fireEvent.change(field, { target: { value: "35" } });
  fireEvent.click(screen.getByRole("button", { name: "Save trial length" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Save failed");
  expect(field).toHaveValue(35);
  expect(screen.getByRole("button", { name: "Save trial length" })).toBeEnabled();
});
