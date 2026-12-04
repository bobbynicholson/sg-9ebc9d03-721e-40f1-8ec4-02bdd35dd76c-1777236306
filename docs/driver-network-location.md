# Driver IP location fallback

## Developer GPS test mode

`next dev` automatically isolates GPS on the development server. You can sign in as multiple staff accounts on localhost and test from India or any other location without replacing live staff GPS. Each test account reports the actual location supplied by that browser; no country or coordinates are hardcoded.

Current GPS, trip breadcrumbs, and network presence are stored under the git-ignored `tmp/local-tracking/<company-id>/` directory. This persists through reloads and server restarts and is shared by all browser profiles connected to the same development server. Admin, driver, waiter, and client tracking read this local source only. Local GPS subscriptions poll every second; devices normally submit GPS every five seconds. Main tracking views use a ten-second polling fallback alongside realtime updates. Freshness and active-account checks still apply. Local IP presence does not call an external geolocation provider or overwrite live estimates.

The portal banner and staff location status identify test mode. Only GPS and network presence are isolated: orders, clock-ins, messages, payments, and other workflows still use the connected database. Use the designated test orders for those actions. The local GPS read endpoint verifies sign-in, company membership, and access; clients see only drivers linked to their own active deliveries. Local failures never fall back to live GPS writes or reads.

Production builds (`next build` / `next start`, including deployments) use the existing live GPS tables and realtime subscriptions. The local GPS read endpoint returns 404 there. No database migration or environment toggle is needed for GPS isolation. `next.config.mjs` generates `NEXT_PUBLIC_TRACKING_DATA_MODE` from the Next command phase: only `next dev` gets `local-test`; production build/start always gets `live`, overriding any hosting value. Missing or unknown modes also use live tracking. Do not add or manage this variable manually. A production build served on localhost is still production mode; use `next dev` for isolated testing. Production phones must receive the deployed code and keep their signed-in field portal visible with GPS permission enabled.

Do not sign into a real driver's account on the live site to test GPS: live accounts still use the latest position sent by any signed-in device. Local mode does not guess or restore earlier real positions; the driver's next genuine GPS update refreshes the live record.

To start a new GPS test dataset, stop the development server and remove only its `tmp/local-tracking` directory. This does not touch Supabase. The next local GPS update recreates it.

GPS sharing runs in both driver and waiter portals while visible, whether or not an automatic delivery timer is open. Current positions update `driver_locations`; only an actual active delivery/collection timer adds attributed `gps_tracking` history. Stationary GPS is refreshed every five seconds. The admin route map subscribes to saved GPS changes, with polling as a fallback. GPS sharing uses the existing GPS tables and does not depend on the new network-presence migration below.

GPS saves use `POST /api/driver/location` with the signed-in user's bearer token. The server verifies the user, active company profile, driver/waiter duties, and (for trip history) an open automatic shift owned by that user in that company. It writes the current position using server-authorized access; existing browser RLS rules remain enabled. Admin preview never submits another person's location. GPS data is only displayed as saved after the endpoint acknowledges it. A history-only failure is reported separately from a successful current-position save.

Both portals show `Retry GPS`. Location permission denial, unavailable positioning, timeouts, HTTPS requirements, expired sessions, and save failures have distinct messages. Phone location being enabled alone does not guarantee that the browser has granted this site's location permission. A real device must open the updated portal over HTTPS (localhost is usable on the same development computer); a production phone running an older deployment does not execute localhost changes.

Apply `supabase/migrations/20261203190000_driver_network_presence.sql` before enabling the feature. No existing GPS rows are modified. Without the migration, the UI explicitly reports that network location needs setup.

Both driver and waiter portals send an authenticated network check-in on opening, reconnecting, and every two minutes while visible. GPS permission is not needed. A shared account uses the same staff ID in either portal, so it appears once. Role eligibility includes assigned departments, including managers assigned driving or waiter duties. Closing the portal, losing connectivity, or browser background suspension stops check-ins; this feature cannot locate an offline phone.

The server uses HTTPS ipwho.is lookups (https://ipwhois.io/documentation). Only the request's public IP is sent to that provider. The database stores the latest estimated area, coordinates, estimate timestamp, connection timestamp, GPS availability, and a company-scoped hash of the IP. Raw IPs are not persisted in this table. Successful lookups are cached for thirty minutes per unchanged IP. Free-provider limits or outages leave any older estimate clearly timestamped; GPS work continues independently.

Vercel deployments use their trusted forwarded IP header. For another deployment, configure the reverse proxy to overwrite `X-Forwarded-For` and set `TRUST_PROXY_IP=true`. Otherwise the socket address is used. Never enable this setting on an origin exposed directly to clients that can supply that header. Localhost/private LAN addresses intentionally produce no estimate; do not geolocate the server's own public IP as the driver.

Admin tracking lists network check-ins for active drivers and waiters, including shared accounts. Route planning and driver route maps show IP estimates when no recent GPS point is available. Dashed amber area markers are estimates, never driver-position pins or GPS trail points. Estimates do not calculate travel duration, distance, arrival, or attendance.

API reads require authentication and company-scoped admin access (or the driver's own record). Writes always use the authenticated user's identity and company; client-provided driver IDs or coordinates are ignored. Browser database access is denied by grants and RLS.
