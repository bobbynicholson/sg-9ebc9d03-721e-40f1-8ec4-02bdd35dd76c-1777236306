import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ServiceSittingsOperations } from "@/components/order/ServiceSittingsOperations";

jest.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => {
  const data = table === "orders" ? { guest_count: 20, status: "confirmed", event_date: "2099-01-01", event_time: "12:00", equipment_return_plan: "final_collection", equipment_return_method: "driver_same_day" }
    : table === "service_sittings" ? [{ id: "sitting", sequence_number: 1, guest_count: 20, service_time: "12:00", return_date: "2099-01-02", return_time: "10:00" }] : [];
  const q: any = { then: (resolve: any) => Promise.resolve({ data, error: null }).then(resolve) };
  for (const method of ["select", "eq", "order", "single", "or", "is", "neq", "in"]) q[method] = () => q;
  return q;
} } }));
jest.mock("@/lib/tenantUrl", () => ({ useTenantHref: () => ({ withSlug: (path: string) => `/tenant${path}` }) }));
jest.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: jest.fn() }) }));

test("delivery sitting editor shows a collection summary and preserves it when saving", async () => {
  const original = global.fetch;
  const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
  global.fetch = fetchMock as any;
  try {
    render(<ServiceSittingsOperations orderId="order" companyId="company" canEdit />);
    expect(await screen.findByText("Saved collection assignment")).toBeVisible();
    expect(screen.getByRole("link", { name: "Manage collection assignment" })).toHaveAttribute("href", "/tenant/admin/order-assignments?section=collections&orderId=order#collection-assignment");
    expect(screen.queryByRole("combobox", { name: "Equipment returns" })).not.toBeInTheDocument();
    expect(screen.queryByText("Collection drivers", { selector: "legend" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save sitting schedule" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ preserveCollections: true });
    await screen.findByRole("button", { name: "Save sitting schedule" });
  } finally { global.fetch = original; }
});

test("the dedicated collection editor exposes return-plan and collection-driver controls", async () => {
  render(<ServiceSittingsOperations orderId="order" companyId="company" canEdit collectionMode="edit" />);
  expect(await screen.findByRole("combobox", { name: "Equipment returns" })).toBeEnabled();
  expect(screen.getByText("Collection drivers", { selector: "legend" })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Manage collection assignment" })).not.toBeInTheDocument();
});
