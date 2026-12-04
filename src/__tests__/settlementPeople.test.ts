import { listSettlementPeople } from "@/services/driver/settlementPeople";

const profiles = [
  { id: "driver", role: "driver", active_role: "waiter", is_active: true },
  { id: "waiter", role: "waiter", is_active: true },
  { id: "manager", role: "kitchen_manager", is_active: true },
  { id: "removed", role: "driver", is_active: false, deleted_at: "2026-12-01" },
  { id: "client", role: "client", is_active: true },
];
function client(failedTable?: string) {
  const queries: Record<string, any> = {};
  return { queries, from: (table: string) => {
    const q: any = {};
    for (const key of ["select", "eq", "or", "in"]) q[key] = jest.fn(() => q);
    q.then = (resolve: any, reject: any) => Promise.resolve({ data: table === "profiles" ? profiles : [{ user_id: "manager", department: "driver", is_primary: false }, { user_id: "driver", department: "waiter", is_primary: false }], error: table === failedTable ? new Error("lookup failed") : null }).then(resolve, reject);
    queries[table] = q;
    return q;
  } };
}

test("includes both field roles, secondary manager duties and removed staff once per person", async () => {
  const db = client();
  expect((await listSettlementPeople(db, "company")).map((person: any) => person.id)).toEqual(["driver", "waiter", "manager", "removed"]);
  expect(db.queries.profiles.eq).toHaveBeenCalledWith("company_id", "company");
  expect(db.queries.user_departments.in).toHaveBeenCalledWith("user_id", profiles.map(person => person.id));
});

test("preserves region filtering and shared staff with no region", async () => {
  const db = client();
  await listSettlementPeople(db, "company", "region");
  expect(db.queries.profiles.or).toHaveBeenCalledWith("region_id.eq.region,region_id.is.null");
});

test("fails clearly instead of omitting secondary-role staff when their role lookup fails", async () => {
  await expect(listSettlementPeople(client("user_departments"), "company")).rejects.toThrow("lookup failed");
});
