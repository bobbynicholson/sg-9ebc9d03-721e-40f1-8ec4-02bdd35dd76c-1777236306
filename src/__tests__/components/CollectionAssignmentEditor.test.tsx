import { render, screen } from "@testing-library/react";
import { CollectionAssignmentEditor } from "@/components/admin/dispatch/CollectionAssignmentEditor";

let mockOrder: any;
jest.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const q: any = { maybeSingle: async () => ({ data: mockOrder, error: null }) };
  for (const key of ["select", "eq", "is"]) q[key] = () => q;
  return q;
} } }));
jest.mock("@/components/order/EquipmentReturnCard", () => ({ EquipmentReturnCard: () => <div>Current return summary</div> }));
jest.mock("@/components/admin/dispatch/OrderReturnAssignmentForm", () => ({ OrderReturnAssignmentForm: () => <div>Change return assignment form</div> }));
jest.mock("@/components/order/ServiceSittingsOperations", () => ({ ServiceSittingsOperations: ({ collectionMode, canEdit }: any) => <div>Sitting editor {collectionMode} {canEdit ? "enabled" : "read only"}</div> }));

test("a legacy single order opens the common return assignment form", async () => {
  mockOrder = { id: "order", status: "confirmed", service_sittings: [] };
  render(<CollectionAssignmentEditor orderId="order" companyId="company" />);
  expect(await screen.findByText("Change return assignment form")).toBeVisible();
  expect(screen.queryByText(/Sitting editor/)).not.toBeInTheDocument();
});
test("multiple sitting orders use the sitting collection editor", async () => {
  mockOrder = { id: "order", status: "confirmed", service_sittings: [{ id: "sitting" }, { id: "sitting-two" }] };
  render(<CollectionAssignmentEditor orderId="order" companyId="company" />);
  expect(await screen.findByText("Sitting editor edit enabled")).toBeVisible();
  expect(screen.queryByText(/Change return assignment form/)).not.toBeInTheDocument();
});
test("cancelled orders cannot change their collection assignments", async () => {
  mockOrder = { id: "order", status: "cancelled", service_sittings: [{ id: "sitting" }, { id: "sitting-two" }] };
  render(<CollectionAssignmentEditor orderId="order" companyId="company" />);
  expect(await screen.findByText("Sitting editor edit read only")).toBeVisible();
});
