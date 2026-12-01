"""Generate voice-over MP3s and synchronized SRT captions for CateringMS tutorials.

Uses the same Edge neural voice as the existing Juniper & Ember workflow video.
It does not create product screenshots or finished tutorial videos.
"""

from __future__ import annotations

import asyncio
import re
import textwrap
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent
EPISODES = [
    {
        "number": 1,
        "slug": "workspace-ready",
        "title": "Get the workspace ready for quotes",
        "script": """Welcome to CateringMS. In this tutorial, we’ll prepare a workspace so the team is ready to build accurate quotes. We’re using the fictional Juniper & Ember Catering preview account; the example details are illustrative.

Start by reviewing the menu catalogue. Check that each item has a clear name, useful description, and the current price your business intends to quote. Review packages as well, and confirm that the included items and package prices match your current offering. Keep the catalogue focused on what the team actually sells.

Next, review the team access area. Invite the people who need to work in this workspace, using their correct work details. Choose each person’s role from the options available in your account. Give them the access they need for their work, and check that administrative access is limited to the people responsible for workspace setup.

Before finishing, review the saved catalogue and team list. Check spelling, prices, package contents, and access. The workspace is ready for quotes when the team can select the right offering and each teammate has suitable access.

That’s the setup step. In the next tutorial, we’ll use the prepared workspace to create and send a first quote."""
    },
    {
        "number": 2,
        "slug": "create-first-quote",
        "title": "Create and send your first quote",
        "script": """In this tutorial, we’ll take an enquiry and prepare a quote to send to the client. We’re using an illustrative Juniper & Ember Catering event in the fictional preview account.

Open the enquiry you’re working on and confirm you have the right client and event. Enter the event details shown in the account, including the date, venue, guest count, and any requirements the client has shared. Check the details against the original enquiry before moving on.

Build the quote from the relevant menu items or package in your workspace catalogue. Review quantities and pricing carefully. If the event includes multiple sittings, check the agreed schedule and guest allocation shown for each sitting, and confirm the total matches the booking.

Before sending, read the quote as the client will see it. Check the event details, selected offering, quantities, prices, and any notes. Correct anything that is incomplete or unclear. When everything is ready, use the available send action and check that the product shows the quote in its sent state.

The quote has now been prepared and sent. The next tutorial covers what the client sees when they review it."""
    },
    {
        "number": 3,
        "slug": "review-and-accept-quote",
        "title": "Review and accept a quote",
        "script": """This tutorial shows the client side of a CateringMS quote. We’ll review the event and price details, then look at the choices available before confirming.

Open the quote using the link or client access provided to you. Check that the event date, venue, guest count, and service details match what you requested. Read the menu or package information and review the prices and any notes carefully. If something does not look right, pause and contact the catering team through the option shown.

If you need a change, use the request-change option available on the quote and explain what should be updated. Keep the request specific, such as the detail that needs attention. The catering team can then review it and provide an updated quote if needed.

If the details are correct and you’re ready to proceed, choose the accept action shown on the quote. Read any confirmation before submitting. Then check the page for the product’s confirmation state so you know the response was recorded.

You’ve now seen how to review a quote and choose the next step. The team’s next tutorial covers managing the booking after acceptance."""
    },
    {
        "number": 4,
        "slug": "manage-accepted-booking",
        "title": "Manage the accepted booking",
        "script": """In this tutorial, we’ll follow an accepted booking, record a verified update, and keep communication with the event. The Juniper & Ember Catering details are illustrative.

Find the accepted booking in the staff workspace and open it. First, confirm you have the right event. Review the client, event date, venue, guest count, selected offering, and current booking status. If the event has multiple sittings, check each sitting’s service time and guest allocation against the agreed plan.

When new information arrives, identify which booking detail it affects. Use the product’s available update controls and enter only information confirmed by the client or team. Review the change before saving. If the product asks you to confirm whether the client should be notified, read that choice carefully and follow your team’s process.

Keep event-related communication with the booking using the communication history available in the product. Check the context before replying, and make sure any message is accurate and appropriate for the client. After an update or message, review the booking again to confirm what was saved and what the product shows.

That keeps the accepted event and its updates together. Next, we’ll look at invoices and recorded payment status."""
    },
    {
        "number": 5,
        "slug": "invoices-and-payments",
        "title": "Send invoices and track payments",
        "script": """This tutorial covers invoices and payment status for a booked event. We’ll use the product’s recorded information and avoid treating a pending payment as received.

Open the correct booking and review its invoice area. Check the client, event, amount, due date, and invoice type before sending. If your team uses a deposit followed by a balance invoice, confirm the amount and schedule against the booking terms. Use the available invoice action and check the product’s status afterward.

To track a payment, review the status labels and transaction details shown on the event. A due or pending state means the payment is not recorded as received. Treat a payment as recorded only when the product shows a completed payment or a matching transaction entry.

Where online payments are connected, the client may have an online payment option displayed. Follow only the options enabled in your account. If payment is made by EFT, record or reconcile it using the process available to your staff, then verify the product shows the resulting status. Do not mark an invoice paid based on a promise or an unverified receipt.

You’ve now seen how to issue an invoice and read its payment state. Next, we’ll plan the day from the manager dashboard."""
    },
    {
        "number": 6,
        "slug": "manager-dashboard",
        "title": "Plan the day from the manager dashboard",
        "script": """In this tutorial, we’ll use the manager’s dashboard and calendar to review today’s work, find follow-ups, and act on an exception.

Open the manager view and set the date to the day you’re planning. Review the events and work shown for that day. Check the time, venue, client, and current status for each item you need to coordinate. For events with multiple sittings, review the sitting schedule as well as the overall booking.

Next, look for follow-ups that need attention. Open one item and read its context before choosing an action. Decide whether it needs a response, an assignment, or another next step supported by the product. Make the update and check that it appears in the correct place afterward.

Now review an exception, such as a missing detail or an item flagged for attention in the current view. Open the underlying event, confirm what is actually missing, and assign or take the next action using the available controls. Avoid treating an alert as resolved until the product shows the updated state.

Finish by scanning the day again. You should know which work is on track and what still needs attention. Next, we’ll focus on the kitchen’s preparation workflow."""
    },
    {
        "number": 7,
        "slug": "kitchen-prep",
        "title": "Run kitchen prep",
        "script": """This tutorial follows a kitchen team member from the schedule to a preparation update. The event details in this Juniper & Ember preview are illustrative.

Open the kitchen schedule and find the assigned event. Check the event date and service time, and confirm you have the correct booking. If the booking has multiple sittings or batches, review the timing and allocation for the work assigned to you.

Open the relevant kitchen ticket. Read the items, quantities, preparation instructions, and packing notes shown there. Check any dietary or timing details carefully, and raise unclear instructions with the team before production. Use the product information as the source of truth for this job.

As work progresses, update the production status using the state available in your view. Make the update at the stage your team actually reached. Review the ticket afterward to confirm the change appears. If an item is incomplete or blocked, use the product’s available process to flag it rather than marking it finished.

Before leaving the ticket, check the instructions and status once more so the next team member can see the current progress. That completes the kitchen overview. Next, we’ll turn upcoming demand into a shopping and stock workflow."""
    },
    {
        "number": 8,
        "slug": "shopping-and-stock",
        "title": "Handle shopping and stock",
        "script": """In this tutorial, we’ll review upcoming kitchen demand, prepare a buy list, work with supplier information, and record stock when it arrives.

Open the shopping or demand view available to your team and choose the period you’re preparing for. Review the required ingredients and quantities across the upcoming work. Check the event dates and any sitting-specific packing or timing instructions that affect what must be ready.

Prepare or review the buy list using the product’s available controls. Compare each required quantity with stock your team has actually recorded. An ingredient appearing on a recipe or order does not mean it is already in stock. Check the item and quantity before using supplier details to plan a purchase.

Review the supplier associated with each item using the information available in your workspace. Follow your organization’s purchasing process to place the order. Keep the distinction clear between items planned for purchase, items ordered, and items physically received.

When stock arrives, check it against the purchase and record the received quantity using the product’s receiving workflow. Verify the updated record afterward. This keeps kitchen demand and recorded stock aligned. Next, we’ll prepare dispatch for an event."""
    },
    {
        "number": 9,
        "slug": "plan-dispatch",
        "title": "Plan dispatch",
        "script": """This tutorial shows a dispatch coordinator how to review delivery work, assign it using the available controls, and prepare a clear handoff.

Open the dispatch view and find the illustrative Juniper & Ember event awaiting delivery planning. Confirm the event date, destination, delivery time, contact details, and the items or instructions that the driver needs. If there are multiple sittings or separate dispatches, check each one independently.

Choose a driver and route using the options available in your account. Before saving, check that the assignment fits the delivery time and the driver’s work shown in the product. Review the destination and delivery notes for completeness. If something is missing, resolve it with the team before the handoff.

After saving the assignment, reopen or review the dispatch details. Confirm the product shows the intended driver, route, time, and event instructions. Prepare the handoff using the details your driver needs, while keeping client or staff information limited to what is required for the delivery.

The dispatch plan is ready when the assignment and handoff details are clear in the product. The next tutorial follows the driver completing assigned work."""
    },
    {
        "number": 10,
        "slug": "driver-delivery",
        "title": "Complete a driver delivery",
        "script": """In this tutorial, we’ll follow a driver opening assigned work, checking the delivery details, and updating progress.

Open your driver view and find the delivery assigned to you. Confirm the event and delivery time before you set out. Review the destination and instructions shown in the product. If you see conflicting or incomplete information, contact the dispatch team using your organization’s normal process.

Check the items and handoff notes relevant to your delivery. Keep the booking’s event and sitting details in mind when the product shows more than one delivery or service time. Use only the information available to your driver role.

As the delivery progresses, update the status at the stage you actually reached, using the options shown in your view. At the destination, follow the handoff instructions and record the final delivery or tracking state supported by the product. Do not mark the delivery complete before the handoff is done.

Review the event afterward to confirm your progress update was recorded. That keeps dispatch and the rest of the team informed. Next, we’ll look at the waiter’s event-service workflow."""
    },
    {
        "number": 11,
        "slug": "waiter-event-service",
        "title": "Run event service as a waiter",
        "script": """This tutorial shows a waiter how to check the service schedule, open an assigned job, review instructions, and keep progress current.

Open the service schedule in your staff view and find your assigned event. Confirm the date, venue, start time, and the service work assigned to you. If the event has multiple sittings, check the time and guest allocation for the sitting you’re covering.

Open the event job and read the service instructions. Review the menu or service details and any setup notes shown for your role. If an instruction is unclear or something important is missing, contact the event lead before proceeding.

As you complete the work, update progress using the states available in the product. Keep each update aligned with the work actually done, so the manager and other teams can rely on the schedule. Recheck the job after updating to confirm the current status is visible.

When your part of the service is complete, follow the handover process shown by your team. This concludes the waiter workflow. The next tutorial covers cleaning and equipment close-out."""
    },
    {
        "number": 12,
        "slug": "cleaning-equipment-closeout",
        "title": "Close out cleaning and equipment",
        "script": """In this tutorial, we’ll find assigned cleaning work, check equipment details, record a handover or return, and report damage when needed.

Open the cleaning or equipment work assigned to your team. Confirm the event and review the return or collection plan shown in the product. Check the equipment details and handover notes before you begin. If the plan has separate sittings or collections, follow the relevant time and allocation.

When equipment is handed over or returned, record the action using the available product controls. Check the quantity and condition against what was actually received. Do not treat equipment listed on an event as owned stock or as returned until the product records that state.

Complete the cleaning task after the work has been done and record any damage or missing items through the available process. Add clear, factual details so the team can follow up. Review the event again to confirm the handover, return, cleaning, or damage status is saved correctly.

That completes the close-out workflow. Next, we’ll look at what a client can find in the portal after booking."""
    },
    {
        "number": 13,
        "slug": "client-portal-after-booking",
        "title": "Use the client portal after booking",
        "script": """This tutorial shows a client where to find booking updates and post-booking information in the CateringMS portal. We’re using illustrative Juniper & Ember Catering details.

Open the client portal using the access provided by your catering team. Find your accepted booking and check the event date, venue, service details, and current status. If the event includes multiple sittings, review the agreed schedule shown for your booking.

Open the booking information available to you and look for updates from the catering team. Check the notifications area for new messages or changes. If you need clarification, use the client communication option shown in the portal and include the event detail you’re asking about.

If invoices are available in your portal, open the relevant document and review its amount and due information. The portal’s payment status reflects what is recorded by the business; contact the team if you have made a payment that is not yet reflected.

If the portal offers a feedback option for this booking, you can use it to share your experience. Only submit feedback when you are ready. You now know where to find the main post-booking information in the client portal."""
    },
]


def timestamp_srt(seconds: float) -> str:
    millis = round(seconds * 1000)
    hours, millis = divmod(millis, 3_600_000)
    minutes, millis = divmod(millis, 60_000)
    secs, millis = divmod(millis, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02},{millis:03}"


def make_caption_blocks(words: list[tuple[float, float, str]]) -> list[str]:
    blocks: list[str] = []
    current: list[tuple[float, float, str]] = []

    def flush() -> None:
        if not current:
            return
        start = current[0][0]
        end = max(current[-1][1], start + 0.35)
        line = " ".join(item[2] for item in current)
        wrapped = textwrap.wrap(line, width=48, break_long_words=False)
        blocks.append(
            f"{len(blocks) + 1}\n{timestamp_srt(start)} --> {timestamp_srt(end)}\n"
            + "\n".join(wrapped)
            + "\n"
        )
        current.clear()

    for start, end, word in words:
        if current and (
            len(current) >= 8
            or len(" ".join(item[2] for item in current)) + len(word) + 1 > 48
            or re.search(r"[.!?][\"')\]]?$", current[-1][2])
        ):
            flush()
        current.append((start, end, word))
    flush()
    return blocks


async def generate(episode: dict) -> tuple[str, float]:
    folder = ROOT / "episodes" / f"{episode['number']:02d}-{episode['slug']}"
    folder.mkdir(parents=True, exist_ok=True)
    voice_path = folder / "voiceover.mp3"
    (folder / "narration.txt").write_text(episode["script"].strip() + "\n", encoding="utf-8")
    caption_path = folder / "captions.srt"
    if voice_path.is_file() and voice_path.stat().st_size > 50_000 and caption_path.is_file():
        times = re.findall(r"-->\s+\d{2}:\d{2}:\d{2},\d{3}", caption_path.read_text(encoding="utf-8"))
        if times:
            last = re.search(r"\d{2}:(\d{2}):(\d{2}),(\d{3})$", times[-1])
            if last:
                minutes, seconds, millis = map(int, last.groups())
                return str(voice_path.relative_to(ROOT)), minutes * 60 + seconds + millis / 1000

    communicate = edge_tts.Communicate(
        episode["script"].strip(),
        "en-ZA-LeahNeural",
        rate="-5%",
        boundary="WordBoundary",
    )
    boundaries: list[tuple[float, float, str]] = []
    with voice_path.open("wb") as audio_file:
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_file.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                start = chunk["offset"] / 10_000_000
                duration = chunk["duration"] / 10_000_000
                boundaries.append((start, start + duration, chunk["text"]))

    if not boundaries or voice_path.stat().st_size == 0:
        raise RuntimeError(f"No voice-over audio or word timings generated for {episode['title']}")
    caption_path.write_text(
        "\n".join(make_caption_blocks(boundaries)), encoding="utf-8"
    )
    duration = max(end for _, end, _ in boundaries)
    return str(voice_path.relative_to(ROOT)), duration


async def main() -> None:
    results = []
    for episode in EPISODES:
        for attempt in range(3):
            try:
                results.append(await asyncio.wait_for(generate(episode), timeout=35))
                print(f"Ready: {episode['number']:02d} {episode['title']}")
                break
            except Exception:
                if attempt == 2:
                    raise
                await asyncio.sleep(1.5 * (attempt + 1))
    lines = [
        "# Production status",
        "",
        "The supplied INTRODUCTION.mp4 is preserved as the series reference. All 13 draft narrations, matching voice-over MP3s, and word-timed SRT caption files have been generated.",
        "",
        "The narration and captions are production-ready drafts. Record the current CateringMS interface for each episode and verify on-screen labels, permissions, status names, and steps before rendering final MP4s. No product screens have been simulated.",
        "",
        "| # | Episode | Voice-over | Duration | Screen capture |",
        "|---:|---|---|---:|---|",
    ]
    for episode, (voice_path, duration) in zip(EPISODES, results):
        lines.append(
            f"| {episode['number']} | {episode['title']} | {voice_path} | "
            f"{int(duration // 60)}:{int(duration % 60):02d} | Needed |"
        )
    lines.extend(
        [
            "",
            "## Brand and demo account",
            "",
            "CateringMS is the software brand. Juniper & Ember Catering is the fictional preview company used for continuity. Keep business and event details illustrative.",
            "",
            "## Final MP4 requirement",
            "",
            "Each episode still needs a genuine screen recording of the corresponding workflow in the current product. The source overview video does not contain the detailed interactions required for these tutorials, so it is not reused as substitute footage.",
        ]
    )
    (ROOT / "PRODUCTION_STATUS.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Generated {len(EPISODES)} narration scripts, voice tracks, and caption files.")


if __name__ == "__main__":
    asyncio.run(main())
