import { isLocalTrackingTable, type LocalTrackingTable } from "./localTrackingMode";
import { LOCAL_TRACKING_INTERVAL_MS } from "./trackingSync";

type Client = any;
type Row = Record<string, any>;
type Filter = (row: Row) => boolean;

/** Small read adapter for the tracking queries already used by all portals. */
export function localTrackingQuery(client: Client, table: LocalTrackingTable) {
  const filters: Filter[] = [];
  let sort: { key: string; ascending: boolean } | null = null;
  let limit = Infinity;
  let single = false;
  const execute = async () => {
    try {
      const { data: { session }, error } = await client.auth.getSession();
      if (error || !session) throw new Error("Sign in to view local test GPS.");
      const response = await fetch("/api/driver/local-tracking", {
        method: "POST", cache: "no-store",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ table }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Local test GPS is unavailable.");
      let rows: Row[] = (result.data || []).filter((row: Row) => filters.every((filter) => filter(row)));
      if (sort) {
        const { key, ascending } = sort;
        rows.sort((a, b) => (a[key] === b[key] ? 0 : a[key] > b[key] ? 1 : -1) * (ascending ? 1 : -1));
      }
      rows = rows.slice(0, limit);
      if (single && rows.length > 1) throw new Error("Expected one local GPS record.");
      return { data: single ? rows[0] || null : rows, error: null };
    } catch (error) {
      return { data: null, error: { message: error instanceof Error ? error.message : "Local test GPS is unavailable." } };
    }
  };
  const query: any = {
    select: () => query,
    eq: (key: string, value: unknown) => { filters.push((row) => row[key] === value); return query; },
    in: (key: string, values: unknown[]) => { filters.push((row) => values.includes(row[key])); return query; },
    gte: (key: string, value: any) => { filters.push((row) => row[key] >= value); return query; },
    lte: (key: string, value: any) => { filters.push((row) => row[key] <= value); return query; },
    lt: (key: string, value: any) => { filters.push((row) => row[key] < value); return query; },
    order: (key: string, options?: { ascending?: boolean }) => { sort = { key, ascending: options?.ascending !== false }; return query; },
    limit: (count: number) => { limit = Math.max(0, count); return query; },
    maybeSingle: () => { single = true; return query; },
    then: (resolve: any, reject: any) => execute().then(resolve, reject),
  };
  return query;
}

const cleanups = new WeakMap<object, () => void>();

/** Local polling replaces only GPS subscriptions; other realtime tables stay unchanged. */
export function localTrackingChannel(client: Client, name: string, options?: any) {
  const channel = client.channel(name, options);
  const listeners: { config: any; callback: (payload: any) => void; seen: Map<string, string> }[] = [];
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;
  let pending = false;
  const poll = async () => {
    if (stopped || pending) return;
    pending = true;
    try {
      for (const listener of listeners) {
        const { data, error } = await localTrackingQuery(client, listener.config.table);
        if (stopped) return;
        if (error) continue;
        for (const row of data || []) {
          const filter = listener.config.filter as string | undefined;
          if (filter) {
            const match = /^([^=]+)=eq\.(.+)$/.exec(filter);
            if (!match || String(row[match[1]]) !== match[2]) continue;
          }
          const key = String(row.id || row.driver_id);
          const version = JSON.stringify(row);
          if (listener.seen.get(key) === version) continue;
          listener.seen.set(key, version);
          listener.callback({ new: row, old: {}, eventType: listener.config.table === "gps_tracking" ? "INSERT" : "UPDATE" });
        }
      }
    } finally { pending = false; }
  };
  const stop = () => { stopped = true; if (timer) clearInterval(timer); };
  const wrapper: any = new Proxy(channel, {
    get(target, prop) {
      if (prop === "on") return (kind: string, config: any, callback: any) => {
        if (kind === "postgres_changes" && isLocalTrackingTable(config.table)) listeners.push({ config, callback, seen: new Map() });
        else target.on(kind, config, callback);
        return wrapper;
      };
      if (prop === "subscribe") return (...args: any[]) => {
        target.subscribe(...args);
        if (listeners.length && !timer) { void poll(); timer = setInterval(() => void poll(), LOCAL_TRACKING_INTERVAL_MS); }
        return wrapper;
      };
      if (prop === "unsubscribe") return (...args: any[]) => { stop(); return target.unsubscribe(...args); };
      const value = Reflect.get(target, prop);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  cleanups.set(wrapper, stop);
  return wrapper;
}

export function stopLocalTrackingChannel(channel: object) { cleanups.get(channel)?.(); }
