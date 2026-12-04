-- Keep network estimates separate from GPS: never write them into driver_locations/gps_tracking.
CREATE TABLE IF NOT EXISTS public.driver_network_presence (
  driver_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  ip_hash text,
  area text,
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  estimated_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  gps_status text NOT NULL DEFAULT 'unavailable' CHECK (gps_status IN ('available', 'unavailable'))
);
ALTER TABLE public.driver_network_presence ENABLE ROW LEVEL SECURITY;
-- All access goes through the authenticated, tenant-scoped API. No browser writes.
REVOKE ALL ON public.driver_network_presence FROM anon, authenticated;
GRANT ALL ON public.driver_network_presence TO service_role;
CREATE INDEX IF NOT EXISTS driver_network_presence_company_idx ON public.driver_network_presence(company_id);
