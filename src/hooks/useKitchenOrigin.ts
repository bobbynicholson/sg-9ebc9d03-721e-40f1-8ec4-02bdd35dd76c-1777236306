/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { formatMapCoordinates } from "@/lib/mapCoordinates";
import type { NavOrigin } from "@/lib/driverNavigation";

/**
 * Resolves the right kitchen to use as the navigation origin for a given
 * driver. Priority:
 *   1. Driver's region (profiles.region_id) - per-branch kitchen
 *   2. Company HQ (companies.headquarters_lat / address_line1)
 *
 * Multi-branch operations (Spit Braai = CPT + JHB, etc) get accurate
 * "from kitchen" routing per branch instead of one shared HQ.
 */
export function useKitchenOrigin(userId?: string | null, companyId?: string | null) {
  const [origin, setOrigin] = useState<NavOrigin | null>(null);
  const [source, setSource] = useState<"region" | "company" | null>(null);
  const [originsByRegion, setOriginsByRegion] = useState<Record<string, NavOrigin>>({});
  const [companyOrigin, setCompanyOrigin] = useState<NavOrigin | null>(null);

  useEffect(() => {
    if (!userId || !companyId) {
      setOrigin(null);
      setSource(null);
      setOriginsByRegion({});
      setCompanyOrigin(null);
      return;
    }
    let cancelled = false;

    (async () => {
      const [profileResult, regionsResult, companyResult] = await Promise.all([
        supabase.from("profiles").select("region_id").eq("id", userId).maybeSingle(),
        supabase.from("regions").select("id, address, city, province_state, postal_code, lat, lng").eq("company_id", companyId),
        supabase.from("companies").select("address_line1, city, state_province, postal_code, headquarters_lat, headquarters_lng").eq("id", companyId).maybeSingle(),
      ]);
      if (profileResult.error) console.error("[useKitchenOrigin] profiles fetch failed:", profileResult.error);
      if (regionsResult.error) console.error("[useKitchenOrigin] regions fetch failed:", regionsResult.error);
      if (companyResult.error) console.error("[useKitchenOrigin] companies fetch failed:", companyResult.error);
      if (cancelled) return;

      const toOrigin = (row: any, addressFields: string[]): NavOrigin | null => {
        if (!row) return null;
        const parts = addressFields.map((field) => row[field]).filter(Boolean);
        const candidate: NavOrigin = {
          lat: row.lat ?? row.headquarters_lat ?? null,
          lng: row.lng ?? row.headquarters_lng ?? null,
          address: parts.length ? parts.join(", ") : null,
        };
        return formatMapCoordinates(candidate.lat, candidate.lng) ? candidate : null;
      };

      const regionMap: Record<string, NavOrigin> = {};
      for (const row of regionsResult.data || []) {
        const resolved = toOrigin(row, ["address", "city", "province_state", "postal_code"]);
        if (resolved) regionMap[row.id] = resolved;
      }
      const hq = toOrigin(companyResult.data, ["address_line1", "city", "state_province", "postal_code"]);
      const profileRegionId = profileResult.data?.region_id;
      const profileOrigin = profileRegionId ? regionMap[profileRegionId] : null;
      setOriginsByRegion(regionMap);
      setCompanyOrigin(hq);
      setOrigin(profileOrigin || hq);
      setSource(profileOrigin ? "region" : hq ? "company" : null);
    })();

    return () => { cancelled = true; };
  }, [userId, companyId]);

  // An order's saved region is the delivery's dispatch kitchen. Do not
  // infer it from the driver's current phone location; regionless orders
  // use the company HQ explicitly.
  const originForRegion = (regionId?: string | null): NavOrigin | null =>
    regionId ? originsByRegion[regionId] || companyOrigin : companyOrigin;

  // New orders carry a saved pickup pin. Prefer it to region/HQ routing;
  // legacy orders without a saved pin keep the established kitchen fallback.
  const originForOrder = (order?: {
    region_id?: string | null;
    dispatch_origin_address?: string | null;
    dispatch_origin_lat?: number | string | null;
    dispatch_origin_lng?: number | string | null;
  } | null): NavOrigin | null => {
    if (order?.dispatch_origin_lat != null && order.dispatch_origin_lng != null) {
      const savedOrigin: NavOrigin = {
        lat: Number(order.dispatch_origin_lat),
        lng: Number(order.dispatch_origin_lng),
        address: order.dispatch_origin_address ?? null,
      };
      if (formatMapCoordinates(savedOrigin.lat, savedOrigin.lng)) return savedOrigin;
    }
    return originForRegion(order?.region_id);
  };

  return { origin, source, originForRegion, originForOrder };
}
