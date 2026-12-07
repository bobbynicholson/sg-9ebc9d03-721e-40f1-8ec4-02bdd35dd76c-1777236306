import React from "react";
import { render, screen } from "@testing-library/react";
import { OrderQuickActions } from "@/components/order/OrderQuickActions";

let mockRole = "driver";
jest.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ activeRole: mockRole, user: { role: "company_admin", active_role: "company_admin" } }) }));
jest.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock("@/lib/tenantUrl", () => ({ useTenantHref: () => ({ withSlug: (href: string) => `/company${href}` }) }));
jest.mock("@/components/messaging/WorkflowWhatsAppButtons", () => ({ OrderWhatsAppButton: () => null }));

const order = { id: "order", order_number: "O-1", client_name: "Client", client_email: "client@example.test", client_phone: null, quote_id: "quote" } as any;

test.each(["driver", "waiter", "kitchen_staff", "shopping_staff", "cleaning_staff"])("%s view does not show admin shortcuts from the account's base role", (role) => {
  mockRole = role;
  const { container } = render(<OrderQuickActions order={order} />);
  expect(container).toBeEmptyDOMElement();
});

test("the admin workspace retains its management shortcuts", () => {
  mockRole = "company_admin";
  render(<OrderQuickActions order={order} />);
  expect(screen.getByRole("button", { name: "Team actions" })).toBeInTheDocument();
});
