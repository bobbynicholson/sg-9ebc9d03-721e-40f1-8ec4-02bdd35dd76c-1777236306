// The numbered tutorials mirror the approved CateringMS training collection.
type Tutorial = readonly [id: string, title: string, duration: string, description: string, keywords: string];

export const TUTORIAL_SECTIONS = [
  [
    "start",
    "Start here",
    "Set up your workspace and see how the pieces fit.",
    [
      [
        "00-introduction",
        "Introduction to CateringMS",
        "1:42",
        "Follow one catering job from the first enquiry through to delivery and the client portal.",
        "overview tour onboarding"
      ],
      [
        "01-set-up-menu-and-team",
        "Set up your menu and team",
        "4:21",
        "Add menu items and pricing, then get your team into the right workspaces.",
        "admin setup invite roles"
      ],
      [
        "02-whatsapp-and-consent",
        "Set up WhatsApp and consent",
        "3:10",
        "See how WhatsApp messaging and customer consent fit into your workflow.",
        "admin notifications communication opt in"
      ]
    ]
  ],
  [
    "sales",
    "Enquiries, quotes and bookings",
    "Take a client from their first enquiry to a confirmed booking.",
    [
      [
        "03-capture-an-enquiry",
        "Capture an enquiry",
        "1:39",
        "Record the client's event details and get the enquiry ready for follow-up.",
        "leads admin sales new event"
      ],
      [
        "04-lead-follow-up",
        "Follow up with a lead",
        "4:24",
        "Track pending leads and follow up without losing the enquiry history.",
        "sales reminders pipeline"
      ],
      [
        "05-build-and-send-a-quote",
        "Build and send a quote",
        "1:58",
        "Turn an enquiry into a quote, review the details and send it to your client.",
        "admin quotation proposal estimate"
      ],
      [
        "06-quote-options-and-emails",
        "Manage quote options and emails",
        "1:34",
        "Present options on a quote and review the messages a client receives.",
        "sales email pricing packages"
      ],
      [
        "07-client-review-and-acceptance",
        "Review and accept a quote",
        "1:40",
        "See how the client reviews a quote and confirms their choice.",
        "client approval proposal"
      ],
      [
        "08-client-requested-booking-changes",
        "Handle client-requested changes",
        "2:25",
        "Review a client's request and keep the booking details up to date.",
        "reschedule edit booking customer"
      ],
      [
        "09-manage-a-confirmed-booking",
        "Manage a confirmed booking",
        "1:57",
        "Review the order and keep the event details together after confirmation.",
        "admin event order calendar deposit"
      ]
    ]
  ],
  [
    "finance",
    "Invoices and payments",
    "Keep track of what is due, paid and ready for review.",
    [
      [
        "10-invoices-and-recorded-payments",
        "Invoices and recorded payments",
        "1:47",
        "Review an invoice and see how a payment is recorded against a booking.",
        "finance deposit billing balance accounting"
      ],
      [
        "11-payment-rules-and-financial-review",
        "Payment rules and financial review",
        "4:41",
        "Review payment settings and check the financial status of your events.",
        "finance admin accounting billing"
      ]
    ]
  ],
  [
    "operations",
    "Daily planning, kitchen and shopping",
    "Plan the day, prepare the food and keep stock organised.",
    [
      [
        "12-plan-the-day-and-priorities",
        "Plan the day and set priorities",
        "1:42",
        "Review what is due and prioritise the work your team needs to do.",
        "manager schedule deadlines workload"
      ],
      [
        "13-kitchen-prep-and-handover",
        "Kitchen prep and handover",
        "1:51",
        "Check preparation details and pass the job to the next team.",
        "chef ingredients recipes prep list"
      ],
      [
        "14-buy-ingredients-and-check-stock",
        "Buy ingredients and check stock",
        "1:41",
        "Review what to buy and use current stock to plan your shopping.",
        "shopping inventory procurement shopper"
      ],
      [
        "15-suppliers-and-receipts",
        "Manage suppliers and receipts",
        "1:54",
        "Keep purchase details, suppliers and receipts together.",
        "shopping vendors procurement stock"
      ]
    ]
  ],
  [
    "delivery",
    "Dispatch, delivery and service",
    "Move a job from dispatch to the venue and hand it over.",
    [
      [
        "16-assign-deliveries-and-plan-dispatch",
        "Assign deliveries and plan dispatch",
        "1:34",
        "Assign a driver and review the delivery plan before the job goes out.",
        "route driver loading logistics"
      ],
      [
        "17-driver-delivery-and-proof",
        "Complete a delivery and record proof",
        "2:05",
        "See the driver's delivery workflow and how they record the handoff.",
        "driver route courier proof of delivery photo"
      ],
      [
        "18-event-service-and-handover",
        "Event service and handover",
        "1:46",
        "Review event instructions and record the service handover.",
        "venue service team milestone"
      ]
    ]
  ],
  [
    "closeout",
    "Returns, payroll and follow-up",
    "Close out the job and prepare for the next event.",
    [
      [
        "19-equipment-returns-and-cleaning-tasks",
        "Equipment returns and cleaning tasks",
        "1:40",
        "Check what came back and track what the cleaning team needs to do.",
        "cleaner returns dirty damaged tools"
      ],
      [
        "20-wash-equipment-and-restore-stock",
        "Wash equipment and restore stock",
        "1:46",
        "Record cleaned equipment and return it to available stock.",
        "cleaning inventory wash check in"
      ],
      [
        "21-hours-and-payroll-review",
        "Hours and payroll review",
        "1:44",
        "Review recorded hours before preparing payroll.",
        "manager staff time timesheets clock in"
      ],
      [
        "22-post-event-feedback",
        "Ask for post-event feedback",
        "1:33",
        "Follow up after a booking and see the feedback process.",
        "review customer satisfaction close event"
      ]
    ]
  ],
  [
    "client",
    "Client portal",
    "See the booking from your client's side.",
    [
      [
        "23-client-bookings-tracking-and-billing",
        "Client bookings, tracking and billing",
        "1:45",
        "See how clients track a booking and check their billing details.",
        "customer portal status invoices payments"
      ]
    ]
  ]
] as const satisfies readonly (readonly [
  id: string,
  title: string,
  description: string,
  tutorials: readonly Tutorial[],
])[];

export type { Tutorial };
export const TUTORIAL_COUNT = TUTORIAL_SECTIONS.reduce((count, section) => count + section[3].length, 0);
export const tutorialAsset = (id: string, format: "mp4" | "jpg" | "vtt") =>
  id === "00-introduction" && format === "mp4"
    ? "/page/marketing/product-tour.mp4"
    : `/page/marketing/how-to/${id}.${format}`;

export const TUTORIAL_ROLES = ["Admin", "Manager", "Kitchen", "Shopping", "Dispatch", "Driver", "Service", "Cleaning", "Client"] as const;
export const TUTORIAL_DETAILS: Record<string, { roles: readonly string[]; steps: readonly string[] }> = {
  "00-introduction": {
    "roles": [],
    "steps": [
      "Capture the event brief and build a quote from the enquiry.",
      "After acceptance, confirm booking details and track the invoice and balance.",
      "Hand off to the operations team and keep the client updated."
    ]
  },
  "01-set-up-menu-and-team": {
    "roles": [
      "Admin"
    ],
    "steps": [
      "Set up your menu categories, items and prices.",
      "Open Team, then Users and roles, and choose Invite staff.",
      "Check the email, assigned role and portal before sending the invite."
    ]
  },
  "02-whatsapp-and-consent": {
    "roles": [
      "Admin"
    ],
    "steps": [
      "Open the WhatsApp settings and review the customer consent options.",
      "In the message library, open a template such as New enquiry reply.",
      "Check the placeholders and sample preview before using the message."
    ]
  },
  "03-capture-an-enquiry": {
    "roles": [
      "Admin"
    ],
    "steps": [
      "Open a new lead and enter the confirmed contact details.",
      "Record the event type, guest count, venue, date and any dietary notes.",
      "Check availability and save the enquiry without promising a booking."
    ]
  },
  "04-lead-follow-up": {
    "roles": [
      "Admin"
    ],
    "steps": [
      "Open the lead and review the brief and current status.",
      "Choose the appropriate reply, such as Email lead or Outside service area.",
      "Check the recipient and draft before sending, or start a quote if ready."
    ]
  },
  "05-build-and-send-a-quote": {
    "roles": [
      "Admin"
    ],
    "steps": [
      "Select New quote and verify the client's email and event details.",
      "Add menu items and check quantities, pricing, tax and delivery.",
      "Review the requested first payment and send the quote when ready."
    ]
  },
  "06-quote-options-and-emails": {
    "roles": [
      "Admin"
    ],
    "steps": [
      "Open Quotes and compare the offer with the event brief.",
      "Open New quote email in Email templates.",
      "Preview one or two options and check that each has the right details and link."
    ]
  },
  "07-client-review-and-acceptance": {
    "roles": [
      "Client",
      "Admin"
    ],
    "steps": [
      "Open the quote from the client's email and confirm the event details.",
      "Review the menu, total and first-payment terms.",
      "Ask the caterer to resolve any questions before accepting."
    ]
  },
  "08-client-requested-booking-changes": {
    "roles": [
      "Client",
      "Admin"
    ],
    "steps": [
      "Open the booking and select Request a change. Use Postpone for a new date.",
      "Update the relevant details and review the revised estimate.",
      "Submit the request and wait for the caterer to review it."
    ]
  },
  "09-manage-a-confirmed-booking": {
    "roles": [
      "Admin",
      "Manager"
    ],
    "steps": [
      "Open the confirmed booking in Orders and review the event details.",
      "Compare any requested amendment with the current booking before approving.",
      "Check the operational roles, Finance and History separately."
    ]
  },
  "10-invoices-and-recorded-payments": {
    "roles": [
      "Admin",
      "Manager"
    ],
    "steps": [
      "Open the invoice and verify the client, due date and balance.",
      "Review the recipient and message before sending the invoice.",
      "Record only funds actually received and check the remaining balance."
    ]
  },
  "11-payment-rules-and-financial-review": {
    "roles": [
      "Admin",
      "Manager"
    ],
    "steps": [
      "Review payment settings and check what the booking terms require.",
      "Confirm the invoice and customer before recording money received.",
      "Check the amount, method, date and reference against the payment evidence."
    ]
  },
  "12-plan-the-day-and-priorities": {
    "roles": [
      "Manager",
      "Admin"
    ],
    "steps": [
      "Open the dashboard and review today's events and work in progress.",
      "Expand Needs attention and check shortages, follow-ups and dispatch gaps.",
      "Open Upcoming work and team, then act in the relevant booking or module."
    ]
  },
  "13-kitchen-prep-and-handover": {
    "roles": [
      "Kitchen"
    ],
    "steps": [
      "Open Prep list and check quantities, dietary notes and instructions.",
      "Switch to By ingredient to identify shortages and create a shopping list.",
      "Record prep completion and handover as separate steps."
    ]
  },
  "14-buy-ingredients-and-check-stock": {
    "roles": [
      "Shopping",
      "Kitchen"
    ],
    "steps": [
      "Open Buy list and review required quantities and available stock.",
      "Check the item, quantity and unit before recording a purchase.",
      "Verify that the resulting stock reflects what arrived."
    ]
  },
  "15-suppliers-and-receipts": {
    "roles": [
      "Shopping",
      "Admin"
    ],
    "steps": [
      "Verify the supplier name and contact details in Suppliers.",
      "Upload a clear receipt and review the extracted lines and totals.",
      "Confirm the quantities and figures before receiving stock."
    ]
  },
  "16-assign-deliveries-and-plan-dispatch": {
    "roles": [
      "Dispatch"
    ],
    "steps": [
      "Open Dispatch and check the venue, event time and driver coverage.",
      "Choose Assign driver and select the appropriate available driver.",
      "Confirm the assignment and check the updated queue and run sheet."
    ]
  },
  "17-driver-delivery-and-proof": {
    "roles": [
      "Driver"
    ],
    "steps": [
      "Open the assignment and check collection time, address and handover instructions.",
      "Record your progress and confirm the kitchen pickup before leaving.",
      "At the venue, record the handoff and capture delivery proof."
    ]
  },
  "18-event-service-and-handover": {
    "roles": [
      "Service"
    ],
    "steps": [
      "Open Service today, review the event and clock in.",
      "Record arrival, setup and other milestones as they happen.",
      "Leave a clear work note and handover for the next team."
    ]
  },
  "19-equipment-returns-and-cleaning-tasks": {
    "roles": [
      "Cleaning"
    ],
    "steps": [
      "Review the assigned cleaning task and start it when work begins.",
      "Mark the task Done with a completion note.",
      "Record returned equipment counts separately and check whether washing is still required."
    ]
  },
  "20-wash-equipment-and-restore-stock": {
    "roles": [
      "Cleaning"
    ],
    "steps": [
      "Open the cleaning queue and verify the equipment, quantity and method.",
      "Start the job, wash the equipment and check its condition.",
      "Complete the job and verify the equipment is available in stock again."
    ]
  },
  "21-hours-and-payroll-review": {
    "roles": [
      "Admin",
      "Manager"
    ],
    "steps": [
      "Check the staff member's pay model and rate.",
      "Open Wages and choose the correct period.",
      "Review the recorded shifts and gross amount before treating them as ready for payroll."
    ]
  },
  "22-post-event-feedback": {
    "roles": [
      "Admin",
      "Manager"
    ],
    "steps": [
      "Open Reviews and check the event and client feedback.",
      "Use Needs follow-up to find feedback that requires a response.",
      "Contact the client through the appropriate channel before marking the issue handled."
    ]
  },
  "23-client-bookings-tracking-and-billing": {
    "roles": [
      "Client"
    ],
    "steps": [
      "Open Bookings and choose View details to review the event.",
      "Use Live tracking during an active delivery to check its status.",
      "Open Billing to review invoices and recorded payments."
    ]
  }
};
