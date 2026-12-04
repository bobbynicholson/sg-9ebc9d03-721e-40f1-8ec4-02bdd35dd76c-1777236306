import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { WaiterEventNotes } from "@/components/waiter/WaiterEventNotes";

beforeEach(() => sessionStorage.clear());
const props = { savedNote: "Guest needs a dairy-free meal.", storageKey: "company:waiter:event", busy: false, onSave: jest.fn(async () => true) };

test("shows the saved note and prevents an unchanged save", () => {
  render(<WaiterEventNotes {...props} />);
  expect(screen.getByRole("textbox", { name: "Event notes" })).toHaveValue(props.savedNote);
  expect(screen.getByRole("button", { name: "Save notes" })).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Saved");
});

test("keeps edits through an unmount and restores only this event's draft", async () => {
  const { unmount } = render(<WaiterEventNotes {...props} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Delivery delayed by 10 minutes." } });
  expect(screen.getByRole("status")).toHaveTextContent("Unsaved changes");
  unmount();
  render(<WaiterEventNotes {...props} />);
  expect(screen.getByRole("textbox")).toHaveValue("Delivery delayed by 10 minutes.");
  expect(screen.getByRole("status")).toHaveTextContent("Draft restored");
});

test("retains the draft after a failed save", async () => {
  const onSave = jest.fn(async () => false);
  render(<WaiterEventNotes {...props} onSave={onSave} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "More plates required." } });
  fireEvent.click(screen.getByRole("button", { name: "Save notes" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your draft is still here");
  expect(sessionStorage.getItem(props.storageKey)).toBe("More plates required.");
});

test("saves the actual edited text and clears the stored draft on success", async () => {
  const onSave = jest.fn(async () => true);
  render(<WaiterEventNotes {...props} onSave={onSave} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Service finished without delays." } });
  fireEvent.click(screen.getByRole("button", { name: "Save notes" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith("Service finished without delays."));
  await waitFor(() => expect(sessionStorage.getItem(props.storageKey)).toBeNull());
});
