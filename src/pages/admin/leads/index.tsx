import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useFuzzyItems } from "@/hooks/useFuzzySearch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Plus, Phone, Mail, MapPin, Banknote, TrendingUp, FileText, ShoppingCart, UserCheck, Clock, Trash2, Send, MailQuestion, RefreshCw, ChevronDown, Download, Eye, EyeOff, MoreHorizontal } from "lucide-react";
import { ConvertLeadDialog } from "@/components/admin/leads/ConvertLeadDialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { formatLocalDate } from "@/lib/localFormat";
import { formatZAR } from "@/lib/formatters";
import { toLocalISO } from "@/lib/localDate";
import { resolveTemplateSync } from "@/services/messageTemplateService";
import { ComposeDrawerHost } from "@/components/messaging/ComposeDrawerHost";
import { MessageComposer } from "@/components/messaging/MessageComposer";
import { LeadWhatsAppButton } from "@/components/messaging/WorkflowWhatsAppButtons";
import { WhatsAppTemplateSend } from "@/components/messaging/WhatsAppTemplateSend";
import { ClientEmailDrawer } from "@/components/messaging/ClientEmailDrawer";
import { useToast } from "@/hooks/use-toast";
import { AdminNav } from "@/components/admin/AdminNav";
import { Footer } from "@/components/Footer";
import { NoIndexMeta } from "@/components/NoIndexMeta";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useAuth } from "@/contexts/AuthContext";
import { useRegionFilter } from "@/contexts/RegionFilterContext";
import { RegionBadge } from "@/components/admin/RegionBadge";
import { LazyChatBot as ChatBot } from "@/components/chatbot/LazyChatBot";
import { leadService } from "@/services/leadService";
import { supabase } from "@/integrations/supabase/client";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { UserRole } from "@/types/app";
import { useTenantHref } from "@/lib/tenantUrl";
import { buildPublicQuoteUrl } from "@/lib/customerLinks";
import { staffOrderHref } from "@/lib/orderUrls";
import { PageWorkbench, PortalCard, PortalCardHeader, PortalHeader, PortalShell, StatTile } from "@/components/portal/ui";
import { AdminControlGroup, AdminFilterChip, AdminSearchField } from "@/components/admin/AdminControlSurface";
import { BulkDeleteConfirmDialog, BulkDeleteToolbar, useVisibleBulkSelection } from "@/components/admin/BulkDeleteControls";

// Per-lead provenance summary - which quotes/orders/clients have
// been spawned from this lead. Surfaced on the row so the catering
// team sees at a glance whether the lead is still "in the funnel" or
// already converted downstream.
/**
 * Slimmed-down quote shape we keep in memory for each lead. We only
 * need enough to label the picker (number, name, status, total, date)
 * and to route on click (id). Caterers routinely send 2+ alternate
 * quotes to the same lead - "buffet vs plated", "100 vs 150 guests" -
 * so the multi-quote picker is the standard case, not the edge case.
 */
interface LeadQuoteSummary {
  id: string;
  number: string | null;
  name: string | null;
  status: string | null;
  total: number | null;
  createdAt: string | null;
  publicToken: string | null;
}

/**
 * Format a quote summary into the picker label. We lead with the
 * quote_number when we have one (operators recognise "Q-0042" faster
 * than a name), then a status pill and the rand total. Nothing fancy,
 * just enough to pick the right one when there are 2 or 3 alternates.
 */
function formatQuoteLabel(q: LeadQuoteSummary): string {
  const head = q.number || q.name || "Quote";
  // formatZAR is the display source of truth for money strings.
  const total = typeof q.total === "number" && q.total > 0
    ? formatZAR(q.total, { decimals: 0 })
    : null;
  const status = q.status ? q.status.replace(/_/g, " ") : null;
  return [head, status, total].filter(Boolean).join(" · ");
}

/**
 * Wave 70.32 - maps the linked order's status to a short pill label
 * + colour tone for the "this lead converted" pill on lead rows.
 * Previously the pill said a blanket "booked" no matter what state
 * the order was in - misleading when the order was still pending
 * or cancelled.
 */
function orderStatusBadge(status: string | null | undefined): { label: string; classes: string } | null {
  if (!status) return null;
  const s = status.toLowerCase();
  if (s === "pending" || s === "draft" || s === "quote") {
    return { label: "Pending", classes: "text-amber-700 border-amber-200 bg-amber-50" };
  }
  if (s === "cancelled" || s === "declined" || s === "rejected") {
    return { label: "Cancelled", classes: "text-rose-700 border-rose-200 bg-rose-50" };
  }
  // Command-centre colour rule (2026-07-02): status pills carry
  // SEMANTIC colours, never brand paint. Success states = emerald.
  if (s === "confirmed") return { label: "Booked",    classes: "text-emerald-700 border-emerald-200 bg-emerald-50" };
  if (s === "preparing") return { label: "In prep",   classes: "text-slate-700 border-slate-200 bg-slate-50" };
  if (s === "ready")     return { label: "Ready",     classes: "text-emerald-700 border-emerald-200 bg-emerald-50" };
  if (s === "in_transit") return { label: "Driving",  classes: "text-emerald-700 border-emerald-200 bg-emerald-50" };
  if (s === "delivered") return { label: "Delivered", classes: "text-emerald-700 border-emerald-200 bg-emerald-50" };
  if (s === "completed" || s === "paid") return { label: "Completed", classes: "text-emerald-700 border-emerald-200 bg-emerald-50" };
  return { label: status[0].toUpperCase() + status.slice(1).replace(/_/g, " "), classes: "text-slate-700 border-slate-200 bg-slate-50" };
}

interface LeadLinks {
  quoteCount: number;
  /** Every quote attached to this lead, newest first. */
  quotes: LeadQuoteSummary[];
  /** Most recent quote id for this lead - used for the "View quote" chip. */
  latestQuoteId: string | null;
  latestQuoteStatus: string | null;
  /** Wave 70.82: every linked order id, across every quote attached
   *  to this lead. Pre-fix the page only tracked ONE orderId (the
   *  first converted-to-order seen) - so a client with both
   *  cancelled + live orders had their lead bucket flip to
   *  "archived" if the first walked quote happened to be the
   *  cancelled one. orderId below is the BEST (most-live) order id;
   *  orderStatus mirrors that one. */
  orderIds: string[];
  /** Best-live order id chosen from orderIds. Used by the chip
   *  math and the resolved view. */
  orderId: string | null;
  /** Status of the best-live order (or 'cancelled' if every linked
   *  order is cancelled). Was previously the first-walked order's
   *  status which lied on multi-order leads. */
  orderStatus: string | null;
  clientId: string | null;
  /**
   * Resolved event details, sourced (in priority order) from the linked
   * order, the latest quote, or the lead row itself. Drives the
   * accordion read-out so the operator sees the booked numbers, not the
   * stale enquiry guesses. `source` tells the UI which one we landed on
   * so we can show a small provenance caption.
   */
  resolved: {
    source: "order" | "quote" | "lead";
    /** Short human label for the source (order_number / quote_number / null). */
    sourceLabel: string | null;
    eventDate: string | null;
    guestCount: number | null;
    /** Best-effort event description: order.event_name -> quote.quote_name -> lead.event_type */
    eventType: string | null;
    /** Money figure: order/quote total_amount when available, else null. */
    estimatedValue: number | null;
    /** Optional venue name from the order, if it has one. */
    venueName: string | null;
  };
}

/**
 * Suggestion "kinds" map directly onto the call-to-action button on
 * each row. The labels above used to be decorative - now each kind
 * carries an explicit action so the team can act on the suggestion in
 * one click.
 */
type LeadActionKind =
  | "reply_email"      // Reply ASAP, new lead waiting
  | "touch_base"       // 2-7 days quiet, send a warm check-in
  | "follow_up"        // 7+ days quiet, urgent follow-up
  | "chase_quote"      // Quote sent, no reply
  | "send_quote"       // Lead qualified, no quote yet
  | "open_quote_draft" // Draft quote in flight, finish + send
  | "convert_to_order" // Quote accepted, no order yet
  | "winback"          // Rejected quote, soft win-back
  | "reopen"           // Lead marked lost, friendly door-open
  | "view_order";      // Already booked, just open the order

function deriveLeadSuggestion(lead: any, links: LeadLinks): {
  tone: "urgent" | "warm" | "neutral";
  label: string;
  reason: string;
  kind: LeadActionKind;
} {
  // Wave 70.89: prefer last_contacted_at over created_at for the
  // "X days quiet" math. If the operator emailed a follow-up
  // yesterday, the lead isn't "23d quiet" today - it's "1d
  // quiet". Pre-fix the column didn't exist and the suggestion
  // would keep saying the lead was going cold forever even
  // after replies. Falls back to created_at on legacy rows that
  // haven't had a follow-up sent yet.
  const lastTouch = lead.last_contacted_at
    ? new Date(lead.last_contacted_at)
    : (lead.created_at ? new Date(lead.created_at) : null);
  const ageDays = lastTouch
    ? Math.floor((Date.now() - lastTouch.getTime()) / 86_400_000)
    : 0;
  const status = (lead.status || "new") as string;

  if (links.orderId) {
    // Wave 70.32 - reason mirrors the order's real status so a
    // pending order doesn't show "Already booked" misleadingly.
    const meta = orderStatusBadge(links.orderStatus);
    const reason = meta?.label === "Booked"     ? "Already booked"
                 : meta?.label === "Pending"    ? "Order pending confirmation"
                 : meta?.label === "Cancelled"  ? "Order cancelled"
                 : meta?.label                  ? `Order ${meta.label.toLowerCase()}`
                 : "Linked to order";
    return { tone: "neutral", label: "Open order", reason, kind: "view_order" };
  }
  if (links.quoteCount > 0) {
    if (links.latestQuoteStatus === "accepted") {
      return { tone: "urgent", label: "Convert quote to order", reason: "Quote accepted, no order yet", kind: "convert_to_order" };
    }
    if (links.latestQuoteStatus === "rejected") {
      return { tone: "warm", label: "Win-back nudge", reason: "Quote was rejected", kind: "winback" };
    }
    // TIGHTEN I.75: dropped dead 'viewed' status check.
    if (links.latestQuoteStatus === "sent") {
      return { tone: "warm", label: "Chase the quote", reason: `${ageDays}d since lead came in`, kind: "chase_quote" };
    }
    return { tone: "warm", label: "Finish + send the quote", reason: "Draft quote in flight", kind: "open_quote_draft" };
  }
  if (status === "lost") {
    return { tone: "neutral", label: "Re-open with a soft note", reason: "Marked lost, circle back later", kind: "reopen" };
  }
  if (status === "qualified") {
    return { tone: "urgent", label: "Send a quote", reason: "Lead qualified, no quote yet", kind: "send_quote" };
  }
  // Wave 70.82: contacted bucket. Pre-fix contacted leads fell into
  // the default "Reply ASAP - New enquiry waiting" branch even
  // though the operator had already replied (which is what flipped
  // the status to contacted in the first place). The right next
  // move on a contacted lead is to qualify them - learn the guest
  // count / event date / budget so the quote-builder can do its
  // job - not pretend the enquiry is new.
  if (status === "contacted") {
    if (ageDays >= 7) {
      return { tone: "urgent", label: "Qualify - they've gone quiet", reason: `${ageDays}d since first reply`, kind: "follow_up" };
    }
    return { tone: "warm", label: "Qualify the brief", reason: "Already replied - now gather event details", kind: "touch_base" };
  }
  if (ageDays >= 7) {
    return { tone: "urgent", label: `Follow up, ${ageDays}d quiet`, reason: "Lead is going cold", kind: "follow_up" };
  }
  if (ageDays >= 2) {
    return { tone: "warm", label: "Touch base", reason: `${ageDays}d since enquiry`, kind: "touch_base" };
  }
  return { tone: "urgent", label: "Reply ASAP", reason: "New enquiry waiting", kind: "reply_email" };
}

/** Short label and icon for the primary CTA button. Mirrors the
 *  text of the suggestion strip so the button is unambiguous. */
function suggestionCtaText(kind: LeadActionKind): string {
  switch (kind) {
    case "reply_email":      return "Reply ASAP";
    case "touch_base":       return "Send touch-base";
    case "follow_up":        return "Send follow-up";
    case "chase_quote":      return "Chase the quote";
    case "send_quote":       return "Send a quote";
    case "open_quote_draft": return "Finish quote";
    case "convert_to_order": return "Convert to order";
    case "winback":          return "Send win-back";
    case "reopen":           return "Re-open lead";
    case "view_order":       return "Open order";
  }
}

/** Inline icon for the CTA. JSX returned so we can use it directly. */
function suggestionCtaIcon(kind: LeadActionKind) {
  const cls = "h-4 w-4 shrink-0";
  switch (kind) {
    case "reply_email":
    case "touch_base":
    case "winback":
    case "reopen":
      return <Mail className={cls} />;
    case "follow_up":
    case "chase_quote":
      return <MailQuestion className={cls} />;
    case "send_quote":
    case "open_quote_draft":
      return <FileText className={cls} />;
    case "convert_to_order":
      return <RefreshCw className={cls} />;
    case "view_order":
      return <ShoppingCart className={cls} />;
    default:
      return <Send className={cls} />;
  }
}

/**
 * Per-suggestion-kind email templates. Plain text, signed off with
 * the catering team's name. Lifts the same shape as the quote
 * compose templates so the body reads natural in Gmail / Outlook.
 */
// Map LeadActionKind values to the registry key the override resolver
// looks up. Statuses without a key fall through to the hardcoded
// default in the switch below (existing UX, unchanged).
const LEAD_ACTION_TO_REGISTRY: Partial<Record<LeadActionKind, string>> = {
  reply_email: "email_lead_reply",
  touch_base:  "email_lead_touch_base",
  follow_up:   "email_lead_follow_up",
  chase_quote: "email_lead_chase_quote",
  winback:     "email_lead_winback",
  reopen:      "email_lead_reopen",
};

function templateForLeadAction(
  kind: LeadActionKind,
  lead: any,
  fromName: string,
  companyId?: string | null,
  quoteUrl?: string | null,
): { subject: string; body: string } {
  const first = String(lead.client_name || "there").split(" ")[0];
  const eventLine = lead.event_type
    ? lead.event_date
      ? `your ${lead.event_type} on ${new Date(lead.event_date).toLocaleDateString("en-ZA", { day: "numeric", month: "long" })}`
      : `your ${lead.event_type}`
    : lead.event_date
      ? `your event on ${new Date(lead.event_date).toLocaleDateString("en-ZA", { day: "numeric", month: "long" })}`
      : `your enquiry`;
  const sig = `\n\nBest,\n${fromName || "the team"}`;

  // Only ask for details the lead is actually missing (2026-07-04): the
  // reply/touch-base copy used to hardcode "confirm guest numbers and
  // venue" even when the lead already had 99 guests captured - asking the
  // client to re-supply what we already know reads as sloppy. Build the
  // ask from whatever is genuinely absent; when we have it all, offer to
  // proceed instead of asking.
  const missingBits: string[] = [];
  if (!(Number(lead.guest_count) > 0)) missingBits.push("rough guest numbers");
  if (!String(lead.venue_address || "").trim()) missingBits.push("the venue or area");
  if (!lead.event_date) missingBits.push("your event date");
  const detailAsk = missingBits.length
    ? `Could you confirm ${missingBits.length === 1
        ? missingBits[0]
        : `${missingBits.slice(0, -1).join(", ")} and ${missingBits[missingBits.length - 1]}`} when you have a sec?`
    : `I'll get a draft across to you shortly.`;

  // 1. Override path - silent fallback to default when no customisation.
  const overrideKey = LEAD_ACTION_TO_REGISTRY[kind];
  if (overrideKey) {
    const eventDateLabel = lead.event_date
      ? new Date(lead.event_date).toLocaleDateString("en-ZA", { day: "numeric", month: "long" })
      : "";
    const resolved = resolveTemplateSync({
      companyId: companyId ?? null,
      key: overrideKey,
      ctx: {
        first_name:   first,
        client_name:  lead.client_name || "",
        company_name: "",
        from_name:    fromName || "the team",
        event_name:   lead.event_type || "your event",
        event_date:   eventDateLabel,
        guest_count:  lead.guest_count ?? "",
        quote_url:   quoteUrl || "",
      },
    });
    if (resolved && resolved.fromOverride) {
      const body = resolved.body;
      return {
        subject: resolved.subject,
        body: kind === "chase_quote" && quoteUrl && !body.includes(quoteUrl)
          ? `${body.trim()}\n\nYou can open and review your quote again here:\n${quoteUrl}`
          : body,
      };
    }
  }

  // 2. Hardcoded defaults (existing UX, unchanged).
  switch (kind) {
    case "reply_email":
      return {
        subject: `Thanks for reaching out about ${eventLine}`,
        body: `Hi ${first},\n\nThanks for getting in touch about ${eventLine}. ${detailAsk}\n\nHappy to walk through menu options if it would help.${sig}`,
      };
    case "touch_base":
      return {
        subject: `Quick check-in on ${eventLine}`,
        body: `Hi ${first},\n\nJust circling back on ${eventLine}. Did anything come up that I can help with on the catering side?${missingBits.length ? ` ${detailAsk}` : ""} Happy to share menu ideas before you commit to anything.${sig}`,
      };
    case "follow_up":
      return {
        subject: `Following up`,
        body: `Hi ${first},\n\nIt has been a few days since we last touched on ${eventLine}. Wanted to make sure your enquiry has not slipped through. Reply here and I can have a quote across to you the same day.${sig}`,
      };
    case "chase_quote":
      return {
        subject: `Following up on your quote`,
        body: `Hi ${first},\n\nJust circling back on the quote we sent for ${eventLine}.${quoteUrl ? `\n\nYou can open and review your quote again here:\n${quoteUrl}` : ""}\n\nAnything you would like changed, or shall we lock the date in?${sig}`,
      };
    case "winback":
      return {
        subject: `Door is still open`,
        body: `Hi ${first},\n\nUnderstand the last quote did not land for ${eventLine}. No hard feelings. Happy to be considered for the next one. If anything comes up, drop me a line and I will put a fresh quote across quickly.${sig}`,
      };
    case "reopen":
      return {
        subject: `Hello again`,
        body: `Hi ${first},\n\nNo agenda here, just keeping the door open. If anything comes up where we can help on the catering side, I am happy to put together a quick quote.${sig}`,
      };
    default:
      return {
        subject: `Quick note about ${eventLine}`,
        body: `Hi ${first},\n\nJust touching base on ${eventLine}. Let me know if anything has changed your end and I will fold it in.${sig}`,
      };
  }
}

function AdminLeadsInner() {
  const { user, profile } = useAuth() as any;
  // Email-settings status banner. If the tenant hasn't configured a
  // Resend or SMTP provider, embed-form / quote-acceptance / lead
  // notifications silently land in emailService's simulation branch
  // - they never actually reach the operator's inbox. Surface this
  // up-front on /admin/leads so the operator notices BEFORE the
  // first lead lands in their funnel.
  const [emailSettingsEnabled, setEmailSettingsEnabled] = useState<boolean | null>(null);
    // Recheck when this tab regains focus so email-provider changes
    // made elsewhere appear without a page-level refresh button.
  const refreshEmailProviderStatus = useCallback(async () => {
    if (!user?.company_id) return;
    const { getEmailProviderStatus } = await import("@/lib/email/providerStatus");
    const status = await getEmailProviderStatus(supabase as any, user.company_id);
    setEmailSettingsEnabled(status.configured);
  }, [user?.company_id]);
  useEffect(() => {
    if (!user?.company_id) return;
    let cancelled = false;
    (async () => {
      // Wave 40.2: was querying email_settings (wrong table) by
      // user_id (wrong column) for resend_api_key_set / smtp_host
      // (columns that don't exist on that table). Net effect:
      // emailSettingsEnabled stayed null forever, the "Email is on"
      // banner could never read true. Helper queries the right
      // table (email_provider_settings) and applies the per-
      // provider readiness logic in one place.
      const { getEmailProviderStatus } = await import("@/lib/email/providerStatus");
      const status = await getEmailProviderStatus(supabase as any, user.company_id);
      if (cancelled) return;
      setEmailSettingsEnabled(status.configured);
    })();
    return () => { cancelled = true; };
  }, [user?.company_id]);
  const { regionFilterId } = useRegionFilter();
  const { toast } = useToast();
  const router = useRouter();
  // Wave 27: tenant-slug wrapper for every internal navigation. Keeps
  // the operator inside /spit-braai-delivery/admin/... when they
  // jump from a lead row to the linked quote / order / contact, or
  // when they convert a lead into a quote / order via the action
  // buttons. See src/lib/tenantUrl.ts.
  const { withSlug } = useTenantHref();
  const [leads, setLeads] = useState<any[]>([]);
  const [linksByLeadId, setLinksByLeadId] = useState<Map<string, LeadLinks>>(new Map());
  const [loading, setLoading] = useState(true);
  const hasLoadedLeadsRef = useRef(false);
  const leadLoadRequestRef = useRef(0);
  // Command-centre audit: loadLeads used to swallow failures in a
  // bare catch, so a fetch error rendered as "Your active pipeline
  // is empty" - indistinguishable from a genuinely empty funnel.
  // This drives an inline banner with a Retry button instead.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  // Phase 26 #4: "/" or Cmd-F focuses the search input.
  // Phase 29 #3: "n" jumps to /admin/leads/new.
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "/" && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === "n" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        router.push(withSlug("/admin/leads/new"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Default to "active" - the pipeline view. Leads that have already
  // won/converted are clients now, and lost leads are archived. Hiding
  // them by default stops the leads page from doubling as a graveyard.
  // The chip strip below lets the team toggle into archived buckets
  // when they want to do win-back or audit work.
  const [statusFilter, setStatusFilter] = useState<string>("active");
  const [expandedLeadId, setExpandedLeadId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  // Bulk-import modal state. Same engine as Contacts and the
  // onboarding wizard, scoped to the leads target.
  // Import + add surface moved to /admin/contacts - see comment on
  // the hidden buttons above. Modal mount + state removed below.

  // Compose drawer state - mirrors the Quotes page so both surfaces
  // give the team the same rich follow-up flow (subject, body, four
  // send channels, recipient context rail, drag-to-resize). Email
  // CTAs on each row open this drawer rather than skipping straight
  // to Gmail.
  const [composeLead, setComposeLead] = useState<any | null>(null);
  // Phase 27 #2: ?leadId scrolls to and highlights the matching row.
  // Used by the dashboard's LeadAging + NewLeadsToday widgets so
  // the sales lead lands exactly on the row they were chasing.
  const [focusedLeadId, setFocusedLeadId] = useState<string | null>(null);
  useEffect(() => {
    if (!router.isReady || loading) return;
    const target = typeof router.query.leadId === "string" ? router.query.leadId : null;
    if (!target) return;
    setStatusFilter("all");
    setSearchTerm("");
    setFocusedLeadId(target);
    const t = setTimeout(() => {
      const el = typeof document !== "undefined"
        ? document.getElementById(`lead-row-${target}`)
        : null;
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
    const clearT = setTimeout(() => setFocusedLeadId(null), 4000);
    const { leadId: _drop, ...rest } = router.query;
    router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
    return () => { clearTimeout(t); clearTimeout(clearT); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, router.query.leadId, loading]);
  const [composeKind, setComposeKind] = useState<LeadActionKind>("reply_email");
  // "Email" button: always available next to the suggested action, so a
  // lead can be emailed (e.g. "We're fully booked") without finishing the
  // quote first.
  const [emailLead, setEmailLead] = useState<any | null>(null);
  const [emailLeadDefaultOptionId, setEmailLeadDefaultOptionId] = useState<string | null>(null);
  const [serviceAreaEmailConfigured, setServiceAreaEmailConfigured] = useState(false);

  useEffect(() => {
    const companyId = profile?.company_id || user?.company_id;
    if (!companyId) {
      setServiceAreaEmailConfigured(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await (supabase as any)
          .from("companies")
          .select("dispatch_settings")
          .eq("id", companyId)
          .maybeSingle();
        if (error) throw error;
        let dispatch = data?.dispatch_settings || {};
        if (typeof dispatch === "string") dispatch = JSON.parse(dispatch);
        const hasServedAreas = Array.isArray(dispatch.serviceAreas)
          && dispatch.serviceAreas.some((area: unknown) => typeof area === "string" && !!area.trim());
        if (!cancelled) setServiceAreaEmailConfigured(hasServedAreas);
      } catch (error) {
        console.warn("[leads] service-area email availability could not be loaded:", error);
        if (!cancelled) setServiceAreaEmailConfigured(false);
      }
    })();
    return () => { cancelled = true; };
  }, [profile?.company_id, user?.company_id]);

  // Convert-to-order confirmation modal. Replaces the legacy
  // "/admin/quotes/new?fromQuoteId=..." redirect (which only cloned
  // the quote rather than booking the order). Pre-flight checks the
  // lead's quote state and routes to the right next step.
  const [convertLead, setConvertLead] = useState<any | null>(null);

  const fromName = profile?.full_name || profile?.company_name || "the team";

  // Wave 70.88: flip a lead to "quoted" when the operator starts
  // building a quote from it. Only flips upstream statuses (new /
  // contacted / qualified) - never downgrades a lead that's
  // already in negotiating / won / converted / lost. Updates the
  // local state optimistically so the row's chip reflects the
  // new status before the page refetches.
  const flipLeadToQuoted = async (lead: any) => {
    const current = String(lead.status || "new").toLowerCase();
    const upstream = new Set(["new", "contacted", "qualified"]);
    if (!upstream.has(current)) return;
    try {
      await leadService.updateLead(lead.id, { status: "quoted" } as any);
      setLeads((prev) => prev.map((l) =>
        l.id === lead.id ? { ...l, status: "quoted" } : l,
      ));
    } catch {
      // Non-fatal - operator is already navigating to the quote
      // builder; next page reload will re-read the real status.
    }
  };

  const runSuggestionAction = (lead: any, links: LeadLinks, kind: LeadActionKind) => {
    if (kind === "view_order" && links.orderId) {
      router.push(withSlug(staffOrderHref(links.orderId, "admin")));
      return;
    }
    if (kind === "convert_to_order") {
      // Open the proper confirmation dialog. The dialog re-checks the
      // lead's quote state on open and either offers a Confirm button
      // (accepted quote ready), a "go accept the quote first" CTA
      // (draft / sent quotes only), or a "create a quote" CTA
      // (no quotes yet). On success the dialog hits
      // POST /api/admin/leads/:id/convert-to-order which atomically
      // books the order and stamps the lead.
      setConvertLead(lead);
      return;
    }
    if (kind === "open_quote_draft" && links.latestQuoteId) {
      router.push(withSlug(`/admin/quotes/new?fromQuoteId=${links.latestQuoteId}`));
      return;
    }
    if (kind === "send_quote") {
      // Wave 70.88: flip the lead status to "quoted" before
      // navigating. Pre-fix the lead stayed in its current
      // bucket forever (new / qualified / contacted) even
      // after the operator started building a quote, so the
      // funnel KPIs lied. We DO NOT downgrade leads that are
      // already past quoted (negotiating / won / converted)
      // since those are progressed states.
      void flipLeadToQuoted(lead);
      router.push(withSlug(`/admin/quotes/new?leadId=${lead.id}`));
      return;
    }
    // Email-driven kinds open the rich compose drawer, same UX as the
    // Quote Management page. The drawer surfaces the lead context
    // (event date, guests, days waiting) on the right rail and lets
    // the operator edit the AI-suggested wording before sending.
    const email = lead.client_email || lead.email;
    const phone = lead.client_phone || lead.phone;
    if (!email && !phone) {
      toast({
        title: "No contact method on this lead",
        description: "Add an email address or phone number before sending a follow-up.",
        variant: "destructive",
      });
      return;
    }
    setComposeKind(kind);
    setComposeLead(lead);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setDeleting(true);
    try {
      await leadService.deleteLead(id);
      setLeads((prev) => prev.filter((l) => l.id !== id));
      toast({
        title: "Lead deleted",
        description: `Removed ${deleteTarget.client_name || "lead"}.`,
      });
      setDeleteTarget(null);
    } catch (err: any) {
      // Wave 70.83: dropped production console.error - the toast
      // below already surfaces the failure to the operator.
      toast({
        title: "Delete failed",
        description: err?.message || "Could not delete this lead.",
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleBulkDeleteLeads = async () => {
    const targets = filteredLeads.filter((lead: any) => leadSelection.selectedIds.has(lead.id));
    if (targets.length === 0) return;
    setBulkDeleting(true);
    const results = await Promise.all(targets.map(async (lead: any) => {
      try {
        await leadService.deleteLead(lead.id);
        return { id: lead.id, ok: true, error: undefined as string | undefined };
      } catch (error: any) {
        return { id: lead.id, ok: false, error: error?.message as string | undefined };
      }
    }));
    const deletedIds = results.filter((result) => result.ok).map((result) => result.id);
    const failed = results.filter((result) => !result.ok);
    if (deletedIds.length > 0) setLeads((current) => current.filter((lead) => !deletedIds.includes(lead.id)));
    leadSelection.clear();
    setBulkDeleteOpen(false);
    setBulkDeleting(false);
    toast({
      title: failed.length === 0 ? "Leads deleted" : deletedIds.length > 0 ? "Some leads deleted" : "Delete failed",
      description: failed.length === 0
        ? `${deletedIds.length} lead${deletedIds.length === 1 ? " was" : "s were"} removed from the active list.`
        : `${deletedIds.length} deleted; ${failed.length} failed${failed[0]?.error ? `: ${failed[0].error}` : "."}`,
      variant: failed.length > 0 ? "destructive" : "default",
    });
  };

  useEffect(() => {
    // AuthContext can create a fresh tenant-scoped user object on every
    // render for platform admins. Key the load to the stable company id so
    // setting leads/loading cannot retrigger this effect indefinitely.
    leadLoadRequestRef.current += 1;
    hasLoadedLeadsRef.current = false;
    setLeads([]);
    setLinksByLeadId(new Map());
    if (!user) return;
    if (!user.company_id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void loadLeads();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.company_id]);

  // LDS-A (leads audit, LDS-2): supabase realtime sub on leads +
  // quotes + orders filtered by company_id. When a quote is sent
  // from /admin/quotes or an order lands from acceptance, the lead
  // row's status + suggested-action recompute without a manual
  // refresh. Mirrors the CAL-2 / CTS-2 pattern.
  useEffect(() => {
    const companyId = user?.company_id;
    if (!companyId) return;
    // Wave 70.90: debounce + v2 cleanup. The leads page re-runs
    // leadService.getLeads + 4 follow-on queries on every realtime
    // event. Pre-fix a bulk-import or a 50-order day's worth of
    // status updates fired N full re-aggregations. 250ms debounce
    // collapses bursts; supabase.removeChannel(v2) releases the
    // channel object cleanly. Same pattern shipped on tracking +
    // dispatch + contacts.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refetch = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        loadLeads();
      }, 250);
    };
    const refreshOnFocus = () => {
      if (document.visibilityState !== "visible") return;
      refetch();
      void refreshEmailProviderStatus();
    };
    const sub = supabase
      .channel(`leads-${companyId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "leads",  filter: `company_id=eq.${companyId}` }, refetch)
      .on("postgres_changes", { event: "*", schema: "public", table: "quotes", filter: `company_id=eq.${companyId}` }, refetch)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `company_id=eq.${companyId}` }, refetch)
      .subscribe();
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnFocus);
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(sub);
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.company_id, refreshEmailProviderStatus]);

  const loadLeads = async () => {
    const requestId = ++leadLoadRequestRef.current;
    const isInitialLoad = !hasLoadedLeadsRef.current;
    if (!user?.company_id) {
      setLoading(false);
      return;
    }
    if (isInitialLoad) setLoading(true);
    setLoadError(null);
    try {
      const data = await leadService.getLeads(user.company_id);
      if (requestId !== leadLoadRequestRef.current) return;
      setLeads(data);

      // Build the lead-id -> linked-records index. Two queries: one
      // for quotes off these leads, one for the converted_to_client_id
      // we already have on the lead rows. Keeps it cheap.
      const leadIds = data.map((l: any) => l.id).filter(Boolean);
      const map = new Map<string, LeadLinks>();
      data.forEach((l: any) => {
        map.set(l.id, {
          quoteCount: 0,
          quotes: [],
          latestQuoteId: null,
          latestQuoteStatus: null,
          orderIds: [],
          orderId: null,
          orderStatus: null,
          clientId: l.converted_to_client_id ?? null,
          // Default the resolved view to the lead row - keeps things
          // working for brand-new leads with no quote/order yet. We
          // overwrite this below once we know about a linked order or
          // a latest quote.
          resolved: {
            source: "lead",
            sourceLabel: null,
            eventDate: l.event_date ?? null,
            guestCount: l.guest_count ?? null,
            eventType: l.event_type ?? null,
            estimatedValue: typeof l.estimated_value === "number" ? l.estimated_value : null,
            venueName: null,
          },
        });
      });
      if (leadIds.length > 0) {
        // Build a client_id -> lead_id reverse index for leads that
        // have already converted to a client. Lets us catch quotes
        // that were created later off the Quotes page (no lead_id
        // stamped) but for the same client - a common flow when the
        // operator builds a 2nd alternate quote without going back
        // through the lead row.
        const clientToLead = new Map<string, string>();
        const clientIds: string[] = [];
        data.forEach((l: any) => {
          if (l.converted_to_client_id) {
            clientToLead.set(l.converted_to_client_id, l.id);
            clientIds.push(l.converted_to_client_id);
          }
        });

        // Pull quotes linked by lead_id OR by client_id. Two queries
        // is cleaner than an or() filter and scales the same. Results
        // get merged into the same map and deduped by quote id below.
        const [{ data: byLead }, { data: byClient }] = await Promise.all([
          supabase
            .from("quotes")
            .select("id, lead_id, client_id, status, converted_to_order_id, created_at, quote_number, quote_name, total_amount, public_token")
            .eq("company_id", user.company_id)
            .in("lead_id", leadIds)
            .order("created_at", { ascending: false }),
          clientIds.length > 0
            ? supabase
                .from("quotes")
                .select("id, lead_id, client_id, status, converted_to_order_id, created_at, quote_number, quote_name, total_amount, public_token")
                .eq("company_id", user.company_id)
                .in("client_id", clientIds)
                .order("created_at", { ascending: false })
            : Promise.resolve({ data: [] as any[] }),
        ]);

        const seenQuoteIdsByLead = new Map<string, Set<string>>();
        const attach = (q: any, leadId: string) => {
          const cur = map.get(leadId);
          if (!cur) return;
          let seen = seenQuoteIdsByLead.get(leadId);
          if (!seen) {
            seen = new Set();
            seenQuoteIdsByLead.set(leadId, seen);
          }
          if (seen.has(q.id)) return;
          seen.add(q.id);
          cur.quoteCount += 1;
          cur.quotes.push({
            id: q.id,
            number: q.quote_number ?? null,
            name: q.quote_name ?? null,
            status: q.status ?? null,
            total: q.total_amount ?? null,
            createdAt: q.created_at ?? null,
            publicToken: q.public_token ?? null,
          });
          if (!cur.latestQuoteId) {
            cur.latestQuoteId = q.id;
            cur.latestQuoteStatus = q.status;
          }
          // Wave 70.82: collect every linked order across all
          // attached quotes. The best-live one is picked once we
          // know each order's status (later in this load).
          if (q.converted_to_order_id && !cur.orderIds.includes(q.converted_to_order_id)) {
            cur.orderIds.push(q.converted_to_order_id);
          }
        };

        for (const q of byLead || []) {
          if (!q.lead_id) continue;
          attach(q, q.lead_id);
        }
        for (const q of byClient || []) {
          if (!q.client_id) continue;
          // Prefer the quote's own lead_id when stamped (the operator
          // started from the lead row). Otherwise, pin it to the lead
          // that converted into this client.
          const leadId = q.lead_id && map.has(q.lead_id)
            ? q.lead_id
            : clientToLead.get(q.client_id);
          if (!leadId) continue;
          attach(q, leadId);
        }

        // Re-sort each lead's quotes newest-first since they may have
        // arrived from two queries in any order.
        for (const cur of map.values()) {
          cur.quotes.sort((a, b) => {
            const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return tb - ta;
          });
          if (cur.quotes.length > 0) {
            cur.latestQuoteId = cur.quotes[0].id;
            cur.latestQuoteStatus = cur.quotes[0].status;
          }
        }

        // Hydrate the "resolved" view of each lead's event details.
        // Priority order: linked order > latest quote > lead row. We
        // batch these into two queries so the page never N+1s, even
        // when every lead has been booked.
        //
        // 1. Pull the orders we know are linked (from converted_to_order_id
        //    on quotes).
        // 2. Pull the latest-quote details for leads that have a quote
        //    but no order - the quote summaries above only carry totals
        //    and numbers, not event_date / guest_count, so we need a
        //    second select. We fetch all matching quote rows (cheap)
        //    and pick the right one per lead from the latestQuoteId.
        // Wave 70.82: union every linked order across every lead
        // (was just the first orderId per lead). After we have each
        // order's status we'll pick the best-live one back into
        // cur.orderId / cur.orderStatus.
        const allOrderIds = new Set<string>();
        const latestQuoteIds: string[] = [];
        for (const cur of map.values()) {
          if (cur.orderIds.length > 0) {
            for (const id of cur.orderIds) allOrderIds.add(id);
          } else if (cur.latestQuoteId) {
            latestQuoteIds.push(cur.latestQuoteId);
          }
        }
        const orderIds = Array.from(allOrderIds);

        const [{ data: orderRows }, { data: quoteDetailRows }] = await Promise.all([
          orderIds.length > 0
            ? supabase
                .from("orders")
                // Wave 70.32: pull status so the badge / subtitle can
                // tell the truth about the order's real state (was a
                // blanket "booked" before, misleading for pending /
                // cancelled orders).
                .select("id, order_number, event_name, event_date, guest_count, venue_name, total_amount, status")
                .in("id", orderIds)
            : Promise.resolve({ data: [] as any[] }),
          latestQuoteIds.length > 0
            ? supabase
                .from("quotes")
                .select("id, quote_number, quote_name, event_date, guest_count, total_amount")
                .in("id", latestQuoteIds)
            : Promise.resolve({ data: [] as any[] }),
        ]);

        const ordersById = new Map<string, any>();
        for (const o of orderRows || []) ordersById.set(o.id, o);
        const quotesById = new Map<string, any>();
        for (const q of quoteDetailRows || []) quotesById.set(q.id, q);

        // Wave 70.82: pick the best-live order per lead. Priority
        // tracks the order lifecycle: a confirmed / preparing /
        // ready / in_transit / delivered / completed order outranks
        // a pending one; pending outranks cancelled. The chip math
        // below then reads cur.orderStatus and only archives the
        // lead if there's no live order at all - so a multi-order
        // client with cancelled history + a live booking stays in
        // the "quoted" / "won" bucket where they belong.
        const STATUS_PRIORITY: Record<string, number> = {
          confirmed: 100, preparing: 95, ready: 90,
          in_transit: 85, delivered: 80, completed: 75,
          pending: 50, draft: 40,
          cancelled: 0, rejected: 0,
        };
        for (const cur of map.values()) {
          if (cur.orderIds.length === 0) continue;
          let bestId: string | null = null;
          let bestPriority = -1;
          for (const id of cur.orderIds) {
            const o = ordersById.get(id);
            const s = (o?.status || "").toLowerCase();
            const p = STATUS_PRIORITY[s] ?? 30;
            if (p > bestPriority) {
              bestPriority = p;
              bestId = id;
            }
          }
          cur.orderId = bestId;
        }

        for (const [leadId, cur] of map.entries()) {
          const lead = data.find((l: any) => l.id === leadId);
          if (cur.orderId && ordersById.has(cur.orderId)) {
            const o = ordersById.get(cur.orderId);
            // Wave 70.32: capture the actual order status so the
            // badge + provenance caption can show the real state
            // rather than a misleading "booked" word.
            cur.orderStatus = o.status ?? null;
            cur.resolved = {
              source: "order",
              sourceLabel: o.order_number || cur.orderId.slice(0, 8),
              eventDate: o.event_date ?? lead?.event_date ?? null,
              guestCount: o.guest_count ?? lead?.guest_count ?? null,
              // Orders don't have an event_type column, but event_name
              // is the operator-facing description ("Smith corporate
              // lunch"). Fall back to the lead's event_type if event_name
              // somehow isn't set.
              eventType: o.event_name || lead?.event_type || null,
              estimatedValue: typeof o.total_amount === "number" ? o.total_amount : null,
              venueName: o.venue_name || null,
            };
          } else if (cur.latestQuoteId && quotesById.has(cur.latestQuoteId)) {
            const q = quotesById.get(cur.latestQuoteId);
            cur.resolved = {
              source: "quote",
              sourceLabel: q.quote_number || cur.latestQuoteId.slice(0, 8),
              eventDate: q.event_date ?? lead?.event_date ?? null,
              guestCount: q.guest_count ?? lead?.guest_count ?? null,
              // Quotes don't store event_type either - quote_name is
              // the closest equivalent ("Wedding cocktail buffet"). Fall
              // back to the lead's event_type when the quote name is
              // generic.
              eventType: q.quote_name || lead?.event_type || null,
              estimatedValue: typeof q.total_amount === "number" ? q.total_amount : null,
              venueName: null,
            };
          }
          // Else leave the default lead-sourced resolved view in place.
        }
      }
      if (requestId !== leadLoadRequestRef.current) return;
      setLinksByLeadId(map);
      hasLoadedLeadsRef.current = true;
    } catch (err: any) {
      // Wave 70.83 dropped the console.error; the audit pass then
      // found nothing surfaced the failure at all - the page just
      // showed the "pipeline is empty" state. Persist the message
      // for the inline banner + Retry.
      if (requestId === leadLoadRequestRef.current) {
        setLoadError(err?.message || "Couldn't load your leads. Please try again.");
      }
    } finally {
      if (requestId === leadLoadRequestRef.current && isInitialLoad) {
        setLoading(false);
      }
    }
  };

  // Apply status filter first, then fuzzy-rank the remainder. Searches
  // across name, email, company, event type and notes so a query like
  // "wedding 25" still surfaces a lead with that event type + guest count.
  // "active" is the synthetic default - everything that's still in the
  // pipeline (not won, not converted, not lost). Won/converted leads are
  // already clients now, lost leads are archived; both have their own
  // chip if the team needs to dig them out.
  // Apply the global branch filter first so chips, search and counts
  // all reflect the operator's current branch scope.
  const regionFilteredLeads = useMemo(() => {
    if (!regionFilterId) return leads;
    return leads.filter((l) => {
      const rid = (l as any).region_id;
      return !rid || rid === regionFilterId;
    });
  }, [leads, regionFilterId]);

  // Wave 70.43b - lead is considered archived (out of "Active")
  // when EITHER its own status is in (won/converted/lost) OR its
  // linked order has been cancelled. Bobby flagged a lead with a
  // cancelled order still showing in the Active tab - the lead's
  // own status was "quoted" so the previous filter let it through,
  // even though the order it converted to had been cancelled.
  // Same logic as Wave 70.42b on the quotes page.
  const isLeadArchived = (lead: any, links: LeadLinks | undefined): boolean => {
    const s = (lead?.status || "new") as string;
    if (s === "won" || s === "converted" || s === "lost") return true;
    const orderStatus = (links?.orderStatus || "").toLowerCase();
    if (orderStatus === "cancelled" || orderStatus === "rejected") return true;
    return false;
  };

  const statusFilteredLeads = useMemo(() => {
    // A search is a lookup across the entire lead history, including
    // converted leads and other branches.
    if (searchTerm.trim()) return leads;
    if (statusFilter === "all") return regionFilteredLeads;
    if (statusFilter === "active") {
      return regionFilteredLeads.filter((l) => !isLeadArchived(l, linksByLeadId.get(l.id)));
    }
    if (statusFilter === "lost") {
      // Lost now includes leads whose linked order was cancelled.
      return regionFilteredLeads.filter((l) => {
        if (l.status === "lost") return true;
        const orderStatus = (linksByLeadId.get(l.id)?.orderStatus || "").toLowerCase();
        return orderStatus === "cancelled" || orderStatus === "rejected";
      });
    }
    if (statusFilter === "won") {
      // Single chip covers both legacy "converted" rows and the new "won".
      return regionFilteredLeads.filter((l) => l.status === "won" || l.status === "converted");
    }
    return regionFilteredLeads.filter((l) => l.status === statusFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, regionFilteredLeads, statusFilter, linksByLeadId, searchTerm]);

  // Counts for the chip strip. Computed once so chips render with live
  // pipeline weight without re-walking the array per chip.
  const statusCounts = useMemo(() => {
    let active = 0, neu = 0, qualified = 0, quoted = 0, won = 0, lost = 0;
    for (const l of regionFilteredLeads) {
      const s = l.status || "new";
      const links = linksByLeadId.get(l.id);
      const cancelledOrder = (links?.orderStatus || "").toLowerCase() === "cancelled"
        || (links?.orderStatus || "").toLowerCase() === "rejected";
      if (!isLeadArchived(l, links)) active += 1;
      if (s === "new" && !cancelledOrder) neu += 1;
      if (s === "qualified" && !cancelledOrder) qualified += 1;
      if (s === "quoted" && !cancelledOrder) quoted += 1;
      if (s === "won" || s === "converted") won += 1;
      // Lost count also includes cancelled-order leads (mirrors the
      // statusFilteredLeads "lost" branch).
      if (s === "lost" || cancelledOrder) lost += 1;
    }
    return { all: regionFilteredLeads.length, active, new: neu, qualified, quoted, won, lost };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regionFilteredLeads, linksByLeadId]);

  const filteredLeads = useFuzzyItems(
    statusFilteredLeads,
    searchTerm,
    [
      { key: "client_name" as any, weight: 3 },
      { key: "client_email" as any, weight: 2 },
      { key: "company_name" as any, weight: 2 },
      { key: "event_type" as any, weight: 1 },
      { key: "notes" as any, weight: 1 },
      { key: ((lead: any) => linksByLeadId.get(lead.id)?.quotes.map((quote) => quote.number || "").join(" ") || "") as any, weight: 3 },
    ],
    { limit: 0 },
  );
  const leadSelection = useVisibleBulkSelection(filteredLeads.map((lead: any) => lead.id));

  const getStatusColor = (status: string) => {
    // Semantic status colours: success = emerald, pending-ish = amber,
    // neutral = slate. "new" keeps the brand-active tint (it marks the
    // active work state, not an outcome).
    const colors = {
      new: "bg-brand-primary/10 text-brand-primary",
      contacted: "bg-amber-100 text-amber-800",
      qualified: "bg-slate-100 text-slate-800",
      quoted: "bg-slate-100 text-slate-800",
      won: "bg-emerald-50 text-emerald-700",
      converted: "bg-emerald-50 text-emerald-700",
      lost: "bg-slate-100 text-slate-800"
    };
    return colors[status as keyof typeof colors] || colors.new;
  };

  const leadStatusOptions = [
    { key: "active", label: "Active", count: statusCounts.active, tone: "primary" as const },
    { key: "new", label: "New", count: statusCounts.new, tone: "default" as const },
    { key: "qualified", label: "Qualified", count: statusCounts.qualified, tone: "default" as const },
    { key: "quoted", label: "Quoted", count: statusCounts.quoted, tone: "default" as const },
    { key: "won", label: "Won (archive)", count: statusCounts.won, tone: "muted" as const },
    { key: "lost", label: "Lost (archive)", count: statusCounts.lost, tone: "muted" as const },
    { key: "all", label: "All", count: statusCounts.all, tone: "muted" as const },
  ];

  return (
    <>
      <NoIndexMeta />
      <Head>
        <title>Leads - CateringMS</title>
      </Head>

      <AdminNav />

      <div className="admin-page-shell">
        <PortalShell className="min-h-0 bg-transparent dark:bg-transparent">
          <PortalHeader
            variant="hero"
            title="Leads"
            icon={TrendingUp}
            subtitle={
              <>
                Track new enquiries until they become quotes. Leads also appear in{" "}
                {/* Hero band is dark; the link must read white, not brand-primary. */}
                <Link href={withSlug("/admin/contacts")} className="font-semibold text-white underline decoration-white/40 underline-offset-2 hover:decoration-white">
                  Contacts inbox
                </Link>
                .
              </>
            }
            meta={
              <>
                {!loading && !loadError && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    {statusCounts.active} in pipeline
                  </span>
                )}
                {!loading && !loadError && statusCounts.new > 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                    {statusCounts.new} new
                  </span>
                )}
                {!loading && !loadError && statusCounts.won > 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                    {statusCounts.won} won
                  </span>
                )}
              </>
            }
            actions={
              <div className="flex max-w-full flex-wrap justify-end gap-2">
              {/*
                Bulk import lives on /admin/contacts only - one
                import surface across the whole CRM. The unified
                wizard auto-classifies each row by event_date so
                "Import leads" here is redundant.
                Add Lead stays - /admin/leads/new is the
                rich-enquiry-capture form (event type, guest count,
                budget, venue, source) that the leaner Add contact
                doesn't cover.
              */}
              {/* Phase 19 #4: lead CSV export. Sales keeps wanting an
                  offline list of the current pipeline for handover,
                  prospecting reports, and outreach planning. Exports
                  exactly what the user is looking at (the filter-
                  applied + fuzzy-search filtered set) so what they
                  see is what they get. */}
              <Button
                variant="outline"
                size="sm"
                className="h-11 w-11 shrink-0 px-0 sm:h-9 sm:w-auto sm:px-3"
                aria-label="Export visible leads as CSV"
                title="Export visible leads as CSV"
                onClick={() => {
                  if (filteredLeads.length === 0) {
                    toast({ title: "Nothing to export", description: "Adjust filters until at least one lead is visible." });
                    return;
                  }
                  const esc = (v: any) => {
                    if (v == null) return "";
                    const s = String(v).replace(/"/g, '""');
                    return /[",\n]/.test(s) ? `"${s}"` : s;
                  };
                  const headers = [
                    "Created", "Status", "Name", "Email", "Phone", "Company",
                    "Event type", "Event date", "Guest count", "Budget", "Venue", "Source", "Notes",
                  ];
                  const lines = [headers.join(",")];
                  for (const l of filteredLeads as any[]) {
                    lines.push([
                      esc(l.created_at ? toLocalISO(new Date(l.created_at)) : ""),
                      esc(l.status || ""),
                      esc(l.client_name || ""),
                      esc(l.client_email || ""),
                      esc(l.client_phone || ""),
                      esc(l.company_name || ""),
                      esc(l.event_type || ""),
                      esc(l.event_date || ""),
                      esc(l.guest_count ?? ""),
                      esc(l.budget_range || ""),
                      esc(l.venue_address || ""),
                      esc(l.source || ""),
                      esc(l.notes || ""),
                    ].join(","));
                  }
                  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `leads-${toLocalISO(new Date())}.csv`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                }}
              >
                <Download className="w-4 h-4 sm:mr-2" />
                <span className="sr-only sm:not-sr-only">Export CSV</span>
              </Button>
              <Link href={withSlug("/admin/leads/new")}>
                <Button size="sm" className="h-11 w-11 shrink-0 px-0 sm:h-9 sm:w-auto sm:px-3" aria-label="Add lead" title="Add lead">
                  <Plus className="w-4 h-4 sm:mr-2" />
                  <span className="sr-only sm:not-sr-only">Add Lead</span>
                </Button>
              </Link>
              </div>
            }
          />
          <PageWorkbench />

          {/* Persistent fetch-failure banner with Retry - a failed
              load must never read as an empty pipeline. */}
          {loadError && !loading && (
            <div className="mb-6 rounded-lg border border-rose-200 bg-white p-4 shadow-sm">
              <p className="text-sm font-bold text-rose-900">Couldn't load leads</p>
              <p className="mt-0.5 text-xs text-slate-600">{loadError}</p>
              <Button size="sm" variant="outline" className="mt-2" onClick={() => loadLeads()}>
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Retry
              </Button>
            </div>
          )}

          {/* Email-settings warning banner. Renders only when we've
              resolved the email_settings row AND it's not configured.
              The auditors flagged that without a provider configured,
              every "we'll email you when..." path silently no-ops. */}
          {emailSettingsEnabled === false && (
            <div className="mb-6 p-4 rounded-lg border border-amber-200 bg-amber-50 flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center flex-shrink-0">
                <Mail className="w-4 h-4 text-amber-700" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-amber-900">Email notifications are off</p>
                <p className="text-xs text-amber-800 mt-0.5">
                  No email provider is configured for your company. New embed-form leads, quote acceptances and lead alerts won't reach your inbox until you set this up. Configure Resend or your own SMTP in <Link href={withSlug("/admin/email-settings")} className="font-medium underline underline-offset-2">Email settings</Link>.
                </p>
              </div>
              <Link href={withSlug("/admin/email-settings")}>
                <Button size="sm" variant="outline" className="border-amber-300 text-amber-900 hover:bg-amber-100 flex-shrink-0">
                  Set up
                </Button>
              </Link>
            </div>
          )}

          {/* Wave 70.82: KPI tiles now read from the SAME source the
              chip strip uses (regionFilteredLeads + statusCounts) so
              a branch-scoped operator no longer sees mismatched
              numbers between the tiles and chips. New/Qualified/
              Quoted apply the same cancelled-order exclusion the
              chip math does (a lead whose ONLY linked order is
              cancelled is archived). Total Leads also respects
              the region filter. */}
          {/* Command-centre restructure (2026-07-02): the four KPI
              cards moved onto the shared StatTile primitive so this
              page matches the financial-dashboard exemplar. Same live
              statusCounts source as the chip strip below, so tiles and
              chips can never disagree. */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StatTile
              label="Total leads"
              value={statusCounts.all}
              icon={TrendingUp}
              hint="Every status, current branch scope"
            />
            <StatTile
              label="New"
              value={statusCounts.new}
              icon={Plus}
              hint="Not worked yet; cancelled-order leads excluded"
            />
            <StatTile
              label="Qualified"
              value={statusCounts.qualified}
              icon={UserCheck}
              hint="Worked but not yet quoted"
            />
            <StatTile
              label="Won / converted"
              value={statusCounts.won}
              icon={Banknote}
              hint="Turned into a confirmed booking"
            />
          </div>

          {/* Toolbar: search + status chips grouped into ONE card per
              the command-centre standard (was the list card's header). */}
          <PortalCard id="lead-filters" data-chat-section="admin.leads.filters" data-chat-section-label="Lead filters" className="mb-6 space-y-3">
              <div className="grid gap-3 lg:grid-cols-[minmax(0,560px)_1fr] lg:items-start">
                <AdminSearchField
                  inputRef={searchRef}
                  placeholder="Find a lead by name, email or linked quote number... (press /)"
                  value={searchTerm}
                  onChange={(value) => { setSearchTerm(value); if (value.trim()) setStatusFilter("all"); }}
                />
                <p className="text-xs leading-5 text-slate-500 lg:pt-2">
                  Showing {filteredLeads.length} of {searchTerm.trim() ? leads.length : regionFilteredLeads.length} leads{searchTerm.trim() ? " across all statuses and branches" : " in this view"}.
                </p>
              </div>
              {/* Status chip strip. Active is the daily-driver default;
                  the archive chips (Won, Lost) are kept one click away
                  for win-back work and audits without polluting the
                  main pipeline view. */}
              <AdminControlGroup
                label="Lead status"
                helpText="Choose which leads appear in the pipeline. Active excludes won, lost, and leads linked to cancelled orders; archive filters remain available here."
                compactLabel="Filter leads by status"
                compactValue={statusFilter}
                onCompactValueChange={setStatusFilter}
                compactOptions={leadStatusOptions.map(({ key, label, count }) => ({ value: key, label, count }))}
              >
                {leadStatusOptions.map((chip) => {
                  const active = statusFilter === chip.key;
                  const tone = chip.tone === "primary" ? "brand" : "slate";
                  return (
                    <AdminFilterChip
                      key={chip.key}
                      active={active}
                      label={chip.label}
                      count={chip.count}
                      tone={tone}
                      onClick={() => setStatusFilter(chip.key)}
                    />
                  );
                })}
              </AdminControlGroup>
          </PortalCard>

          <PortalCard id="lead-pipeline" data-chat-section="admin.leads.pipeline" data-chat-section-label="Lead pipeline" className="mb-6">
            <PortalCardHeader
              title={loading ? "Leads" : `Leads (${filteredLeads.length})`}
            />
              <BulkDeleteToolbar
                selectedCount={leadSelection.selectedCount}
                itemLabel="lead"
                busy={bulkDeleting}
                onSelectAllVisible={leadSelection.selectAllVisible}
                onClear={leadSelection.clear}
                onDelete={() => setBulkDeleteOpen(true)}
              />
              {loading ? (
                // Skeleton rows INSIDE the shell so the nav + rail never
                // disappear while the pipeline loads.
                <div className="space-y-3">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="animate-pulse rounded-lg bg-slate-50 p-4 space-y-3">
                      <div className="h-5 w-48 rounded bg-slate-200" />
                      <div className="h-3 w-72 max-w-full rounded bg-slate-100" />
                      <div className="h-3 w-56 max-w-full rounded bg-slate-100" />
                    </div>
                  ))}
                </div>
              ) : filteredLeads.length === 0 ? (
                <div className="text-center py-12 text-slate-600">
                  <TrendingUp className="w-16 h-16 mx-auto mb-4 text-slate-300" />
                  {loadError ? (
                    // Load failed - don't pretend the funnel is empty.
                    <p className="font-medium">Leads unavailable right now. Use Retry above.</p>
                  ) : statusFilter === "active" ? (
                    <>
                      <p className="font-medium">Your active pipeline is empty.</p>
                      <p className="text-sm text-slate-500 mt-1">
                        New enquiries land here automatically. Use the chips above to view archived leads.
                      </p>
                      <Link href={withSlug("/admin/leads/new")} className="mt-4 inline-block">
                        <Button>
                          <Plus className="w-4 h-4 mr-2" />
                          Add your first lead
                        </Button>
                      </Link>
                    </>
                  ) : (
                    <p>No leads match this filter.</p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredLeads.map((lead) => {
                    const links: LeadLinks = linksByLeadId.get(lead.id) || {
                      quoteCount: 0,
                      quotes: [],
                      latestQuoteId: null,
                      latestQuoteStatus: null,
                      orderIds: [],
                      orderId: null,
                      orderStatus: null,
                      clientId: lead.converted_to_client_id ?? null,
                      resolved: {
                        source: "lead",
                        sourceLabel: null,
                        eventDate: lead.event_date ?? null,
                        guestCount: lead.guest_count ?? null,
                        eventType: lead.event_type ?? null,
                        estimatedValue: typeof lead.estimated_value === "number" ? lead.estimated_value : null,
                        venueName: null,
                      },
                    };
                    const suggestion = deriveLeadSuggestion(lead, links);
                    const leadEmail = lead.client_email || lead.email || "";
                    const leadPhone = lead.client_phone || lead.phone || "";
                    const ageDays = lead.created_at
                      ? Math.floor((Date.now() - new Date(lead.created_at).getTime()) / 86_400_000)
                      : null;
                    return (
                    <div
                      key={lead.id}
                      id={`lead-row-${lead.id}`}
                      className={`rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50/70 sm:p-4 ${
                        suggestion.tone === "urgent" ? "ring-2 ring-rose-200" : ""
                      } ${
                        focusedLeadId === lead.id ? "ring-2 ring-amber-400 ring-inset bg-amber-50 animate-pulse" : ""
                      }`}
                    >
                      <div className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,23rem)] lg:gap-6">
                        <div className="min-w-0">
                          <div className="mb-2 min-w-0 space-y-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <label className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-300 bg-white" title="Select lead">
                              <input
                                type="checkbox"
                                checked={leadSelection.selectedIds.has(lead.id)}
                                onChange={() => leadSelection.toggle(lead.id)}
                                aria-label={`Select lead ${lead.client_name || lead.client_email || lead.id}`}
                                className="h-4 w-4 accent-brand-primary"
                              />
                            </label>
                            <h3 className="min-w-0 max-w-full font-semibold text-slate-900">
                              <button
                                type="button"
                                aria-expanded={expandedLeadId === lead.id}
                                aria-controls={`lead-details-${lead.id}`}
                                onClick={() => setExpandedLeadId(expandedLeadId === lead.id ? null : lead.id)}
                                className="inline-flex max-w-full items-center gap-1.5 rounded-sm text-left underline decoration-transparent underline-offset-4 transition hover:text-brand-primary hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2"
                                title={`${expandedLeadId === lead.id ? "Hide" : "Open"} details for ${lead.client_name || "this lead"}`}
                              >
                                <span className="break-words">{lead.client_name || "Unknown lead"}</span>
                                <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${expandedLeadId === lead.id ? "rotate-180" : ""}`} aria-hidden="true" />
                              </button>
                            </h3>
                            <RegionBadge regionId={(lead as any).region_id} />
                            </div>
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <Badge className={`${getStatusColor(lead.status || "new")} shrink-0 px-2 py-0.5 text-[11px] leading-4`}>
                              {lead.status || "new"}
                            </Badge>
                            {/* Wave 70.85: unreachable-lead guard. A
                                lead with no email AND no phone can't
                                be contacted from the system at all -
                                the operator wastes a click on the
                                red Send-follow-up CTA, gets a toast
                                saying "no email", and learns the
                                hard way. Amber chip surfaces the
                                problem on the row so the next move
                                is obvious. */}
                            {!leadEmail && !leadPhone && (
                              <Badge
                                className="shrink-0 gap-1 border-amber-200 bg-amber-100 px-2 py-0.5 text-[11px] leading-4 text-amber-800"
                                title="No email or phone on this lead - the operator can't contact them from inside the system. Open Details to add a channel."
                              >
                                  <MailQuestion className="h-3 w-3" />
                                Unreachable
                              </Badge>
                            )}
                            {/* Wave 70.86: past event_date warning. A
                                lead with an event date in the past
                                is either already played out (move to
                                Won / Lost) or stale (archive). Either
                                way the row shouldn't read as a fresh
                                opportunity. Rose chip surfaces the
                                stale-date so the operator re-qualifies
                                or archives. Hidden once the lead is
                                won / lost / converted (the archive
                                bucket already covers it). */}
                            {(() => {
                              const eventDate = links.resolved.eventDate || lead.event_date;
                              if (!eventDate) return null;
                              const status = (lead.status || "new").toLowerCase();
                              if (status === "won" || status === "converted" || status === "lost") return null;
                              const todayIso = toLocalISO(new Date());
                              const ed = String(eventDate).slice(0, 10);
                              if (ed >= todayIso) return null;
                              return (
                                <Badge
                                  className="shrink-0 gap-1 border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] leading-4 text-rose-800"
                                  title={`Event date ${ed} has already passed. Re-qualify the lead with a new date or mark Lost / Won.`}
                                >
                                  <Clock className="h-3 w-3" />
                                  Event date passed
                                </Badge>
                              );
                            })()}
                            {/* Provenance / conversion pills.
                                Single quote -> direct link.
                                Multiple quotes -> dropdown picker so the
                                operator can pick the right alternate
                                (caterers commonly send 2-3 to the same
                                lead - buffet vs plated, 100 vs 150 pax). */}
                            {links.quoteCount === 1 && links.latestQuoteId && (
                              <Link
                                href={withSlug(`/admin/quotes/new?fromQuoteId=${links.latestQuoteId}`)}
                                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-brand-primary/20 bg-brand-primary/10 px-2 text-[11px] font-medium leading-4 text-brand-primary hover:bg-brand-primary/15"
                              >
                                <FileText className="h-3 w-3" />
                                1 quote
                              </Link>
                            )}
                            {links.quoteCount > 1 && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <button
                                    type="button"
                                    className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-brand-primary/20 bg-brand-primary/10 px-2 text-[11px] font-medium leading-4 text-brand-primary hover:bg-brand-primary/15"
                                  >
                                    <FileText className="h-3 w-3" />
                                    {links.quoteCount} quotes
                                    <ChevronDown className="h-3 w-3" />
                                  </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start" className="w-72">
                                  {links.quotes.map((q) => (
                                    <DropdownMenuItem
                                      key={q.id}
                                      onClick={() => router.push(withSlug(`/admin/quotes/new?fromQuoteId=${q.id}`))}
                                      className="flex flex-col items-start gap-0.5"
                                    >
                                        <span className="text-xs font-medium text-slate-900">
                                        {formatQuoteLabel(q)}
                                      </span>
                                      {q.createdAt && (
                                        <span className="text-[11px] text-slate-500">
                                          Created {formatLocalDate(q.createdAt)}
                                        </span>
                                      )}
                                    </DropdownMenuItem>
                                  ))}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                            {links.orderId && (() => {
                              // Wave 70.32 - pill colour + label
                              // reflect the order's actual status.
                              // Falls back to "linked order" when
                              // status hasn't hydrated yet.
                              const meta = orderStatusBadge(links.orderStatus);
                              const label = meta?.label ?? "Linked";
                              const classes = meta?.classes ?? "text-slate-700 border-slate-200 bg-slate-50 hover:bg-slate-100";
                              const hoverClasses = meta?.label === "Booked" || meta?.label === "Delivered" || meta?.label === "Completed"
                                ? "hover:bg-emerald-100"
                                : meta?.label === "Pending"   ? "hover:bg-amber-100"
                                : meta?.label === "Cancelled" ? "hover:bg-rose-100"
                                : meta?.label === "In prep"   ? "hover:bg-slate-100"
                                : meta?.label === "Ready" || meta?.label === "Driving" ? "hover:bg-emerald-100"
                                : "hover:bg-slate-100";
                              return (
                                <Link
                                  href={withSlug(staffOrderHref(links.orderId, "admin"))}
                                  className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium leading-4 ${classes} ${hoverClasses}`}
                                  title={`Linked order is ${label.toLowerCase()}. Click to open.`}
                                >
                                  <ShoppingCart className="h-3 w-3" />
                                  {label.toLowerCase()}
                                </Link>
                              );
                            })()}
                            {links.clientId && (
                              <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium leading-4 text-slate-700">
                                <UserCheck className="h-3 w-3" />
                                client
                              </span>
                            )}
                            {ageDays !== null && (
                              <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] leading-4 text-slate-600">
                                <Clock className="h-3 w-3" />
                                {ageDays}d old
                              </span>
                            )}
                            </div>
                          </div>
                          {/* Separate the suggested action from its reason
                              and the contact channels below. */}
                          <p className="mb-1 mt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Suggested next step</p>
                          <button
                            type="button"
                            onClick={() => runSuggestionAction(lead, links, suggestion.kind)}
                            className={`inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-md border px-2.5 py-1 text-left text-xs font-semibold leading-4 hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 ${
                              suggestion.tone === "urgent"
                                ? "border-rose-200 bg-rose-50 text-rose-700"
                                : suggestion.tone === "warm"
                                  ? "border-amber-200 bg-amber-50 text-amber-800"
                                  : "border-slate-200 bg-slate-50 text-slate-700"
                            }`}
                            title="Take the suggested next step"
                          >
                            {suggestionCtaIcon(suggestion.kind)}
                            {suggestion.label}
                          </button>
                          <p className="mb-2 mt-1 break-words text-[11px] leading-4 text-slate-600">{suggestion.reason}</p>
                          <div className="grid min-w-0 grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {lead.company_name && (
                              <span className="flex min-w-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs leading-4 text-slate-700">
                                <UserCheck className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                {lead.company_name}
                              </span>
                            )}
                            {leadEmail && (
                              <a
                                href={`mailto:${leadEmail}`}
                                aria-label={`Email ${leadEmail}`}
                                className="flex min-w-0 items-start gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[11px] leading-4 text-slate-700 hover:border-slate-300 hover:text-brand-primary"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                                <span className="min-w-0 break-all">{leadEmail}</span>
                              </a>
                            )}
                            {leadPhone && (
                              <a
                                href={`tel:${leadPhone}`}
                                className="flex min-w-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[11px] leading-4 text-slate-700 hover:border-slate-300 hover:text-brand-primary"
                                aria-label={`Call ${leadPhone}`}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Phone className="h-3.5 w-3.5 shrink-0" />
                                <span className="min-w-0 break-all">{leadPhone}</span>
                              </a>
                            )}
                          </div>
                        </div>
                        {/* Keep the next step prominent and put the secondary
                            actions on one compact toolbar at every width. */}
                        <div className="flex min-w-0 w-full flex-nowrap items-center justify-start gap-2 lg:justify-end">
                          <WhatsAppTemplateSend
                            entityType="lead"
                            entityId={lead.id}
                            companyId={profile?.company_id ?? user?.company_id}
                            recipientName={lead.client_name || lead.contact_name}
                            buttonLabel="Enquiry templates (3)"
                            compactOnMobile
                            iconOnly
                            className="max-w-full justify-center border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                          />
                          {lead.source === "embed" && <WhatsAppTemplateSend
                            entityType="lead_admin"
                            entityId={lead.id}
                            companyId={profile?.company_id ?? user?.company_id}
                            recipientName="your admins"
                            buttonLabel="Notify admins"
                            compactOnMobile
                            iconOnly
                            className="justify-center"
                          />}
                          <LeadWhatsAppButton lead={lead} label="Custom WhatsApp message" compactOnMobile iconOnly className="max-w-full justify-center" />
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-11 w-11 shrink-0 px-0 sm:h-9 sm:w-9 sm:px-0"
                                aria-label={`More actions for ${lead.client_name || lead.contact_name || "lead"}`}
                                title="More lead actions"
                              >
                                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="max-h-[min(70vh,28rem)] w-64 overflow-y-auto">
                              <DropdownMenuItem
                                className="text-xs"
                                disabled={!(lead.client_email || lead.email)}
                                onClick={() => {
                                  setEmailLeadDefaultOptionId(null);
                                  setEmailLead(lead);
                                }}
                              >
                                <Mail className="h-4 w-4" /> Email lead
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-xs"
                                disabled={!(lead.client_email || lead.email)}
                                onClick={() => {
                                  setEmailLeadDefaultOptionId("outside_service_area");
                                  setEmailLead(lead);
                                }}
                              >
                                <MapPin className="h-4 w-4" /> Outside service area email
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-xs"
                                onClick={() => setExpandedLeadId(expandedLeadId === lead.id ? null : lead.id)}
                              >
                                {expandedLeadId === lead.id ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                {expandedLeadId === lead.id ? "Hide lead details" : "Show lead details"}
                              </DropdownMenuItem>
                              {!links.orderId && !["open_quote_draft", "convert_to_order", "send_quote"].includes(suggestion.kind) && (
                                <>
                                  <DropdownMenuSeparator />
                                  {links.quoteCount === 0 ? (
                                    <DropdownMenuItem
                                      className="text-xs"
                                      onClick={() => {
                                        void flipLeadToQuoted(lead);
                                        router.push(withSlug(`/admin/quotes/new?leadId=${lead.id}`));
                                      }}
                                    >
                                      <FileText className="h-4 w-4" /> Start a new quote
                                    </DropdownMenuItem>
                                  ) : links.quoteCount === 1 && links.latestQuoteId ? (
                                    <DropdownMenuItem
                                      className="text-xs"
                                      onClick={() => router.push(withSlug(`/admin/quotes/new?fromQuoteId=${links.latestQuoteId}`))}
                                    >
                                      <FileText className="h-4 w-4" /> Edit quote
                                    </DropdownMenuItem>
                                  ) : (
                                    <>
                                      {links.quotes.map((q) => (
                                        <DropdownMenuItem
                                          key={q.id}
                                          className="text-xs"
                                          onClick={() => router.push(withSlug(`/admin/quotes/new?fromQuoteId=${q.id}`))}
                                        >
                                          <FileText className="h-4 w-4" /> {formatQuoteLabel(q)}
                                        </DropdownMenuItem>
                                      ))}
                                      <DropdownMenuItem
                                        className="text-xs font-medium text-brand-primary"
                                        onClick={() => router.push(withSlug(`/admin/quotes/new?leadId=${lead.id}`))}
                                      >
                                        <Plus className="h-4 w-4" /> Start a new quote
                                      </DropdownMenuItem>
                                    </>
                                  )}
                                </>
                              )}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-xs text-rose-700 focus:text-rose-700"
                                onClick={() => setDeleteTarget(lead)}
                              >
                                <Trash2 className="h-4 w-4" /> Delete lead
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                      {expandedLeadId === lead.id && (
                        <div id={`lead-details-${lead.id}`} className="mt-4 min-w-0 overflow-hidden break-words border-t border-slate-200 pt-4 text-xs sm:text-sm">
                          {/* Provenance caption - tells the operator
                              which underlying record we're reading
                              from. Keeps drift bugs visible: if a
                              booked lead reads the lead row, the team
                              knows immediately. */}
                          <div className="mb-3 flex min-w-0 flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
                            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white text-slate-500">
                              {links.resolved.source === "order" ? <ShoppingCart className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Record source</p>
                              <p className="break-words text-xs font-medium leading-4 text-slate-800">
                            {links.resolved.source === "order"
                              // Wave 70.32 - caption verb reflects
                              // the order's real status. "Booked" only
                              // when the order really is confirmed-or-
                              // later. Pending/cancelled etc. read
                              // honestly so the operator isn't misled.
                              ? (() => {
                                  const meta = orderStatusBadge(links.orderStatus);
                                  const verb = !meta
                                    ? "Pulled from order"
                                    : meta.label === "Booked"     ? "Pulled from booked order"
                                    : meta.label === "Pending"    ? "Pulled from pending order"
                                    : meta.label === "Cancelled"  ? "Pulled from cancelled order"
                                    : `Pulled from ${meta.label.toLowerCase()} order`;
                                  return `${verb} ${links.resolved.sourceLabel || ""}`.trim();
                                })()
                              : links.resolved.source === "quote"
                                ? `Pulled from quote ${links.resolved.sourceLabel || ""}`.trim()
                                : "From the original enquiry"}
                            {links.resolved.source !== "lead" && links.resolved.venueName && (
                              <> · {links.resolved.venueName}</>
                            )}
                              </p>
                            </div>
                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              {links.resolved.source === "quote" && links.latestQuoteId && (
                                <Link href={withSlug(`/admin/quotes/new?fromQuoteId=${links.latestQuoteId}`)} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-brand-primary/20 bg-white px-2.5 text-xs font-medium text-brand-primary hover:bg-brand-primary/5">
                                  <FileText className="h-3.5 w-3.5" /> Open quote
                                </Link>
                              )}
                              {links.resolved.source === "order" && links.orderId && (
                                <Link href={withSlug(staffOrderHref(links.orderId, "admin"))} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                                  <ShoppingCart className="h-3.5 w-3.5" /> Open order
                                </Link>
                              )}
                            </div>
                          </div>
                          <div className="mt-3 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
                          <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-2.5 sm:p-3">
                            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Event date</p>
                            <p className="break-words text-xs font-semibold tabular-nums text-slate-900 sm:text-sm">
                              {links.resolved.eventDate
                                ? formatLocalDate(links.resolved.eventDate)
                                : "TBD"}
                            </p>
                          </div>
                          <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-2.5 sm:p-3">
                            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Guests</p>
                            <p className="break-words text-xs font-semibold tabular-nums text-slate-900 sm:text-sm">
                              {links.resolved.guestCount ?? "TBD"}
                            </p>
                          </div>
                          <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-2.5 sm:p-3">
                            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Event type</p>
                            <p className="break-words text-xs font-semibold text-slate-900 sm:text-sm">
                              {links.resolved.eventType || "Not specified"}
                            </p>
                          </div>
                          <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-2.5 sm:p-3">
                            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Estimated value</p>
                            <p className="break-words text-xs font-semibold tabular-nums text-slate-900 sm:text-sm">
                              {typeof links.resolved.estimatedValue === "number" && links.resolved.estimatedValue > 0
                                ? formatZAR(links.resolved.estimatedValue, { decimals: 0 })
                                : "TBD"}
                            </p>
                          </div>
                          </div>
                          {lead.notes && (
                            <div className="mt-3 min-w-0 rounded-lg border border-slate-200 bg-white p-3">
                              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Notes</p>
                              <p className="whitespace-pre-wrap break-words text-xs leading-5 text-slate-700">{lead.notes}</p>
                            </div>
                          )}
                          {/*
                            Menu picks from the client portal's rebook
                            form (requested_items JSONB). Displays as a
                            checklist the catering team can use as the
                            spine of the formal quote.
                          */}
                          {Array.isArray(lead.requested_items) && lead.requested_items.length > 0 && (
                            <section className="mt-4 min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
                              <div className="flex min-w-0 flex-col gap-2 border-b border-slate-200 bg-slate-50 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="min-w-0">
                                  <h4 className="text-xs font-semibold text-slate-900">Items requested by client</h4>
                                  <p className="mt-0.5 text-[11px] leading-4 text-slate-500">Requested menu choices to use when building the quote.</p>
                                </div>
                                <span className="inline-flex w-fit shrink-0 items-center rounded-full border border-brand-primary/20 bg-brand-primary/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-brand-primary">
                                  Client portal
                                </span>
                              </div>
                              <ul className="divide-y divide-slate-100">
                                {lead.requested_items.map((it: any, i: number) => {
                                  const dietaryTags = Array.isArray(it.dietary_tags)
                                    ? it.dietary_tags
                                    : typeof it.dietary_tags === "string"
                                      ? it.dietary_tags.split(",").map((tag: string) => tag.trim()).filter(Boolean)
                                      : [];
                                  return (
                                    <li
                                      key={`${it.menu_item_id || i}-${i}`}
                                      className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-3 px-3 py-3"
                                    >
                                      <div className="min-w-0">
                                        <p className="break-words text-xs font-semibold leading-4 text-slate-900">
                                          {it.item_name || "Requested menu item"}
                                        </p>
                                        {(it.category || dietaryTags.length > 0) && (
                                          <div className="mt-1.5 flex min-w-0 flex-wrap gap-1">
                                            {it.category && (
                                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium capitalize leading-4 text-slate-600">
                                                {it.category}
                                              </span>
                                            )}
                                            {dietaryTags.slice(0, 3).map((tag: string, tagIndex: number) => (
                                              <span key={`${tag}-${tagIndex}`} className="rounded-md border border-emerald-100 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium capitalize leading-4 text-emerald-800">
                                                {tag}
                                              </span>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                      <span className="inline-flex h-7 min-w-12 items-center justify-center rounded-md bg-slate-100 px-2 text-xs font-semibold tabular-nums text-slate-700">
                                        × {it.quantity ?? 1}
                                      </span>
                                    </li>
                                  );
                                })}
                              </ul>
                              <div className="border-t border-amber-200 bg-amber-50 px-3 py-2.5">
                                <p className="text-xs font-semibold text-amber-900">Pricing not set yet</p>
                                <p className="mt-0.5 text-[11px] leading-4 text-amber-800">Use these quantities as the starting line items when you build the quote.</p>
                              </div>
                            </section>
                          )}
                          {/*
                            Provenance: link back to the past order this
                            rebook came from, if any. Helps the team
                            replay context: who they are, what they
                            ordered last time.
                          */}
                          {lead.source_order_id && (
                            <div className="mt-3 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                              <p className="min-w-0 text-xs font-medium text-slate-700">Rebooked from a past order</p>
                              <Link
                                href={withSlug(staffOrderHref(lead.source_order_id, "admin"))}
                                className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                <ShoppingCart className="h-3.5 w-3.5" /> View original order
                              </Link>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                  })}
                </div>
              )}
          </PortalCard>
        </PortalShell>

        <Footer />
      </div>

      {/* Lead compose drawer - shared component, same UX as the Quote
          Management Compose drawer. Subject + body are pre-populated
          from the suggestion kind (Reply ASAP / Touch base / Win-back
          / etc.) with the lead's context woven in. The right rail
          shows the lead context (status, age, event date, source)
          so the operator never has to flick away while drafting. */}
      <ComposeDrawerHost
        open={!!composeLead}
        onClose={() => setComposeLead(null)}
      >
        {composeLead && (
          <LeadComposeDrawer
            lead={composeLead}
            kind={composeKind}
            fromName={fromName}
            companyId={profile?.company_id ?? null}
            quoteToken={linksByLeadId.get(composeLead.id)?.quotes[0]?.publicToken ?? null}
            onSent={async () => {
              // Wave 70.89: stamp last_contacted_at on every send,
              // not just the "new -> contacted" transition. The
              // suggestion engine reads this to compute "X days
              // quiet" instead of the old "X days since created"
              // (which kept claiming a freshly-contacted lead was
              // going cold). Flip to 'contacted' only when the
              // lead was still 'new'.
              try {
                const patch: Record<string, any> = { last_contacted_at: new Date().toISOString() };
                const wasNew = (composeLead.status || "new") === "new";
                if (wasNew) patch.status = "contacted";
                await leadService.updateLead(composeLead.id, patch as any);
                setLeads((prev) => prev.map((l) =>
                  l.id === composeLead.id
                    ? {
                        ...l,
                        last_contacted_at: patch.last_contacted_at,
                        status: wasNew ? "contacted" : l.status,
                      }
                    : l,
                ));
              } catch {
                // Non-fatal - the email's already on its way; the
                // worst case is the stamp didn't land and the
                // operator sees a stale "Xd quiet" until next
                // refresh.
              }
            }}
            onClose={() => setComposeLead(null)}
          />
        )}
      </ComposeDrawerHost>

      {/* Email button drawer: template picker (the lead's usual reply,
          "We're fully booked", blank). */}
      <ComposeDrawerHost open={!!emailLead} onClose={() => setEmailLead(null)}>
        {emailLead && (() => {
          const first = String(emailLead.client_name || emailLead.contact_name || "there").split(" ")[0];
          const eventDateLabel = emailLead.event_date
            ? new Date(emailLead.event_date).toLocaleDateString("en-ZA", { day: "numeric", month: "long" })
            : "your date";
          const reply = templateForLeadAction("reply_email", emailLead, fromName, profile?.company_id ?? null);
          return (
            <ClientEmailDrawer
              key={`${emailLead.id}:${emailLeadDefaultOptionId || "default"}`}
              title={`Email ${emailLead.client_name || emailLead.contact_name || "this lead"}`}
              contextLabel="This lead"
              contextRows={[
                { label: "Email", value: emailLead.client_email || emailLead.email || "(none)" },
                { label: "Phone", value: emailLead.client_phone || emailLead.phone || "-" },
                { label: "Status", value: emailLead.status || "new" },
                ...(emailLead.event_type ? [{ label: "Event type", value: emailLead.event_type as string }] : []),
                ...(emailLead.event_date ? [{ label: "Event date", value: eventDateLabel }] : []),
                ...(emailLead.guest_count != null ? [{ label: "Guests", value: String(emailLead.guest_count) }] : []),
              ]}
              recipient={{
                name: emailLead.client_name || emailLead.contact_name || "there",
                email: emailLead.client_email || emailLead.email || null,
                phone: emailLead.client_phone || emailLead.phone || null,
                clientId: emailLead.converted_to_client_id || null,
              }}
              companyId={profile?.company_id ?? null}
              fromName={fromName}
              vars={{
                first_name: first,
                client_name: emailLead.client_name || emailLead.contact_name || "",
                event_name: emailLead.event_type || "your event",
                event_date: eventDateLabel,
                guest_count: emailLead.guest_count ?? "",
              }}
              extraOptions={[{ id: "reply", label: "Reply to their enquiry", subject: reply.subject, body: reply.body }]}
              defaultOptionId={emailLeadDefaultOptionId || undefined}
              showServiceAreaOption
              onSent={async () => {
                // Same contact stamp as the suggested-action drawer.
                try {
                  const patch: Record<string, any> = { last_contacted_at: new Date().toISOString() };
                  const wasNew = (emailLead.status || "new") === "new";
                  if (wasNew) patch.status = "contacted";
                  await leadService.updateLead(emailLead.id, patch as any);
                  setLeads((prev) => prev.map((l) => (l.id === emailLead.id
                    ? { ...l, last_contacted_at: patch.last_contacted_at, status: wasNew ? "contacted" : l.status }
                    : l)));
                } catch { /* email already sent; stamp is best-effort */ }
              }}
              onClose={() => setEmailLead(null)}
            />
          );
        })()}
      </ComposeDrawerHost>

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this lead?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && (
                <>
                  <span className="block mb-2">
                    This permanently removes <span className="font-medium text-slate-900">{deleteTarget.client_name || "(unnamed)"}</span>
                    {deleteTarget.client_email && (
                      <> · {deleteTarget.client_email}</>
                    )}
                    {deleteTarget.event_date && (
                      <> · event {new Date(deleteTarget.event_date).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })}</>
                    )}.
                  </span>
                  <span className="block text-rose-600">
                    This cannot be undone. Linked quotes are unaffected.
                  </span>
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-rose-600 hover:bg-rose-700 focus:ring-rose-600"
            >
              {deleting ? "Deleting..." : "Delete lead"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <BulkDeleteConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        selectedCount={leadSelection.selectedCount}
        itemLabel="lead"
        details="Selected leads will be soft-deleted from the active pipeline. Linked quotes and orders stay on file."
        busy={bulkDeleting}
        onConfirm={handleBulkDeleteLeads}
      />

      {/* Audit fix (2026-07-02): user_metadata.company_id is only set
          for accounts whose auth metadata was stamped at signup; the
          canonical id lives on the profile-backed user.company_id.
          The old prop left ChatBot company-less for most staff. */}
      <ChatBot userRole="admin" companyId={user?.company_id} />

      {/* Bulk-import modal removed - imports live on /admin/contacts now. */}

      {/* Lead -> order conversion dialog. Pre-flight checks the
          lead's quote state and routes to the right next step
          (confirm, accept-quote-first, or create-quote-first). */}
      <ConvertLeadDialog
        open={!!convertLead}
        onOpenChange={(o) => {
          if (!o) setConvertLead(null);
        }}
        lead={convertLead}
        onConverted={({ orderId, orderNumber }) => {
          toast({
            title: "Order created",
            description: orderNumber
              ? `Booked as ${orderNumber}.`
              : "Lead converted to a confirmed order.",
          });
          setConvertLead(null);
          // Refresh the leads page in the background so the row picks
          // up the new "booked" pill on return, and deep-link straight
          // into the new orders dashboard with the order pre-selected.
          void loadLeads();
          router.push(withSlug(staffOrderHref(orderId, "admin")));
        }}
      />
    </>
  );
}

// LDS-A (LDS-10): leads is the sales_admin's primary CRM surface.
// Middleware already gates /admin/* to them; matching the component-
// level rule. Region admin reads via RLS narrowing.
export default function AdminLeads() {
  return (
    <ProtectedRoute allowedRoles={[UserRole.SUPER_ADMIN, UserRole.OWNER, UserRole.COMPANY_ADMIN, UserRole.ADMIN, UserRole.SALES_ADMIN, UserRole.REGION_ADMIN]}>
      <AdminLeadsInner />
    </ProtectedRoute>
  );
}

/**
 * Lead-side wrapper around the shared MessageComposer. Builds the
 * context-rail rows + the suggested template from the lead row and
 * the action kind the operator clicked.
 *
 * The template helper (templateForLeadAction) lives at module scope
 * so this component stays easy to test in isolation.
 */
function LeadComposeDrawer({
  lead, kind, fromName, companyId, quoteToken, onSent, onClose,
}: {
  lead: any;
  kind: LeadActionKind;
  fromName: string;
  companyId?: string | null;
  quoteToken?: string | null;
  onSent: () => Promise<void> | void;
  onClose: () => void;
}) {
  const { slug } = useTenantHref();
  const quoteUrl = quoteToken ? buildPublicQuoteUrl(quoteToken, slug) || "" : "";
  const tpl = templateForLeadAction(kind, lead, fromName, companyId, quoteUrl);

  const ageDays = lead.created_at
    ? Math.floor((Date.now() - new Date(lead.created_at).getTime()) / 86_400_000)
    : null;
  const eventDateLabel = lead.event_date
    ? new Date(lead.event_date).toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" })
    : "Not set";

  const ctaText = suggestionCtaText(kind);
  const headerSubtitle =
    kind === "reply_email" ? "Brand-new enquiry, get a response across before they shop around."
    : kind === "touch_base" ? "A warm check-in to keep the lead warm without pushing too hard."
    : kind === "follow_up"  ? "It has gone quiet. Last chance to nudge before the lead goes cold."
    : kind === "chase_quote" ? "Quote sent, no reply. Friendly chase with the door still open."
    : kind === "winback"    ? "Quote did not land, soft win-back so we stay top of mind."
    : kind === "reopen"     ? "Lead is marked lost. Door-open note, no pressure."
    : "Personal follow-up. Sent through your own inbox so it looks like it came from you.";

  return (
    <MessageComposer
      icon={suggestionCtaIcon(kind)}
      title={`${ctaText} for ${lead.client_name || lead.contact_name || "this lead"}`}
      subtitle={headerSubtitle}
      contextLabel="This lead"
      contextRows={[
        { label: "Email",       value: lead.client_email || lead.email || "(none)", title: lead.client_email || lead.email || "(none)" },
        { label: "Phone",       value: lead.client_phone || lead.phone || "-" },
        { label: "Status",      value: lead.status || "new" },
        { label: "Source",      value: lead.source ? lead.source.replace(/_/g, " ") : "manual" },
        ...(lead.event_type ? [{ label: "Event type", value: lead.event_type as string }] : []),
        ...(lead.event_date ? [{ label: "Event date", value: eventDateLabel }] : []),
        ...(lead.guest_count != null ? [{ label: "Guests", value: String(lead.guest_count) }] : []),
        ...(lead.budget_range ? [{ label: "Budget", value: lead.budget_range as string }] : []),
        ...(ageDays !== null ? [{ label: "Lead age", value: `${ageDays}d`, divider: true }] : []),
      ]}
      recipient={{
        name: lead.client_name || lead.contact_name || "there",
        email: lead.client_email || lead.email || null,
        phone: lead.client_phone || lead.phone || null,
        clientId: lead.converted_to_client_id || null,
      }}
      template={{ subject: tpl.subject, body: tpl.body }}
      fromName={fromName}
      directEmail={companyId ? { companyId } : undefined}
      footerHint={
        "Edit freely, the wording is just a starting point based on this lead's status. Drag the left edge of this drawer to give yourself more room."
      }
      onSent={onSent}
      whatsapp={{
        kind: "client",
        ctx: {
          contactName: lead.client_name || lead.contact_name || "",
          eventName: lead.event_type || null,
          eventDate: lead.event_date
            ? new Date(lead.event_date).toLocaleDateString("en-ZA", { day: "numeric", month: "short" })
            : null,
          guestCount: lead.guest_count ?? null,
          fromName,
        },
        templates: ["lead_followup", "quote_sent", "quote_chase"],
        defaultTemplate:
          kind === "reply_email" ? "lead_followup"
          : kind === "chase_quote" ? "quote_chase"
          : "lead_followup",
      }}
      onClose={onClose}
    />
  );
}
