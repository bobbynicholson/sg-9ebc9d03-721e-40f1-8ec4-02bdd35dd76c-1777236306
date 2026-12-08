import { render, screen } from "@testing-library/react";
import { EquipmentReturnCard } from "@/components/order/EquipmentReturnCard";

const mockDb = jest.fn();
jest.mock("@/integrations/supabase/client", () => ({ supabase: { from: (...args: unknown[]) => mockDb(...args) } }));
jest.mock("@/lib/tenantUrl", () => ({ useTenantHref: () => ({ withSlug: (path: string) => path }) }));
jest.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: jest.fn() }) }));

test("the shared order shows each saved driver pickup instead of the original timing label", async () => {
  const rows: Record<string, unknown> = {
    driver_assignments: [
      { id: "one", driver_id: "driver-a", status: "assigned", scheduled_for: "2026-12-05T22:20:00Z" },
      { id: "two", driver_id: "driver-b", status: "assigned", scheduled_for: "2026-12-06T15:20:00Z" },
    ],
    event_attendance: [], equipment_bookings: [], orders: {},
    profiles: [{ id: "driver-a", full_name: "Driver A" }, { id: "driver-b", full_name: "Driver B" }],
  };
  mockDb.mockImplementation((table: string) => {
    const q: any = { then: (resolve: any) => Promise.resolve({ data: rows[table] }).then(resolve) };
    for (const method of ["select", "eq", "not", "order", "maybeSingle", "in"]) q[method] = () => q;
    return q;
  });
  render(<EquipmentReturnCard order={{ id: "o", event_date: "2026-12-05", event_time: "07:49", equipment_return_method: "driver_same_day", status: "delivered" }} canEdit={false} />);
  expect(await screen.findByText("Driver A")).toBeVisible();
  expect(await screen.findByText("Driver B")).toBeVisible();
  expect(screen.getAllByText("After the event day")).toHaveLength(2);
  expect(screen.getByText(/Scheduled pickup: .*00:20/)).toBeVisible();
  expect(screen.getByText(/Scheduled pickup: .*17:20/)).toBeVisible();
});

test("order administrators get a collection-assignment link instead of duplicate return editors", async () => {
  mockDb.mockImplementation((table: string) => {
    const q: any = { then: (resolve: any) => Promise.resolve({ data: table === "orders" ? {} : [] }).then(resolve) };
    for (const method of ["select", "eq", "not", "order", "maybeSingle", "in"]) q[method] = () => q;
    return q;
  });
  render(<EquipmentReturnCard order={{ id: "order-a", company_id: "company", equipment_return_method: "driver_same_day", status: "delivered" }} canEdit />);
  expect(await screen.findByRole("link", { name: "Manage collection assignment" })).toHaveAttribute("href", "/admin/order-assignments?section=collections&orderId=order-a#collection-assignment");
  expect(screen.queryByRole("combobox", { name: "Who brings the equipment back" })).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox", { name: "Collection driver" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Book collection" })).not.toBeInTheDocument();
});

test("the collection page explicitly enables the responsibility editor", async () => {
  mockDb.mockImplementation((table: string) => {
    const q: any = { then: (resolve: any) => Promise.resolve({ data: table === "orders" ? {} : [] }).then(resolve) };
    for (const method of ["select", "eq", "not", "order", "maybeSingle", "in"]) q[method] = () => q;
    return q;
  });
  render(<EquipmentReturnCard order={{ id: "order-a", equipment_return_method: "waiter", status: "confirmed", requires_waiter: true }} canEdit collectionEditor />);
  expect(await screen.findByRole("combobox", { name: "Who brings the equipment back" })).toBeEnabled();
  expect(screen.queryByRole("link", { name: "Manage collection assignment" })).not.toBeInTheDocument();
});
