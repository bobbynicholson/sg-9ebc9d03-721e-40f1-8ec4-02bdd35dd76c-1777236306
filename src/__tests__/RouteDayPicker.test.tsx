import { fireEvent, render, screen } from "@testing-library/react";
import { RouteDayPicker } from "@/components/driver/RouteDayPicker";

test("shows an empty Today separately from an upcoming route", () => {
  const onChange = jest.fn();
  render(<RouteDayPicker today="2026-12-03" selected="2026-12-03" dates={{ "2026-12-08": 2 }} onChange={onChange} />);
  expect(screen.getByText(/0 stops today · Next route: Tue,? 8 Dec 2026/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.change(screen.getByLabelText("Route day"), { target: { value: "2026-12-08" } });
  expect(onChange).toHaveBeenCalledWith("2026-12-08");
});

test("can return to Today from a future preview", () => {
  const onChange = jest.fn();
  render(<RouteDayPicker today="2026-12-03" selected="2026-12-08" dates={{ "2026-12-08": 2 }} onChange={onChange} />);
  expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(screen.getByRole("button", { name: "Today" }));
  expect(onChange).toHaveBeenCalledWith("2026-12-03");
});
