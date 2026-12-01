-- Save the exact driver pickup point on a quote/order so dispatch, navigation,
-- delivery distance and wage review all share the same route origin.
ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS dispatch_origin_is_custom boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dispatch_origin_address text,
  ADD COLUMN IF NOT EXISTS dispatch_origin_lat double precision,
  ADD COLUMN IF NOT EXISTS dispatch_origin_lng double precision;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS dispatch_origin_is_custom boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dispatch_origin_address text,
  ADD COLUMN IF NOT EXISTS dispatch_origin_lat double precision,
  ADD COLUMN IF NOT EXISTS dispatch_origin_lng double precision;

COMMENT ON COLUMN public.quotes.dispatch_origin_is_custom IS
  'True when the admin selected a per-order pickup point instead of the selected kitchen.';
COMMENT ON COLUMN public.quotes.dispatch_origin_address IS
  'Display address for the exact pickup point saved with this quote.';
COMMENT ON COLUMN public.quotes.dispatch_origin_lat IS
  'Latitude of the pickup point used to calculate this quote delivery route.';
COMMENT ON COLUMN public.quotes.dispatch_origin_lng IS
  'Longitude of the pickup point used to calculate this quote delivery route.';
COMMENT ON COLUMN public.orders.dispatch_origin_is_custom IS
  'True when the admin selected a per-order pickup point instead of the selected kitchen.';
COMMENT ON COLUMN public.orders.dispatch_origin_address IS
  'Display address for the exact driver pickup point for this order.';
COMMENT ON COLUMN public.orders.dispatch_origin_lat IS
  'Latitude of the exact driver pickup point for this order.';
COMMENT ON COLUMN public.orders.dispatch_origin_lng IS
  'Longitude of the exact driver pickup point for this order.';

-- Quote edits can change a not-yet-dispatched order's pickup point. Direct
-- assignment (including NULL) intentionally lets switching back to the
-- kitchen clear an old custom pickup location.
CREATE OR REPLACE FUNCTION public.tg_propagate_quote_dispatch_origin_to_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id uuid;
  v_order_status text;
BEGIN
  SELECT id, status INTO v_order_id, v_order_status
  FROM public.orders
  WHERE quote_id = NEW.id AND deleted_at IS NULL
  LIMIT 1;

  IF v_order_id IS NULL OR v_order_status IN ('in_transit', 'delivered', 'completed', 'cancelled') THEN
    RETURN NEW;
  END IF;

  UPDATE public.orders SET
    dispatch_origin_is_custom = NEW.dispatch_origin_is_custom,
    dispatch_origin_address = NEW.dispatch_origin_address,
    dispatch_origin_lat = NEW.dispatch_origin_lat,
    dispatch_origin_lng = NEW.dispatch_origin_lng,
    updated_at = NOW()
  WHERE id = v_order_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_propagate_quote_dispatch_origin ON public.quotes;
CREATE TRIGGER trg_propagate_quote_dispatch_origin
AFTER UPDATE OF dispatch_origin_is_custom, dispatch_origin_address,
  dispatch_origin_lat, dispatch_origin_lng ON public.quotes
FOR EACH ROW
WHEN (
  OLD.dispatch_origin_is_custom IS DISTINCT FROM NEW.dispatch_origin_is_custom
  OR OLD.dispatch_origin_address IS DISTINCT FROM NEW.dispatch_origin_address
  OR OLD.dispatch_origin_lat IS DISTINCT FROM NEW.dispatch_origin_lat
  OR OLD.dispatch_origin_lng IS DISTINCT FROM NEW.dispatch_origin_lng
)
EXECUTE FUNCTION public.tg_propagate_quote_dispatch_origin_to_order();

COMMENT ON FUNCTION public.tg_propagate_quote_dispatch_origin_to_order() IS
  'Keeps the saved pickup point aligned between a quote and its linked order until dispatch is underway.';
