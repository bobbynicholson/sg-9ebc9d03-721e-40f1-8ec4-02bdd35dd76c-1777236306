import { fireEvent, render, screen } from "@testing-library/react";
import { WaiterPhaseConfirmation } from "@/components/waiter/WaiterPhaseConfirmation";
import { WaiterPhaseRow } from "@/components/waiter/WaiterPhaseRow";

const props = { label: "Event complete", eventName: "ORD-918985 · Rethika Seusunker", eventWhen: "3 Dec · 13:00", venue: "Venue", closing: true, busy: false, onCancel: jest.fn(), onConfirm: jest.fn() };
beforeEach(() => jest.clearAllMocks());

test("opening confirmation does not save and shows the exact event", () => {
  render(<WaiterPhaseConfirmation {...props} />);
  expect(screen.getByRole("alertdialog")).toBeVisible();
  expect(screen.getByText(props.eventName)).toBeVisible();
  expect(screen.getByText(props.eventWhen)).toBeVisible();
  expect(props.onConfirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(props.onConfirm).not.toHaveBeenCalled();
});

test("finishing service requires explicit acknowledgement before confirmation", () => {
  render(<WaiterPhaseConfirmation {...props} />);
  const confirm = screen.getByRole("button", { name: "Confirm event complete" });
  expect(confirm).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(confirm).toBeEnabled();
  fireEvent.click(confirm);
  expect(props.onConfirm).toHaveBeenCalledTimes(1);
});

test("blocks repeated confirmation while saving", () => {
  render(<WaiterPhaseConfirmation {...props} busy />);
  expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Saving…" }));
  expect(props.onConfirm).not.toHaveBeenCalled();
});

test("completed milestones are readable timestamps rather than buttons", () => {
  render(<WaiterPhaseRow label="On site" iconKey="arrived" stampedAt="2026-12-03T10:39:00Z" disabled loading={false} onStamp={props.onConfirm} />);
  expect(screen.getByText("On site")).toBeVisible();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

test("only the next phase offers a review action", () => {
  const { rerender } = render(<WaiterPhaseRow label="Setup started" iconKey="setup" disabled loading={false} onStamp={props.onConfirm} />);
  expect(screen.getByText("Waiting")).toBeVisible();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  rerender(<WaiterPhaseRow label="Setup started" iconKey="setup" disabled={false} loading={false} onStamp={props.onConfirm} />);
  fireEvent.click(screen.getByRole("button", { name: /Record setup started/ }));
  expect(props.onConfirm).toHaveBeenCalledTimes(1);
});
