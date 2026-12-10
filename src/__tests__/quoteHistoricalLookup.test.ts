/** @jest-environment node */
import { quoteService } from "@/services/quoteService";
import { supabase } from "@/integrations/supabase/client";

jest.mock("@/integrations/supabase/client", () => ({ supabase: { from: jest.fn() } }));
jest.mock("@/services/whatsappIntegrationService", () => ({ whatsappIntegrationService: {} }));
jest.mock("@/services/notificationService", () => ({ notificationService: {} }));
jest.mock("@/services/regionService", () => ({ regionService: {} }));
jest.mock("@/services/lifecycleService", () => ({ lifecycleService: {} }));
jest.mock("@/services/quote/quoteNotifications", () => ({ notifyQuoteUpdated: jest.fn() }));

describe("historical quote number lookup", () => {
  it("searches all quote dates within the company and excludes deleted records", async () => {
    const rows = [{ id: "old-quote", quote_number: "Q-0042", client_name: "Collum" }];
    const query: Record<string, jest.Mock> = {};
    for (const method of ["select", "eq", "is", "ilike", "order"]) {
      query[method] = jest.fn(() => query);
    }
    query.limit = jest.fn(async () => ({ data: rows, error: null }));
    (supabase.from as jest.Mock).mockReturnValue(query);

    await expect(quoteService.searchQuotesByNumber("company-1", " Q-0042 ")).resolves.toEqual(rows);
    expect(supabase.from).toHaveBeenCalledWith("quotes");
    expect(query.eq).toHaveBeenCalledWith("company_id", "company-1");
    expect(query.is).toHaveBeenCalledWith("deleted_at", null);
    expect(query.ilike).toHaveBeenCalledWith("quote_number", "%Q-0042%");
    expect(query.limit).toHaveBeenCalledWith(20);
  });

  it("treats wildcard characters in a supplied quote number literally", async () => {
    const query: Record<string, jest.Mock> = {};
    for (const method of ["select", "eq", "is", "ilike", "order"]) {
      query[method] = jest.fn(() => query);
    }
    query.limit = jest.fn(async () => ({ data: [], error: null }));
    (supabase.from as jest.Mock).mockReturnValue(query);

    await quoteService.searchQuotesByNumber("company-1", "Q_10%\\2");
    expect(query.ilike).toHaveBeenCalledWith("quote_number", "%Q\\_10\\%\\\\2%");
  });
});
