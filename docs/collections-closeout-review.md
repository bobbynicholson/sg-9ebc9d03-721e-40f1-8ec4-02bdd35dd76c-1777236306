# Collections and order closeout: local review

## What changed
- Existing quote/order creation and driver pickup / return steps stay intact. The Collections panel in Delivery assignments shows scheduled same-day and later pickup trips, driver requests, and delivered orders with equipment still out but no trip on record. For a missing trip, the order links to the existing booking control.
- A driver can request a new pickup time. The company admin can approve it, override it with a new time, and reassign the driver. The existing time remains active until approved. Route suggestions compare known venue coordinates (within 5 km) or identical venue addresses; these are not drive-time or availability guarantees.
- An approved change updates the existing assignment, pending cleaning handover (estimated one hour after the latest open pickup), and audit history together. The operation notifies dispatch/admin, assigned drivers and cleaning staff. It does not send a separate client rescheduling email.
- The overdue driver and cleaning reminders exclude completed/cancelled orders. An outstanding pickup on a completed order remains visible in Collections without reopening the order.
- Manual force-close saves a snapshot of recorded delivery, collection, return, prep and cleaning evidence; it does not block closure. Open the completed order timeline and choose View closeout report. Older and automatically closed orders do not have retroactive snapshots for this release.

## Test before approving
1. Use a local or staging database only. Apply `20261204183000_collection_rescheduling.sql` there, not to production. Use sample orders and disable any live notification or email transport.
For the Driver / Waiter / Client selector, also apply `20261205100000_sync_order_collection_schedule.sql` and `20261205160000_equipment_return_reassignment.sql` to the same isolated test database. Under Reschedule, choose Driver to keep or replace the driver, Waiter to select someone from the active waiter roster (without changing event staffing), or Client to record who will return it. Try the same choices as the assigned driver: a request must leave the old trip alone until dispatch approves. Verify the return time in both Collections and Order Details. Waiter and client returns replace a single unstarted pickup; orders with multiple pickup trips must be handled separately. Staff Preview cannot submit requests.

2. Deliver an order with same-day equipment pickup and another with a later pickup. In Admin → Delivery assignments → Equipment collections, confirm their trip dates and drivers. Verify that an order with equipment still out and no trip links to the existing booking control.
3. As the assigned driver, request a future time. Confirm nothing moves before approval. As admin, approve it or choose another time and driver. Check dispatch/date, the driver's trip, cleaning expectation and audit history. Confirm that an old reminder does not announce the abandoned time and that event date/time is unchanged.
4. Start a pickup and confirm it cannot be moved. Confirm a different company's user cannot view or change the collection.
5. Force-close an order while its pickup is open. Confirm it stays closed, the report continues to show the open pickup, and the normal overdue notification does not recur. Verify an active order with equipment out still receives the appropriate reminder.
6. Complete a regular pickup and equipment handoff, and spot-check quote creation, order conversion, and delivery workflows.

No commit, push or deployment until Raj has reviewed and explicitly approved.
