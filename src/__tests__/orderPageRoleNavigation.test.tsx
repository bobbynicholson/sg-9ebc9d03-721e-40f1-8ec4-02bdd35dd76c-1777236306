import React from "react";
import { render, screen } from "@testing-library/react";
import OrderDocumentPage from "@/pages/order/[id]";

let mockAuth: any;
const mockRouter = { query: { id: "order-a" } };
jest.mock("next/router", () => ({ useRouter: () => mockRouter }));
jest.mock("@/contexts/AuthContext", () => ({ useAuth: () => mockAuth }));
jest.mock("@/components/order/OrderDocument", () => ({ OrderDocument: () => <div>Order contents</div> }));
jest.mock("@/components/ProtectedRoute", () => ({ ProtectedRoute: ({ children }: any) => children }));
jest.mock("@/components/DynamicNav", () => ({ DynamicNav: ({ userRole }: any) => <nav aria-label={`Navigation for ${userRole}`} /> }));
jest.mock("@/components/NoIndexMeta", () => ({ NoIndexMeta: () => null }));
jest.mock("@/components/portal/ui", () => ({ PageWorkbench: () => null }));

test.each(["driver", "waiter", "kitchen_staff", "shopping_staff", "cleaning_staff"])("an admin using %s keeps that role's navigation on an order", (activeRole) => {
  mockAuth = { activeRole, user: { role: "company_admin", active_role: "company_admin" } };
  render(<OrderDocumentPage />);
  expect(screen.getByRole("navigation", { name: `Navigation for ${activeRole}` })).toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Navigation for company_admin" })).not.toBeInTheDocument();
});

test("stored active role is used while the context role is restoring", () => {
  mockAuth = { activeRole: "", user: { role: "company_admin", active_role: "driver" } };
  render(<OrderDocumentPage />);
  expect(screen.getByRole("navigation", { name: "Navigation for driver" })).toBeInTheDocument();
});
