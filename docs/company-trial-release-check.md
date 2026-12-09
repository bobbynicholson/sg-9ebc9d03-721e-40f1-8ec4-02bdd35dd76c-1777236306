# Company signup and trial release check

This validation is for an isolated CateringMS staging tenant. Do not point the preview at the production Supabase project, switch on live PayFast, or use real customer data.

## Decisions in this build

- The trial defaults to 30 days and starts when the owner's email is verified and the workspace is created. Reopening the verification link does not restart the trial.
- Platform owners can change the default duration for new signups and set the exact end date and time of an active trial, both in Platform > Trials. A trial with a stored PayFast agreement requires billing review before extending, because changing the date here does not change the provider schedule.
- The hourly trial job sends the owner one reminder per trial end date, starting 48 hours before expiry. A failed send can be retried; an approved extension creates a new reminder cycle.
- Existing business data stays intact at expiry. Billing access remains available and normal workspace actions resume after a verified payment. Browser return, a zero-value agreement, and an unsuccessful first charge do not grant paid access.

## Staging end-to-end release gate

1. Use a dedicated HTTPS staging URL and a separate Supabase project with a working current schema. Apply the two Dec 9 trial migrations to staging, not production. Configure Supabase email confirmations, allow the staging `/company-signup?confirm=1` redirect, and use an isolated test inbox.
2. Start at `/company-signup`; run a brand-new signup and open the verification mail. Check the tenant slug, owner role, and exact end date. Reload the confirmation URL and confirm it neither duplicates the workspace nor resets the date.
3. In staging only, bring the synthetic trial inside 48 hours or extend it through Platform > Trials and bring the new date into range. Run the scheduled trial job twice; inspect the test inbox and trial history for one message. Test delivery retry and confirm the old date is not emailed after an extension.
4. Bring that synthetic trial just past expiry. Verify a workspace write is rejected, then sign in as the owner and open Billing. Confirm the workspace is not deleted and cannot become paid from the browser return alone.
5. Set `PAYFAST_PLATFORM_TEST_MODE=true` and use only sandbox credentials in secret server settings. Use an externally reachable HTTPS staging endpoint at `/api/webhooks/subscriptions/payfast`. Check that the hosted form posts to PayFast Sandbox before proceeding.
6. Complete a sandbox charge. Verify the provider ITN, transaction identity, first confirmed payment, paid status, access restored, and no double activation on repeated notification. Cancel or fail a separate sandbox attempt and confirm it cannot unlock the tenant.
7. Confirm the public Terms and refund/trial wording have been reviewed for the 30-day offer before release.
