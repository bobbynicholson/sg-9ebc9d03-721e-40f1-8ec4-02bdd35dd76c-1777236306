import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { TrackingOrderPicker } from "@/components/tracking/TrackingOrderPicker";

const orders = [
  { id: "one", order_number: "ORD-1", client_name: "Alice", driver_name: "Brandon", status: "in_transit", venue_address: "Cape Town", venue_lat: -33.9, venue_lng: 18.4 },
  { id: "two", order_number: "ORD-2", client_name: "Bob", driver_name: "Ronan", status: "ready", venue_address: "Durban" },
];
test("switches between orders without dismissing the list, and returns to overview", () => {
  const overview = jest.fn();
  function Harness() {
    const [selected, setSelected] = useState("one");
    return <TrackingOrderPicker orders={orders} selectedOrderId={selected} onSelect={setSelected} onOverview={overview} />;
  }
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: /ORD-2/ }));
  expect(screen.getByRole("button", { name: /ORD-2/ })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: /ORD-1/ })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByText("No destination pin saved")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "All orders on map" }));
  expect(overview).toHaveBeenCalledTimes(1);
});

test("searches by driver or customer and explains an empty result", () => {
  render(<TrackingOrderPicker orders={orders} selectedOrderId="one" onSelect={jest.fn()} onOverview={jest.fn()} />);
  fireEvent.change(screen.getByLabelText("Switch order"), { target: { value: "ronan" } });
  expect(screen.getByRole("button", { name: /ORD-2/ })).toBeVisible();
  expect(screen.queryByRole("button", { name: /ORD-1/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("Switch order"), { target: { value: "missing" } });
  expect(screen.getByText(/No matching orders/)).toBeVisible();
});
