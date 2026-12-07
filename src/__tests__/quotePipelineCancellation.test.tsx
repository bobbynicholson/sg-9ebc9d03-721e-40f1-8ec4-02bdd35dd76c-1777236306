import React from "react";
import { render, screen } from "@testing-library/react";
import QuotePipelineBoard from "@/components/quotes/QuotePipelineBoard";
import { DEFAULT_PLANNING_ASSUMPTIONS, optimizeQuotes } from "@/lib/quotes/quoteOptimization";
import { buildQuotePipeline, type PlanningOrder } from "@/lib/quotes/quotePipeline";

jest.mock("@/lib/tenantUrl", () => ({ useTenantHref: () => ({ withSlug: (path: string) => `/company${path}` }) }));

test("cancellation removes the order from the calendar counts and date details after refresh", () => {
  const date = "2026-12-14";
  const capacity = { maxConcurrentEvents: 5, maxKitchenLoadPerDay: 300, maxGuestsPerEvent: 200 };
  const input = { opportunities: [], commitments: [], capacity, assumptions: DEFAULT_PLANNING_ASSUMPTIONS, mode: "balanced" as const };
  const active = { id: "active", client_name: "Active booking", event_date: date, status: "pending", guest_count: 50 } as PlanningOrder;
  const cancelled = { id: "cancelled", client_name: "Cancelled booking", event_date: date, status: "pending", guest_count: 50 } as PlanningOrder;
  const props = (orders: PlanningOrder[]) => ({
    ...input, orders,
    entries: buildQuotePipeline({ leads: [], quotes: [], orders, commitments: [], opportunities: [], start: "2026-12-01", end: "2026-12-31", currency: "ZAR" }),
    undatedEntries: [], selected: [], plan: optimizeQuotes(input), selectedDate: date, start: "2026-12-01", end: "2026-12-31",
    onSelectDate: jest.fn(), onTogglePin: jest.fn(), onToggleExclude: jest.fn(), pinnedIds: new Set<string>(), excludedIds: new Set<string>(),
    costOverrides: {}, onCostOverrideChange: jest.fn(), currencyCode: "ZAR", compactMoney: String, money: String, reasonFor: () => "",
    review: null, reviewTotal: 0, reviewLoading: false, reviewError: null, canExplain: false, onExplainDate: jest.fn(),
    onRefresh: jest.fn(), refreshing: false, onReleaseAll: jest.fn(),
  });
  const view = render(<QuotePipelineBoard {...props([active, cancelled])} />);
  expect(screen.getAllByRole("link", { name: "Cancelled booking" }).length).toBeGreaterThan(0);
  expect(screen.getByRole("gridcell", { name: /14 December 2026: 2 orders,/ })).toBeInTheDocument();

  view.rerender(<QuotePipelineBoard {...props([active, { ...cancelled, status: "cancelled" }])} />);
  expect(screen.queryByRole("link", { name: "Cancelled booking" })).not.toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: "Active booking" }).length).toBeGreaterThan(0);
  expect(screen.getByRole("gridcell", { name: /14 December 2026: 1 orders,/ })).toBeInTheDocument();
});
