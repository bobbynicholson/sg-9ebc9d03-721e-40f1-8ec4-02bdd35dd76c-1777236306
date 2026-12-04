import { startTripShift } from "@/services/driver/startTripShift";

function database(initial: any[], failInsert = false, failRead = false) {
  const rows = initial.map(row => ({ ...row }));
  const calls: any[] = [];
  const client = { from: () => {
    let action = "read", payload: any;
    const filters: Array<(row: any) => boolean> = [];
    const execute = () => {
      calls.push({ action, payload });
      if (action === "read" && failRead) return { data: null, error: new Error("read failed") };
      if (action === "insert") {
        if (failInsert) return { data: null, error: new Error("insert failed") };
        if (rows.some(row => row.actual_end == null && row.actual_start)) return { data: null, error: new Error("one open shift") };
        const row = { id: "trip", ...payload }; rows.push(row); return { data: row, error: null };
      }
      const found = rows.filter(row => filters.every(filter => filter(row)));
      if (action === "update") found.forEach(row => Object.assign(row, payload));
      return { data: found, error: null };
    };
    const q: any = {
      select: () => q,
      eq: (key: string, value: any) => { filters.push(row => row[key] === value); return q; },
      is: (key: string, value: any) => { filters.push(row => value === null ? row[key] == null : row[key] === value); return q; },
      not: (key: string) => { filters.push(row => row[key] != null); return q; },
      update: (value: any) => { action = "update"; payload = value; return q; },
      insert: (value: any) => { action = "insert"; payload = value; return q; },
      then: (resolve: any) => Promise.resolve(execute()).then(resolve),
      single: async () => execute(),
      maybeSingle: async () => { const result = execute(); return { ...result, data: result.data?.[0] || null }; },
    };
    return q;
  } };
  return { client, rows, calls };
}
const manual = { id: "manual", company_id: "company", driver_id: "driver", actual_start: "2026-12-03T09:10:00Z", actual_end: null, source: "manual", status: "active", order_id: null };
const payload = { company_id: "company", driver_id: "driver", actual_start: "2026-12-03T09:35:00Z", source: "auto", status: "active", order_id: "order" };

test("manual clock hands off at exactly the trip start without overlap or lost minutes", async () => {
  const db = database([manual]);
  expect(await startTripShift(db.client, payload)).toMatchObject({ id: "trip" });
  expect(db.rows[0]).toMatchObject({ actual_start: manual.actual_start, actual_end: payload.actual_start, status: "completed" });
  expect(db.rows[1]).toMatchObject(payload);
  expect(db.rows.filter(row => !row.actual_end)).toHaveLength(1);
});

test("failed trip creation restores the existing manual clock", async () => {
  const db = database([manual], true);
  await expect(startTripShift(db.client, payload)).rejects.toThrow("insert failed");
  expect(db.rows).toEqual([manual]);
});

test("another active order is not silently closed or reassigned", async () => {
  const open = { ...manual, source: "auto", order_id: "another-order" };
  const db = database([open]);
  await expect(startTripShift(db.client, payload)).rejects.toThrow(/Another delivery timer/);
  expect(db.rows).toEqual([open]);
});

test("read failures do not create a competing trip", async () => {
  const db = database([manual], false, true);
  await expect(startTripShift(db.client, payload)).rejects.toThrow("read failed");
  expect(db.calls.map(call => call.action)).toEqual(["read"]);
});

test("other staff clocks are never closed", async () => {
  const other = { ...manual, driver_id: "other" };
  const db = database([other], true);
  await expect(startTripShift(db.client, payload)).rejects.toThrow("insert failed");
  expect(db.rows).toEqual([other]);
  expect(db.calls.some(call => call.action === "update")).toBe(false);
});
