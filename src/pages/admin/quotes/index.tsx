import { useState, useEffect, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/router";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { UserRole } from "@/types/app";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ComposeDrawerHost } from "@/components/messaging/ComposeDrawerHost";
import { MessageComposer, type ContextRow } from "@/components/messaging/MessageComposer";
import { ClientEmailDrawer } from "@/components/messaging/ClientEmailDrawer";
import { WhatsAppButton } from "@/components/messaging/WhatsAppButton";
import { WhatsAppTemplateSend } from "@/components/messaging/WhatsAppTemplateSend";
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
// Wave 70.50b - structured Mark-lost dialog (replaces window.prompt).
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Banknote, Plus, Calendar, Mail, MapPin, Users, FileText, Edit, Send, Copy, ExternalLink, Search, Flame, Sparkles, Crown, Snowflake, AlertTriangle, Clock, Inbox, ArrowRight, Trash2, CalendarDays, Gift, CheckCircle, List, LayoutGrid, Download, X, RefreshCw, MoreHorizontal, Upload } from "lucide-react";
import { useFuzzyItems } from "@/hooks/useFuzzySearch";
import { Quote } from "@/types";
import { Footer } from "@/components/Footer";
import { NoIndexMeta } from "@/components/NoIndexMeta";
import { AdminNav } from "@/components/admin/AdminNav";
import { PortalShell, PortalHeader,
  PageWorkbench, PortalCard, StatTile,
} from "@/components/portal/ui";
import { RowPrimaryAction } from "@/components/admin/RowPrimaryAction";
import { BulkDeleteConfirmDialog, BulkDeleteToolbar, useVisibleBulkSelection } from "@/components/admin/BulkDeleteControls";
import { AdminControlGroup, AdminFilterChip, AdminSavedViewChips, AdminSearchField, AdminSegmentedControl } from "@/components/admin/AdminControlSurface";
import {
  computeFollowupState,
  loadFollowupLogsForQuotes,
  readCadenceFromAdminSettings,
  recordFollowupSent,
  templateKeyFor,
  TRAFFIC_LIGHT_CLASS,
  type FollowupLogRow,
  type FollowupState,
} from "@/services/quoteFollowupService";
import Head from "next/head";
import { useAuth } from "@/contexts/AuthContext";
import { ImportRecordsModal } from "@/components/admin/ImportRecordsModal";
import { useRegionFilter } from "@/contexts/RegionFilterContext";
import { RegionBadge } from "@/components/admin/RegionBadge";
import { LazyChatBot as ChatBot } from "@/components/chatbot/LazyChatBot";
import { quoteService } from "@/services/quoteService";
import { trackRecentlyViewed } from "@/components/admin/RecentlyViewedWidget";
import { QuoteSendDialog, type QuoteSendDialogQuote } from "@/components/billing/QuoteSendDialog";
import { DashboardDateRange, resolvePreset, type DateRange } from "@/components/dashboard/DashboardDateRange";
import { useToast } from "@/hooks/use-toast";
import { useTenantCurrency } from "@/hooks/useTenantCurrency";
import { CURRENCY_CONFIG, type CurrencyCode } from "@/lib/currencyUtils";
import { useTenantHref } from "@/lib/tenantUrl";
import { formatLocalDate } from "@/lib/localFormat";
import { formatClock, formatClockWithAlt } from "@/lib/portalTime";
import { composeEmail, templateForQuote, templateSweetener, type QuoteStatus } from "@/lib/composeEmail";
import { buildPublicQuoteUrl } from "@/services/publicQuoteService";
import { getOrderPaymentSummary } from "@/lib/paymentStatus";
import {
  pushQuoteToAccounting,
  accountingProviderLabel,
  type AccountingProvider,
  type PushResult,
} from "@/services/accountingExportService";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  deriveQuoteIntelligence,
  summariseAutoEmailsByQuote,
  quoteSortKey,
  countByBucket,
  type QuoteBucket,
  type QuoteRowState,
} from "@/lib/quoteIntelligence";
import {
  buildDiaryIndex,
  computeDiarySignal,
  DIARY_TONE,
  type DiaryEntry,
  type DiarySignal,
} from "@/lib/quoteDiarySignal";
import { loadQuoteDiary, quoteDiaryRange } from "@/services/quoteDiaryService";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/lib/errors/dbErrorMessage";
import { cn } from "@/lib/utils";
import { toLocalISO, toZonedISO, DEFAULT_TENANT_TIMEZONE } from "@/lib/localDate";
import { isQuotePastExpiry, readQuoteExpiryMode, type QuoteExpiryMode } from "@/lib/quoteExpiryPolicy";
import { getEventCapacityForDate, type EventCapacityCheck } from "@/lib/eventCapacity";
import { notifyQuoteUpdated } from "@/services/quote/quoteNotifications";
import { AmountChangeAction } from "@/components/admin/financial/AmountChangeAction";
import { loadLatestDocumentAmountChanges } from "@/services/documentAmountChanges";
import { useServiceAreaEmailAvailability } from "@/hooks/useServiceAreaEmailAvailability";
import { recordDocumentAmountChange } from "@/services/documentAmountChanges";
import { quoteValueTotal } from "@/lib/quotes/quoteValueTotal";
import QuoteAcceptanceContext from "@/components/quotes/QuoteAcceptanceContext";

const QuoteOptimizationWorkbench = dynamic(() => import("@/components/quotes/QuoteOptimizationWorkbench"), { ssr: false });

// TIGHTEN I.84: module-scope ZAR formatter kept as a fallback for any
// sibling helpers / dialogs that reference it from outside the main
// QuotesPage scope. The MAIN component shadows this with a tenant-
// aware version so all in-component fmtMoney.format(x) calls use the
// correct symbol.
// Exact cents + dot-decimal like formatZAR (Callum 2026-07-08), no rounding.
const fmtMoney = {
  format: (n: number) =>
    new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", minimumFractionDigits: 2, maximumFractionDigits: 2 })
      .formatToParts(n || 0).map((p) => {
        if (p.type === "group") return " ";
        if (p.type === "decimal") return ".";
        return p.value.replace(/\s/g, " ");
      }).join(""),
};

/**
 * Wave 70.32 - maps the linked order's status to a short pill label
 * + colour tone for the "this quote was converted" badge. Previously
 * the badge said a blanket "booked" no matter what state the order
 * was in - misleading when the order was still pending / draft /
 * cancelled. This returns the real state instead.
 *
 * Returns null when the status is unknown so the caller can fall
 * back to a neutral "converted" label.
 */
function orderStatusBadge(status: string | null | undefined): { label: string; classes: string } | null {
  if (!status) return null;
  const s = status.toLowerCase();
  // Pending / draft - order exists but client hasn't confirmed.
  if (s === "pending" || s === "draft" || s === "quote") {
    return { label: "Pending", classes: "text-amber-700 border-amber-200 bg-amber-50" };
  }
  // Cancelled / declined - terminal failure.
  if (s === "cancelled" || s === "declined" || s === "rejected") {
    return { label: "Cancelled", classes: "text-rose-700 border-rose-200 bg-rose-50" };
  }
  // Active production states. Command-centre colour rule (2026-07-02):
  // status pills carry SEMANTIC colours - success = emerald, never
  // brand paint.
  if (s === "confirmed") return { label: "Booked",    classes: "text-emerald-700 border-emerald-200 bg-emerald-50" };
  if (s === "preparing") return { label: "In prep",   classes: "text-slate-700 border-slate-200 bg-slate-50" };
  if (s === "ready")     return { label: "Ready",     classes: "text-emerald-700 border-emerald-200 bg-emerald-50" };
  if (s === "in_transit") return { label: "Driving",  classes: "text-emerald-700 border-emerald-200 bg-emerald-50" };
  if (s === "delivered") return { label: "Delivered", classes: "text-emerald-700 border-emerald-200 bg-emerald-50" };
  if (s === "completed" || s === "paid") return { label: "Completed", classes: "text-emerald-700 border-emerald-200 bg-emerald-50" };
  // Unknown - show the raw status capitalised so we never invent a meaning.
  return { label: status[0].toUpperCase() + status.slice(1).replace(/_/g, " "), classes: "text-slate-700 border-slate-200 bg-slate-50" };
}

/**
 * Maps a Quote row -> the QuoteStatus our compose templates know about.
 * Folds in an "expired" check based on the company rule so an old "sent" quote
 * gets the urgency template instead of the default follow-up.
 */
function deriveQuoteStatus(quote: Quote, expiryMode: QuoteExpiryMode, timezone: string): QuoteStatus {
  const status = quote.status as QuoteStatus;
  // Enum cleanup (flow audit Leg B): 'revised' + 'viewed' dropped
  // from quote_status. Only 'sent' is active-and-action-needed now.
  if (status === "sent") {
    if (isQuotePastExpiry(quote, expiryMode, toZonedISO(new Date(), timezone))) return "expired";
  }
  return status;
}

/**
 * Phase 8 #8: pipeline kanban. Six columns keyed off the
 * intelligence bucket (action_needed / in_play / stale / won /
 * expired / lost). Cards show the minimum the sales lead needs
 * to triage: client, total, event date, last action label.
 * Click jumps to the row in the list view.
 */
const PIPELINE_COLUMNS: Array<{
  bucket: Exclude<QuoteBucket, "all">;
  title: string;
  tone: string;
  Icon: any;
}> = [
  { bucket: "action_needed",      title: "Action needed",      tone: "border-rose-300 bg-rose-50",       Icon: Flame },
  { bucket: "in_play",            title: "In play",            tone: "border-brand-primary/30 bg-brand-primary/10",       Icon: Sparkles },
  { bucket: "stale",              title: "Stale",              tone: "border-amber-300 bg-amber-50",     Icon: Clock },
  // Accepted / booked but no deposit received yet - chase for money.
  { bucket: "accepted_awaiting_deposit", title: "Awaiting deposit", tone: "border-rose-300 bg-rose-50",  Icon: Clock },
  { bucket: "won",                title: "Won",                tone: "border-brand-primary/30 bg-brand-primary/10", Icon: Crown },
  // TIGHTEN I.62: distinct bucket so "won then cancelled" isn't
  // silently lumped in with either Won (overstating conversion) or
  // Lost (mixing with genuinely-declined quotes). Warm-amber palette
  // signals "outcome notable but recoverable".
  { bucket: "won_then_cancelled", title: "Won, order cancelled", tone: "border-amber-300 bg-amber-50",    Icon: AlertTriangle },
  { bucket: "expired",            title: "Expired",            tone: "border-orange-300 bg-orange-50",   Icon: AlertTriangle },
  { bucket: "lost",               title: "Lost",               tone: "border-slate-300 bg-slate-50",     Icon: Snowflake },
];

// The Open chip is the working queue, not an audit view. Terminal and
// lapsed outcomes must not remain visible after an operator closes a quote.
const OPEN_QUOTE_BUCKETS = new Set<QuoteBucket>([
  "action_needed",
  "in_play",
  "stale",
  "accepted_awaiting_deposit",
]);

const VALID_QUOTE_BUCKETS = new Set<QuoteBucket>([
  "all",
  "action_needed",
  "in_play",
  "stale",
  "accepted_awaiting_deposit",
  "won",
  "won_then_cancelled",
  "expired",
  "lost",
]);

function isOpenQuoteBucket(bucket: QuoteBucket): boolean {
  return OPEN_QUOTE_BUCKETS.has(bucket);
}

function parseQuoteBucket(value: unknown): QuoteBucket | null {
  return typeof value === "string" && VALID_QUOTE_BUCKETS.has(value as QuoteBucket)
    ? value as QuoteBucket
    : null;
}

function quoteCurrencyCode(value: unknown, fallback: string = "ZAR"): CurrencyCode {
  const candidate = String(value || fallback).toUpperCase();
  if (Object.prototype.hasOwnProperty.call(CURRENCY_CONFIG, candidate)) return candidate as CurrencyCode;
  return Object.prototype.hasOwnProperty.call(CURRENCY_CONFIG, fallback)
    ? fallback as CurrencyCode
    : "ZAR";
}

function formatQuoteMoney(amount: number, currency: unknown, fallback: string = "ZAR"): string {
  const code = quoteCurrencyCode(currency, fallback);
  const locale = code === "USD" ? "en-US" : code === "AUD" ? "en-AU" : code === "ZAR" ? "en-ZA" : "en-GB";
  const formatted = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .formatToParts(Number(amount) || 0)
    .map((part) => part.type === "group" ? " " : part.type === "decimal" ? "." : part.value)
    .join("");
  return `${CURRENCY_CONFIG[code].symbol}${formatted}`;
}

function PipelineBoard({
  rows,
  onOpen,
  currencyCode = "ZAR",
  amountChangesByQuoteId,
  resolvedByQuoteId,
  onOutsideAreaEmail,
  canEmailOutsideArea,
  withSlug,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rows: any[];
  onOpen: (quoteId: string) => void;
  /** Phase 9 #1: tenant currency symbol for the per-card totals
   *  + per-column rollup. Defaults to R so existing ZAR tenants
   *  see no behaviour change. */
  currencyCode?: string;
  amountChangesByQuoteId: Map<string, any>;
  resolvedByQuoteId: Map<string, { paymentLabel?: string }>;
  onOutsideAreaEmail: (quote: any) => void;
  canEmailOutsideArea: boolean;
  withSlug: (href: string) => string;
}) {
  // Pre-bucket once so each column doesn't re-filter the whole list.
  const grouped = (() => {
    const out: Record<string, any[]> = {};
    for (const col of PIPELINE_COLUMNS) out[col.bucket] = [];
    for (const r of rows) {
      const b = r.intelligence?.bucket;
      if (out[b]) out[b].push(r);
    }
    return out;
  })();
  return (
    // Mobile: stack columns vertically, each full-width, no horizontal
    // scroll. sm+ : the classic side-by-side kanban that scrolls
    // horizontally.
    <div className="sm:overflow-x-auto pb-4 mb-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:min-w-max px-1">
        {PIPELINE_COLUMNS.map((col) => {
          const list = grouped[col.bucket] || [];
          const totalsByCurrency = new Map<string, number>();
          for (const r of list) {
            const code = quoteCurrencyCode(r.quote?.currency, currencyCode);
            totalsByCurrency.set(code, (totalsByCurrency.get(code) || 0) + Number(r.quote?.total || 0));
          }
          const Icon = col.Icon;
          return (
            <div key={col.bucket} className={`w-full sm:w-72 sm:shrink-0 rounded-xl border-2 ${col.tone}`}>
              <div className="px-3 py-2 flex items-center justify-between border-b border-slate-200/70">
                <div className="flex items-center gap-2">
                  <Icon className="w-4 h-4 text-slate-700" />
                  <span className="text-sm font-semibold text-slate-900">{col.title}</span>
                  <span className="text-xs text-slate-500 tabular-nums">{list.length}</span>
                </div>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {[...totalsByCurrency.entries()].map(([code, total]) => {
                    const label = Math.abs(total) >= 1000
                      ? `${CURRENCY_CONFIG[code as CurrencyCode].symbol}${Math.round(total / 1000)}k`
                      : formatQuoteMoney(total, code, currencyCode);
                    return <span key={code} className="ml-1 first:ml-0">{label}</span>;
                  })}
                </span>
              </div>
              {/* Mobile: no inner scroll cap - the column grows and the
                  page scrolls as one. sm+: cap height so the kanban
                  columns stay even and scroll independently. */}
              <div className="p-2 space-y-2 sm:max-h-[640px] sm:overflow-y-auto">
                {list.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">Nothing here.</p>
                ) : (
                  list.map((r: any) => {
                    const q = r.quote;
                    const intel = r.intelligence;
                    const change = amountChangesByQuoteId.get(q.id);
                    const changeHref = change?.direction === "decrease" && change.refundPaymentId
                      ? withSlug(`/admin/refunds?paymentId=${change.refundPaymentId}`)
                      : change?.invoiceId
                        ? withSlug(`/admin/invoices?invoiceId=${change.invoiceId}`)
                        : change?.orderId
                          ? withSlug(`/admin/orders?orderId=${change.orderId}`)
                          : withSlug(`/admin/quotes/${q.id}`);
                    return (
                      <div key={q.id} className="w-full rounded-lg bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm transition p-2.5">
                        <button type="button" onClick={() => onOpen(q.id)} className="w-full text-left">
                          <div className="flex items-start justify-between gap-2 mb-1">
                            <span className="text-sm font-medium text-slate-900 truncate">{q.client_name || "Unknown"}</span>
                            <span className="text-xs font-semibold text-slate-700 tabular-nums shrink-0">
                              {formatQuoteMoney(Number(q.total || 0), q.currency, currencyCode)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                            {q.event_date && (
                              <span className="inline-flex items-center gap-1">
                                <Calendar className="w-3 h-3" />
                                {new Date(q.event_date).toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}
                                {q.event_time ? ` at ${formatClock(q.event_time)}` : ""}
                              </span>
                            )}
                            {q.guest_count != null && (
                              <span className="inline-flex items-center gap-1">
                                <Users className="w-3 h-3" />
                                {q.guest_count}
                              </span>
                            )}
                          </div>
                          {intel?.label && (
                            <p className={`text-[11px] mt-1.5 ${intel.tone === "urgent" ? "text-rose-700 font-medium" : "text-slate-600"}`}>
                              {intel.label}
                            </p>
                          )}
                        </button>
                        {canEmailOutsideArea && <Button
                          type="button"
                          variant="default"
                          size="sm"
                          className="mt-2 h-8 gap-1.5"
                          aria-label={`Email ${q.client_name || "client"} about service area`}
                          title={q.client_email
                            ? "Open an editable outside-area email"
                            : "Open the editable template; add the client's email before sending"}
                          onClick={() => onOutsideAreaEmail(q)}
                        >
                          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                          Outside area
                        </Button>}
                        {change && <div className="mt-2"><AmountChangeAction change={change} href={changeHref} settled={change.direction === "increase" && resolvedByQuoteId.get(q.id)?.paymentLabel === "Paid in Full"} actionLabel={change.direction === "increase" && !change.invoiceId ? "Review quote" : undefined} formatAmount={(amount) => formatQuoteMoney(amount, q.currency, currencyCode)} /></div>}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Roles the /api/imports/* routes accept. Sales and region admins can
// open this page but not run imports, so they don't get the button.
const QUOTE_IMPORT_ROLES = new Set(["super_admin", "company_admin", "admin", "owner"]);

function AdminQuotesInner() {
  const { user, profile } = useAuth() as any;
  const router = useRouter();
  const [importOpen, setImportOpen] = useState(false);
  const canImportQuotes = QUOTE_IMPORT_ROLES.has(String(profile?.active_role || profile?.role || ""));
  // Wave 27: tenant-slug wrapper for internal navigations.
  const { withSlug } = useTenantHref();
  // Phase 9 #1: tenant currency. Replaces the hardcoded R prefix
  // throughout the quotes list, totals card and detail panes.
  const tenantCurrency = useTenantCurrency(user?.company_id);
  const C = tenantCurrency.symbol;
  // TIGHTEN I.84: tenant-aware shadow of the prior module-scope
  // fmtMoney so every fmtMoney.format(x) call in toasts / dialogs
  // Exact cents + dot-decimal like formatZAR (Callum 2026-07-08), no rounding.
  // picks up the right currency.
  const fmtMoney = { format: (n: number) => tenantCurrency.format(n, 2) };
  const { regionFilterId, options, hasMultipleBranches, setRegionFilterId } = useRegionFilter();
  const { toast } = useToast();
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [autoEmailRows, setAutoEmailRows] = useState<any[]>([]);
  const [followupLogs, setFollowupLogs] = useState<Record<string, FollowupLogRow[]>>({});
  const [loading, setLoading] = useState(true);
  // Command-centre audit (2026-07-02): the main quotes fetch used to
  // fail soft (service returned [] on error), so a DB failure rendered
  // the "No quotes yet" empty state - the operator had no idea their
  // pipeline just didn't load. Surface it with a Retry instead.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [composeQuote, setComposeQuote] = useState<Quote | null>(null);
  // "Email" button: email the client on any quote, drafts included (e.g.
  // "We're fully booked" instead of sending the quote).
  const [emailQuote, setEmailQuote] = useState<Quote | null>(null);
  const [emailQuoteDefaultOptionId, setEmailQuoteDefaultOptionId] = useState<string | null>(null);
  const canEmailOutsideArea = useServiceAreaEmailAvailability(profile?.company_id || user?.company_id);
  // Phase 18 #1: record opened quote in the recently-viewed list
  // so the dashboard widget can offer a one-click jump back. Fires
  // when the compose drawer opens (which covers every Send / Edit
  // path through this page).
  useEffect(() => {
    if (!composeQuote?.id) return;
    trackRecentlyViewed({
      id: composeQuote.id,
      type: "quote",
      label: `${(composeQuote as any).quote_number || ""} - ${composeQuote.client_name || "Unknown"}`,
      href: `/admin/quotes?quoteId=${composeQuote.id}`,
    });
  }, [composeQuote?.id]);
  const [composeMode, setComposeMode] = useState<"status" | "sweetener">("status");
  const [deleteTarget, setDeleteTarget] = useState<Quote | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [diaryEntries, setDiaryEntries] = useState<DiaryEntry[] | null>(null);
  const [companyName, setCompanyName] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState("");
  // Phase 26 #2: "/" or Cmd-F focuses the search input. Same
  // pattern as /admin/orders + /admin/contacts.
  // Phase 29 #2: "n" jumps to the new-quote builder.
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
        router.push(withSlug("/admin/quotes/new"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // The existing All filter includes active and closed records.
  const [bucket, setBucket] = useState<QuoteBucket>("all");
  const [quoteLookupError, setQuoteLookupError] = useState(false);
  const [quoteLookupPending, setQuoteLookupPending] = useState(false);
  const [quoteLookup, setQuoteLookup] = useState<{ companyId: string; reference: string; matches: Quote[] }>({ companyId: "", reference: "", matches: [] });
  const [quoteExpiryMode, setQuoteExpiryMode] = useState<QuoteExpiryMode>("valid_until");
  const [quoteTimezone, setQuoteTimezone] = useState(DEFAULT_TENANT_TIMEZONE);
  // Phase 8 #8: list (default) vs pipeline kanban view. The kanban
  // groups by intelligence bucket (action_needed / in_play / stale /
  // won / lost / expired) so the sales lead can see where every
  // open quote sits in the pipeline at a glance.
  const [viewMode, setViewMode] = useState<"list" | "pipeline">("list");
  const showQuoteManagement = router.query.view !== "opportunity";
  const setShowQuoteManagement = (show: boolean) => {
    const query = { ...router.query };
    if (show) delete query.view;
    else query.view = "opportunity";
    void router.replace({ pathname: router.pathname, query }, undefined, { shallow: true });
  };
  // Phase 9 #3: persist filter state (search + bucket + viewMode)
  // across reloads. Mirrors what /admin/orders does. Sales leads
  // usually camp on a working filter (e.g. action_needed + list)
  // and were losing it on every nav.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const current = window.localStorage.getItem("cateringms.adminQuotes.filters.v2");
      const raw = current || window.localStorage.getItem("cateringms.adminQuotes.filters.v1");
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (typeof saved.search === "string") setSearch(saved.search);
      const savedBucket = parseQuoteBucket(saved.bucket);
      if (savedBucket) setBucket(saved.search?.trim() || (!current && savedBucket === "in_play") ? "all" : savedBucket);
      if (saved.viewMode === "list" || saved.viewMode === "pipeline") setViewMode(saved.viewMode);
    } catch {
      /* corrupt storage - fall back to defaults */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        "cateringms.adminQuotes.filters.v2",
        JSON.stringify({ search, bucket, viewMode }),
      );
    } catch {
      /* storage blocked */
    }
  }, [search, bucket, viewMode]);
  // Phase 15 #1: saved-view chips. Mirrors the pattern on
  // /admin/orders - snapshot search + bucket + viewMode under a
  // named chip so a sales lead can snap back to 'Stale - list'
  // or 'Won - pipeline' with one click.
  interface SavedQuoteView {
    id: string;
    name: string;
    search: string;
    bucket: QuoteBucket;
    viewMode: "list" | "pipeline";
  }
  const [savedViews, setSavedViews] = useState<SavedQuoteView[]>([]);
  // Phase 15 #4: 'Mine only' toggle. Restricts the visible list to
  // quotes the current user prepared. Useful when several sales
  // reps share the page and want to focus on their own pipeline.
  const [myQuotesOnly, setMyQuotesOnly] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem("cateringms.adminQuotes.savedViews.v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setSavedViews(parsed.flatMap((view: unknown) => {
            if (!view || typeof view !== "object") return [];
            const candidate = view as Partial<SavedQuoteView>;
            const normalizedBucket = parseQuoteBucket(candidate.bucket);
            if (
              typeof candidate.id !== "string"
              || typeof candidate.name !== "string"
              || typeof candidate.search !== "string"
              || !normalizedBucket
              || (candidate.viewMode !== "list" && candidate.viewMode !== "pipeline")
            ) return [];
            return [{
              id: candidate.id,
              name: candidate.name,
              search: candidate.search,
              bucket: normalizedBucket,
              viewMode: candidate.viewMode,
            }];
          }));
        }
      }
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        "cateringms.adminQuotes.savedViews.v1",
        JSON.stringify(savedViews),
      );
    } catch { /* storage blocked */ }
  }, [savedViews]);
  const saveCurrentQuoteView = () => {
    if (typeof window === "undefined") return;
    const name = window.prompt("Name this view:", "");
    if (!name || !name.trim()) return;
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setSavedViews((prev) => [
      ...prev.filter((v) => v.name.toLowerCase() !== name.trim().toLowerCase()),
      { id, name: name.trim(), search, bucket, viewMode },
    ]);
  };
  const applySavedQuoteView = (v: SavedQuoteView) => {
    setSearch(v.search);
    setBucket(parseQuoteBucket(v.bucket) || "all");
    setViewMode(v.viewMode);
  };
  const removeSavedQuoteView = (id: string) => {
    setSavedViews((prev) => prev.filter((v) => v.id !== id));
  };
  // Authoritative event details, sourced from the linked order whenever
  // a quote has converted (quote.converted_to_order_id is set). Without
  // this, a quote row's event_date / guest_count / total continue to
  // show the original enquiry numbers even after the order was edited
  // (postponed dates, guest count revisions, equipment add-ons), so the
  // operator looks at stale values and second-guesses the diary.
  const [resolvedByQuoteId, setResolvedByQuoteId] = useState<Map<string, {
    sourceOrderId: string;
    orderNumber: string | null;
    eventDate: string | null;
    eventTime: string | null;
    eventName: string | null;
    guestCount: number | null;
    totalAmount: number | null;
    amountPaid: number | null;
    balanceAmount: number | null;
    venueName: string | null;
    /** Wave 70.32: actual order status so badge + caption tell the
     *  truth instead of saying a blanket "booked". */
    status: string | null;
    /** 2026-07-04: has a deposit/payment actually landed on the linked
     *  order? Drives the Won-vs-Awaiting-deposit split. */
    depositReceived: boolean;
    paymentLabel: "Awaiting Payment" | "Deposit Paid" | "Paid in Full";
  }>>(new Map());
  const [amountChangeByQuoteId, setAmountChangeByQuoteId] = useState<Map<string, any>>(new Map());

  // Deep-link target from notifications + email links: clicking a
  // "Client wants changes on a quote" notification lands here with
  // ?quoteId=<uuid>. We track which quote to focus, switch the bucket
  // filter to "all" so the row is reachable regardless of state, and
  // scroll the row into view with a temporary highlight ring after
  // the load completes. The query param gets stripped after handling
  // so a refresh doesn't re-trigger the focus indefinitely.
  const [focusedQuoteId, setFocusedQuoteId] = useState<string | null>(null);

  useEffect(() => {
    const reference = search.trim();
    if (!user?.company_id || reference.length < 2 || !/\d/.test(reference)) {
      setQuoteLookupError(false);
      setQuoteLookupPending(false);
      setQuoteLookup({ companyId: "", reference: "", matches: [] });
      return;
    }
    setQuoteLookupPending(true);
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const matches = await quoteService.searchQuotesByNumber(user.company_id!, reference);
        if (cancelled) return;
        setQuoteLookupError(false);
        setQuoteLookup({ companyId: user.company_id!, reference, matches });
        setQuoteLookupPending(false);
      } catch {
        if (!cancelled) {
          setQuoteLookupError(true);
          setQuoteLookupPending(false);
        }
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [search, user?.company_id]);

  // Keep database lookup results separate from the recent list. A list
  // refresh must not erase an older match while someone is searching.
  const quotesForRows = useMemo(() => {
    if (quoteLookup.companyId !== user?.company_id || quoteLookup.reference !== search.trim()) return quotes;
    const seen = new Set(quotes.map((quote) => quote.id));
    return [...quotes, ...quoteLookup.matches.filter((quote) => !seen.has(quote.id))];
  }, [quotes, quoteLookup, search, user?.company_id]);

  // Count each booking once, whether represented by an order or an
  // accepted quote that has not converted yet.
  const diaryIndex = useMemo(() => diaryEntries ? buildDiaryIndex(diaryEntries) : null, [diaryEntries]);

  // Roll quotes + auto-email queue into a single per-row state object
  // with derived intelligence (status bucket, suggested action, last
  // touch, auto-email summary). Sort urgent + old to the top.
  const cadence = useMemo(() => readCadenceFromAdminSettings(), []);
  const followupByQuote = useMemo<Record<string, FollowupState>>(() => {
    const out: Record<string, FollowupState> = {};
    for (const q of quotesForRows) {
      out[q.id] = computeFollowupState(q as any, followupLogs[q.id] || [], cadence);
    }
    return out;
  }, [quotesForRows, followupLogs, cadence]);

  const rowStates = useMemo<QuoteRowState[]>(() => {
    const autoMap = summariseAutoEmailsByQuote(autoEmailRows as any);
    return quotesForRows
      .map((q) => {
        const baseIntel = deriveQuoteIntelligence(q, quoteExpiryMode, toZonedISO(new Date(), quoteTimezone));
        // Wave 70.42b - linked-order status override. deriveQuote
        // Intelligence only sees the quote row, so a quote whose
        // converted_to_order_id points at a CANCELLED order would
        // stay in_play because quote.status is still "sent". Bobby
        // flagged this: cancelled / rejected quotes must never
        // appear in In play. We look up the resolved order's
        // status (hydrated by the orders-join effect below) and
        // override the bucket here.
        const resolved = resolvedByQuoteId.get(q.id);
        const orderStatus = (resolved?.status || "").toString().toLowerCase();
        let intelligence = baseIntel;
        if (orderStatus === "cancelled" || orderStatus === "canceled") {
          // A converted quote whose live order is cancelled is a churned
          // win, not a normal lost quote. Keep it in the dedicated outcome
          // bucket so conversion and loss reporting remain distinguishable.
          intelligence = {
            ...baseIntel,
            bucket: "won_then_cancelled",
            tone: "warm",
            label: "Won, order cancelled",
            reason: `Linked order ${resolved?.orderNumber || ""} was cancelled after acceptance`,
          };
        } else if (
          orderStatus === "delivered"
          || orderStatus === "completed"
          || orderStatus === "paid"
        ) {
          // Completion describes the job, not the payment. Keep the
          // booking in the payment follow-up bucket until money is recorded.
          intelligence = {
            ...baseIntel,
            bucket: resolved?.depositReceived ? "won" : "accepted_awaiting_deposit",
            tone: resolved?.depositReceived ? "neutral" : "urgent",
            label: resolved?.depositReceived ? `Won - ${resolved.paymentLabel}` : "Check payment",
            reason: resolved?.depositReceived
              ? `Linked order ${resolved.orderNumber || ""} is ${orderStatus}`
              : `Linked order ${resolved?.orderNumber || ""} is ${orderStatus}, but no payment is recorded`,
          };
        } else if (baseIntel.bucket === "won") {
          // "Won" now means money received (Raj, 2026-07-04, option C).
          // deriveQuoteIntelligence marks any accepted / converted quote
          // as "won"; downgrade to "accepted_awaiting_deposit" until a
          // deposit actually lands, so the Won bucket only ever holds
          // paid bookings and the team can chase the unpaid ones.
          if (resolved?.depositReceived) {
            intelligence = {
              ...baseIntel,
              bucket: "won",
              label: `Won - ${resolved.paymentLabel}`,
              tone: "neutral",
            };
          } else {
            intelligence = {
              ...baseIntel,
              bucket: "accepted_awaiting_deposit",
              tone: "urgent",
              label: (q as any).converted_to_order_id ? "Chase deposit" : "Convert + collect deposit",
              reason: (q as any).converted_to_order_id
                ? "Accepted and booked, but no deposit received yet"
                : "Accepted, no order or deposit yet",
            };
          }
        }
        const autoEmail =
          autoMap.get(q.id) || { queued: 0, sent: 0, latest: null };
        return {
          quote: q,
          intelligence,
          autoEmail,
          sortKey: quoteSortKey(intelligence),
        };
      })
      .sort((a, b) => a.sortKey - b.sortKey);
  }, [quotesForRows, autoEmailRows, resolvedByQuoteId, quoteExpiryMode, quoteTimezone]);

  // Apply the global branch filter before bucketing so the bucket
  // counts reflect only the branch the operator is scoped to.
  // Phase 15 #4: 'mine only' layers on top of the region filter
  // so the bucket counts also reflect the user-scoped subset.
  const regionFilteredRows = useMemo(() => {
    let base = !regionFilterId
      ? rowStates
      : rowStates.filter((r) => {
          const rid = (r.quote as any).region_id;
          return !rid || rid === regionFilterId;
        });
    if (myQuotesOnly && (user as any)?.id) {
      const me = (user as any).id;
      base = base.filter((r) => {
        const q = r.quote as any;
        return q.prepared_by === me || q.user_id === me;
      });
    }
    return base;
  }, [rowStates, regionFilterId, myQuotesOnly, (user as any)?.id]);

  // Wave 70.92: date-range filter for the headline KPI tiles.
  // Bobby asked - "Won THIS PERIOD - what period is that?".
  // Pre-fix the tiles read all-time, so the operator couldn't
  // tell whether a week was strong or weak. Default to
  // "this_month" because that's the sales cadence catering
  // teams plan around; the picker offers today / this_week /
  // last_30 / last_90 / ytd / all_time / custom.
  //
  // Tiles filter on created_at. accepted_at would be more
  // honest for "Won this period" but accepted_at isn't always
  // populated on legacy rows; created_at is the safe universal
  // anchor and the period framing ("this month's pipeline")
  // matches operator intuition.
  //
  // Chip strip + list stay on regionFilteredRows (no date
  // filter) - the working surface should keep ALL quotes
  // visible while the tiles answer "this period" specifically.
  const [tileRange, setTileRange] = useState<DateRange>(() => resolvePreset("this_month"));
  const tileRows = useMemo(() => {
    const from = tileRange.from.getTime();
    const to = tileRange.to.getTime() + 86_400_000 - 1; // inclusive end-of-day
    return regionFilteredRows.filter((r) => {
      const created = (r.quote as any).created_at;
      if (!created) return false;
      const t = new Date(created).getTime();
      return t >= from && t <= to;
    });
  }, [regionFilteredRows, tileRange]);

  const counts = useMemo(() => countByBucket(regionFilteredRows), [regionFilteredRows]);
  // First load only: if the default "In play" view is empty but open
  // quotes exist, land on Open instead of an empty list. Later bucket
  // choices are left alone.
  const landingBucketChecked = useRef(false);
  useEffect(() => {
    if (landingBucketChecked.current || loading) return;
    landingBucketChecked.current = true;
    if (bucket === "in_play" && counts.in_play === 0 && counts.all > 0 && !search) setBucket("all");
  }, [loading, bucket, counts, search]);
  const tileCounts = useMemo(() => countByBucket(tileRows), [tileRows]);
  // Phase 18 #8: revenue-by-bucket chip. Sales asks "how much do we
  // have stuck in stale" and "what's the in-play pipeline worth";
  // counts alone don't answer that. Same regionFilteredRows source as
  // counts so the numbers always agree with the pill counts.
  const revenueByBucket = useMemo(() => {
    const sums: Record<string, number> = { all: 0, action_needed: 0, in_play: 0, stale: 0, accepted_awaiting_deposit: 0, won: 0, won_then_cancelled: 0, expired: 0, lost: 0 };
    for (const r of regionFilteredRows) {
      const t = Number((r.quote as any).total ?? (r.quote as any).subtotal ?? 0);
      if (!Number.isFinite(t)) continue;
      sums.all += t;
      const b = r.intelligence.bucket as string;
      if (b in sums) sums[b] += t;
    }
    return sums;
  }, [regionFilteredRows]);
  const fmtCompact = (n: number) => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}m`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`;
    return n.toFixed(0);
  };
  // All includes every loaded status; focused chips remain available
  // when staff want a working queue or a particular outcome.
  const bucketFilteredRows = useMemo(
    () => {
      // A search must find closed jobs even when the working queue or a
      // branch/ownership filter was previously selected.
      if (search.trim()) return rowStates;
      if (bucket === "all") return regionFilteredRows;
      return regionFilteredRows.filter((r) => r.intelligence.bucket === bucket);
    },
    [rowStates, regionFilteredRows, bucket, search],
  );

  // Header metrics still describe the active work within the loaded list.
  const openCount = useMemo(
    () => regionFilteredRows.filter((r) => isOpenQuoteBucket(r.intelligence.bucket)).length,
    [regionFilteredRows],
  );
  const openRevenue = useMemo(
    () => regionFilteredRows.reduce((sum, r) => {
      if (!isOpenQuoteBucket(r.intelligence.bucket)) return sum;
      const t = Number((r.quote as any).total ?? (r.quote as any).subtotal ?? 0);
      return Number.isFinite(t) ? sum + t : sum;
    }, 0),
    [regionFilteredRows],
  );

  // Smart fuzzy search across client name, email, event name, venue, ref
  // and the formatted total. Operates on the bucket-filtered rows so the
  // pill selection narrows the search universe.
  const filteredRows = useFuzzyItems(
    bucketFilteredRows,
    search,
    [
      { key: ((r: QuoteRowState) => r.quote.client_name) as any, weight: 3, label: "client_name" },
      { key: ((r: QuoteRowState) => r.quote.client_email) as any, weight: 2, label: "client_email" },
      { key: ((r: QuoteRowState) => (r.quote as any).event_name) as any, weight: 2, label: "event_name" },
      { key: ((r: QuoteRowState) => (r.quote as any).venue || (r.quote as any).venue_address) as any, weight: 1, label: "venue" },
      { key: ((r: QuoteRowState) => (r.quote as any).quote_number || r.quote.id) as any, weight: 2, label: "quote_ref" },
      { key: ((r: QuoteRowState) => r.quote.total != null ? `R${r.quote.total} ${r.quote.total}` : "") as any, weight: 1, label: "total" },
    ],
    { limit: 0 },
  );
  const quoteSelection = useVisibleBulkSelection(
    viewMode === "list" ? filteredRows.map((row) => row.quote.id) : [],
  );

  const groupedRowsByRegion = useMemo(() => {
    const groups = new Map<string, typeof filteredRows>();
    for (const row of filteredRows) {
      const regionId = (row.quote as any).region_id || "__company__";
      if (!groups.has(regionId)) groups.set(regionId, []);
      groups.get(regionId)!.push(row);
    }

    const orderedRegionIds = [
      ...options.map((o) => o.id),
      "__company__",
      ...Array.from(groups.keys()).filter((id) => id !== "__company__" && !options.some((o) => o.id === id)),
    ].filter((id, idx, arr) => arr.indexOf(id) === idx);

    return orderedRegionIds
      .map((regionId) => {
        const rows = groups.get(regionId);
        if (!rows || rows.length === 0) return null;
        return { regionId, rows };
      })
      .filter((x): x is { regionId: string; rows: typeof filteredRows } => !!x);
  }, [filteredRows, options]);

  // Used to re-run quote-derived summaries after local quote actions.
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => {
    if (!user?.company_id) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(null);
      const { data: expiryCompany } = await (supabase as any)
        .from("companies")
        .select("dispatch_settings, timezone")
        .eq("id", user.company_id)
        .maybeSingle();
      if (!cancelled) {
        setQuoteExpiryMode(readQuoteExpiryMode(expiryCompany?.dispatch_settings));
        setQuoteTimezone(expiryCompany?.timezone || DEFAULT_TENANT_TIMEZONE);
      }
      let fetched: Quote[];
      try {
        fetched = await quoteService.getQuotes(user.company_id!, { throwOnError: true });
      } catch (err: any) {
        if (cancelled) return;
        console.error("[quotes] list fetch failed:", err);
        setLoadError(dbErrorMessage(err, { entity: "quote", fallback: "Could not load your quotes." }));
        setLoading(false);
        return;
      }
      if (cancelled) return;
      setQuotes(fetched);
      // Quotes are the primary page content. Reveal them before the
      // optional follow-up and email status lookups finish.
      setLoading(false);

      // Order hydration runs in its own effect (see below) so the
      // realtime quote refresh and any local mutation that flips a
      // quote into "converted" stays in sync without rewiring this
      // load path.

      const quoteIds = fetched.map((q) => q.id);
      // Both enrichments depend on the quote IDs, but not on each other.
      // Run them together so the second lookup does not add another wait.
      await Promise.all([
        (async () => {
          try {
            if (quoteIds.length > 0) {
              const { data: queueRows } = await supabase
                .from("outgoing_email_queue")
                .select("trigger_ref_id, status, subject, sent_at, created_at, trigger_event")
                .eq("company_id", user.company_id)
                .in("trigger_ref_id", quoteIds);
              if (!cancelled) setAutoEmailRows(queueRows || []);
            }
          } catch (err) {
            // Non-fatal - the page still works without auto-email
            // visibility, just without the follow-up status on each row.
            console.warn("[quotes] auto-email queue fetch failed", err);
          }
        })(),
        (async () => {
          try {
            const byQuote = await loadFollowupLogsForQuotes(quoteIds);
            if (!cancelled) setFollowupLogs(byQuote);
          } catch (err) {
            console.warn("[quotes] followup log fetch failed", err);
          }
        })(),
      ]);

      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [user?.company_id, refreshTick]);

  // Keep the diary fresh after quote/order changes. A failed load must
  // not advertise an empty diary.
  useEffect(() => {
    let cancelled = false;
    setDiaryEntries(null);
    if (!user?.company_id) return;
    const { start, end } = quoteDiaryRange([
      ...quotesForRows.map((quote) => quote.event_date),
      ...Array.from(resolvedByQuoteId.values()).map((order) => order.eventDate),
    ]);
    loadQuoteDiary(supabase, user.company_id, start, end)
      .then((entries) => { if (!cancelled) setDiaryEntries(entries); })
      .catch((error) => {
        if (!cancelled) console.warn("[quotes] diary fetch failed", error);
      });
    return () => { cancelled = true; };
  }, [quotesForRows, resolvedByQuoteId, user?.company_id, refreshTick]);

  // Hydrate authoritative event details from linked orders. When a
  // quote has converted_to_order_id set, the order is the source of
  // truth - the team may have postponed the date, revised guests,
  // bolted on extra equipment. Runs whenever the quotes list changes
  // (initial load, realtime refresh, manual accept) so a quote that
  // just flipped to "accepted + converted" picks up its order numbers
  // on the next render rather than continuing to show stale enquiry
  // values.
  useEffect(() => {
    const companyId = user?.company_id;
    if (!companyId) return;
    let cancelled = false;
    (async () => {
      try {
        const orderIds = Array.from(new Set(
          quotesForRows
            .map((q: any) => q.converted_to_order_id)
            .filter((id: string | null | undefined): id is string => !!id),
        ));
        const changeIds = [...quotesForRows.map((quote: any) => quote.id), ...orderIds];
        try {
          const changes = await loadLatestDocumentAmountChanges(supabase, companyId, changeIds);
          const changesByQuote = new Map<string, any>();
          for (const quote of quotesForRows as any[]) {
            const change = changes.get(quote.id) || changes.get(quote.converted_to_order_id);
            if (change) changesByQuote.set(quote.id, change);
          }
          if (!cancelled) setAmountChangeByQuoteId(changesByQuote);
        } catch (err) {
          console.warn("[quotes] amount-change history failed", err);
        }
        if (orderIds.length === 0) {
          if (!cancelled) setResolvedByQuoteId(new Map());
          return;
        }
        const { data: orderRows } = await supabase
          .from("orders")
          // Wave 70.32: pull status too so the badge can show the
          // accurate state of the linked order, not a blanket "booked"
          // word that's wrong when the order is still pending.
          // 2026-07-04: pull payment fields so "Won" means money received
          // (deposit paid), not just accepted - see rowStates override.
          .select("id, order_number, event_date, event_time, event_name, guest_count, total_amount, amount_paid, balance_amount, deposit_amount, venue_name, status, deposit_paid, balance_paid, payment_status")
          .eq("company_id", companyId)
          .in("id", orderIds);
        const byOrderId = new Map<string, any>();
        for (const o of orderRows || []) byOrderId.set((o as any).id, o);
        const next = new Map<string, any>();
        for (const q of quotesForRows as any[]) {
          const oid = q.converted_to_order_id;
          if (!oid) continue;
          const o = byOrderId.get(oid);
          if (!o) continue;
          // Derive this from money so a fully paid order never falls into
          // the deposit-only label just because deposit_paid is true.
          const payStatus = String((o as any).payment_status || "").toLowerCase();
          const payment = getOrderPaymentSummary({
            totalAmount: (o as any).total_amount,
            amountPaid: (o as any).amount_paid,
            depositAmount: (o as any).deposit_amount,
            depositPaid: (o as any).deposit_paid,
            paymentStatus: payStatus,
          });
          const depositReceived = payment.state !== "pending";
          next.set(q.id, {
            sourceOrderId: o.id,
            orderNumber: o.order_number ?? null,
            eventDate: o.event_date ?? null,
            eventTime: o.event_time ?? null,
            eventName: o.event_name ?? null,
            guestCount: o.guest_count ?? null,
            totalAmount: o.total_amount ?? null,
            amountPaid: payment.amountPaid,
            balanceAmount: payment.balanceDue,
            venueName: o.venue_name ?? null,
            status: o.status ?? null,
            depositReceived,
            paymentLabel: payment.label,
          });
        }
        if (!cancelled) setResolvedByQuoteId(next);
      } catch (err) {
        // Non-fatal - the row falls back to the quote's own values,
        // which is the original behaviour.
        console.warn("[quotes] order hydration failed", err);
      }
    })();
    return () => { cancelled = true; };
  }, [quotesForRows, user?.company_id]);

  // Deep-link handler: when ?quoteId=<uuid> is in the URL (typically
  // from a notification click), find the quote in our loaded list,
  // switch the bucket filter to "all" so the row is reachable, scroll
  // it into view, and apply a temporary highlight ring. Strip the
  // query param from the URL after handling so a refresh doesn't
  // re-fire and the user can scroll freely.
  useEffect(() => {
    if (!router.isReady) return;
    const target = typeof router.query.quoteId === "string" ? router.query.quoteId : null;
    if (!target) return;
    if (loading || quotes.length === 0) return;
    const exists = quotes.some((q) => q.id === target);
    if (!exists) return;

    setBucket("all");
    setSearch("");
    setFocusedQuoteId(target);

    const t = setTimeout(() => {
      const el = typeof document !== "undefined" ? document.getElementById(`quote-${target}`) : null;
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);

    // Clear the focus highlight after a few seconds so the row settles
    // back into the normal list view.
    const clearT = setTimeout(() => setFocusedQuoteId(null), 4000);

    // Strip ?quoteId from the URL without reloading. shallow keeps state.
    const { quoteId: _drop, ...rest } = router.query;
    router.replace(
      { pathname: router.pathname, query: rest },
      undefined,
      { shallow: true },
    );

    return () => { clearTimeout(t); clearTimeout(clearT); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, router.query.quoteId, loading, quotes]);

  // Realtime subscription - when a client submits a quote request via
  // their portal (or any other process inserts a quote for our
  // company), refetch so the new row appears at the top of the
  // "Action needed" pill without the team having to refresh manually.
  // Filtered to this company_id so we never receive other tenants'
  // events even though Supabase realtime broadcasts at the table
  // level by default.
  useEffect(() => {
    if (!user?.company_id) return;
    // Wave 70.91: also listen for orders changes. Pre-fix the
    // bucket override that flips a won quote to "Order cancelled
    // - Lost" lived purely in client state; when the linked
    // order was cancelled in another tab the quote's bucket
    // stayed stale until the operator hit Refresh. Now: any
    // order change triggers a refetch + re-derive so the
    // cancellation is reflected immediately.
    //
    // 250ms debounce so a bulk-cancel storm doesn't fire N
    // re-aggregations. Same pattern as leads / contacts.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refetch = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        timer = null;
        try {
          const fresh = await quoteService.getQuotes(user.company_id!);
          setQuotes(fresh);
        } catch {
          /* surface via empty state on next load */
        }
      }, 250);
    };
    const channel = supabase
      .channel(`quotes:${user.company_id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "quotes",
          filter: `company_id=eq.${user.company_id}`,
        },
        refetch,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "orders",
          filter: `company_id=eq.${user.company_id}`,
        },
        refetch,
      )
      .subscribe();
    // TIGHTEN I.117 (2026-06-02): belt-and-braces refetch on tab
    // focus / visibility-change. Bobby caught a quote card showing
    // pre-edit values (8 guests / 04 Jun) after a Save & Send that
    // landed in another tab - root cause was the supabase_realtime
    // publication didn't include quotes / orders, so the postgres-
    // changes subscription above was a silent no-op. The realtime
    // wiring is now fixed at the DB level, but if the websocket
    // drops a frame (laptop sleep, network blip, mobile background)
    // refocus is the cheapest "always pick up reality" guarantee.
    const onFocus = () => refetch();
    const onVisibility = () => {
      if (document.visibilityState === "visible") refetch();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [user?.company_id]);

  // Realtime toast on client quote acceptance. The
  // /api/public/quotes/[token]/accept route inserts a 'quote_accepted'
  // notification on the operator's company; this listener turns that
  // insert into a toast + a quotes-list reload so the row visually
  // flips to accepted without the operator hitting refresh.
  useEffect(() => {
    const companyId = user?.company_id;
    if (!companyId) return;
    const ch = supabase
      .channel(`admin-quote-accepts:${companyId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `company_id=eq.${companyId}`,
        },
        async (payload) => {
          const row = (payload as any).new;
          if (!row || row.notification_type !== "quote_accepted") return;
          toast({
            title: "Quote accepted",
            description: row.message || "A client just accepted a quote.",
          });
          try {
            const fresh = await quoteService.getQuotes(companyId);
            setQuotes(fresh);
          } catch (err) {
            console.warn("[quotes] realtime accept reload failed", err);
          }
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [user?.company_id, toast]);

  // Pull the catering company's display name once so the email signature
  // reads as "Best, Spit Braai Delivery" rather than "Best, the team".
  useEffect(() => {
    setCompanyName(profile?.company_name || (user as any)?.company_name);
  }, [profile, user]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setDeleting(true);
    try {
      await quoteService.deleteQuote(id);
      setQuotes((prev) => prev.filter((q) => q.id !== id));
      toast({
        title: "Quote deleted",
        description: `Removed ${deleteTarget.client_name}'s quote.`,
      });
      setDeleteTarget(null);
    } catch (err: any) {
      console.error("Delete quote failed:", err);
      toast({
        title: "Delete failed",
        description: dbErrorMessage(err, { entity: "quote", fallback: "Could not delete this quote." }),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleBulkDeleteQuotes = async () => {
    const targets = quotes.filter((quote) => quoteSelection.selectedIds.has(quote.id));
    if (targets.length === 0) return;
    setBulkDeleting(true);
    const results = await Promise.all(targets.map(async (quote) => {
      try {
        await quoteService.deleteQuote(quote.id);
        return { id: quote.id, ok: true };
      } catch (error: any) {
        return { id: quote.id, ok: false, error: error?.message as string | undefined };
      }
    }));
    const deletedIds = results.filter((result) => result.ok).map((result) => result.id);
    const failed = results.filter((result) => !result.ok);
    if (deletedIds.length > 0) setQuotes((current) => current.filter((quote) => !deletedIds.includes(quote.id)));
    quoteSelection.clear();
    setBulkDeleteOpen(false);
    setBulkDeleting(false);
    toast({
      title: failed.length === 0 ? "Quotes deleted" : deletedIds.length > 0 ? "Some quotes deleted" : "Delete failed",
      description: failed.length === 0
        ? `${deletedIds.length} quote${deletedIds.length === 1 ? " was" : "s were"} removed from the active list.`
        : `${deletedIds.length} deleted; ${failed.length} failed${failed[0]?.error ? `: ${failed[0].error}` : "."}`,
      variant: deletedIds.length === 0 && failed.length > 0 ? "destructive" : failed.length > 0 ? "destructive" : "default",
    });
  };

  /**
   * Manual "Mark as sent" - sets quotes.sent_at to now without
   * actually firing an email. Used when the operator sent the quote
   * outside the system (printed PDF, WhatsApp, walked it across) and
   * wants the follow-up timing baseline anchored. If the quote is
   * still in draft, status flips to 'sent' so the suggester picks it
   * up like any normal sent quote.
   */
  // Wave 70.50b - Mark-lost dialog state. The previous handler used
  // window.prompt for a free-text reason, then bare-updated quotes
  // and inserted an audit row. That diverged from the client-decline
  // path which DID flip the linked lead, send the operator
  // notification, send a client confirmation email, etc. Sales
  // managers were seeing "lost" quotes that left the linked lead at
  // 'quoted' indefinitely. Now: every loss goes through the same
  // markQuoteAsLost() helper via /api/admin/quotes/[id]/mark-lost.
  const [markLostQuote, setMarkLostQuote] = useState<Quote | null>(null);
  const [markLostReason, setMarkLostReason] = useState<string>("no_response");
  const [markLostNote, setMarkLostNote] = useState<string>("");
  const [markLostBusy, setMarkLostBusy] = useState(false);

  const [duplicateQuoteTarget, setDuplicateQuoteTarget] = useState<Quote | null>(null);
  const [duplicateQuoteDate, setDuplicateQuoteDate] = useState("");
  const [duplicateQuoteBusy, setDuplicateQuoteBusy] = useState(false);

  const openDuplicateQuoteDialog = (quote: Quote) => {
    const defaultDate = new Date();
    defaultDate.setDate(defaultDate.getDate() + 7);
    setDuplicateQuoteDate(toLocalISO(defaultDate));
    setDuplicateQuoteTarget(quote);
  };

  const submitDuplicateQuote = async () => {
    if (!duplicateQuoteTarget || !/^\d{4}-\d{2}-\d{2}$/.test(duplicateQuoteDate)) return;

    setDuplicateQuoteBusy(true);
    const progressToast = toast({
      title: "Duplicating quote...",
      description: `Creating a new draft for ${duplicateQuoteDate}.`,
    });

    try {
      const res = await quoteService.duplicateQuote(duplicateQuoteTarget.id, duplicateQuoteDate);
      if (!res.success) {
        toast({
          title: "Could not duplicate",
          description: (res as { success: false; error: string }).error,
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Quote duplicated",
        description: `New quote ${(res.data as any).quote_number} created on ${duplicateQuoteDate}.`,
      });
      setDuplicateQuoteTarget(null);

      const fresh = await quoteService.getQuotes(user.company_id!);
      setQuotes(fresh);
      await router.push(withSlug(`/admin/quotes/new?fromQuoteId=${(res.data as any).id}`));
    } catch (err: any) {
      toast({
        title: "Could not duplicate",
        description: dbErrorMessage(err, { entity: "quote", fallback: "Could not duplicate this quote." }),
        variant: "destructive",
      });
    } finally {
      progressToast.dismiss();
      setDuplicateQuoteBusy(false);
    }
  };

  const handleMarkAsLost = (quote: Quote) => {
    // Open the dialog instead of running inline. Default reason is
    // 'no_response' - the most common admin-side loss path (operator
    // closing out ghosted quotes).
    setMarkLostQuote(quote);
    setMarkLostReason("no_response");
    setMarkLostNote("");
  };

  const submitMarkLost = async () => {
    if (!markLostQuote) return;
    setMarkLostBusy(true);
    try {
      const r = await fetch(`/api/admin/quotes/${markLostQuote.id}/mark-lost`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lost_reason: markLostReason,
          reason_note: markLostNote.trim() || null,
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || "Mark-lost failed");

      setQuotes((prev) => prev.map((q) =>
        q.id === markLostQuote.id ? ({ ...q, status: "rejected" } as Quote) : q,
      ));

      // Surface what landed - the receipt tells us whether the lead
      // also flipped, whether the operator was notified, etc. If a
      // side-effect failed silently the audit log captures it, but
      // we still mention it here so the operator isn't surprised.
      const r2 = data.receipt || {};
      const sideEffects: string[] = [];
      if (r2.lead_flipped) sideEffects.push("lead -> lost");
      if (r2.operator_notified) sideEffects.push("operator notified");
      if (r2.audit_logged) sideEffects.push("audit logged");
      toast({
        title: data.already_terminal ? "Already closed" : "Marked as lost",
        description: data.already_terminal
          ? "This quote was already in a terminal state."
          : `Reason: ${markLostReason.replace(/_/g, " ")}. ${sideEffects.join(" · ")}`,
      });
      setMarkLostQuote(null);
    } catch (err: any) {
      console.error("Mark as lost failed:", err);
      toast({
        title: "Could not mark as lost",
        description: dbErrorMessage(err, { entity: "quote" }),
        variant: "destructive",
      });
    } finally {
      setMarkLostBusy(false);
    }
  };

  const handleMarkAsSent = async (quote: Quote) => {
    const isAlreadySent = !!(quote as any).sent_at;
    const ok = isAlreadySent
      ? typeof window !== "undefined" && window.confirm(
          `Reset the 'sent' timestamp for ${quote.client_name}? Follow-up timing restarts from now.`
        )
      : true;
    if (!ok) return;

    const nowIso = new Date().toISOString();
    // Wave 70.91: also flip 'expired' back to 'sent' when the
    // operator re-stamps. Pre-fix an expired quote that was
    // re-sent kept status='expired' so the bucket math
    // permanently parked it in the Expired column even with a
    // fresh sent_at - the operator had no way to un-expire from
    // the UI. Now: draft -> sent AND expired -> sent on
    // re-stamp. accepted / rejected stay as-is (re-stamping
    // sent_at on a closed deal is a bookkeeping operation, not
    // a re-open).
    const nextStatus = (quote.status === "draft" || quote.status === "expired")
      ? "sent"
      : quote.status;
    try {
      const { error } = await (supabase as any)
        .from("quotes")
        .update({ sent_at: nowIso, status: nextStatus })
        .eq("id", quote.id);
      if (error) throw error;

      setQuotes((prev) => prev.map((q) =>
        q.id === quote.id
          ? ({ ...q, sent_at: nowIso, status: nextStatus } as Quote)
          : q,
      ));
      toast({
        title: isAlreadySent ? "Sent timestamp reset" : "Marked as sent",
        description: isAlreadySent
          ? "Follow-up timing restarts from now."
          : "Follow-up timing now anchored to this moment.",
      });
    } catch (err: any) {
      console.error("Mark as sent failed:", err);
      toast({
        title: "Could not mark as sent",
        description: dbErrorMessage(err, { entity: "quote" }),
        variant: "destructive",
      });
    }
  };

  // Open the review-before-send composer rather than firing the email
  // immediately. The dialog handles the actual /api/send-email POST and
  // calls onSent on success; that's where we update local state.
  const handleSend = (quoteId: string) => {
    const q = quotes.find((row) => row.id === quoteId);
    if (!q) return;
    // Flag a re-send so the dialog uses the "Revised quote" template, not
    // "Quote just sent". In the list, sent_at reflects PRIOR sends (it's
    // only re-stamped after this send completes), so it's a reliable
    // "already sent before" signal. Also derive is_converted from the
    // order backlink so a sent->accepted quote reads as a booking update.
    setSendDialogQuote({
      ...q,
      already_sent: !!(q as any).sent_at || (!!(q as any).status && (q as any).status !== "draft"),
      is_converted: !!(q as any).converted_to_order_id || !!(q as any).is_converted,
    } as Quote);
    setSendDialogOpen(true);
  };

  const [sendDialogQuote, setSendDialogQuote] = useState<Quote | null>(null);
  const [sendDialogOpen, setSendDialogOpen] = useState<boolean>(false);

  const handleQuoteSent = (primary: QuoteSendDialogQuote, secondary?: QuoteSendDialogQuote) => {
    const sentNow = new Date().toISOString();
    const sentIds = new Set([primary.id, secondary?.id].filter(Boolean));
    setQuotes((prev) =>
      prev.map((row) =>
        sentIds.has(row.id)
          ? ({ ...row, status: "sent", sent_at: sentNow } as Quote)
          : row,
      ),
    );
  };

  /** Open the compose drawer in follow-up mode. We re-use the
   *  existing QuoteComposeDrawer's "status" path since it already
   *  picks the registry template by quote.status - the operator
   *  edits as needed and on send we log the position.
   *
   *  The button only appears when computeFollowupState returns a
   *  non-null nextPosition. Sequence advances ONLY on actual send
   *  (handled in the drawer's onSent callback below). */
  const handleSendFollowup = (quote: Quote) => {
    setComposeMode("status");
    setComposeQuote(quote);
    // The actual log-row insert happens in the drawer's onSent
    // callback so we don't double-log if the operator opens then
    // closes without sending.
  };

  /** Manual accept on behalf of the client. Use when the client phones
   *  / WhatsApps to confirm verbally and you want the lifecycle to
   *  catch up: marks quote 'accepted', creates the order, fires the
   *  deposit invoice + confirmation email + kitchen prep tasks.
   *
   *  Two-step UX: pre-flight dialog (acceptPreflight) shows what's
   *  about to fire so the operator can sanity-check the email
   *  destination before it goes; on confirm, runs the convert and
   *  surfaces a multi-line receipt toast so they know exactly what
   *  succeeded vs what they may need to chase manually. */
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [acceptPreflight, setAcceptPreflight] = useState<Quote | null>(null);
  // Deposit captured at accept time. The operator toggles 'paid?'
  // on the pre-flight; if yes they confirm the amount + method +
  // reference and the order + invoice get stamped paid in one shot.
  const [depositPaid, setDepositPaid] = useState<boolean>(false);
  const [depositAmount, setDepositAmount] = useState<string>("");
  const [depositMethod, setDepositMethod] = useState<"cash" | "eft" | "card" | "other">("eft");
  const [depositReference, setDepositReference] = useState<string>("");
  const [acceptCapacity, setAcceptCapacity] = useState<EventCapacityCheck | null>(null);
  const [acceptCapacityChecking, setAcceptCapacityChecking] = useState(false);
  // Company-level deposit_percent fallback. Older quotes were created
  // before Settings -> Financial persisted the company default, so
  // quote.deposit_percentage on those rows is still 30 (the original
  // hardcoded constant) or null. Resolving the canonical company value
  // here lets the dialog show the current setting rather than the
  // stale stamp from the quote.
  const [companyDepositPct, setCompanyDepositPct] = useState<number | null>(null);
  useEffect(() => {
    if (!user?.company_id) return;
    let cancelled = false;
    (async () => {
      const { data } = await (supabase as any)
        .from("companies")
        .select("deposit_percent")
        .eq("id", user.company_id)
        .maybeSingle();
      if (!cancelled) {
        const v = Number((data as any)?.deposit_percent);
        setCompanyDepositPct(Number.isFinite(v) && v > 0 ? v : null);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.company_id]);

  // Resolve the percentage to display + prefill against. Priority is
  // company default first, quote stamp as fallback, then the 50% default.
  // Why company default first: older quotes were created with the
  // builder's hardcoded 30 stamp regardless of company setting, so
  // those stamps don't represent an explicit operator decision - the
  // current Settings -> Financial value is the canonical intent. If
  // an operator wants a different deposit on this specific accept,
  // they can edit the amount field directly.
  const resolveDepositPct = (q: Quote | null): number => {
    if (companyDepositPct != null) return companyDepositPct;
    const fromQuote = Number((q as any)?.deposit_percentage);
    if (Number.isFinite(fromQuote) && fromQuote > 0) return fromQuote;
    return 50;
  };

  // When the pre-flight opens, prefill the deposit amount with the
  // expected deposit (resolveDepositPct of total) so the operator
  // just toggles paid + tweaks if needed.
  useEffect(() => {
    if (acceptPreflight) {
      const total = Number((acceptPreflight as any).total ?? (acceptPreflight as any).total_amount ?? 0);
      const pct = resolveDepositPct(acceptPreflight);
      const expected = total > 0 ? Math.round((total * pct / 100) * 100) / 100 : 0;
      setDepositPaid(false);
      setDepositAmount(expected ? expected.toFixed(2) : "");
      setDepositMethod("eft");
      setDepositReference("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acceptPreflight, companyDepositPct]);

  useEffect(() => {
    const eventDate = (acceptPreflight as any)?.event_date || null;
    const companyId = user?.company_id || (acceptPreflight as any)?.company_id || null;
    if (!acceptPreflight || !eventDate || !companyId) {
      setAcceptCapacity(null);
      setAcceptCapacityChecking(false);
      return;
    }
    let cancelled = false;
    setAcceptCapacity(null);
    setAcceptCapacityChecking(true);
    (async () => {
      try {
        const capacity = await getEventCapacityForDate(supabase, {
          companyId,
          eventDate,
          includeOpenQuotes: false,
          excludeQuoteId: acceptPreflight.id,
          candidateEventCount: 1,
          candidateGuestCount: (acceptPreflight as any).guest_count,
        });
        if (!cancelled) setAcceptCapacity(capacity);
      } catch (e) {
        console.warn("[quotes] accept capacity check failed:", e);
        if (!cancelled) setAcceptCapacity(null);
      } finally {
        if (!cancelled) setAcceptCapacityChecking(false);
      }
    })();
    return () => { cancelled = true; };
  }, [acceptPreflight, user?.company_id]);

  const runAcceptOnBehalf = async (quote: Quote) => {
    setAcceptingId(quote.id);
    setAcceptPreflight(null);
    try {
      const depositPayload = depositPaid && Number(depositAmount) > 0
        ? {
            amount: Number(depositAmount),
            method: depositMethod,
            reference: depositReference.trim() || null,
          }
        : undefined;
      const receipt = await quoteService.convertQuoteToOrder(quote.id, {
        depositPaid: depositPayload,
      });
      if (!receipt.order) {
        toast({
          title: "Accept failed",
          description: receipt.error || "Conversion failed. Check the quote has a valid client + event date.",
          variant: "destructive",
        });
        return;
      }

      // Build a multi-line summary so the operator knows exactly what
      // landed and what didn't. Each step reports back independently.
      const orderNum = (receipt.order as any).order_number;
      const orderTotal = Number((receipt.order as any).total_amount || 0);
      const depositPaidAmount = Number(receipt.deposit.amount || 0);
      // Wave 13 audit: copy used to say "Order + invoice marked paid"
      // for any deposit, which was a lie - the DB rightly stored
      // payment_status='partial' when the deposit didn't cover the
      // full balance. Now reflect reality: full / partial.
      const settlesInFull = depositPaidAmount > 0 && depositPaidAmount >= orderTotal - 0.01;
      const lines: string[] = [`Order ${orderNum} created.`];
      if (receipt.deposit.recorded) {
        if (settlesInFull) {
          lines.push(`${fmtMoney.format(depositPaidAmount)} recorded via ${receipt.deposit.method} - order paid in full.`);
        } else {
          const balance = Math.max(0, orderTotal - depositPaidAmount);
          lines.push(`Deposit ${fmtMoney.format(depositPaidAmount)} recorded via ${receipt.deposit.method}. Balance ${fmtMoney.format(balance)} still due.`);
        }
      }
      if (receipt.invoice.ok) {
        lines.push(receipt.invoice.number
          ? (receipt.deposit.recorded
              ? (settlesInFull
                  ? `Invoice ${receipt.invoice.number} stamped paid.`
                  : `Invoice ${receipt.invoice.number} stamped partially paid.`)
              : `Deposit invoice ${receipt.invoice.number} queued.`)
          : `Deposit invoice queued.`);
      } else {
        lines.push(`Invoice did NOT generate. ${receipt.invoice.error || "unknown error"}. Generate it manually on the order.`);
      }
      if (receipt.email.sent) {
        lines.push(`Confirmation email sent to ${quote.client_email}.`);
      } else if (receipt.email.skipped && receipt.email.reason === "no_client_email") {
        lines.push(`No email on file. Client wasn't notified by email. Phone / WhatsApp them.`);
      } else if (!receipt.email.sent) {
        lines.push(`Email did NOT send. ${receipt.email.reason || "unknown"}. Send the confirmation manually.`);
      }
      if (receipt.kitchen.ok && receipt.kitchen.tasksCreated > 0) {
        lines.push(`${receipt.kitchen.tasksCreated} kitchen prep tasks planned.`);
      } else if (!receipt.kitchen.ok) {
        lines.push(`Kitchen prep tasks NOT generated. ${receipt.kitchen.reason || "unknown"}.`);
      }

      const allOk = receipt.invoice.ok && (receipt.email.sent || receipt.email.reason === "no_client_email") && receipt.kitchen.ok;
      toast({
        title: allOk ? "Quote accepted, full handoff complete" : "Quote accepted, with caveats",
        description: lines.join(" "),
        variant: allOk ? "default" : "destructive",
      });

      // Stamp converted_to_order_id locally too so the intel chip
      // flips to "Won + booked" and the Convert button hides without
      // a full refetch.
      setQuotes((prev) => prev.map((q) =>
        q.id === quote.id
          ? { ...q, status: "accepted", accepted_at: new Date().toISOString(), converted_to_order_id: (receipt.order as any).id } as Quote
          : q
      ));
      const convertedOrderId = (receipt.order as any).id as string;
      const needsWaiter = !!((receipt.order as any).requires_waiter || (receipt.order as any).waiter_service_required);
      if (needsWaiter) {
        setTimeout(() => router.push(withSlug(`/order/${convertedOrderId}?role=admin#section-waiter`)), 1800);
      }
    } catch (err: any) {
      console.error("Accept on behalf failed:", err);
      toast({ title: "Accept failed", description: dbErrorMessage(err, { entity: "quote" }), variant: "destructive" });
    } finally {
      setAcceptingId(null);
    }
  };

  const getStatusColor = (status: Quote["status"]) => {
    switch (status) {
      case "draft": return "bg-gray-100 text-gray-700 border-gray-200";
      // "sent" keeps the brand-active tint (active selling state);
      // "accepted" is a SUCCESS outcome so it reads emerald per the
      // semantic colour rule (2026-07-02).
      case "sent": return "bg-brand-primary/10 text-brand-primary border-brand-primary/20";
      case "accepted": return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "rejected": return "bg-rose-100 text-rose-700 border-rose-200";
      case "expired": return "bg-amber-100 text-amber-700 border-amber-200";
      default: return "bg-gray-100 text-gray-700";
    }
  };

  return (
    <>
      <NoIndexMeta />
      <Head>
        <title>{showQuoteManagement ? "Quotes" : "Opportunity Lab"} - CateringMS</title>
      </Head>

      <AdminNav />

      <div className="admin-page-shell">
        <PortalShell className="min-h-0 bg-transparent dark:bg-transparent">
          {/* Command-centre hero band: dark slate washed in the
              tenant's brand colours (PortalHeader reads the
              --brand-*-rgb vars). Chips carry live pipeline numbers
              from the same regionFilteredRows the list renders. */}
          <PortalHeader
            variant="hero"
            title={showQuoteManagement ? "Quotes" : "Opportunity Lab"}
            icon={showQuoteManagement ? Banknote : CalendarDays}
            subtitle={showQuoteManagement
              ? "Create and send quotes, track client replies and follow up on pending decisions."
              : "Bookings and quote opportunities by event date."}
            meta={
              showQuoteManagement && !loading && !loadError ? (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    {openCount} open quote{openCount === 1 ? "" : "s"}
                  </span>
                  {openRevenue > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                      {C}{fmtCompact(openRevenue)} in open pipeline
                    </span>
                  )}
                  {counts.action_needed > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                      <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                      {counts.action_needed} need{counts.action_needed === 1 ? "s" : ""} action
                    </span>
                  )}
                </>
              ) : undefined
            }
            actions={(
              <div className="col-span-full flex w-full min-w-0 flex-wrap items-center justify-start gap-2 sm:justify-end xl:col-auto xl:w-auto">
              {showQuoteManagement ? <>
                <Button variant="outline" className="h-11 w-11 shrink-0 px-0 sm:h-9 sm:w-auto sm:px-3" onClick={() => setShowQuoteManagement(false)} aria-label="Opportunity Lab" title="Opportunity Lab">
                  <CalendarDays className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">Opportunity Lab</span>
                </Button>
                {/* Phase 11 #2: CSV export of the currently filtered
                    quote set. Respects bucket + search so the file
                    matches what the operator sees on screen. */}
                <Button
                  variant="outline"
                  className="h-11 w-11 shrink-0 px-0 sm:h-9 sm:w-auto sm:px-3"
                  aria-label="Export quotes as CSV"
                  title="Export quotes as CSV"
                  onClick={() => {
                    const rows = filteredRows;
                    if (rows.length === 0) {
                      toast({ title: "Nothing to export", description: "Adjust the bucket or search until at least one quote is visible." });
                      return;
                    }
                    const headers = [
                      "Quote number", "Status", "Bucket", "Client",
                      "Email", "Event date", "Guests", "Venue",
                      "Subtotal", "Tax", "Total", "Currency",
                      "Sent", "Viewed", "Accepted",
                    ];
                    const esc = (v: any) => {
                      if (v == null) return "";
                      const s = String(v).replace(/"/g, '""');
                      return /[",\n]/.test(s) ? `"${s}"` : s;
                    };
                    const lines = [headers.join(",")];
                    for (const rs of rows) {
                      const q: any = rs.quote;
                      const bucket = rs.intelligence?.bucket || "";
                      lines.push([
                        esc(q.quote_number),
                        esc(q.status),
                        esc(bucket),
                        esc(q.client_name),
                        esc(q.client_email),
                        esc(q.event_date),
                        esc(q.guest_count),
                        esc(q.venue_address),
                        esc(q.subtotal),
                        esc(q.tax),
                        esc(q.total),
                        esc(tenantCurrency.code),
                        esc(q.sent_at),
                        esc(q.viewed_at),
                        esc(q.accepted_at),
                      ].join(","));
                    }
                    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    const stamp = toLocalISO(new Date());
                    a.download = `quotes_${stamp}.csv`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                >
                  <Download className="h-4 w-4 sm:mr-2" />
                  <span className="hidden sm:inline">Export CSV</span>
                </Button>
                {canImportQuotes && <Button asChild variant="outline" className="h-11 w-11 shrink-0 px-0 sm:h-9 sm:w-auto sm:px-3" aria-label="Import quote PDFs" title="Import quote PDFs"><Link href={withSlug("/admin/document-imports?target=quotes")}><FileText className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">Import PDFs</span></Link></Button>}
                {canImportQuotes && (
                  <Button variant="outline" className="h-11 w-11 shrink-0 px-0 sm:h-9 sm:w-auto sm:px-3" onClick={() => setImportOpen(true)} aria-label="Import quotes from a file" title="Import quotes from a file">
                    <Upload className="h-4 w-4 sm:mr-2" />
                    <span className="hidden sm:inline">Import quotes</span>
                  </Button>
                )}
                <Button asChild className="h-11 w-11 shrink-0 px-0 sm:h-9 sm:w-auto sm:px-3" aria-label="New quote" title="New quote">
                  <Link href={withSlug("/admin/quotes/new")}>
                    <Plus className="h-4 w-4 sm:mr-2" />
                    <span className="hidden sm:inline">New quote</span>
                  </Link>
                </Button>
              </> : (
              <Button variant="outline" className="h-11 w-11 shrink-0 px-0 sm:h-9 sm:w-auto sm:px-3" onClick={() => setShowQuoteManagement(true)} aria-label="Manage quotes" title="Manage quotes">
                <List className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">Manage quotes</span>
              </Button>
              )}
              </div>
            )}
          />

          {!showQuoteManagement && user?.company_id && (
            <QuoteOptimizationWorkbench companyId={user.company_id} currency={tenantCurrency} regionId={null} quotes={quotes} expiryMode={quoteExpiryMode} />
          )}

          {showQuoteManagement && <>
          {/* Bulk quote import from a CSV / Excel file. Same
              /api/imports/* engine as Contacts; reloads the list once
              the import commits. */}
          {canImportQuotes && (
            <ImportRecordsModal
              open={importOpen}
              onOpenChange={setImportOpen}
              template="quotes"
              recordLabel="quote"
              recordLabelPlural="quotes"
              onComplete={() => setRefreshTick((n) => n + 1)}
            />
          )}

          <PageWorkbench />

          {hasMultipleBranches && (
            <PortalCard className="mb-4 py-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm font-semibold text-slate-700">Region</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setRegionFilterId(null)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                      !regionFilterId
                        ? "border-brand-primary bg-brand-primary text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:border-brand-primary/40 hover:text-brand-primary"
                    }`}
                  >
                    All regions
                  </button>
                  {options.map((option) => (
                    <button
                      key={`top-region-filter-${option.id}`}
                      type="button"
                      onClick={() => setRegionFilterId(option.id)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                        regionFilterId === option.id
                          ? "border-brand-primary bg-brand-primary text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:border-brand-primary/40 hover:text-brand-primary"
                      }`}
                    >
                      {option.name}
                    </button>
                  ))}
                </div>
              </div>
            </PortalCard>
          )}

          {/* Load-failure recovery card. Sits directly under the
              header so it cannot be missed; Retry re-runs the main
              load effect via refreshTick. */}
          {loadError && (
            <div className="mb-6 rounded-lg border border-rose-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-bold text-rose-900 mb-1">Couldn't load quotes</h2>
              <p className="text-sm text-slate-600 mb-3">{loadError}</p>
              <Button
                size="sm"
                onClick={() => setRefreshTick((n) => n + 1)}
                disabled={loading}
                className="bg-brand-primary hover:bg-brand-primary/90"
              >
                <RefreshCw className="w-4 h-4 mr-2" /> Retry
              </Button>
            </div>
          )}

          {/* Wave 70.92: date range selector that scopes the KPI
              tiles. Bobby asked "Won THIS PERIOD - which period?"
              Default = this month. Chip strip + list below stay
              all-time so the working surface keeps every quote
              visible while the tiles answer the "period" question
              specifically. */}
          <div className="flex flex-col gap-3 mb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <span className="font-medium text-slate-700">Headline KPIs for</span>
              <DashboardDateRange range={tileRange} onChange={setTileRange} />
            </div>
            <p className="text-xs text-slate-500">
              Pipeline below is all-time. Picker only scopes the 4 tiles.
            </p>
          </div>

          {/* Command-centre restructure (2026-07-02): KPI cards moved
              onto the shared StatTile primitive (financial-dashboard
              exemplar). Same tileRows / tileCounts source as before so
              the range picker still scopes all four. */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
            <StatTile
              label="Total quotes"
              value={tileRows.length}
              icon={FileText}
              hint={`Created within ${tileRange.label.toLowerCase()}`}
              compact
            />
            <StatTile
              label="Action needed"
              value={tileCounts.action_needed}
              icon={Flame}
              hint={`Drafts to price + expiring quotes, ${tileRange.label.toLowerCase()}`}
              compact
            />
            <StatTile
              label={`Won ${tileRange.label.toLowerCase()}`}
              value={tileCounts.won}
              icon={Crown}
              hint="Accepted; cancelled-order wins drop out"
              compact
            />
            <StatTile
              label="Total value"
              value={<span className="whitespace-nowrap text-[clamp(0.75rem,3.5vw,1rem)] font-semibold tabular-nums">{`${C}${new Intl.NumberFormat("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).formatToParts(quoteValueTotal(tileRows.map((q) => q.quote as any))).map((p) => (p.type === "group" ? " " : p.type === "decimal" ? "." : p.value)).join("")}`}</span>}
              icon={Banknote}
              hint={`Smallest quote per client per event date, ${tileRange.label.toLowerCase()}`}
              compact
            />
          </div>

          {viewMode === "list" && hasMultipleBranches && groupedRowsByRegion.length > 1 && (
            <PortalCard id="quote-regions" data-chat-section="admin.quotes.regions" data-chat-section-label="Quotes by region" className="mb-6 border-slate-200 bg-slate-50/70">
              <div className="flex flex-col gap-1 mb-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold text-slate-900">Quotes by region</h2>
                  <span className="text-xs text-slate-500">Jump to a region</span>
                </div>
                <p className="text-xs text-slate-500">
                  All regions in your current filters are shown below. Select one to review it without scrolling through the other branches.
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {groupedRowsByRegion.map(({ regionId, rows }) => {
                  const regionMeta = options.find((o) => o.id === regionId);
                  const regionLabel = regionMeta?.name || "Company-wide";
                  const regionTotal = rows.reduce(
                    (sum, row) => sum + Number(row.quote.total ?? row.quote.subtotal ?? 0),
                    0,
                  );
                  return (
                    <button
                      key={`region-nav-${regionId}`}
                      type="button"
                      className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-left transition hover:border-brand-primary/40 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
                      onClick={() => {
                        document.getElementById(`quote-region-${regionId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                    >
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="h-2 w-2 shrink-0 rounded-full bg-brand-primary" />
                          <span className="truncate text-sm font-semibold text-slate-900 group-hover:text-brand-primary">{regionLabel}</span>
                        </span>
                        <span className="mt-1 block pl-4 text-xs text-slate-500">
                          {rows.length} quote{rows.length === 1 ? "" : "s"}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-xs font-semibold tabular-nums text-slate-700">
                        {fmtMoney.format(regionTotal)}
                        <span className="ml-1 text-slate-400" aria-hidden="true">-&gt;</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </PortalCard>
          )}

          {/* Command-centre restructure (2026-07-02): search, view
              toggle, bucket pills and saved views were four scattered
              sibling strips - now grouped into ONE toolbar card per
              the page standard. Behaviour unchanged. */}
          <PortalCard id="quote-pipeline" data-chat-section="admin.quotes.pipeline" data-chat-section-label="Quote pipeline" className="mb-6 space-y-3">
          <div className="grid gap-3 xl:grid-cols-[minmax(0,560px)_auto] xl:items-start">
            {/* Smart search across client, event, ref + total. */}
            <AdminSearchField
              inputRef={searchRef}
              placeholder="Find any quote by number, client or event... (press /)"
              value={search}
              onChange={(value) => { setSearch(value); if (value.trim()) setBucket("all"); }}
            />
            {/* Phase 8 #8: list / pipeline view toggle. Pipeline groups
                every quote in scope by intelligence bucket so the sales
                lead can see the funnel at a glance without flipping
                through pill filters one by one. */}
            <AdminSegmentedControl<"list" | "pipeline">
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: "list", label: "List", icon: List },
                { value: "pipeline", label: "Pipeline", icon: LayoutGrid },
              ]}
            />
          </div>
          {quotes.length > 0 && (search.trim() || bucket !== "all") && (
            <p className="text-xs text-slate-500 -mt-1" role="status">
              Showing {filteredRows.length} of {rowStates.length} loaded quotes.
              {search.trim() ? " Search checks every status and branch, including completed jobs." : null}
            </p>
          )}
          {quoteLookupError && search.trim() && (
            <p className="text-xs text-amber-800" role="alert">
              Older quote numbers could not be checked right now. Try the search again.
            </p>
          )}
          {quoteLookupPending && search.trim() && (
            <p className="text-xs text-slate-500" role="status">Checking older quote numbers...</p>
          )}

          {/*
            Smart filter pills, mirrors the Clients CRM pattern. Each
            pill shows a live count so the team sees at a glance how
            many quotes need their attention. Click to narrow the list.
          */}
          <AdminControlGroup
            label="Quote buckets"
            helpText={[
              "All includes active and completed quotes in the current list. Search by quote number to find older jobs too.",
              "Action needed: a draft to finish and send, a sent quote expiring in 3 days or less, or a quote the client viewed at least 2 days ago without replying.",
              "In play: recently sent or viewed and still waiting for the client. Stale: sent 7 or more days ago without being opened; resend or follow up.",
              "Awaiting deposit: accepted, but no payment is recorded; convert to an order if needed and check payment. Won: a deposit or payment is recorded. A completed job alone does not confirm payment.",
              "Expired: the validity period passed; prepare a fresh quote. Lost: the client declined. Won, order cancelled: the quote was accepted but its order was later cancelled.",
            ].join("\n\n")}
            helpClassName="border-brand-primary/25 bg-brand-primary/5 text-brand-primary hover:bg-brand-primary/10 hover:text-brand-primary focus-visible:text-brand-primary"
            compactLabel="Filter quotes by bucket"
            compactValue={bucket}
            onCompactValueChange={(value) => setBucket(value as QuoteBucket)}
            compactOptions={[
              { value: "all", label: "All", count: counts.all },
              { value: "action_needed", label: "Action needed", count: counts.action_needed },
              { value: "accepted_awaiting_deposit", label: "Awaiting deposit", count: counts.accepted_awaiting_deposit },
              { value: "won", label: "Won", count: counts.won },
              { value: "expired", label: "Expired", count: counts.expired },
              { value: "lost", label: "Lost", count: counts.lost },
              ...(["in_play", "stale", "won_then_cancelled"].includes(bucket)
                ? [{ value: bucket, label: bucket === "in_play" ? "In play" : bucket === "stale" ? "Stale" : "Won, order cancelled", count: counts[bucket as "in_play" | "stale" | "won_then_cancelled"] }]
                : []),
            ]}
          >
            {([
              { id: "all",            label: "All",          icon: Inbox,          tone: "bg-slate-100 text-slate-700 border-slate-200" },
              { id: "action_needed",  label: "Action needed", icon: Flame,          tone: "bg-rose-100 text-rose-700 border-rose-200" },
              // Accepted / booked but no deposit received yet - chase for money (Raj, 2026-07-04).
              { id: "accepted_awaiting_deposit", label: "Awaiting deposit", icon: Clock, tone: "bg-rose-100 text-rose-700 border-rose-200" },
              { id: "won",                label: "Won",                  icon: Crown,         tone: "bg-brand-primary/15 text-brand-primary border-brand-primary/20" },
              { id: "expired",            label: "Expired",              icon: AlertTriangle, tone: "bg-orange-100 text-orange-700 border-orange-200" },
              { id: "lost",               label: "Lost",                 icon: Snowflake,     tone: "bg-slate-100 text-slate-600 border-slate-200" },
            ] as const).map((pill) => {
              const Icon = pill.icon;
              const active = bucket === pill.id;
              const count = (counts as any)[pill.id] as number;
              const revenue = (revenueByBucket as any)[pill.id] as number | undefined;
              return (
                <AdminFilterChip
                  key={pill.id}
                  active={active}
                  icon={Icon}
                  label={pill.label}
                  count={count}
                  helper={revenue && revenue > 0 ? `${C}${fmtCompact(revenue)}` : undefined}
                  tone={
                    pill.id === "action_needed" || pill.id === "accepted_awaiting_deposit" ? "rose"
                    : pill.id === "expired" ? "amber"
                    : pill.id === "won" || pill.id === "all" ? "brand"
                    : "slate"
                  }
                  onClick={() => setBucket(pill.id as QuoteBucket)}
                  title={revenue && revenue > 0 ? `${count} quote${count === 1 ? "" : "s"} totalling ${C} ${revenue.toFixed(2)}` : undefined}
                />
              );
            })}
          </AdminControlGroup>

          {/* Phase 15 #1 + #4: saved views chip strip with a
              'Mine only' toggle. Saved views snap back to named
              filter snapshots; mine-only restricts to quotes the
              current user prepared. */}
          <AdminControlGroup label="Ownership">
            <AdminFilterChip
              active={myQuotesOnly}
              label="Mine only"
              tone="brand"
              onClick={() => setMyQuotesOnly((v) => !v)}
              title="Restrict to quotes I prepared"
            />
          </AdminControlGroup>
          <AdminSavedViewChips
            views={savedViews}
            onApply={applySavedQuoteView}
            onRemove={removeSavedQuoteView}
            onSave={saveCurrentQuoteView}
            getTitle={(v) => `Apply: ${v.bucket} / ${v.viewMode}`}
          />
          </PortalCard>

          {/*
            Bulk nudge bar. Only shown when a follow-up-eligible bucket
            is active AND there are quotes with client emails to nudge.
            Hard-capped at 10 to avoid the browser blocking pop-ups
            and to keep the "personal mail, not bulk" feel intact;
            10 individually-tailored Gmail drafts beats one generic
            blast every time.
          */}
          {(bucket === "action_needed" || bucket === "in_play" || bucket === "stale") && (() => {
            const eligible = bucketFilteredRows.filter(
              (r) => !!r.quote.client_email && r.quote.status !== "draft",
            );
            if (eligible.length === 0) return null;
            const cap = Math.min(eligible.length, 10);
            const handleBulkNudge = () => {
              const targets = eligible.slice(0, cap);
              const ok = window.confirm(
                `Open ${cap} Gmail drafts to nudge these clients?\nEach draft is tailored from the quote's status, you review every one before sending. The remaining ${Math.max(eligible.length - cap, 0)} will need a second pass.`,
              );
              if (!ok) return;
              targets.forEach((rs, i) => {
                const tpl = templateForQuote(rs.quote.status as QuoteStatus, {
                  contactName: rs.quote.client_name || "there",
                  companyName: companyName,
                  fromName: profile?.full_name || companyName,
                  eventDate: rs.quote.event_date
                    ? new Date(rs.quote.event_date).toLocaleDateString("en-ZA")
                    : undefined,
                  total: rs.quote.total ?? rs.quote.subtotal ?? 0,
                  quoteRef: (rs.quote as any).quote_number || rs.quote.id?.slice(0, 8),
                  quoteUrl: (rs.quote as any).public_token
                    ? buildPublicQuoteUrl((rs.quote as any).public_token) || ""
                    : "",
                  companyId: profile?.company_id ?? null,
                  currencyCode: tenantCurrency.code,
                });
                const url = composeEmail.gmailUrl({
                  to: rs.quote.client_email!,
                  subject: tpl.subject,
                  body: tpl.body,
                });
                // Stagger the window.open calls so the browser
                // doesn't classify them as a single popup burst.
                setTimeout(() => window.open(url, `_blank`), i * 250);
              });
              toast({
                title: `Opening ${cap} Gmail drafts...`,
                description:
                  "If your browser blocks new tabs, allow pop-ups for cateringms.com and try again.",
              });
            };
            return (
              <div className="mb-4 flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm text-amber-900">
                  <span className="font-medium">{eligible.length}</span> {bucket === "stale" ? "stale " : bucket === "action_needed" ? "action " : "in-play "}
                  quote{eligible.length === 1 ? "" : "s"} with a client email, send personal nudges?
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full bg-white border-amber-300 text-amber-900 hover:bg-amber-100 sm:w-auto"
                  onClick={handleBulkNudge}
                >
                  <Mail className="w-3.5 h-3.5 mr-1.5" />
                  Open {cap} Gmail draft{cap === 1 ? "" : "s"}
                </Button>
              </div>
            );
          })()}

          {/* Quick-mail banner mirrors the Clients CRM pattern: explains why
              the "Compose" buttons open Gmail / Outlook / default mail rather
              than firing through a server. Personal mail, not bulk. */}
          <p className="mb-3 flex items-center gap-1.5 text-xs text-slate-500">
            <Mail className="h-3.5 w-3.5 shrink-0" />
            Drafts open in your own mail app; use <span className="font-medium">Send directly</span> to send from your company sender.
          </p>

          {/* (Search moved into the toolbar card above.) */}

          {viewMode === "pipeline" && quotes.length > 0 && filteredRows.length > 0 && (
            <PipelineBoard
              rows={filteredRows}
              currencyCode={tenantCurrency.code}
              amountChangesByQuoteId={amountChangeByQuoteId}
              resolvedByQuoteId={resolvedByQuoteId}
              canEmailOutsideArea={canEmailOutsideArea}
              onOutsideAreaEmail={(quote) => {
                setEmailQuoteDefaultOptionId("outside_service_area");
                setEmailQuote(quote);
              }}
              withSlug={withSlug}
              onOpen={(quoteId) => {
                void router.push(withSlug(`/admin/quotes/${quoteId}`));
              }}
            />
          )}
          {/* LCF-U: when the operator drills into the Won bucket,
              remind them that the day-of-prep / dispatch / invoicing
              work for those quotes lives on /admin/orders. */}
          {bucket === "won" && !search.trim() && bucketFilteredRows.length > 0 && (
            <Card className="mb-4 bg-brand-primary/10">
              <CardContent className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start">
                <Crown className="w-4 h-4 text-brand-primary mt-0.5 shrink-0" />
                <div className="text-xs text-brand-primary leading-relaxed flex-1">
                  <p className="font-semibold text-brand-primary mb-0.5">Won quotes have converted to orders</p>
                  <p>
                    Kitchen prep, dispatch, invoicing and delivery all happen on the orders page. This view is here for sales audit only.
                  </p>
                </div>
                <Link href={withSlug("/admin/orders")} className="w-full sm:w-auto">
                  <Button variant="outline" size="sm" className="w-full gap-1.5 border-brand-primary/30 text-brand-primary hover:bg-brand-primary/15 sm:w-auto">
                    Open Orders <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </Link>
              </CardContent>
            </Card>
          )}
          <div className={`space-y-4 ${viewMode === "pipeline" ? "hidden" : ""}`}>
            {loading ? (
              // Skeleton rows while the pipeline loads - the previous
              // behaviour dropped straight into the "No quotes yet"
              // empty state, which read as data before data arrived.
              <>
                {[0, 1, 2].map((i) => (
                  <Card key={i}>
                    <CardContent className="p-6">
                      <div className="animate-pulse space-y-3">
                        <div className="h-5 w-48 rounded bg-slate-200" />
                        <div className="h-3 w-72 max-w-full rounded bg-slate-100" />
                        <div className="h-3 w-56 max-w-full rounded bg-slate-100" />
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </>
            ) : loadError ? null : quotes.length === 0 && !search.trim() ? (
              <Card className="border-2 border-dashed">
                <CardContent className="p-12 text-center">
                  <FileText className="w-16 h-16 text-slate-300 mx-auto mb-4" />
                  <h3 className="text-xl font-semibold text-slate-900 mb-2">No quotes yet</h3>
                  <p className="text-slate-600 mb-6">Create your first quote from a lead</p>
                  <Link href={withSlug("/admin/leads")}>
                    <Button>View Leads</Button>
                  </Link>
                </CardContent>
              </Card>
            ) : filteredRows.length === 0 ? (
              <Card className="border-2 border-dashed">
                <CardContent className="p-12 text-center">
                  <Search className="w-12 h-12 text-slate-300 mx-auto mb-4" />
                  <h3 className="text-lg font-semibold text-slate-900 mb-2">No quotes in this view</h3>
                  <p className="text-slate-600">{quoteLookupPending ? "Checking older quote numbers..." : "Try a different filter or clear the search."}</p>
                  {!search.trim() && bucket !== "all" && counts.all > 0 && (
                    <Button variant="outline" className="mt-4" onClick={() => setBucket("all")}>
                      Show all quotes ({counts.all})
                    </Button>
                  )}
                </CardContent>
              </Card>
            ) : (
              <>
              <BulkDeleteToolbar
                selectedCount={quoteSelection.selectedCount}
                itemLabel="quote"
                busy={bulkDeleting}
                onSelectAllVisible={quoteSelection.selectAllVisible}
                onClear={quoteSelection.clear}
                onDelete={() => setBulkDeleteOpen(true)}
              />
              {groupedRowsByRegion.map(({ regionId, rows }) => {
                const regionMeta = options.find((o) => o.id === regionId) || null;
                const regionLabel = regionMeta?.name || "Company-wide";
                const regionCount = rows.length;
                const regionTotal = rows.reduce((sum, rs) => {
                  const quote = rs.quote;
                  return sum + Number(quote.total ?? quote.subtotal ?? 0);
                }, 0);
                return (
                  <div id={`quote-region-${regionId}`} key={regionId} className="scroll-mt-24 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold text-slate-900">{regionLabel}</h3>
                        <RegionBadge regionId={regionId === "__company__" ? null : regionId} alwaysShow />
                        <span className="text-xs text-slate-500 tabular-nums">{regionCount} quote{regionCount === 1 ? "" : "s"}</span>
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        Total {fmtMoney.format(regionTotal)}
                      </div>
                    </div>
                    <div className="space-y-4">
                      {rows.map((rs) => {
                        const quote = rs.quote;
                        const intel = rs.intelligence;
                        const auto = rs.autoEmail;
                        const canCompose = !!quote.client_email && quote.status !== "draft";
                        const composeHint = !quote.client_email
                          ? "No email on this quote, add one to enable compose"
                          : quote.status === "draft"
                            ? "Send the quote first, then you can follow up"
                            : "Open a follow-up draft in Gmail / Outlook / mail app";
                        // Resolve the diary signal off the authoritative event
                        // date when the quote has converted - a postponed
                        // order should land on the new date, not the original
                        // enquiry date.
                        const resolved = resolvedByQuoteId.get(quote.id) || null;
                        const diary = computeDiarySignal(resolved?.eventDate ?? quote.event_date, diaryIndex, quote.id);
                        const diaryTone = DIARY_TONE[diary.status];
                        // We only nudge the team to send a sweetener on quotes that
                        // are still in play. There's no point offering a discount
                        // on a won, lost or expired quote.
                        const sweetenerEligible =
                          diary.sweetenerWorthwhile &&
                          canCompose &&
                          ["sent", "pending"].includes((quote.status || "").toLowerCase()) &&
                          intel.bucket !== "won" &&
                          intel.bucket !== "lost";
                        const followup = followupByQuote[quote.id];
                        // Authoritative event details for the row. When the
                        // quote has converted to an order, those numbers are
                        // the source of truth; otherwise we fall back to the
                        // quote row itself. `resolved` was set above for the
                        // diary signal - reuse it here.
                        const displayEventDate = resolved?.eventDate ?? quote.event_date ?? null;
                        const displayEventTime = resolved?.eventTime ?? quote.event_time ?? null;
                        const displayGuestCount = resolved?.guestCount ?? quote.guest_count ?? null;
                        const displayTotal = resolved?.totalAmount ?? (quote.total ?? 0);
                        const amountChange = amountChangeByQuoteId.get(quote.id);
                        return (
                          <Card
                            key={quote.id}
                            id={`quote-${quote.id}`}
                            className={`hover:shadow-lg transition-all scroll-mt-24 ${
                              // Deep-link focus wins over the urgency rings so
                              // the user instantly sees which quote they were
                              // pointed at by the notification.
                              focusedQuoteId === quote.id
                                ? "ring-4 ring-brand-primary/40 ring-offset-2"
                                : intel.tone === "urgent"
                                  ? "ring-2 ring-rose-300"
                                  : intel.isClientRequest
                                    ? "ring-2 ring-brand-primary/20"
                                    : intel.bucket === "stale"
                                      ? "ring-2 ring-amber-300"
                                      : ""
                            }`}
                          >
                            <CardContent className="p-4 sm:p-6">
                      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between xl:gap-0">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-3 mb-3 flex-wrap">
                            <label className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-300 bg-white" title="Select quote">
                              <input
                                type="checkbox"
                                checked={quoteSelection.selectedIds.has(quote.id)}
                                onChange={() => quoteSelection.toggle(quote.id)}
                                aria-label={`Select quote ${quote.quote_number || quote.id}`}
                                className="h-4 w-4 accent-brand-primary"
                              />
                            </label>
                            <h3 className="text-sm font-semibold text-slate-900 sm:text-lg">
                              <Link
                                href={withSlug(`/admin/quotes/${quote.id}`)}
                                className="rounded-sm underline decoration-transparent underline-offset-4 transition hover:text-brand-primary hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2"
                                aria-label={`Open quote for ${quote.client_name || "this client"}`}
                              >
                                {quote.client_name || "Unknown client"}
                              </Link>
                            </h3>
                            {(quote as any).quote_number && (
                              <button
                                type="button"
                                onClick={async (e) => {
                                  // Phase 21 #1: row-level click-to-copy
                                  // for quote numbers, mirroring the
                                  // Phase 20 #10 pattern on orders. Sales
                                  // pastes quote refs into WhatsApp +
                                  // emails constantly when following up.
                                  e.stopPropagation();
                                  const num = String((quote as any).quote_number);
                                  try {
                                    await navigator.clipboard.writeText(num);
                                    toast({ title: "Copied", description: `${num} on clipboard.` });
                                  } catch {
                                    toast({ title: "Copy failed", description: "Browser blocked clipboard access.", variant: "destructive" });
                                  }
                                }}
                                className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5 hover:bg-slate-200 hover:text-slate-900 transition"
                                title="Copy quote number"
                              >
                                <Copy className="w-3 h-3" />
                                {(quote as any).quote_number}
                              </button>
                            )}
                            <RegionBadge regionId={(quote as any).region_id} />
                            <Badge className={`${getStatusColor(quote.status)} border`}>
                              {quote.status}
                            </Badge>
                            {amountChange && (
                              <AmountChangeAction
                                change={amountChange}
                                settled={amountChange.direction === "increase" && resolved?.paymentLabel === "Paid in Full"}
                                formatAmount={(amount) => formatQuoteMoney(amount, quote.currency, tenantCurrency.code)}
                                actionLabel={amountChange.direction === "increase" && !amountChange.invoiceId ? "Review quote" : undefined}
                                href={amountChange.direction === "decrease" && amountChange.refundPaymentId
                                  ? withSlug(`/admin/refunds?paymentId=${amountChange.refundPaymentId}`)
                                  : amountChange.invoiceId
                                    ? withSlug(`/admin/invoices?invoiceId=${amountChange.invoiceId}`)
                                    : amountChange.orderId
                                      ? withSlug(`/admin/orders?orderId=${amountChange.orderId}`)
                                      : withSlug(`/admin/quotes/${quote.id}`)}
                              />
                            )}
                            {/*
                              "New client request" pill, shown when
                              the quote was submitted by the client via
                              their portal. Pricing isn't set yet, the
                              team needs to open and price it.
                            */}
                            {intel.isClientRequest && (
                              <Badge className="bg-brand-primary/15 text-brand-primary border-brand-primary/20 border">
                                New client request
                              </Badge>
                            )}
                            {/* Lead provenance / order conversion cues. */}
                            {(quote as any).lead_id && !intel.isClientRequest && (
                              <Badge variant="outline" className="text-[11px] text-slate-600 border-slate-200">
                                from lead
                              </Badge>
                            )}
                            {/* Wave 70.32 - show the linked order's actual
                                status, not a blanket "booked" word. Falls
                                back to "Converted" when the order row
                                hasn't hydrated yet (resolved is null on
                                first render). */}
                            {(quote as any).converted_to_order_id && (() => {
                              const status = resolved?.status as string | null | undefined;
                              const meta = orderStatusBadge(status);
                              if (meta) {
                                return (
                                  <Badge variant="outline" className={`text-[11px] ${meta.classes}`}>
                                    {meta.label}
                                  </Badge>
                                );
                              }
                              return (
                                <Badge variant="outline" className="text-[11px] text-slate-600 border-slate-200 bg-slate-50">
                                  converted
                                </Badge>
                              );
                            })()}
                            {/* Sent-at pill - the timing anchor for
                                follow-ups. Reads 'Sent today' /
                                'Sent 3d ago' / 'Sent 12 May' depending
                                on age. Click the Mark-as-sent action
                                in the row to reset / set this. */}
                            {(quote as any).sent_at && (() => {
                              const sentAt = new Date((quote as any).sent_at);
                              const diffMs = Date.now() - sentAt.getTime();
                              const diffDays = Math.floor(diffMs / 86_400_000);
                              const label = diffDays === 0 ? "Sent today"
                                : diffDays === 1 ? "Sent yesterday"
                                : diffDays < 14 ? `Sent ${diffDays}d ago`
                                : `Sent ${sentAt.toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}`;
                              return (
                                <Badge
                                  variant="outline"
                                  className="text-[11px] text-slate-600 border-slate-200 bg-slate-50"
                                  title={`Sent at ${sentAt.toLocaleString("en-ZA")}`}
                                >
                                  {label}
                                </Badge>
                              );
                            })()}
                          </div>

                          {/*
                            Suggested-action strip, the headline
                            intelligence row. Tone colour matches the
                            urgency of the action: red urgent, amber
                            warm, slate neutral.
                          */}
                          <div className={`mb-3 flex items-center gap-2 text-sm font-semibold flex-wrap ${
                            intel.tone === "urgent"
                              ? "text-rose-600"
                              : intel.tone === "warm"
                                ? "text-amber-600"
                                : "text-slate-600"
                          }`}>
                            <ArrowRight className="w-4 h-4 flex-shrink-0" />
                            <span>{intel.label}</span>
                            <span className="font-normal text-xs text-slate-500">
                             , {intel.reason}
                            </span>
                            {followup && followup.label !== "-" && (
                              <span
                                title={followup.reason}
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${TRAFFIC_LIGHT_CLASS[followup.light]}`}
                              >
                                {followup.label}
                              </span>
                            )}
                          </div>

                          {/*
                            Last touch + auto-email status. The
                            outgoing_email_queue is our source of
                            truth for "did the auto follow-up fire?"
                          */}
                          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                            {intel.lastTouchAt && (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" />
                                Last touch {intel.daysSinceTouch ?? 0}d ago
                              </span>
                            )}
                            {auto.sent > 0 && (
                              <span className="inline-flex items-center gap-1 text-brand-primary">
                                <Send className="w-3.5 h-3.5" />
                                {auto.sent} auto follow-up{auto.sent === 1 ? "" : "s"} sent
                              </span>
                            )}
                            {auto.queued > 0 && (
                              <span className="inline-flex items-center gap-1 text-brand-primary">
                                <Mail className="w-3.5 h-3.5" />
                                {auto.queued} queued
                              </span>
                            )}
                            {intel.daysUntilExpiry !== null && intel.daysUntilExpiry >= 0 && intel.daysUntilExpiry <= 7 && (
                              <span className="inline-flex items-center gap-1 text-orange-600">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Expires in {intel.daysUntilExpiry}d
                              </span>
                            )}
                          </div>

                          <div className="mb-2 flex flex-wrap items-start gap-x-6 gap-y-3">
                            <div className="flex min-w-0 max-w-full items-start gap-2 text-slate-600">
                              <Mail className="mt-0.5 w-4 h-4 shrink-0" />
                              <span className="min-w-0 break-all text-sm">{quote.client_email}</span>
                            </div>
                            <div className="flex items-start gap-2 text-slate-600">
                              <Calendar className="mt-0.5 w-4 h-4 shrink-0" />
                              <span className="text-sm">
                                {formatLocalDate(displayEventDate, "-")}
                                {displayEventTime ? ` at ${formatClock(displayEventTime)}` : ""}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-slate-600">
                              <Users className="w-4 h-4 shrink-0" />
                              <span className="text-sm">{displayGuestCount ?? "-"} guests</span>
                            </div>
                            <div className="flex items-center gap-2 text-slate-600">
                              <Banknote className="w-4 h-4 shrink-0" />
                              <span className="text-xs font-semibold text-brand-primary sm:text-sm">
                                {formatQuoteMoney(Number(displayTotal), quote.currency, tenantCurrency.code)}
                              </span>
                            </div>
                          </div>
                          {/* Provenance caption - only shows when a
                              linked order overrode the headline event
                              details. Stops the operator second-guessing
                              the numbers when the order has drifted from
                              the original quote.
                              Wave 70.32 - caption colour + verb mirror
                              the linked order's actual status. "Booked"
                              only when the order really is confirmed-or-
                              later. Pending/cancelled etc. get an
                              honest label so the operator isn't misled. */}
                          {resolved && (() => {
                            // Wave 70.42b - active phrasing + explicit
                            // consequence. Bobby flagged "Linked to
                            // cancelled order" as confusing - it didn't
                            // say WHO cancelled it or what it meant for
                            // the quote. Now: subject + verb + object +
                            // a one-line consequence so the operator
                            // reads it as a complete sentence.
                            const meta = orderStatusBadge(resolved.status as string | null | undefined);
                            const orderRef = resolved.orderNumber ? `Order ${resolved.orderNumber}` : "The linked order";
                            const sentence = !meta
                              ? `${orderRef} - status unknown`
                              : meta.label === "Booked"     ? `${orderRef} is booked - this quote converted successfully`
                              : meta.label === "Pending"    ? `${orderRef} is pending confirmation`
                              : meta.label === "Cancelled"  ? `${orderRef} was cancelled - this quote is no longer in play`
                              : meta.label === "In prep"    ? `${orderRef} is in prep - food is being made`
                              : meta.label === "Ready"      ? `${orderRef} is ready for dispatch`
                              : meta.label === "Driving"    ? `${orderRef} is on the way`
                              : meta.label === "Delivered"  ? `${orderRef} has been delivered`
                              : meta.label === "Completed"  ? `${orderRef} is completed`
                              : `${orderRef} - ${meta.label.toLowerCase()}`;
                            const tone = meta?.label === "Booked" || meta?.label === "Delivered" || meta?.label === "Completed" ? "text-emerald-700"
                                       : meta?.label === "Cancelled"  ? "text-rose-700"
                                       : meta?.label === "Pending"    ? "text-amber-700"
                                       : "text-slate-600";
                            return (
                              <div className={`mb-4 text-[11px] ${tone}`}>
                                {sentence}
                                {resolved.venueName ? ` · ${resolved.venueName}` : ""}
                              </div>
                            );
                          })()}
                          {resolved && (
                            <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700">
                              <span>
                                Payment: <strong>{resolved.paymentLabel}</strong>
                                {` · ${formatQuoteMoney(Number(resolved.amountPaid ?? 0), quote.currency, tenantCurrency.code)} recorded`}
                                {` · ${formatQuoteMoney(Number(resolved.balanceAmount ?? 0), quote.currency, tenantCurrency.code)} balance`}
                              </span>
                              <Link href={withSlug(`/admin/orders?orderId=${resolved.sourceOrderId}`)} className="font-semibold text-brand-primary hover:underline">
                                Open order and payments
                              </Link>
                            </div>
                          )}

                          {/*
                            Diary signal, "do we have a gap that day?"
                            Each order and its accepted quote count
                            as one booking for this company. The "Wide open"
                            and "Quiet" states surface a one-click
                            "Offer a sweetener" CTA so the team can
                            push hard with a discount or treat instead
                            of leaving the kitchen idle.
                          */}
                          {quote.event_date && (
                            <div
                              className={cn(
                                "mb-4 flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2",
                                diaryTone.chip,
                              )}
                              title={diary.detail}
                            >
                              <span className="inline-flex items-center gap-2 text-sm font-semibold">
                                <CalendarDays className="w-4 h-4" />
                                {diary.headline}
                              </span>
                              <span className="text-xs opacity-80 basis-full sm:basis-auto sm:flex-1 min-w-0 break-words">
                                {diary.detail}
                              </span>
                              {sweetenerEligible && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2.5 text-xs gap-1.5 bg-white/80 hover:bg-white border-current"
                                  onClick={() => {
                                    setComposeMode("sweetener");
                                    setComposeQuote(quote);
                                  }}
                                  title="Send a thank-you / discount to lock this booking in"
                                >
                                  <Gift className="w-3.5 h-3.5" />
                                  Offer a sweetener
                                </Button>
                              )}
                            </div>
                          )}

                          {/* One summary line: item counts on the left, the quote's
                              own subtotal / VAT / total on the right. Null-guarded
                              because legacy rows can carry null money fields. */}
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-100 pt-3 text-xs sm:text-sm">
                              <span className="text-slate-600">
                                {Array.isArray(quote.menu_items) ? quote.menu_items.length : 0} menu items · {Array.isArray(quote.equipment_items) ? quote.equipment_items.length : 0} equipment items
                              </span>
                              <span className="flex flex-wrap items-center gap-x-3 text-slate-600 tabular-nums">
                                <span>Subtotal <span className="font-medium text-slate-900">{formatQuoteMoney(quote.subtotal ?? 0, quote.currency, tenantCurrency.code)}</span></span>
                                <span>VAT <span className="font-medium text-slate-900">{formatQuoteMoney(quote.tax_amount ?? quote.tax ?? 0, quote.currency, tenantCurrency.code)}</span></span>
                                <span className="font-bold text-slate-900">Total <span className="text-brand-primary">{formatQuoteMoney(quote.total ?? 0, quote.currency, tenantCurrency.code)}</span></span>
                              </span>
                            </div>
                            {/* Money-consistency guard: the headline
                                figure above uses the linked order's
                                total when the order drifted (postponed,
                                guests revised) while this breakdown is
                                the quote's own record. When they
                                disagree, say so explicitly so the two
                                numbers on the same card reconcile. */}
                            {resolved?.totalAmount != null
                              && Math.abs(Number(resolved.totalAmount) - Number(quote.total ?? 0)) > 0.009 && (
                              <p className="text-[11px] text-slate-500">
                                Linked order total is now {formatQuoteMoney(Number(resolved.totalAmount), quote.currency, tenantCurrency.code)} (quote shows its original figures).
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Action panel. Audit (May 2026) collapsed 11
                            stacked buttons into 3 inline + a More menu:
                            keeps the row compact so more quotes fit per
                            screen, and gives a clear primary / secondary
                            / overflow hierarchy. Two PDF buttons (one
                            branded server-render, one ?print=1 fallback)
                            were redundant - only Download PDF remains.
                            Lifecycle moves (Mark sent, Mark lost) and
                            CRUD (Edit, Duplicate, Delete) live in the
                            menu since they're not row-level urgent. */}
                        <div className="flex min-w-0 flex-row flex-wrap items-center gap-2 xl:ml-5 xl:max-w-[28rem] xl:shrink-0 xl:justify-end">
                          {/* Primary CTA - tone-coloured. Draft -> Send,
                              everything else -> Compose. */}
                          {quote.status === "draft" ? (
                            <RowPrimaryAction
                              tone={intel.tone}
                              icon={<Send className="w-4 h-4" />}
                              label={sendingId === quote.id ? "Sending..." : "Send"}
                              tooltip="Send this draft. Emails the client and stamps the quote 'sent'."
                              disabled={sendingId === quote.id}
                              onClick={() => handleSend(quote.id)}
                              compactOnMobile
                            />
                          ) : (
                            <RowPrimaryAction
                              tone={intel.tone}
                              icon={<Mail className="w-4 h-4" />}
                              label="Follow up on quote"
                              tooltip={composeHint}
                              disabled={!canCompose}
                              onClick={() => {
                                setComposeMode("status");
                                setComposeQuote(quote);
                              }}
                              compactOnMobile
                            />
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-11 w-11 shrink-0 justify-center px-0 sm:h-9 sm:w-auto sm:px-2"
                            disabled={!quote.client_email}
                            aria-label="Tell client we're fully booked"
                            title={quote.client_email
                              ? "Open an email to tell the client we're fully booked"
                              : "Add the client's email address to this quote to email them"}
                            onClick={() => {
                              setEmailQuoteDefaultOptionId("fully_booked");
                              setEmailQuote(quote);
                            }}
                          >
                            <Mail className="h-4 w-4 shrink-0 sm:mr-1.5" />
                            <span className="sr-only sm:not-sr-only">Fully booked</span>
                          </Button>
                          <WhatsAppTemplateSend
                            entityType="quote"
                            entityId={quote.id}
                            companyId={profile?.company_id ?? user?.company_id}
                            recipientName={quote.client_name}
                            compactOnMobile
                            className="justify-center"
                          />
                          <WhatsAppButton
                            kind="client"
                            phone={(quote as any).client_phone}
                            showWhenUnavailable
                            clientId={(quote as any).client_id}
                            size="sm"
                            variant="outline"
                            className="justify-center"
                            label="Open WhatsApp chat"
                            compactOnMobile
                            templates={["quote_sent", "quote_chase", "quote_accepted"]}
                            defaultTemplate={
                              quote.status === "accepted"
                                ? "quote_accepted"
                                : quote.status === "sent" || String(quote.status) === "viewed"
                                  ? "quote_chase"
                                  : "quote_sent"
                            }
                            ctx={{
                              contactName: quote.client_name || "Client",
                              eventName: (quote as any).event_name ?? (quote as any).quote_name ?? null,
                              eventDate: quote.event_date
                                ? `${new Date(quote.event_date).toLocaleDateString("en-ZA", {
                                    day: "numeric",
                                    month: "short",
                                  })}${quote.event_time ? ` at ${formatClockWithAlt(quote.event_time)}` : ""}`
                                : null,
                              guestCount: quote.guest_count ?? null,
                              total: quote.total ?? null,
                              quoteRef: quote.quote_number || null,
                              fromName: profile?.full_name || companyName,
                              companyName: companyName || null,
                            }}
                          />
                          {/* Overflow menu. Holds every secondary
                              action - lifecycle tweaks, share /
                              export, CRUD, accounting push, delete. */}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="sm"
                                variant="outline"
                                title="Manage quote and more actions"
                                aria-label="Manage quote and more actions"
                                className="h-11 w-11 shrink-0 px-0 sm:h-9 sm:w-auto sm:px-3"
                              >
                                <MoreHorizontal className="w-4 h-4 sm:mr-2" />
                                <span className="sr-only sm:not-sr-only">Manage</span>
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" collisionPadding={12} className="max-h-[min(70dvh,var(--radix-popper-available-height))] w-[min(calc(100vw-1.5rem),18rem)] overflow-y-auto overscroll-contain">
                              <DropdownMenuLabel className="text-[11px] uppercase tracking-wide text-slate-500">Manage</DropdownMenuLabel>
                              {canEmailOutsideArea && <DropdownMenuItem
                                onSelect={() => {
                                  setEmailQuoteDefaultOptionId("outside_service_area");
                                  setEmailQuote(quote);
                                }}
                                className="whitespace-normal break-words"
                              >
                                <MapPin className="mr-2 h-4 w-4 shrink-0" /> Email about service area
                              </DropdownMenuItem>}
                              {quote.status !== "accepted" && quote.status !== "rejected" && (
                                <DropdownMenuItem onSelect={() => setAcceptPreflight(quote)} disabled={acceptingId === quote.id} className="whitespace-normal break-words">
                                  <CheckCircle className="mr-2 h-4 w-4 shrink-0" /> {acceptingId === quote.id ? "Accepting..." : "Mark accepted"}
                                </DropdownMenuItem>
                              )}
                              {quote.status === "accepted" && !(quote as any).converted_to_order_id && (
                                <DropdownMenuItem onSelect={() => setAcceptPreflight(quote)} disabled={acceptingId === quote.id} className="whitespace-normal break-words">
                                  <CheckCircle className="mr-2 h-4 w-4 shrink-0" /> {acceptingId === quote.id ? "Converting..." : "Convert to order"}
                                </DropdownMenuItem>
                              )}
                              {followup?.nextPosition && (followup.light === "amber" || followup.light === "rose") && canCompose && (
                                <DropdownMenuItem onSelect={() => handleSendFollowup(quote)} className="whitespace-normal break-words">
                                  <ArrowRight className="mr-2 h-4 w-4 shrink-0" /> Send follow-up {followup.nextPosition}
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem asChild>
                                <Link href={withSlug(`/admin/quotes/new?fromQuoteId=${quote.id}`)}>
                                  <Edit className="w-4 h-4 mr-2" />
                                  Edit
                                </Link>
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => openDuplicateQuoteDialog(quote)}
                              >
                                <Copy className="w-4 h-4 mr-2" />
                                Duplicate
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuLabel className="text-[11px] uppercase tracking-wide text-slate-500">Share</DropdownMenuLabel>
                              <DropdownMenuItem
                                onClick={async () => {
                                  try {
                                    const r = await fetch(`/api/admin/quote-pdf?id=${quote.id}`);
                                    if (!r.ok) {
                                      // Server returns JSON on error; surface its message
                                      // instead of the generic HTTP status so the toast
                                      // tells the operator what actually broke.
                                      let serverMsg = `HTTP ${r.status}`;
                                      try {
                                        const errBody = await r.json();
                                        if (errBody?.error) serverMsg = errBody.error;
                                      } catch { /* not JSON, keep generic */ }
                                      throw new Error(serverMsg);
                                    }
                                    const blob = await r.blob();
                                    const url = URL.createObjectURL(blob);
                                    const a = document.createElement("a");
                                    a.href = url;
                                    a.download = `Quote-${quote.quote_number || quote.id}.pdf`;
                                    a.click();
                                    URL.revokeObjectURL(url);
                                  } catch (e: any) {
                                    toast({
                                      title: "Could not download PDF",
                                      description: dbErrorMessage(e, { entity: "quote" }),
                                      variant: "destructive",
                                    });
                                  }
                                }}
                              >
                                <Download className="w-4 h-4 mr-2" />
                                Download PDF
                              </DropdownMenuItem>
                              {(quote as any).public_token && (
                                <DropdownMenuItem
                                  onClick={async () => {
                                    const url = buildPublicQuoteUrl((quote as any).public_token);
                                    if (!url) return;
                                    try {
                                      await navigator.clipboard.writeText(url);
                                      toast({ title: "Link copied", description: "Paste it into an email or WhatsApp." });
                                    } catch {
                                      toast({ title: "Couldn't copy", description: url, variant: "destructive" });
                                    }
                                  }}
                                >
                                  <ExternalLink className="w-4 h-4 mr-2" />
                                  Copy public link
                                </DropdownMenuItem>
                              )}
                              {(quote as any).public_token && (
                                <DropdownMenuSub>
                                  <DropdownMenuSubTrigger>
                                    <ExternalLink className="w-4 h-4 mr-2" />
                                    Push to accounting
                                  </DropdownMenuSubTrigger>
                                  <DropdownMenuSubContent>
                                    {(["xero", "quickbooks", "sage"] as AccountingProvider[]).map((p) => (
                                      <DropdownMenuItem
                                        key={p}
                                        onClick={async () => {
                                          const res: PushResult = await pushQuoteToAccounting({ quoteId: quote.id, provider: p });
                                          const label = accountingProviderLabel(p);
                                          if (res.ok) {
                                            toast({ title: `Synced to ${label}`, description: `Quote ${quote.quote_number} pushed as a draft.` });
                                            return;
                                          }
                                          if (res.reason === "not_connected") {
                                            toast({
                                              title: `Connect ${label} first`,
                                              description: "Open Integrations to link the account, then try again.",
                                              variant: "destructive",
                                            });
                                            return;
                                          }
                                          if (res.reason === "no_endpoint" && res.payload && typeof window !== "undefined") {
                                            try {
                                              await navigator.clipboard.writeText(JSON.stringify(res.payload, null, 2));
                                              toast({
                                                title: `${label} endpoint not deployed yet`,
                                                description: `Copied the prepared payload to your clipboard so you can paste into ${label} manually for now.`,
                                              });
                                            } catch {
                                              toast({ title: "Couldn't copy payload", variant: "destructive" });
                                            }
                                            return;
                                          }
                                          toast({ title: `Couldn't sync to ${label}`, description: res.error, variant: "destructive" });
                                        }}
                                      >
                                        {accountingProviderLabel(p)}
                                      </DropdownMenuItem>
                                    ))}
                                  </DropdownMenuSubContent>
                                </DropdownMenuSub>
                              )}
                              {quote.status !== "accepted" && quote.status !== "rejected" && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuLabel className="text-[11px] uppercase tracking-wide text-slate-500">Lifecycle</DropdownMenuLabel>
                                  <DropdownMenuItem
                                    onClick={() => handleMarkAsSent(quote)}
                                    title={(quote as any).sent_at
                                      ? "Reset the sent timestamp to right now"
                                      : "Mark this quote as sent (without firing an email)"}
                                  >
                                    <Clock className="w-4 h-4 mr-2" />
                                    {(quote as any).sent_at ? "Reset sent" : "Mark sent"}
                                  </DropdownMenuItem>
                                  {/* Wave 70.42b - relabelled to "Mark rejected"
                                      to match the DB status value + Bobby's
                                      terminology. The handler is unchanged
                                      (still sets status='rejected' + audits
                                      the reason). title attribute clarifies
                                      that this also drops the quote out of
                                      the In play bucket. */}
                                  <DropdownMenuItem
                                    onClick={() => handleMarkAsLost(quote)}
                                    className="text-rose-700 focus:text-rose-700 focus:bg-rose-50"
                                    title="Mark this quote rejected. Moves it out of 'In play' and into 'Lost'. Captures an optional reason for your audit trail."
                                  >
                                    <X className="w-4 h-4 mr-2" />
                                    Mark rejected
                                  </DropdownMenuItem>
                                </>
                              )}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => setDeleteTarget(quote)}
                                className="text-rose-600 focus:text-rose-700 focus:bg-rose-50"
                              >
                                <Trash2 className="w-4 h-4 mr-2" />
                                Delete quote
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
                );
              })}
              </>
            )}
          </div>
          </>}
        </PortalShell>

        <Footer />
      </div>

      {/* Compose drawer, bigger default footprint and a drag handle on
          the left edge so the team can pull it wider and use the proper
          screen real estate while drafting. The body textarea gets the
          extra space first via flex-grow. */}
      <ComposeDrawerHost
        open={!!composeQuote}
        onClose={() => setComposeQuote(null)}
      >
        {composeQuote && (
          <QuoteComposeDrawer
            quote={composeQuote}
            expiryMode={quoteExpiryMode}
            timezone={quoteTimezone}
            fromName={profile?.full_name || companyName}
            companyName={companyName}
            companyId={profile?.company_id ?? null}
            currencyCode={(composeQuote as any).currency || tenantCurrency.code}
            mode={composeMode}
            diary={computeDiarySignal(resolvedByQuoteId.get(composeQuote.id)?.eventDate ?? composeQuote.event_date, diaryIndex, composeQuote.id)}
            onSweetenerApplied={async (offer) => {
              // Persist the offer to the quote so the figures the
              // client sees on /q match the email the operator sent.
              // Percent / amount apply to the total; perk leaves the
              // numbers alone but stamps the perk in notes so the
              // kitchen + driver know about it. Status flips to
              // 'revised' to mark this is a tweaked version.
              if (!composeQuote) return;
              const oldTotal = Number(composeQuote.total ?? composeQuote.total_amount ?? 0);
              const oldSubtotal = Number(composeQuote.subtotal ?? 0);
              const oldDiscount = Number((composeQuote as any).discount_amount ?? 0);
              const oldTax = Number((composeQuote as any).tax_amount ?? composeQuote.tax ?? 0);

              let newDiscount = oldDiscount;
              let newSubtotal = oldSubtotal;
              let newTax = oldTax;
              let newTotal = oldTotal;
              let perkNote: string | null = null;

              if (offer.discountKind === "percent" && offer.discountPercent > 0) {
                const discountValue = oldTotal * (offer.discountPercent / 100);
                newDiscount = oldDiscount + discountValue;
                newSubtotal = Math.max(0, oldSubtotal - discountValue);
                // Recompute VAT proportionally to keep the math clean
                newTax = oldSubtotal > 0 ? oldTax * (newSubtotal / oldSubtotal) : 0;
                newTotal = newSubtotal + newTax;
              } else if (offer.discountKind === "amount" && offer.discountAmount > 0) {
                newDiscount = oldDiscount + offer.discountAmount;
                newSubtotal = Math.max(0, oldSubtotal - offer.discountAmount);
                newTax = oldSubtotal > 0 ? oldTax * (newSubtotal / oldSubtotal) : 0;
                newTotal = newSubtotal + newTax;
              } else if (offer.discountKind === "perk" && offer.perk.trim()) {
                perkNote = `Sweetener: ${offer.perk.trim()}`;
              }

              try {
                // Flow audit Leg B P0-1: quote_status enum no longer
                // includes 'revised'. Sweetener apply keeps the quote
                // at 'sent' (still actionable) and pushes the change
                // intent via the existing valid_until / total updates.
                const patch: any = {
                  valid_until: offer.validUntil || (composeQuote as any).valid_until,
                };
                if (offer.discountKind !== "perk") {
                  patch.discount_amount = Number(newDiscount.toFixed(2));
                  patch.subtotal = Number(newSubtotal.toFixed(2));
                  patch.tax_amount = Number(newTax.toFixed(2));
                  patch.tax = Number(newTax.toFixed(2));
                  patch.total = Number(newTotal.toFixed(2));
                  patch.total_amount = Number(newTotal.toFixed(2));
                }
                if (perkNote) {
                  const existingNotes = (composeQuote as any).notes || "";
                  patch.notes = existingNotes ? `${existingNotes}\n\n${perkNote}` : perkNote;
                }
                const { error: sweetenerUpdateError } = await (supabase as any)
                  .from("quotes").update(patch).eq("id", composeQuote.id);
                if (sweetenerUpdateError) throw sweetenerUpdateError;
                const amountAudit = await recordDocumentAmountChange(supabase, {
                  companyId: String((composeQuote as any).company_id || profile?.company_id || ""),
                  quoteId: composeQuote.id,
                  previousTotal: oldTotal,
                  newTotal,
                  reason: "A client discount offer was applied to the quote.",
                });
                if (amountAudit.error) console.warn("[quotes] sweetener amount audit failed:", amountAudit.error);
                void notifyQuoteUpdated({ quote: composeQuote as any, updates: patch });
                setQuotes((prev) => prev.map((q) =>
                  q.id === composeQuote.id ? ({ ...q, ...patch } as Quote) : q,
                ));
                // TIGHTEN I.62 (2026-06-01): the prior copy claimed
                // "Status flipped to revised" but 'revised' was
                // dropped from the enum in migration 20260506140000.
                // The sweetener-apply patch doesn't write a status
                // change at all (see the patch object built above) -
                // it just adjusts totals + a discount note. New copy
                // matches what actually happens.
                toast({
                  title: "Sweetener applied to the quote",
                  description: offer.discountKind === "perk"
                    ? "Perk noted on the quote. Send the updated version to the client when you're ready."
                    : `Total dropped from ${fmtMoney.format(oldTotal)} to ${fmtMoney.format(newTotal)}. Send the updated version to the client when you're ready.`,
                });
              } catch (err: any) {
                toast({
                  title: "Saved email but couldn't update quote",
                  description: dbErrorMessage(err, { entity: "quote", fallback: "Apply the discount manually on the quote." }),
                  variant: "destructive",
                });
              }
            }}
            onSent={async (channel) => {
              if (!composeQuote) return;

              // Step 1: Anchor sent_at on the first send channel pick
              // for a draft. Otherwise the original baseline is the
              // right anchor for follow-up timing.
              if (!(composeQuote as any).sent_at) {
                const nowIso = new Date().toISOString();
                const nextStatus = composeQuote.status === "draft" ? "sent" : composeQuote.status;
                try {
                  const { error: sentStampError } = await (supabase as any)
                    .from("quotes")
                    .update({ sent_at: nowIso, status: nextStatus })
                    .eq("id", composeQuote.id);
                  if (sentStampError) throw sentStampError;
                  void notifyQuoteUpdated({
                    quote: composeQuote as any,
                    updates: { sent_at: nowIso, status: nextStatus },
                  });
                  setQuotes((prev) => prev.map((q) =>
                    q.id === composeQuote.id
                      ? ({ ...q, sent_at: nowIso, status: nextStatus } as Quote)
                      : q,
                  ));
                } catch (err) {
                  // Non-fatal for the send itself, but tell the admin the
                  // quote status/sent date did not stick.
                  console.warn("Auto sent_at stamp failed:", err);
                  toast({
                    title: "Quote status not updated",
                    description: "The message went out, but marking the quote as sent failed. Refresh and mark it sent manually.",
                    variant: "destructive",
                  });
                }
              }

              // Step 2: If there's a follow-up due for this quote and
              // this isn't the first send (sent_at was already set),
              // log a row in quote_followup_log so the traffic light
              // flips green. Channel mapped from the MessageComposer
              // signal: gmail/outlook/mailto/clipboard -> email,
              // whatsapp -> whatsapp.
              if ((composeQuote as any).sent_at && composeMode === "status") {
                const fu = followupByQuote[composeQuote.id];
                if (fu?.nextPosition && (fu.light === "amber" || fu.light === "rose")) {
                  const ch: "email" | "whatsapp" = channel === "whatsapp" ? "whatsapp" : "email";
                  const tplKey = templateKeyFor(fu.nextPosition, ch);
                  try {
                    await recordFollowupSent({
                      companyId: (composeQuote as any).company_id,
                      quoteId: composeQuote.id,
                      position: fu.nextPosition,
                      templateKey: tplKey,
                      channel: ch,
                      sentByUserId: user?.id ?? null,
                    });
                    // Optimistic local update so the pill flips
                    // immediately without re-fetching.
                    setFollowupLogs((prev) => ({
                      ...prev,
                      [composeQuote.id]: [
                        ...(prev[composeQuote.id] || []),
                        {
                          id: `local-${Date.now()}`,
                          quote_id: composeQuote.id,
                          sequence_position: fu.nextPosition,
                          template_key: tplKey,
                          channel: ch,
                          status: "sent",
                          sent_at: new Date().toISOString(),
                        } as FollowupLogRow,
                      ],
                    }));
                    toast({
                      title: `FU ${fu.nextPosition} logged (${ch})`,
                      description: `Pill flipped green. Next follow-up due in your standard cadence.`,
                    });
                  } catch (logErr) {
                    console.warn("[quotes] follow-up log insert failed:", logErr);
                    toast({
                      title: "Follow-up not logged",
                      description: "The message went out but the follow-up log write failed, so the pill stays amber. Try logging it again from the row.",
                      variant: "destructive",
                    });
                  }
                }
              }
            }}
            onClose={() => setComposeQuote(null)}
          />
        )}
      </ComposeDrawerHost>

      {/* Email button drawer: "We're fully booked" / blank, any status. */}
      <ComposeDrawerHost open={!!emailQuote} onClose={() => setEmailQuote(null)}>
        {emailQuote && (() => {
          const q: any = emailQuote;
          const eventDateLabel = q.event_date
            ? `${new Date(q.event_date).toLocaleDateString("en-ZA", { day: "numeric", month: "long" })}${q.event_time ? ` at ${formatClockWithAlt(q.event_time)}` : ""}`
            : "your date";
          return (
            <ClientEmailDrawer
              key={`${q.id}:${emailQuoteDefaultOptionId || "default"}`}
              title={`Email ${q.client_name || "the client"}`}
              contextLabel="This quote"
              contextRows={[
                { label: "Quote", value: q.quote_number || "-" },
                { label: "Email", value: q.client_email || "(none)" },
                { label: "Status", value: q.status || "-" },
                ...(q.event_date ? [{ label: q.event_time ? "Event date and time" : "Event date", value: eventDateLabel }] : []),
                ...(q.guest_count != null ? [{ label: "Guests", value: String(q.guest_count) }] : []),
              ]}
              recipient={{
                name: q.client_name || "there",
                email: q.client_email || q.client?.email || q.clients?.email || null,
                phone: q.client_phone || null,
                clientId: q.client_id || null,
              }}
              companyId={profile?.company_id ?? null}
              fromName={profile?.full_name || companyName || ""}
              vars={{
                first_name: String(q.client_name || "there").split(" ")[0],
                client_name: q.client_name || "",
                tenant_name: companyName || "",
                event_name: q.event_name || q.quote_name || "your event",
                event_date: eventDateLabel,
                guest_count: q.guest_count ?? "",
              }}
              quoteId={q.id}
              defaultOptionId={emailQuoteDefaultOptionId || undefined}
              showServiceAreaOption={canEmailOutsideArea}
              onClose={() => setEmailQuote(null)}
            />
          );
        })()}
      </ComposeDrawerHost>

      {/* Pre-flight: shows the operator exactly what's about to fire
          when they manually accept on behalf of the client. Lets them
          eyeball the email destination before it goes out. */}
      <AlertDialog
        open={!!acceptPreflight}
        onOpenChange={(o) => { if (!o) setAcceptPreflight(null); }}
      >
        <AlertDialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <CheckCircle className="w-5 h-5 text-brand-primary" />
              {acceptPreflight?.status === "accepted"
                ? <>Convert {acceptPreflight?.client_name}&apos;s quote to an order?</>
                : <>Accept on behalf of {acceptPreflight?.client_name}?</>}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 pt-2 text-sm text-slate-700">
                <p>
                  {acceptPreflight?.status === "accepted"
                    ? "The client already accepted - this creates the live order and fires the standard handoff. The quote stays in the system as audit history."
                    : "This converts the quote into a confirmed order and fires the standard accept handoff. The quote stays in the system as audit history."}
                </p>
                {acceptPreflight && user?.company_id && <QuoteAcceptanceContext key={acceptPreflight.id}
                  companyId={user.company_id} currency={tenantCurrency} quote={acceptPreflight} capacity={acceptCapacity} checking={acceptCapacityChecking} />}
                {(acceptCapacityChecking || (!!acceptCapacity && acceptCapacity.status !== "available")) && (
                  <div
                    className={`rounded-md border px-3 py-2.5 text-xs ${
                      acceptCapacityChecking
                        ? "border-slate-200 bg-slate-50 text-slate-600"
                        : acceptCapacity?.status === "over_capacity"
                          ? "border-rose-200 bg-rose-50 text-rose-800"
                          : "border-amber-200 bg-amber-50 text-amber-800"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {acceptCapacityChecking ? (
                        <RefreshCw className="mt-0.5 h-3.5 w-3.5 animate-spin shrink-0" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>
                        {acceptCapacityChecking
                          ? "Checking the day's capacity before conversion..."
                          : acceptCapacity?.status === "over_capacity"
                            ? `Over capacity: ${acceptCapacity.limitReasons.join("; ")}. Confirming here is an admin override and will still create the order.`
                            : `At capacity: ${acceptCapacity?.bookedOrders || 0} of ${acceptCapacity?.maxConcurrentEvents || 0} confirmed events booked${acceptCapacity?.maxKitchenLoadPerDay ? `; kitchen load ${acceptCapacity.projectedKitchenLoad}/${acceptCapacity.maxKitchenLoadPerDay}` : ""}${acceptCapacity?.maxGuestsPerEvent ? `; this quote ${acceptCapacity.candidateGuests}/${acceptCapacity.maxGuestsPerEvent} guests` : ""}. Confirming here is an admin override and will still create the order.`}
                      </span>
                    </div>
                  </div>
                )}
                <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 space-y-1.5 text-xs">
                  <p className="font-semibold uppercase tracking-wide text-slate-600">What happens on confirm</p>
                  <div className="flex items-start gap-2">
                    <span className="text-brand-primary shrink-0">•</span>
                    <span>Order created, status <span className="font-mono">confirmed</span></span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-brand-primary shrink-0">•</span>
                    <span>Deposit invoice generated{(() => {
                      const total = Number(
                        (acceptPreflight as any)?.total
                        ?? (acceptPreflight as any)?.total_amount
                        ?? 0,
                      );
                      if (!total) return "";
                      // Same fallback chain as the prefill: quote ->
                      // company default -> 50. Older quotes have
                      // deposit_percentage = 30 stamped from when the
                      // builder defaulted to 30; in that case the
                      // company default takes precedence so the label
                      // reflects the current Settings -> Financial
                      // value rather than a stale stamp.
                      const pct = resolveDepositPct(acceptPreflight);
                      const expected = Math.round((total * pct / 100) * 100) / 100;
                      return ` (~${fmtMoney.format(expected)} at ${pct}%)`;
                    })()}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className={acceptPreflight?.client_email ? "text-brand-primary shrink-0" : "text-amber-600 shrink-0"}>•</span>
                    <span>
                      {acceptPreflight?.client_email
                        ? <>Confirmation email to <span className="font-mono">{acceptPreflight.client_email}</span></>
                        : <span className="text-amber-700">No client email on file. The client won't get an automated email; phone or WhatsApp them after.</span>}
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-brand-primary shrink-0">•</span>
                    <span>Kitchen prep tasks planned (skipped for past-date events)</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-brand-primary shrink-0">•</span>
                    <span>Day shows as Booked on the calendar gap finder</span>
                  </div>
                </div>
                <p className="text-xs text-slate-500">If any sub-step fails, the order still gets created and the toast tells you what to chase manually.</p>

                {/* Deposit capture. Operator confirms whether the
                    client has already paid the deposit (cash on
                    handover, EFT cleared, card swiped). When yes,
                    the order + invoice both get stamped paid in one
                    go so the records match the bank. */}
                <div className="rounded-md border border-brand-primary/20 bg-brand-primary/10 px-3 py-3 space-y-2.5">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={depositPaid}
                      onChange={(e) => setDepositPaid(e.target.checked)}
                      className="w-4 h-4 rounded border-brand-primary/30 text-brand-primary focus:ring-brand-primary"
                    />
                    <span className="text-sm font-semibold text-brand-primary">
                      Client has already paid the deposit
                    </span>
                  </label>
                  {depositPaid ? (
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 uppercase tracking-wide">Amount paid ({C})</label>
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={depositAmount}
                            onChange={(e) => setDepositAmount(e.target.value)}
                            className="mt-1 h-8 text-sm"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 uppercase tracking-wide">Method</label>
                          <select
                            value={depositMethod}
                            onChange={(e) => setDepositMethod(e.target.value as any)}
                            className="mt-1 h-8 text-sm w-full border border-slate-200 rounded-md px-2 bg-white"
                          >
                            <option value="eft">EFT / Bank transfer</option>
                            <option value="cash">Cash</option>
                            <option value="card">Card</option>
                            <option value="other">Other</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-700 uppercase tracking-wide">Reference (optional)</label>
                        <Input
                          value={depositReference}
                          onChange={(e) => setDepositReference(e.target.value)}
                          placeholder="EFT reference, receipt number, etc."
                          className="mt-1 h-8 text-sm"
                        />
                      </div>
                      <p className="text-[11px] text-brand-primary">
                        Order + deposit invoice will be marked paid for {fmtMoney.format(Number(depositAmount) || 0)}
                        {Number(depositAmount) > 0 && acceptPreflight?.total && Number(depositAmount) < Number(acceptPreflight.total)
                          ? `. Balance ${fmtMoney.format(Number(acceptPreflight.total) - Number(depositAmount))} stays open.`
                          : "."}
                      </p>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-600">
                      Leave unticked if you're accepting before the deposit is received. Invoice will be generated as outstanding. The client can pay via the public link, and you can record the payment manually on the invoice once it clears.
                    </p>
                  )}
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => acceptPreflight && runAcceptOnBehalf(acceptPreflight)}
              className="bg-brand-primary hover:bg-brand-primary/90"
            >
              Confirm and convert
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this quote?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && (
                <>
                  <span className="block mb-2">
                    This permanently removes <span className="font-medium text-slate-900">{deleteTarget.client_name}</span>
                    {deleteTarget.event_date && (
                      <>, event {new Date(deleteTarget.event_date).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })}</>
                    )}
                    {deleteTarget.total != null && (
                      <>, {fmtMoney.format(deleteTarget.total)}</>
                    )}.
                  </span>
                  <span className="block text-rose-600">
                    This cannot be undone. Any linked order is unaffected.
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
              {deleting ? "Deleting..." : "Delete quote"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <BulkDeleteConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        selectedCount={quoteSelection.selectedCount}
        itemLabel="quote"
        details="Selected quotes will be hidden from the active quote list. Any linked orders and invoices stay on file."
        busy={bulkDeleting}
        onConfirm={handleBulkDeleteQuotes}
      />

      {/* Audit fix (2026-07-02): user.company_id is the canonical
          tenant id; auth user_metadata is not reliably stamped. */}
      <ChatBot userRole="admin" companyId={user?.company_id} />

      {/* Review-before-send composer for the draft Send button. The
          dialog handles the /api/send-email POST itself; we only react
          on success via onSent so the row flips to status='sent'. */}
      <QuoteSendDialog
        open={sendDialogOpen}
        onOpenChange={(o) => {
          setSendDialogOpen(o);
          if (!o) setSendDialogQuote(null);
        }}
        companyId={(user as any)?.company_id || ""}
        // Audit fix (2026-07-02): pass the resolved company display
        // name (profile-backed) instead of auth user_metadata, which
        // is rarely stamped - the dialog fell back to a self-fetch on
        // every open. Null still triggers the dialog's own lookup.
        tenantName={companyName || null}
        quote={{
          ...(sendDialogQuote as QuoteSendDialogQuote),
          menu_items: (sendDialogQuote as any)?.menu_items ?? null,
          equipment_items: (sendDialogQuote as any)?.equipment_items ?? null,
        }}
        availableQuotes={
          sendDialogQuote
            ? (quotes.filter(
                (q) =>
                  q.client_email &&
                  q.client_email === sendDialogQuote.client_email &&
                  q.id !== sendDialogQuote.id &&
                  q.status !== "accepted",
              ) as QuoteSendDialogQuote[])
            : undefined
        }
        onSent={handleQuoteSent}
      />

      <Dialog
        open={!!duplicateQuoteTarget}
        onOpenChange={(open) => {
          if (!open && !duplicateQuoteBusy) setDuplicateQuoteTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submitDuplicateQuote();
            }}
          >
            <DialogHeader>
              <DialogTitle>Duplicate quote</DialogTitle>
              <DialogDescription>
                Choose the event date for the new draft. The date defaults to seven days from today.
              </DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <Label htmlFor="duplicate-quote-date">New event date</Label>
              <Input
                id="duplicate-quote-date"
                type="date"
                required
                value={duplicateQuoteDate}
                onChange={(event) => setDuplicateQuoteDate(event.target.value)}
                className="mt-1"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDuplicateQuoteTarget(null)}
                disabled={duplicateQuoteBusy}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={duplicateQuoteBusy || !duplicateQuoteDate}>
                {duplicateQuoteBusy ? "Duplicating..." : "Duplicate quote"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Wave 70.50b - Mark-lost dialog. Replaces the old window.prompt
          flow. Captures the structured lost_reason enum + an optional
          note. Submission goes through markQuoteAsLost() so the lead
          flip + operator notification + audit row fire identically to
          the client-decline path. */}
      <Dialog open={!!markLostQuote} onOpenChange={(o) => { if (!o) setMarkLostQuote(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Mark quote as lost</DialogTitle>
            <DialogDescription>
              {markLostQuote
                ? `${markLostQuote.client_name}'s quote will be marked rejected. The linked lead (if any) flips to lost, the team is notified, and the loss reason is logged for the funnel.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="lost-reason">Why are we losing this?</Label>
              <Select value={markLostReason} onValueChange={setMarkLostReason}>
                <SelectTrigger id="lost-reason">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="no_response">No response (ghosted)</SelectItem>
                  <SelectItem value="price">Price - went with someone cheaper</SelectItem>
                  <SelectItem value="timing">Timing - date didn't work</SelectItem>
                  <SelectItem value="capacity">Capacity - we couldn't take it</SelectItem>
                  <SelectItem value="won_by_competitor">Won by a specific competitor</SelectItem>
                  <SelectItem value="client_changed_plans">Client cancelled the event entirely</SelectItem>
                  <SelectItem value="weather">Weather</SelectItem>
                  <SelectItem value="force_majeure">Force majeure / act of god</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="lost-note">Notes (optional)</Label>
              <Textarea
                id="lost-note"
                value={markLostNote}
                onChange={(e) => setMarkLostNote(e.target.value)}
                placeholder="e.g. 'Quoted R12k vs competitor R8.5k', 'Client postponed wedding indefinitely'"
                rows={3}
                maxLength={1000}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMarkLostQuote(null)} disabled={markLostBusy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={submitMarkLost} disabled={markLostBusy}>
              {markLostBusy ? "Marking..." : "Mark as lost"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// QTS-A (quotes audit, QTS-8): Quotes is the sales_admin's primary
// pipeline view. /admin/quotes/new wraps in ProtectedRoute with the
// admin trio; index + [id] previously relied only on middleware.
// Adding the component-level guard for defense-in-depth and
// extending to sales_admin + region_admin.
export default function AdminQuotes() {
  return (
    <ProtectedRoute allowedRoles={[UserRole.SUPER_ADMIN, UserRole.OWNER, UserRole.COMPANY_ADMIN, UserRole.ADMIN, UserRole.SALES_ADMIN, UserRole.REGION_ADMIN]}>
      <AdminQuotesInner />
    </ProtectedRoute>
  );
}

/* The drawer chrome (resize, drag handle, sticky position) lives in
   /components/messaging/ComposeDrawerHost so the leads page and the
   quotes page stay in lockstep on UX. */

function QuoteComposeDrawer({
  quote, expiryMode, timezone, fromName, companyName, companyId, currencyCode, mode, diary, onSent, onSweetenerApplied, onClose,
}: {
  quote: Quote;
  expiryMode: QuoteExpiryMode;
  timezone: string;
  fromName?: string;
  companyName?: string;
  companyId?: string | null;
  /** Wave 24: tenant currency for the {total} interpolation in
   *  templateForQuote / templateSweetener. */
  currencyCode?: string | null;
  mode: "status" | "sweetener";
  diary: DiarySignal;
  onSent?: (channel: string) => void;
  /** Fires when the operator hits any send channel WHILE in sweetener
   *  mode. Carries the offer details so the parent can persist them
   *  to the quote (apply discount, save valid_until, set status to
   *  'revised') - the email needs to match what the quote actually
   *  shows to the client. */
  onSweetenerApplied?: (offer: {
    discountKind: "percent" | "amount" | "perk";
    discountPercent: number;
    discountAmount: number;
    perk: string;
    validUntil: string;
  }) => Promise<void> | void;
  onClose: () => void;
}) {
  const derivedStatus = useMemo(() => deriveQuoteStatus(quote, expiryMode, timezone), [quote, expiryMode, timezone]);
  const eventDateLabel = quote.event_date
    ? `${new Date(quote.event_date).toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" })}${quote.event_time ? ` at ${formatClockWithAlt(quote.event_time)}` : ""}`
    : undefined;
  const quoteRef = (quote as any).quote_number || quote.id?.slice(0, 8).toUpperCase();

  const baseCtx = {
    contactName: quote.client_name,
    eventName: (quote as any).event_name || undefined,
    eventDate: eventDateLabel,
    guestCount: quote.guest_count,
    total: quote.total ?? undefined,
    quoteRef,
    quoteUrl: (quote as any).public_token
      ? buildPublicQuoteUrl((quote as any).public_token) || ""
      : "",
    fromName,
    companyName,
    companyId: companyId ?? null,
    currencyCode: currencyCode ?? null,
  };

  // Sweetener controls. Default to a 10% nudge with a 7-day expiry;
  // most catering teams will tune from there.
  const [discountKind, setDiscountKind] = useState<"percent" | "amount" | "perk">("percent");
  const [discountPercent, setDiscountPercent] = useState<number>(10);
  const [discountAmount, setDiscountAmount] = useState<number>(500);
  const [perk, setPerk] = useState<string>("a complimentary dessert station");
  const [validUntil, setValidUntil] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return toLocalISO(d);
  });

  const validUntilLabel = validUntil
    ? new Date(validUntil).toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" })
    : undefined;

  // Pick the right template based on mode + the live sweetener controls.
  const initial = useMemo(() => {
    if (mode === "sweetener") {
      // Wave 27.2: pass the polished /q/{token} URL so the email
      // body includes a one-click "View & accept" CTA. Client opens
      // the quote, hits Accept (the green primary button from Wave
      // 26.2's three-button row), done - no email round-trip needed.
      const tok = (quote as any).public_token as string | null | undefined;
      return templateSweetener({
        ...baseCtx,
        discountPercent: discountKind === "percent" ? discountPercent : undefined,
        discountAmount: discountKind === "amount" ? discountAmount : undefined,
        perk: discountKind === "perk" ? perk : undefined,
        validUntil: validUntilLabel,
        quoteUrl: tok ? buildPublicQuoteUrl(tok) : undefined,
      });
    }
    return templateForQuote(derivedStatus, baseCtx);
  // baseCtx is rebuilt every render but its members are stable refs of
  // the quote - the deps below cover everything that actually changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, derivedStatus, quote, fromName, companyName, discountKind, discountPercent, discountAmount, perk, validUntilLabel]);

  // Sweetener controls render into the MessageComposer's `controls`
  // slot so the layout stays in lockstep with the leads compose flow.
  // The composer takes care of the subject / body / send actions.
  const sweetenerControls = mode === "sweetener" ? (
    <Card className="border-brand-primary/20 bg-brand-primary/10">
      <CardContent className="py-4 px-4 space-y-3">
        <div className="text-[11px] uppercase tracking-wide text-brand-primary font-semibold">
          Pick the offer
        </div>
        <div className="flex flex-wrap gap-2">
          {([
            { id: "percent", label: "% off" },
            { id: "amount",  label: "R off" },
            { id: "perk",    label: "Free perk" },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setDiscountKind(opt.id)}
              className={cn(
                "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
                discountKind === opt.id
                  ? "bg-brand-primary text-white border-brand-primary/80"
                  : "bg-white text-slate-700 border-slate-200 hover:border-brand-primary/30",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {discountKind === "percent" && (
          <div>
            <label className="text-xs font-semibold text-slate-700">Discount %</label>
            <Input
              type="number"
              min={0}
              max={50}
              value={discountPercent}
              onChange={(e) => setDiscountPercent(Number(e.target.value) || 0)}
              className="mt-1 max-w-[120px]"
            />
            {quote.total != null && discountPercent > 0 && (
              <p className="text-[11px] text-slate-500 mt-1">
                Drops {fmtMoney.format(quote.total)} to {fmtMoney.format(quote.total * (1 - discountPercent / 100))}.
              </p>
            )}
          </div>
        )}
        {discountKind === "amount" && (
          <div>
            <label className="text-xs font-semibold text-slate-700">Rand off</label>
            <Input
              type="number"
              min={0}
              value={discountAmount}
              onChange={(e) => setDiscountAmount(Number(e.target.value) || 0)}
              className="mt-1 max-w-[160px]"
            />
            {quote.total != null && discountAmount > 0 && (
              <p className="text-[11px] text-slate-500 mt-1">
                Drops {fmtMoney.format(quote.total)} to {fmtMoney.format(quote.total - discountAmount)}.
              </p>
            )}
          </div>
        )}
        {discountKind === "perk" && (
          <div>
            <label className="text-xs font-semibold text-slate-700">Free perk</label>
            <Input
              value={perk}
              onChange={(e) => setPerk(e.target.value)}
              placeholder="a complimentary dessert station"
              className="mt-1"
            />
          </div>
        )}
        <div>
          <label className="text-xs font-semibold text-slate-700">Offer holds until</label>
          <Input
            type="date"
            value={validUntil}
            onChange={(e) => setValidUntil(e.target.value)}
            className="mt-1 max-w-[200px]"
          />
        </div>
      </CardContent>
    </Card>
  ) : undefined;

  // Diary callout, shown in both modes so the team knows why they're
  // sending this email. Same tone classes as the inline chip on the row.
  const diaryBanner = quote.event_date ? (
    <div
      className={cn(
        "rounded-lg border px-3 py-2 text-sm flex flex-wrap items-center gap-2",
        DIARY_TONE[diary.status].chip,
      )}
    >
      <CalendarDays className="w-4 h-4" />
      <span className="font-semibold">{diary.headline}</span>
      <span className="text-xs opacity-80">{diary.detail}</span>
    </div>
  ) : undefined;

  const contextRows: ContextRow[] = [
    { label: "Email", value: quote.client_email || "(none)", title: quote.client_email || "(none)" },
    { label: "Status", value: <span className="capitalize">{derivedStatus}</span> },
    ...(quote.event_date ? [{
      label: quote.event_time ? "Event date and time" : "Event date",
      value: eventDateLabel,
    } as ContextRow] : []),
    ...(quote.guest_count != null ? [{ label: "Guests", value: String(quote.guest_count) } as ContextRow] : []),
    { label: "Total", value: fmtMoney.format(quote.total ?? 0), divider: true, emphasis: true },
  ];

  return (
    <MessageComposer
      icon={mode === "sweetener" ? <Gift className="w-5 h-5 text-brand-primary" /> : <Send className="w-5 h-5 text-brand-primary" />}
      title={mode === "sweetener"
        ? `Offer ${quote.client_name} a sweetener`
        : `Compose to ${quote.client_name}`}
      subtitle={mode === "sweetener"
        ? "Lock in a wide-open day with a thank-you discount or treat. Tweak the offer and the body updates."
        : "Personal follow-up. Sent through your own inbox so it looks like it came from you."}
      banner={diaryBanner}
      controls={sweetenerControls}
      contextLabel="This quote"
      contextRows={contextRows}
      recipient={{
        name: quote.client_name,
        email: quote.client_email || null,
        phone: (quote as any).client_phone || null,
      }}
      template={initial}
      fromName={fromName}
      directEmail={companyId ? { companyId, quoteId: quote.id } : undefined}
      footerHint={mode === "sweetener"
        ? "Tweak the offer above and the body refreshes, once you start typing here we keep your wording."
        : "Edit freely, the template's just a starting point based on this quote's status. Drag the left edge of this drawer to give yourself more room."}
      whatsapp={{
        kind: "client",
        ctx: {
          contactName: quote.client_name,
          eventName: (quote as any).event_name ?? null,
          eventDate: quote.event_date
            ? `${new Date(quote.event_date).toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}${quote.event_time ? ` at ${formatClockWithAlt(quote.event_time)}` : ""}`
            : null,
          guestCount: quote.guest_count ?? null,
          total: quote.total ?? null,
          quoteRef: quote.quote_number || null,
          fromName,
        },
        templates: ["quote_sent", "quote_chase", "quote_accepted", "lead_followup"],
        defaultTemplate: quote.status === "accepted" ? "quote_accepted"
          : quote.status === "sent" ? "quote_chase"
          : "quote_sent",
      }}
      publicLink={(quote as any).public_token ? buildPublicQuoteUrl((quote as any).public_token) : null}
      onSent={async (channel) => {
        if (mode === "sweetener" && onSweetenerApplied) {
          await onSweetenerApplied({
            discountKind, discountPercent, discountAmount, perk, validUntil,
          });
        }
        if (onSent) onSent(channel);
      }}
      onClose={onClose}
    />
  );
}
