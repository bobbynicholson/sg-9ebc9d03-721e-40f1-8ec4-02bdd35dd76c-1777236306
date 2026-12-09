BEGIN;

ALTER TABLE public.trial_expiry_notifications
  ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz,
  ALTER COLUMN sent_at DROP NOT NULL;

ALTER TABLE public.trial_expiry_notifications
  DROP CONSTRAINT IF EXISTS trial_expiry_notifications_type_check;
ALTER TABLE public.trial_expiry_notifications
  ADD CONSTRAINT trial_expiry_notifications_type_check
    CHECK (notification_type IN ('7_days','3_days','2_days','1_day','expired'));

CREATE UNIQUE INDEX IF NOT EXISTS trial_expiry_notifications_cycle_key
  ON public.trial_expiry_notifications (company_id, notification_type, trial_ends_at);

-- Legacy rows keep their original sent timestamps. Unsent reminder claims
-- are excluded by the Trials page. Only the service-role worker writes them.
DROP POLICY IF EXISTS "Platform owners read trial notification history" ON public.trial_expiry_notifications;
CREATE POLICY "Platform owners read trial notification history" ON public.trial_expiry_notifications
  FOR SELECT TO authenticated USING (public.is_super_admin());


-- Workspace owners can edit their profile/settings, but not grant themselves
-- paid access or move their trial deadline using direct table updates.
CREATE OR REPLACE FUNCTION public.protect_company_trial_billing()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
      OR NEW.trial_ends_at IS DISTINCT FROM OLD.trial_ends_at)
     AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role')
  THEN
    RAISE EXCEPTION 'Trial and billing status changes must use the server billing workflow.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_company_trial_billing() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS protect_company_trial_billing ON public.companies;
CREATE TRIGGER protect_company_trial_billing
  BEFORE UPDATE OF subscription_status, trial_ends_at ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.protect_company_trial_billing();

COMMIT;
