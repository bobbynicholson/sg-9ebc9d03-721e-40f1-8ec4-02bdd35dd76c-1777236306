-- convert_quote_to_order builds orders with jsonb_populate_record.  A key
-- missing from that JSON becomes an explicit NULL, so the column DEFAULT on
-- orders.dispatch_origin_is_custom is not used.  Older conversion callers
-- (and quotes created before the dispatch-origin fields) then make accepting
-- a quote fail with a NOT NULL violation.
--
-- Keep the column strict, but normalise only INSERTs.  An explicit false and
-- true remain untouched; NULL means the legacy/default kitchen origin.
BEGIN;

CREATE OR REPLACE FUNCTION public.ensure_order_dispatch_origin_default()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.dispatch_origin_is_custom := COALESCE(NEW.dispatch_origin_is_custom, false);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_dispatch_origin_default ON public.orders;
CREATE TRIGGER orders_dispatch_origin_default
  BEFORE INSERT ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.ensure_order_dispatch_origin_default();

COMMIT;
