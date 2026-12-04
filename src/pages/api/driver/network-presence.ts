import type { NextApiRequest, NextApiResponse } from "next";
import { isIP } from "node:net";
import { createHash } from "node:crypto";
import { getServiceSupabase } from "@/lib/supabase/service";
import { deriveUserRoles } from "@/lib/roleDerivation";
import { parseIpEstimate } from "@/lib/driverIpLocation";
import { isLocalTrackingMode } from "@/lib/localTrackingMode";
import { readLocalTrackingRows, saveLocalTrackingRow } from "@/server/localTrackingStore";

export function publicRequestIp(req: NextApiRequest): string | null {
  // Forwarded headers are trusted only behind the configured deployment proxy.
  const forwarded = process.env.VERCEL || process.env.TRUST_PROXY_IP === "true"
    ? String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() : "";
  const ip = (forwarded || req.socket.remoteAddress || "").replace(/^::ffff:/i, "");
  if (!isIP(ip) || /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::|f[cd]|fe[89ab])/i.test(ip)) return null;
  return ip;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (!["GET", "POST"].includes(req.method || "")) return res.status(405).end();
  try {
    const db = getServiceSupabase();
    const token = String(req.headers.authorization || "").replace(/^Bearer /, "");
    if (!token) return res.status(401).json({ error: "Sign in required" });
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return res.status(401).json({ error: "Sign in required" });
    const [{ data: profile, error: profileError }, { data: departments, error: departmentError }] = await Promise.all([
      db.from("profiles").select("company_id, role, active_role").eq("id", user.id).maybeSingle(),
      db.from("user_departments").select("department, is_primary").eq("user_id", user.id),
    ]);
    if (profileError || departmentError) throw profileError || departmentError;
    if (!profile?.company_id) return res.status(403).json({ error: "Company access required" });
    const { roles } = deriveUserRoles({ profileRole: profile.role, activeRole: profile.active_role, departments: departments || [] });
    const admin = roles.some((role: string) => ["super_admin", "owner", "company_admin", "admin"].includes(role));
    if (req.method === "GET") {
      const driverId = typeof req.query.driver_id === "string" ? req.query.driver_id : null;
      if (!admin && driverId !== user.id) return res.status(403).json({ error: "Admin access required" });
      if (isLocalTrackingMode()) {
        const rows = await readLocalTrackingRows(profile.company_id, "driver_network_presence");
        return res.status(200).json({ records: rows.filter((row) => !driverId || row.driver_id === driverId), source: "local-test" });
      }
      let query = db.from("driver_network_presence").select("driver_id, area, latitude, longitude, estimated_at, last_seen_at, gps_status").eq("company_id", profile.company_id);
      if (driverId) query = query.eq("driver_id", driverId);
      const { data, error } = await query;
      if (error) throw error;
      return res.status(200).json({ records: data || [] });
    }
    if (!roles.some((role: string) => role === "driver" || role === "waiter") && !admin) return res.status(403).json({ error: "Driver or waiter access required" });
    if (isLocalTrackingMode()) {
      await saveLocalTrackingRow("driver_network_presence", {
        driver_id: user.id, company_id: profile.company_id, last_seen_at: new Date().toISOString(),
        gps_status: req.body?.gps_available === true ? "available" : "unavailable",
        area: null, latitude: null, longitude: null, estimated_at: null,
      });
      return res.status(200).json({ ok: true, source: "local-test" });
    }
    const { data: previous, error: readError } = await db.from("driver_network_presence").select("*").eq("driver_id", user.id).eq("company_id", profile.company_id).maybeSingle();
    if (readError) throw readError;
    if (previous && Date.now() - Date.parse(previous.last_seen_at) < 60_000) return res.status(200).json({ ok: true });
    const now = new Date().toISOString();
    const ip = publicRequestIp(req);
    const hash = ip ? createHash("sha256").update(`${profile.company_id}:${ip}`).digest("hex") : null;
    let estimate = null;
    if (ip && (hash !== previous?.ip_hash || !previous?.estimated_at || Date.now() - Date.parse(previous.estimated_at) > 30 * 60_000)) {
      try {
        const response = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,city,region,country,latitude,longitude`, { signal: AbortSignal.timeout(5000) });
        if (response.ok) estimate = parseIpEstimate(await response.json());
      } catch { /* Keep the last estimate with its original timestamp. */ }
    }
    const { error } = await db.from("driver_network_presence").upsert({
      driver_id: user.id, company_id: profile.company_id, last_seen_at: now,
      gps_status: req.body?.gps_available === true ? "available" : "unavailable",
      ...(estimate ? { ...estimate, ip_hash: hash, estimated_at: now } : {}),
    }, { onConflict: "driver_id" });
    if (error) throw error;
    return res.status(200).json({ ok: true });
  } catch (error: any) {
    return res.status(503).json({ error: error?.code === "42P01" || error?.code === "PGRST205" ? "Network location needs the driver network presence database migration." : "Network location is temporarily unavailable." });
  }
}
