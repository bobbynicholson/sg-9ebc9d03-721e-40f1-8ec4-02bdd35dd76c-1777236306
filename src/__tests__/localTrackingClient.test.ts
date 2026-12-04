import { localTrackingQuery, localTrackingChannel, stopLocalTrackingChannel } from "@/lib/localTrackingClient";

const client = { auth: { getSession: jest.fn(async () => ({ data: { session: { access_token: "test-token" } }, error: null })) } };
const rows = [
  { id: "a", company_id: "tenant", driver_id: "one", latitude: 21, longitude: 72, updated_at: "2026-12-03T10:00:00Z" },
  { id: "b", company_id: "tenant", driver_id: "two", latitude: -33, longitude: 18, updated_at: "2026-12-03T11:00:00Z" },
];
beforeEach(() => { global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ data: rows }) })) as any; });
afterEach(() => { jest.useRealTimers(); });

test("local query preserves driver filters, ordering and singleton reads", async () => {
  const result = await localTrackingQuery(client, "driver_locations").select("latitude").eq("company_id", "tenant").in("driver_id", ["two"]).maybeSingle();
  expect(result.data).toMatchObject({ driver_id: "two", latitude: -33 });
  expect(fetch).toHaveBeenCalledWith("/api/driver/local-tracking", expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer test-token" }) }));
  const sorted = await localTrackingQuery(client, "driver_locations").select().gte("updated_at", "2026-12-03").order("updated_at", { ascending: false }).limit(1);
  expect(sorted.data[0].driver_id).toBe("two");
});

test("failed local reads return an error without fetching live GPS", async () => {
  jest.mocked(fetch).mockRejectedValueOnce(new Error("offline"));
  expect((await localTrackingQuery(client, "driver_locations").select()).error.message).toBe("offline");
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("local GPS subscriptions poll locally, preserve other subscriptions, and stop on cleanup", async () => {
  jest.useFakeTimers();
  const native: any = { on: jest.fn(), subscribe: jest.fn(), unsubscribe: jest.fn() };
  const callback = jest.fn();
  const channel = localTrackingChannel({ ...client, channel: () => native }, "test")
    .on("postgres_changes", { table: "driver_locations", filter: "driver_id=eq.two" }, callback)
    .on("postgres_changes", { table: "orders" }, jest.fn()).subscribe();
  await jest.advanceTimersByTimeAsync(1);
  expect(native.on).toHaveBeenCalledTimes(1);
  expect(native.on.mock.calls[0][1].table).toBe("orders");
  expect(callback).toHaveBeenCalledTimes(1);
  expect(callback).toHaveBeenCalledWith(expect.objectContaining({ new: expect.objectContaining({ driver_id: "two" }) }));
  await jest.advanceTimersByTimeAsync(5000);
  expect(callback).toHaveBeenCalledTimes(1);
  stopLocalTrackingChannel(channel);
  const count = jest.mocked(fetch).mock.calls.length;
  await jest.advanceTimersByTimeAsync(10000);
  expect(fetch).toHaveBeenCalledTimes(count);
});
