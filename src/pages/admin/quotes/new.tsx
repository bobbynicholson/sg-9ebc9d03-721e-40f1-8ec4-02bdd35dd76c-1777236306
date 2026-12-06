import { ImportReadinessBanner } from "@/components/admin/ImportReadinessBanner";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { CustomerIdentityFields } from "@/components/admin/CustomerIdentityFields";
/**
 * Quote Builder - /admin/quotes/new and /admin/quotes/new?leadId=...
 *
 * The page Callum lives on. The whole point is to kill the
 * Xero -> PDF -> email -> attach -> send loop. One screen, one save,
 * one send.
 *
 * Architectural decisions (the panel of 20 settled on these after a
 * lot of arguing):
 *
 *  A. PERSISTENCE
 *     - Real Supabase writes only. The previous version saved to
 *       localStorage which is why quotes disappeared. The first save
 *       INSERTs and stashes the new id; every subsequent edit UPDATEs
 *       that same row.
 *     - Auto-save drafts every 1.5 s after the last edit (debounced).
 *       Toast "Saved" is intentionally subtle.
 *     - Send flips status='draft' -> 'sent' and stamps sent_at. The
 *       existing trg_quote_sent_email trigger queues the branded
 *       email, so "Save & Send" really does close the loop.
 *
 *  B. PRICING INTELLIGENCE
 *     - Per-line "pricing mode" toggle: per_person | per_portion | flat
 *         per_person -> auto-multiplies by guest count, edits cascade
 *         per_portion -> the team sets quantity (e.g. trays of salad)
 *         flat -> single line item (delivery surcharge, hire fee)
 *     - Per-line discount % so a "regular client gets 10% off lamb".
 *     - Quote-level adjustments:
 *         surge %: weekend / public-holiday uplift (pre-discount, so
 *           it acts on the rack rate)
 *         discount %: applied AFTER surge
 *         flat discount: subtract a Rand amount before tax
 *     - Tax (VAT 15%) and delivery still apply as today.
 *     - Margin is a future hook but the cost field is preserved on
 *       each line so the next iteration just reads it.
 *
 *  C. VALIDITY
 *     - valid_until defaults to today + 30 days, editable.
 *     - Surfaces an "Expires in Nd" pill so the team thinks about it.
 *
 *  D. SUMMARY PANEL
 *     - Sticky on the right (desktop), collapsible on mobile.
 *     - Shows a "what the client sees" mini-preview underneath the
 *       running total so Callum doesn't have to re-open the email
 *       template.
 *
 *  E. LEAD LINKAGE
 *     - leadId in the URL pre-fills the form AND links the quote
 *       (quotes.lead_id = lead.id) AND flips lead.status to 'quoted'
 *       on first save.
 *
 *  F. SECURITY
 *     - Every Supabase write uses the user's session, RLS scopes
 *       inserts/updates to the caller's company. Tenant-isolated by
 *       construction.
 */
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { UserRole } from "@/types/app";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Banknote, ArrowLeft, Save, Send, Plus, Trash2, MapPin, Sparkles,
  Loader2, CheckCircle2, AlertTriangle, Eye, Calendar, Users, Mail, Phone,
  Percent, TrendingUp, Wand2, Clock, ChevronUp, ChevronDown,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Footer } from "@/components/Footer";
import { NoIndexMeta } from "@/components/NoIndexMeta";
import { AdminNav } from "@/components/admin/AdminNav";
import { AddressAutocomplete } from "@/components/admin/AddressAutocomplete";
import { useCompanyKitchens, type KitchenOption } from "@/hooks/useCompanyKitchens";
import { dispatchService } from "@/services/dispatchService";
import { googleMapsService } from "@/services/googleMapsService";
import { resolveDefaultRegionId } from "@/lib/defaultRegion";
import { formatMapCoordinates } from "@/lib/mapCoordinates";
import { needsDeliveryDistanceReview } from "@/lib/deliveryDistanceReview";
import {
  DEFAULT_EQUIPMENT_RETURN, EQUIPMENT_RETURN_METHODS, EQUIPMENT_RETURN_OPTIONS,
  isDriverCollection, resolveEquipmentReturn, type EquipmentReturnMethod,
} from "@/lib/equipmentReturn";
import { revealSection } from "@/lib/ui/revealSection";
import { allocateSittingMoney, describeServiceSittings, normaliseServiceSittings, type ServiceSittingInput } from "@/lib/serviceSittings";
import { AdminServicePlanEditor } from "@/components/quote/AdminServicePlanEditor";
import { buildRequestedSittingPlan, parseRequestedDeliveryLocations, type RequestedDeliveryLocation } from "@/lib/requestedDeliveryLocations";
import { resolveBranchSettings } from "@/services/branchSettingsService";
import { suggestKitchenForDate, type CapacitySuggestion } from "@/services/kitchenCapacityService";
import { ClientTypeahead } from "@/components/admin/ClientTypeahead";
import { MenuItemTypeahead, MenuItemPick } from "@/components/admin/MenuItemTypeahead";
import { AllergenReviewBadge } from "@/components/admin/AllergenReviewBadge";
import { useTenantCurrency } from "@/hooks/useTenantCurrency";
import { CURRENCY_CONFIG, type CurrencyCode } from "@/lib/currencyUtils";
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
import { EquipmentTypeahead, EquipmentPick } from "@/components/admin/EquipmentTypeahead";
import {
  getEquipmentAvailability,
  getEquipmentMeta,
  splitQuantity,
  type EquipmentAvailability,
} from "@/services/equipmentAvailabilityService";
import { quoteIntelligenceService, KnownClientResult, ClientSnapshot } from "@/services/quoteIntelligenceService";
import Head from "next/head";
import { LazyChatBot as ChatBot } from "@/components/chatbot/LazyChatBot";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useTenantHref } from "@/lib/tenantUrl";
import { formatClock } from "@/lib/portalTime";
import { sortByCourse } from "@/lib/menuCourses";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { quoteService } from "@/services/quoteService";
import { propagateQuoteEditToOrder } from "@/services/quote/propagateQuoteEdit";
import { QuoteSendDialog } from "@/components/billing/QuoteSendDialog";
import { toLocalISO } from "@/lib/localDate";
import { PortalShell, PortalHeader, PageWorkbench } from "@/components/portal/ui";
import { getEventCapacityForDate, type EventCapacityCheck } from "@/lib/eventCapacity";
import { savedQuantityWasOverridden } from "@/lib/quotes/revisionLifecycle";
import { notifyQuoteUpdated } from "@/services/quote/quoteNotifications";
import { recordDocumentAmountChange } from "@/services/documentAmountChanges";
import { buildQuotePriceUpdateEmail, shouldSendQuotePriceUpdate } from "@/services/quote/quotePriceUpdateEmail";
import { orderPlaceSettingItems } from "@/lib/placeSettings";

// ── Types ─────────────────────────────────────────────────────────────

type PricingMode = "per_person" | "per_portion" | "flat";

interface LineItem {
  /** Stable client-side id - not persisted. */
  id: string;
  /** When linked to the company's menu_items table. */
  menu_item_id: string | null;
  name: string;
  description?: string;
  /** Catalogue photo carried into quotes and client-facing menu views. */
  image_url?: string | null;
  category: string | null;
  dietary_tags: string[] | null;
  pricingMode: PricingMode;
  unitPrice: number;
  /** For per_person: copy of guestCount. per_portion: portions. flat: 1. */
  quantity: number;
  /** Null means this menu line is served at every sitting. */
  service_sitting_sequence?: number | null;
  /**
   * Flow audit Leg B P0-9: when the operator types a non-default
   * quantity on a per_person line ("vegetarian for 5 of 100"),
   * subsequent guestCount changes used to clobber it back to the new
   * guestCount. Flag flips true the moment the operator overrides
   * the line and stays true for the lifetime of the row, so the
   * guestCount cascade leaves overridden lines alone.
   */
  quantityOverridden?: boolean;
  /** Per-line discount in percent (0-100). */
  discountPct: number;
  /** Optional cost-per-unit copied off menu_items.cost_per_unit - preserved
   *  for the future margin tracker, not displayed yet. */
  costPerUnit?: number;
  /** Phase 2 #7: timestamp from menu_items.allergens_reviewed_at when
   *  the line was picked from the catalogue. NULL means the kitchen
   *  lead never signed off - the quote builder warns at accept time. */
  allergensReviewedAt?: string | null;
}

interface EquipmentLineItem {
  id: string;
  /** When linked to the company's equipment catalog. */
  equipment_id: string | null;
  name: string;
  category: string | null;
  quantity: number;
  /** Null means this equipment is shared across all sitting locations. */
  service_sitting_sequence?: number | null;
  /** When true, a staff member explicitly chose a non-guest quantity. */
  quantityOverridden?: boolean;
  unitPrice: number;
  /** Carried through so the kitchen + driver views can spot stockouts. */
  availableQuantity?: number | null;
  /** What the company pays per unit when they hire-in extra to fulfil
   *  this booking (loaded from equipment.hire_in_cost when picked). */
  hireInCost?: number;
}

// Per-line live availability snapshot, keyed by line id. Loaded
// asynchronously when the line is linked to a catalog row AND we have
// an event date. Surfaces "owned / reserved on this date / free" and
// drives the from-stock vs hire-in split display.
type AvailabilityMap = Record<string, EquipmentAvailability | "loading" | undefined>;

const LINE_CATEGORIES = [
  { value: "starter", label: "Starter" },
  { value: "main", label: "Main" },
  { value: "side", label: "Side" },
  { value: "salad", label: "Salad" },
  { value: "dessert", label: "Dessert" },
  { value: "beverage", label: "Beverage" },
  { value: "other", label: "Other" },
];

// Course headings for the grouped menu-lines view, in serving order.
const COURSE_HEADINGS: Record<string, string> = {
  starter: "Starters",
  main: "Mains",
  side: "Sides",
  salad: "Salads",
  dessert: "Desserts",
  beverage: "Beverages",
  other: "Other",
};

// Catalogue categories arrive as "Mains", "Starters", "Salads"... (and
// lines from website forms keep them). Map them onto the line-category
// enum so each line lands under the right course.
function normLineCategory(raw: string | null | undefined): string {
  const c = String(raw || "").toLowerCase().trim();
  if (!c) return "main";
  if (LINE_CATEGORIES.some((x) => x.value === c)) return c;
  if (/^(starter|appeti[sz]er|canape)/.test(c)) return "starter";
  if (/^main/.test(c)) return "main";
  if (/^side/.test(c)) return "side";
  if (/^salad/.test(c)) return "salad";
  if (/^(dessert|pudding|sweet)/.test(c)) return "dessert";
  if (/^(beverage|drink)/.test(c)) return "beverage";
  return "other";
}

const PRICING_LABEL: Record<PricingMode, string> = {
  per_person: "/ guest",
  per_portion: "/ portion",
  flat: "flat",
};

const TAX_RATE = 0.15;
const DEFAULT_VALIDITY_DAYS = 30;
const AUTOSAVE_DELAY_MS = 1500;

// Phase 6 #1: tenant-currency-aware money formatter. The module-
// level fmtR was hard-coded to "R " + en-ZA; on a UK/US tenant the
// builder still showed "R 1,234.56" instead of "£1,234.56". Now
// fmtR reads through a module-level _currentFmt that the component
// sets when the tenant currency resolves - every existing
// fmtR(...) call site stays unchanged because the closure re-reads
// the underlying formatter each call.
const CURRENCY_LOCALES: Record<string, string> = {
  ZAR: "en-ZA",
  USD: "en-US",
  GBP: "en-GB",
  EUR: "en-GB",
  AUD: "en-AU",
};
function makeFmtMoney(code: string | null | undefined): (v: number) => string {
  const safe = (code && code in CURRENCY_LOCALES ? code : "ZAR") as keyof typeof CURRENCY_LOCALES;
  const locale = CURRENCY_LOCALES[safe];
  const fmt = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: safe,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return (v: number) => fmt.format(Number.isFinite(v) ? v : 0);
}
let _currentFmt = makeFmtMoney("ZAR");
const fmtR = (v: number) => _currentFmt(v);
function setQuoteBuilderCurrency(code: string | null | undefined): void {
  _currentFmt = makeFmtMoney(code);
}

function asCurrencyCode(value: unknown): CurrencyCode | null {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(CURRENCY_CONFIG, value)
    ? value as CurrencyCode
    : null;
}

const safeNum = (n: any) => {
  const v = typeof n === "string" ? parseFloat(n) : Number(n);
  return Number.isFinite(v) ? v : 0;
};

const todayISO = () => toLocalISO(new Date());
const futureISO = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toLocalISO(d);
};

function quoteContentSignatureFromPayload(payload: any): string {
  const asArray = (v: any) => (Array.isArray(v) ? v : []);
  const money = (v: any) => Math.round(safeNum(v) * 100) / 100;
  const text = (v: any) => String(v ?? "").trim();
  return JSON.stringify({
    service_sittings: asArray(payload.service_sittings).map((s: any) => ({
      guestCount:Number(s.guest_count ?? s.guestCount),
      serviceTime:String(s.service_time ?? s.serviceTime).slice(0,5),
      venueName:s.venue_name ?? s.venueName ?? null,
      venueAddress:s.venue_address ?? s.venueAddress ?? null,
      venueLat:s.venue_lat ?? s.venueLat ?? null,
      venueLng:s.venue_lng ?? s.venueLng ?? null,
      deliveryFee:money(s.delivery_fee ?? s.deliveryFee),
      collectionFee:money(s.collection_fee ?? s.collectionFee),
      deliveryFeeManual:!!(s.delivery_fee_manual ?? s.deliveryFeeManual),
      collectionFeeManual:!!(s.collection_fee_manual ?? s.collectionFeeManual),
    })),
    currency: text(payload.currency).toUpperCase(),
    client_company_name: text(payload.client_company_name),
    quote_name: text(payload.quote_name),
    event_date: text(payload.event_date).slice(0, 10),
    event_time: text(payload.event_time).slice(0, 5),
    setup_time: text(payload.setup_time).slice(0, 5),
    guest_count: safeNum(payload.guest_count),
    venue_address: text(payload.venue_address),
    dispatch_origin_is_custom: payload.dispatch_origin_is_custom === true,
    dispatch_origin_address: text(payload.dispatch_origin_address),
    dispatch_origin_lat: payload.dispatch_origin_lat == null ? null : Number(payload.dispatch_origin_lat),
    dispatch_origin_lng: payload.dispatch_origin_lng == null ? null : Number(payload.dispatch_origin_lng),
    menu_items: asArray(payload.menu_items)
      .filter((m: any) => text(m.item_name ?? m.name))
      .map((m: any) => ({
        menu_item_id: m.menu_item_id ?? null,
        name: text(m.item_name ?? m.name),
        description: text(m.description),
        category: m.category ?? null,
        image_url: m.image_url ?? null,
        pricing_mode: m.pricing_mode ?? m.pricingMode ?? null,
        quantity: safeNum(m.quantity),
        service_sitting_sequence: m.service_sitting_sequence ?? m.serviceSittingSequence ?? null,
        quantity_overridden: !!m.quantity_overridden,
        unit_price: money(m.unit_price ?? m.unitPrice ?? m.pricePerPerson),
        discount_pct: money(m.discount_pct ?? m.discountPct),
        line_total: money(m.line_total),
      })),
    equipment_items: asArray(payload.equipment_items)
      .filter((e: any) => text(e.name))
      .map((e: any) => ({
        equipment_id: e.equipment_id ?? null,
        name: text(e.name),
        category: e.category ?? null,
        quantity: safeNum(e.quantity),
        service_sitting_sequence: e.service_sitting_sequence ?? e.serviceSittingSequence ?? null,
        quantity_overridden: !!e.quantity_overridden,
        unit_price: money(e.unit_price ?? e.unitPrice ?? e.rentalPrice),
        from_stock_qty: safeNum(e.from_stock_qty),
        from_hire_qty: safeNum(e.from_hire_qty),
        hire_in_cost_per_unit: money(e.hire_in_cost_per_unit),
      })),
    delivery_distance_km: money(payload.delivery_distance_km),
    delivery_rate_per_km: money(payload.delivery_rate_per_km),
    delivery_fee: money(payload.delivery_fee),
    collection_distance_km: money(payload.collection_distance_km),
    collection_rate_per_km: money(payload.collection_rate_per_km),
    collection_fee: money(payload.collection_fee),
    collection_next_day: payload.collection_next_day === true,
    equipment_return_method: (EQUIPMENT_RETURN_METHODS as string[]).includes(String(payload.equipment_return_method))
      ? payload.equipment_return_method
      : null,
    subtotal: money(payload.subtotal),
    discount_amount: money(payload.discount_amount),
    tax_amount: money(payload.tax_amount ?? payload.tax),
    deposit_percentage: money(payload.deposit_percentage),
    initial_payment_amount: money(payload.initial_payment_amount),
    total_amount: money(payload.total_amount ?? payload.total),
    valid_until: text(payload.valid_until).slice(0, 10),
  });
}

// Quote-number generator: QT-YYYYMMDD-XXXXXX (six hex chars). The
// existing data uses sequential 001/002/003; we don't have a counter
// available client-side, so the random suffix keeps uniqueness without
// a round-trip. Visually distinct from REQ- (client portal).
function newQuoteNumber(): string {
  const date = todayISO().replace(/-/g, "");
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `QT-${date}-${rand}`;
}

// ── Page ─────────────────────────────────────────────────────────────

// QTS-A (QTS-8): admit sales_admin + region_admin to match the
// index + [id] wrappers. sales_admin is the page's primary user.
export default function ProtectedNewQuotePage() {
  return (
    <ProtectedRoute allowedRoles={[UserRole.SUPER_ADMIN, UserRole.OWNER, UserRole.COMPANY_ADMIN, UserRole.ADMIN, UserRole.SALES_ADMIN, UserRole.REGION_ADMIN]}>
      <NewQuotePage />
    </ProtectedRoute>
  );
}

function NewQuotePage() {
  const router = useRouter();
  const { user, company } = useAuth() as any;
  const { toast } = useToast();
  // Wave 27: tenant-slug wrapper for internal navigations.
  const { withSlug } = useTenantHref();
  const { leadId, fromQuoteId, change_request_id: changeRequestId } = router.query;
  const companyId =
    (user?.company_id as string | undefined) ||
    (user?.user_metadata?.company_id as string | undefined) ||
    null;

  // Phase 6 #1: tenant-currency-aware money formatter. Hook resolves
  // the tenant's currency (companies.currency, ZAR default) and we
  // rebind the module-level formatter so every existing fmtR(...)
  // call site renders in the tenant's currency without diffing 37
  // individual call sites.
  const tenantCurrency = useTenantCurrency(companyId);
  const [quoteCurrencyOverride, setQuoteCurrencyOverride] = useState<CurrencyCode | null>(null);
  const quoteCurrencyCode = quoteCurrencyOverride || tenantCurrency.code;
  const quoteCurrencySymbol = CURRENCY_CONFIG[quoteCurrencyCode].symbol;
  useEffect(() => {
    setQuoteBuilderCurrency(quoteCurrencyCode);
  }, [quoteCurrencyCode]);

  // ── Form state ─────────────────────────────────────────────────────
  const [clientId, setClientId] = useState<string | null>(null);
  const [clientSnapshot, setClientSnapshot] = useState<ClientSnapshot | null>(null);

  const [clientName, setClientName] = useState("");
  const [clientCompanyName, setClientCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  const [eventName, setEventName] = useState("");
  const [eventDate, setEventDate] = useState("");
  const quoteUserEditedRef = useRef(false);
  // Save callbacks can outlive the render that created them (especially
  // while the client snapshot/capacity checks are resolving). Keep the
  // latest calendar value available to the persistence layer so an old
  // callback cannot write a previous event date over a newer edit.
  const eventDateRef = useRef("");
  useEffect(() => {
    eventDateRef.current = eventDate;
  }, [eventDate]);
  const [eventTime, setEventTime] = useState("");
  const [servicePlan, setServicePlan] = useState<ServiceSittingInput[] | null>(null);
  // Distinct from event start time: a morning setup for an evening
  // event is normal at big functions, so the operator gets an
  // explicit field they can override (defaults to event_time minus
  // the operations.deliveryBufferMinutes setting - see
  // suggestedSetupTime below).
  const [setupTime, setSetupTime] = useState("");
  /** Operations buffer in minutes (default 30 if the operator
   *  hasn't customised settings.operations.deliveryBufferMinutes).
   *  Drives the suggested setup time shown next to the time input. */
  const [deliveryBufferMins, setDeliveryBufferMins] = useState(30);
  const [guestCount, setGuestCount] = useState(0);
  const [venueAddress, setVenueAddress] = useState("");
  const [venueLat, setVenueLat] = useState<number | null>(null);
  const [venueLng, setVenueLng] = useState<number | null>(null);
  const [driverPickupMode, setDriverPickupMode] = useState<"kitchen" | "custom">("kitchen");
  const [driverPickupAddress, setDriverPickupAddress] = useState("");
  const [driverPickupLat, setDriverPickupLat] = useState<number | null>(null);
  const [driverPickupLng, setDriverPickupLng] = useState<number | null>(null);
  const [hydratedKitchenOrigin, setHydratedKitchenOrigin] = useState<{ lat: number; lng: number } | null>(null);
  const [leadRequestedLocations, setLeadRequestedLocations] = useState<RequestedDeliveryLocation[]>([]);
  const [distanceStatus, setDistanceStatus] = useState<"idle" | "loading" | "ready" | "manual" | "error" | "review">("idle");

  const [menuItems, setMenuItems] = useState<LineItem[]>([
    {
      id: "L1",
      menu_item_id: null,
      name: "",
      image_url: null,
      category: "main",
      dietary_tags: null,
      pricingMode: "per_person",
      unitPrice: 0,
      quantity: 0,
      discountPct: 0,
    },
  ]);
  const menuPhotoLookupKey = menuItems.map((item) => `${item.menu_item_id || ""}:${item.image_url || ""}`).join("|");
  useEffect(() => {
    const ids = [...new Set(menuItems
      .filter((item) => item.menu_item_id && !item.image_url)
      .map((item) => item.menu_item_id as string))];
    if (!companyId || !ids.length) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await (supabase as any)
        .from("menu_items")
        .select("id,image_url")
        .eq("company_id", companyId)
        .in("id", ids);
      if (error) {
        console.warn("[quotes/new] menu photos could not be loaded:", error);
        return;
      }
      if (cancelled) return;
      const photos = new Map<string, string | null>(
        (data || []).map((row: any): [string, string | null] => [
          String(row.id),
          typeof row.image_url === "string" ? row.image_url : null,
        ]),
      );
      setMenuItems((current) => current.map((item) => (
        item.image_url || !item.menu_item_id || !photos.has(item.menu_item_id)
          ? item
          : { ...item, image_url: photos.get(item.menu_item_id) || null }
      )));
    })();
    return () => { cancelled = true; };
  }, [companyId, menuPhotoLookupKey]);
  const [equipment, setEquipment] = useState<EquipmentLineItem[]>([]);
  // Live availability per equipment line. Refetches when the event
  // date or the picked equipment_id changes. Used to compute the
  // from-stock vs hire-in split on the fly.
  const [availability, setAvailability] = useState<AvailabilityMap>({});

  const [deliveryDistance, setDeliveryDistance] = useState(0);
  // Wave 11 #7: this used to default to 8.5 (ZAR-flavoured magic
  // number). UK / US / non-ZA tenants got a R8.50/km auto-fee
  // injected before the branch resolver ran, then the resolver
  // overwrote it - but the visible-on-screen flicker showed the
  // wrong number. Default to 0; resolveBranchSettings populates
  // the real rate per tenant + region a tick later.
  const [deliveryCostPerKm, setDeliveryCostPerKm] = useState(0);
  const [minDeliveryFee, setMinDeliveryFee] = useState(0);
  /** Effective VAT rate, resolved from region override or company
   *  default. Held in state because it changes when the operator
   *  switches kitchen on a multi-branch quote. */
  const [taxRate, setTaxRate] = useState(0.15);
  /** Whether the tenant enters prices INC-VAT (vs ex-VAT). Resolved
   *  from companies.pricing_includes_vat. Drives the quote math
   *  below: when true, line totals are gross and we derive ex-VAT
   *  by dividing back; when false (default), VAT is added on top. */
  const [pricingIncludesVat, setPricingIncludesVat] = useState(false);
  /** Effective deposit percentage. Stamped onto the quote at save so
   *  downstream order + invoice generation honour the branch override
   *  without re-resolving. */
  const [depositPercent, setDepositPercent] = useState(50);
  const [initialPaymentAmountOverride, setInitialPaymentAmountOverride] = useState<number | null>(null);
  // A different first payment saved on this quote earlier. The editor
  // reopens at the deposit % and offers this as a one-click "keep" instead.
  const [savedFirstPaymentAmount, setSavedFirstPaymentAmount] = useState<number | null>(null);
  const [deliveryFee, setDeliveryFee] = useState(0);
  /** True once the operator has manually overridden the auto-fee.
   *  Stops subsequent auto-recalcs from clobbering their override. */
  const [deliveryFeeOverridden, setDeliveryFeeOverridden] = useState(false);
  // Collection fee - mirrors the delivery block exactly (distance × 2 ×
  // per-km), for jobs where the caterer collects (equipment / dropback)
  // or the client collects. Adds to the quote total alongside delivery.
  const [collectionDistance, setCollectionDistance] = useState(0);
  const [collectionCostPerKm, setCollectionCostPerKm] = useState(0);
  const collectionRateManualRef = useRef(false);
  const [collectionFee, setCollectionFee] = useState(0);
  const [collectionFeeOverridden, setCollectionFeeOverridden] = useState(false);
  // Next-day collection: when on, the auto-scheduled collection trip is
  // booked for the morning after the event instead of the same evening.
  // Who brings the equipment back. Drives the collection trip (driver
  // options only), the waiter's return step and the "Equipment return:"
  // line on the quote, order and staff screens. See lib/equipmentReturn.
  const [equipmentReturn, setEquipmentReturn] = useState<EquipmentReturnMethod>(DEFAULT_EQUIPMENT_RETURN);
  // On-site waiter service is a quoteable service, not just an
  // operational flag. These fields are carried into the accepted order so
  // the admin can assign the actual waiter without losing the agreed price.
  const [waiterServiceRequired, setWaiterServiceRequired] = useState(false);
  const [waiterCount, setWaiterCount] = useState(1);
  const [waiterDurationHours, setWaiterDurationHours] = useState(4);
  const [waiterHourlyRate, setWaiterHourlyRate] = useState(0);
  const waiterTotalFee = waiterServiceRequired
    ? Number((Math.max(1, waiterCount) * Math.max(0, waiterDurationHours) * Math.max(0, waiterHourlyRate)).toFixed(2))
    : 0;
  /** Available kitchens for this company (active branches + HQ). */
  const { kitchens } = useCompanyKitchens(companyId || null);
  /** Currently picked kitchen the delivery is leaving from. Defaults
   *  to the first available kitchen on load; operator switches via
   *  the picker when the company has more than one branch. */
  const [kitchenId, setKitchenId] = useState<string | null>(null);
  const quoteHydratedRef = useRef(false);
  // True when the reopened quote already had a distance saved. Only then
  // is the first computed distance held back (to avoid silent repricing).
  const savedDistanceRef = useRef(false);
  // True once the operator MANUALLY switches kitchen/branch (not the
  // auto-default selection, not the saved-quote load). Gates whether the
  // branch-settings effect is allowed to overwrite the saved delivery
  // rate when EDITING an existing quote - otherwise reopening a quote
  // reset the delivery fee to the branch default (Pic 64).
  const kitchenManualRef = useRef(false);
  const selectedKitchen: KitchenOption | null =
    kitchens.find((k) => k.id === kitchenId) || kitchens[0] || null;
  const pickupOrigin = driverPickupMode === "custom"
    ? { address: driverPickupAddress.trim(), lat: driverPickupLat, lng: driverPickupLng }
    : { address: selectedKitchen?.address || selectedKitchen?.name || "", lat: selectedKitchen?.lat ?? null, lng: selectedKitchen?.lng ?? null };
  const pickupOriginCoordinates = formatMapCoordinates(pickupOrigin.lat, pickupOrigin.lng);
  const customPickupReady = driverPickupMode !== "custom"
    || (!!driverPickupAddress.trim() && !!formatMapCoordinates(driverPickupLat, driverPickupLng));

  // quotes.region_id remains required for legacy constraints. Restore the
  // kitchen selected on an HQ-based quote from its saved pickup pin instead
  // of showing the fallback region as the original kitchen.
  useEffect(() => {
    if (!hydratedKitchenOrigin || kitchens.length === 0) return;
    const match = kitchens.find((k) => Math.abs(k.lat - hydratedKitchenOrigin.lat) < 0.0001
      && Math.abs(k.lng - hydratedKitchenOrigin.lng) < 0.0001);
    if (match) setKitchenId(match.id);
    setHydratedKitchenOrigin(null);
  }, [hydratedKitchenOrigin, kitchens]);

  // Default the picker to the first kitchen once they load. Re-runs
  // if the operator's company switches (super_admin scenario).
  useEffect(() => {
    if (!kitchenId && kitchens.length > 0 && (!fromQuoteId || quoteHydratedRef.current)) {
      setKitchenId(kitchens[0].id);
    }
  }, [kitchens, kitchenId, fromQuoteId]);

  // Capacity-based kitchen suggestion. Triggers whenever the event
  // date or the set of available kitchens changes. The hint appears
  // next to the kitchen picker so the operator can swap to a less
  // busy branch on a known-busy date without having to dig through
  // /admin/regions or the calendar.
  const [capacitySuggestion, setCapacitySuggestion] = useState<CapacitySuggestion | null>(null);
  useEffect(() => {
    if (!companyId || !eventDate) { setCapacitySuggestion(null); return; }
    const candidates = kitchens.filter((k) => k.source === "region").map((k) => k.id);
    if (candidates.length <= 1) { setCapacitySuggestion(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const s = await suggestKitchenForDate(companyId, eventDate, candidates);
        if (!cancelled) setCapacitySuggestion(s);
      } catch (e) {
        console.warn("[quotes/new] capacity suggestion failed:", e);
      }
    })();
    return () => { cancelled = true; };
  }, [companyId, eventDate, kitchens]);

  const [surgePct, setSurgePct] = useState(0);
  const [discountPct, setDiscountPct] = useState(0);
  const [discountFlat, setDiscountFlat] = useState(0);

  const [validUntil, setValidUntil] = useState(futureISO(DEFAULT_VALIDITY_DAYS));
  // Maps to quotes.notes - CLIENT-VISIBLE on /q/[token] as "A note from us".
  const [internalNotes, setInternalNotes] = useState("");

  // ── Persistence state ─────────────────────────────────────────────
  /** The id of the row in `quotes` once it's been saved. Null until then. */
  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [quoteNumber, setQuoteNumber] = useState<string | null>(null);
  // Command-centre audit (2026-07-02): a failed ?fromQuoteId hydrate
  // used to bail silently, leaving the operator staring at a BLANK
  // "Create Quote" form for a quote that exists - one autosave away
  // from a duplicate. Surface it with a Retry instead.
  const [hydrateError, setHydrateError] = useState<string | null>(null);
  const [hydrateRetryTick, setHydrateRetryTick] = useState(0);
  const [eventCapacity, setEventCapacity] = useState<EventCapacityCheck | null>(null);
  const [eventCapacityChecking, setEventCapacityChecking] = useState(false);
  useEffect(() => {
    if (!companyId || !eventDate) {
      setEventCapacity(null);
      setEventCapacityChecking(false);
      return;
    }
    let cancelled = false;
    setEventCapacityChecking(true);
    (async () => {
      try {
        const capacity = await getEventCapacityForDate(supabase, {
          companyId,
          eventDate,
          includeOpenQuotes: true,
          excludeQuoteId: quoteId,
          candidateEventCount: 1,
          candidateGuestCount: guestCount,
        });
        if (!cancelled) setEventCapacity(capacity);
      } catch (e) {
        console.warn("[quotes/new] event capacity check failed:", e);
        if (!cancelled) setEventCapacity(null);
      } finally {
        if (!cancelled) setEventCapacityChecking(false);
      }
    })();
    return () => { cancelled = true; };
  }, [companyId, eventDate, quoteId, guestCount]);
  // Wave 12 audit: capture the persisted total at hydrate time so we
  // can warn when the live recompute drifts away from it - happens
  // when the operator opens an old quote whose persisted columns
  // were calculated under different VAT math (e.g. before the
  // pricing_includes_vat flag was flipped). The customer-facing
  // /q/[token] view reads the persisted columns; until the operator
  // hits Save, the public view shows stale numbers.
  const [persistedTotalAtLoad, setPersistedTotalAtLoad] = useState<number | null>(null);
  const [contentSignatureAtLoad, setContentSignatureAtLoad] = useState<string | null>(null);
  // Wave 14 audit: track whether we arrived via "Revise & resend" so
  // the banner copy and the save side-effects know to reset the
  // public lifecycle (clear accepted_at / viewed_at, auto-address
  // pending change requests). True when the source quote (fromQuoteId)
  // was past 'draft' status at hydrate time.
  const [isRevisingNonDraft, setIsRevisingNonDraft] = useState<boolean>(false);
  // TIGHTEN I.120 (2026-06-02): track whether the loaded quote already
  // has a linked order. When set, the banner + button copy reflect
  // "update the order" instead of "send to the client for acceptance",
  // and Save / Save & Send both propagate to the order without firing
  // the quote-ready email.
  const [linkedOrderId, setLinkedOrderId] = useState<string | null>(null);
  const [linkedOrderNumber, setLinkedOrderNumber] = useState<string | null>(null);
  const isConvertedQuote = !!linkedOrderId;
  // When the editor is opened on a quote that has a PENDING client change
  // request, we overlay that request's values (date / guests / venue /
  // items) on top of the loaded quote so the operator reviews + reprices
  // the client's actual asks instead of re-typing them. Banner shows what
  // was applied.
  const [appliedChangeRequest, setAppliedChangeRequest] = useState<{
    id: string;
    created_at: string;
    message?: string | null;
    servicePlanSummary?: string | null;
  } | null>(null);
  const [status, setStatus] = useState<"draft" | "sent" | "viewed" | "accepted" | "rejected" | "expired" | "revised" | "pending">("draft");
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saving, setSaving] = useState(false);
  const [allergenGateOpen, setAllergenGateOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  // Sticky-bar price breakdown: tapping the live total in the sticky
  // action bar expands the same line-by-line breakdown shown in the
  // Running total card, so the operator can see WHY the price is what
  // it is without scrolling up to the summary column.
  const [breakdownOpen, setBreakdownOpen] = useState(false);

  // ── Computed totals ───────────────────────────────────────────────
  const computed = useMemo(() => {
    const lineFigures = menuItems.map((it) => {
      // Per-guest lines default to the global guest count, but the
      // operator can override per line (vegetarian for 2, normal lamb
      // for 98 of a 100-guest event). A non-null line.quantity always
      // wins; null falls back to guestCount.
      const q =
        it.pricingMode === "per_person"
          ? (typeof it.quantity === "number" && it.quantity > 0 ? it.quantity : guestCount)
          : it.pricingMode === "flat"
            ? 1
            : it.quantity;
      const gross = it.unitPrice * q;
      const net = gross * (1 - it.discountPct / 100);
      return { gross, net };
    });
    const equipmentFigures = equipment.map((eq) => ({
      gross: eq.unitPrice * eq.quantity,
      net: eq.unitPrice * eq.quantity,
    }));
    const itemsGross =
      lineFigures.reduce((s, f) => s + f.gross, 0) +
      equipmentFigures.reduce((s, f) => s + f.gross, 0);
    const lineDiscounts =
      lineFigures.reduce((s, f) => s + (f.gross - f.net), 0);
    const itemsNet = itemsGross - lineDiscounts;

    const surge = itemsNet * (surgePct / 100);
    const afterSurge = itemsNet + surge;

    const pctDiscount = afterSurge * (discountPct / 100);
    const afterDiscounts = afterSurge - pctDiscount - discountFlat;

    // Convention switch. When the tenant enters prices inc-VAT, the
    // line sums + delivery fee + discounts are all gross numbers; we
    // derive the ex-VAT subtotal by dividing back. When ex-VAT (the
    // historic default), VAT is added on top.
    const grossOrNet = afterDiscounts + deliveryFee + collectionFee + waiterTotalFee;
    let subtotal: number;
    let tax: number;
    let total: number;
    if (pricingIncludesVat) {
      total = Number(grossOrNet.toFixed(2));
      subtotal = Number((total / (1 + taxRate)).toFixed(2));
      tax = Number((total - subtotal).toFixed(2));
    } else {
      subtotal = Number(grossOrNet.toFixed(2));
      tax = Number((subtotal * taxRate).toFixed(2));
      total = Number((subtotal + tax).toFixed(2));
    }

    return {
      lineFigures,
      itemsGross,
      lineDiscounts,
      itemsNet,
      surge,
      pctDiscount,
      flatDiscount: discountFlat,
      afterDiscounts,
      deliveryFee,
      collectionFee,
      waiterTotalFee,
      subtotal,
      tax,
      total,
    };
  }, [menuItems, equipment, guestCount, surgePct, discountPct, discountFlat, deliveryFee, collectionFee, waiterTotalFee, taxRate, pricingIncludesVat]);

  const suggestedFirstPaymentAmount = Math.round(
    Math.max(0, computed.total) * Math.max(0, Math.min(100, depositPercent > 0 ? depositPercent : 50)) / 100 * 100,
  ) / 100;
  const firstPaymentAmount = Math.max(
    computed.total > 0 ? 0.01 : 0,
    Math.min(
      Math.max(0, computed.total),
      initialPaymentAmountOverride == null ? suggestedFirstPaymentAmount : initialPaymentAmountOverride,
    ),
  );

  // ── Pre-fill: load company default delivery buffer ─────────────────
  // Wave 11 #7: this used to also pull deliveryCostPerKm from a global
  // localStorage key 'admin_settings'. That key was unscoped, so a
  // platform user who switched tenants saw the previous tenant's rate
  // bleed in. The branch resolver above (resolveBranchSettings) is
  // the canonical source for delivery rate per tenant + region.
  // Buffer minutes stays for now - it's a per-operator UX preference
  // (when does the driver leave the kitchen relative to start time)
  // rather than tenant data. Scope by companyId so the buffer doesn't
  // bleed across tenants either.
  useEffect(() => {
    if (typeof window === "undefined" || !companyId) return;
    try {
      const raw = localStorage.getItem(`admin_settings.${companyId}`);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (typeof s?.operations?.deliveryBufferMinutes === "number") {
        setDeliveryBufferMins(s.operations.deliveryBufferMinutes);
      }
    } catch {
      /* ignore */
    }
  }, [companyId]);

  /** Suggested setup time = event_time - delivery buffer, formatted
   *  HH:MM. Returns null when there's no event time yet. The operator
   *  sees this as a hint next to the Setup Time input and can either
   *  use it (one click) or type their own (e.g. morning setup for an
   *  evening wedding). */
  const suggestedSetupTime = useMemo(() => {
    if (!eventTime) return null;
    const [hStr, mStr] = eventTime.split(":");
    const h = Number(hStr);
    const m = Number(mStr || 0);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    const totalMins = h * 60 + m - deliveryBufferMins;
    if (totalMins < 0) return null; // event is too early in the day for the buffer
    const sh = Math.floor(totalMins / 60);
    const sm = totalMins % 60;
    return `${String(sh).padStart(2, "0")}:${String(sm).padStart(2, "0")}`;
  }, [eventTime, deliveryBufferMins]);

  /** The setup / delivery time the quote will actually save: the
   *  operator's typed value, or the suggested default when they never
   *  touched the field (buildPayload uses the same fallback). */
  const effectiveSetupTime = setupTime || suggestedSetupTime || "";

  /** Validation: setup / delivery time must land at least this many
   *  minutes BEFORE the event start time. Setup is when the team
   *  ARRIVES; with less than a 30 min gap (or a setup at/after the
   *  start) the food can't possibly be ready when guests arrive.
   *
   *  Raj (2026-06-25): the manual Setup / delivery time field is now
   *  HIDDEN - setup auto-derives from the start time minus the delivery
   *  buffer (always a safe gap), so there is no bad value to enter. We
   *  therefore only validate an EXPLICITLY-typed setupTime (which can no
   *  longer happen from the UI), so this never blocks a save. Kept as a
   *  guard in case manual entry is re-enabled. */
  const MIN_SETUP_GAP_MINS = 30;
  const setupTimeError = useMemo<string | null>(() => {
    // Only an operator-typed setupTime is validated, NOT the auto
    // suggested fallback - the field is hidden so this stays null.
    if (!eventTime || !setupTime) return null;
    const toMin = (t: string): number | null => {
      const [h, m] = t.slice(0, 5).split(":").map(Number);
      if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
      return h * 60 + m;
    };
    const startM = toMin(eventTime);
    const setupM = toMin(setupTime);
    if (startM === null || setupM === null) return null;
    const gap = startM - setupM;
    if (gap < MIN_SETUP_GAP_MINS) {
      const detail =
        gap <= 0
          ? "Right now setup is at or after the start."
          : `Right now there's only a ${gap} min gap.`;
      return `Setup / delivery time (${setupTime}) must be at least ${MIN_SETUP_GAP_MINS} minutes before the start time (${eventTime}). ${detail} The team has to arrive and set up before guests do.`;
    }
    return null;
  }, [eventTime, setupTime]);

  // ── Pre-fill: load lead when ?leadId=... ──────────────────────────
  // Deps include user.id so the effect re-runs once auth settles.
  // Without that, the first render fires while the session is still
  // restoring, RLS blocks the read, and the form sits empty even
  // though the URL has the leadId.
  useEffect(() => {
    if (!leadId || typeof leadId !== "string") return;
    if (!user?.id) return;
    let cancelled = false;
    (async () => {
      const { data: lead, error } = await supabase
        .from("leads")
        .select("*")
        .eq("id", leadId)
        .maybeSingle();
      if (cancelled || error || !lead) {
        if (error) console.warn("[new quote] lead pre-fill failed:", error.message);
        return;
      }

      const l = lead as any;
      const knownClient = await quoteIntelligenceService.getClientSnapshot(l.company_id, { client_id: l.converted_to_client_id, email: l.email || l.client_email })
        .catch((error) => { console.warn("[new quote] saved client defaults unavailable", error); return null; });
      if (cancelled) return;
      if (knownClient?.client_id) { setClientId(knownClient.client_id); setClientSnapshot(knownClient); }
      setClientName(l.contact_name || l.client_name || "");
      setClientCompanyName(l.company_name || knownClient?.company_name || "");
      setEmail(l.email || l.client_email || "");
      setPhone(l.phone || l.client_phone || "");
      if (l.event_date) setEventDate(l.event_date);
      if (l.event_time) setEventTime(String(l.event_time).slice(0, 5));
      if (l.event_type) setEventName(l.event_type);
      if (typeof l.guest_count === "number") setGuestCount(l.guest_count);
      if (l.venue_address) setVenueAddress(l.venue_address);
      if (l.venue_lat) setVenueLat(l.venue_lat);
      if (l.venue_lng) setVenueLng(l.venue_lng);
      setLeadRequestedLocations(parseRequestedDeliveryLocations(l.notes));

      // Carry through requested_items from a client portal rebook lead.
      if (Array.isArray(l.requested_items) && l.requested_items.length > 0) {
        const requestedMenu = l.requested_items.filter(
          (it: any) => it?.item_type !== "equipment" && (it?.item_name || it?.name),
        );
        const requestedEquipment = orderPlaceSettingItems(l.requested_items.filter(
          (it: any) => it?.item_type === "equipment" && (it?.item_name || it?.name),
        ));
        setMenuItems(
          requestedMenu.map((it: any, i: number) => ({
            id: `L_lead_${i}`,
            menu_item_id: it.menu_item_id ?? null,
            name: it.item_name ?? it.name ?? "",
            category: (it.category || "main").toLowerCase(),
            dietary_tags: Array.isArray(it.dietary_tags) ? it.dietary_tags : null,
            pricingMode: (it.pricing_mode || "per_person") as PricingMode,
            unitPrice: safeNum(it.unit_price),
            quantity: safeNum(it.quantity) || l.guest_count || 1,
            quantityOverridden: it.pricing_mode !== "per_person",
            discountPct: 0,
          })),
        );
        if (requestedEquipment.length > 0) {
          setEquipment(
            requestedEquipment.map((it: any, i: number) => ({
              id: `E_lead_${i}`,
              equipment_id: it.equipment_id ?? null,
              name: it.item_name ?? it.name ?? "",
              category: it.category ?? null,
              quantity: safeNum(it.quantity) || 1,
              unitPrice: safeNum(it.unit_price),
              hireInCost: 0,
            })),
          );
        }
        toast({
          title: "Pre-filled from client request",
          description: `${l.requested_items.length} catalogue item${l.requested_items.length === 1 ? "" : "s"} carried through with current prices. Review quantities before sending.`,
        });
      }
    })();
    return () => { cancelled = true; };
  }, [leadId, toast, user?.id]);

  // ── Pre-fill: load an existing quote when ?fromQuoteId=... ────────
  // Lets the in-place editor on /admin/quotes/[id] hand off complex
  // edits to this richer builder.
  useEffect(() => {
    if (!fromQuoteId || typeof fromQuoteId !== "string") return;
    let cancelled = false;
    (async () => {
      setHydrateError(null);
      const { data, error } = await supabase
        .from("quotes")
        .select("*,service_sittings(sequence_number,guest_count,service_time,venue_name,venue_address,venue_lat,venue_lng,delivery_fee,collection_fee,delivery_fee_manual,collection_fee_manual)")
        .eq("id", fromQuoteId)
        .maybeSingle();
      if (cancelled) return;
      if (error || !data) {
        console.error("[quotes/new] fromQuoteId hydrate failed:", error);
        setHydrateError(
          error?.message
            || "Could not load the quote you are editing. Do not retype it - retry the load.",
        );
        return;
      }

      // Website submissions with catalogue selections create a private draft
      // quote linked to the lead. Load the original enquiry's requested
      // locations as well, so opening that quote directly preserves the
      // same sitting-plan handoff as opening it from the lead.
      let linkedLeadNotes: unknown = null;
      if ((data as any).lead_id) {
        try {
          const { data: linkedLead } = await supabase
            .from("leads")
            .select("notes")
            .eq("id", (data as any).lead_id)
            .eq("company_id", (data as any).company_id)
            .maybeSingle();
          linkedLeadNotes = linkedLead?.notes;
        } catch (leadError) {
          console.warn("[quotes/new] linked lead location lookup failed:", leadError);
        }
      }
      if (cancelled) return;
      setLeadRequestedLocations(parseRequestedDeliveryLocations(linkedLeadNotes));

      // Fetch the latest PENDING change request BEFORE hydrating, so the
      // quote-load and the request-overlay happen in ONE synchronous pass
      // below (no await between them). Previously the overlay ran after
      // further awaits, leaving a window where the un-overlaid quote could
      // be the rendered state and other init effects (guest-count cascade,
      // catalogue enrichment) could wedge in - so the operator saw the old
      // quote, not the client's asks.
      let cr: any = null;
      try {
        let requestQuery = supabase
          .from("quote_change_requests")
          .select("id, message, requested_changes, reviewed_service_sittings, created_at, status")
          .eq("quote_id", fromQuoteId);
        if (typeof changeRequestId === "string" && changeRequestId) {
          // The notification link names the exact request the operator is
          // responding to. Never substitute a different pending request.
          requestQuery = requestQuery.eq("id", changeRequestId);
        } else {
          requestQuery = requestQuery.eq("status", "pending").order("created_at", { ascending: false }).limit(1);
        }
        const { data: crData } = await requestQuery.maybeSingle();
        cr = crData;
      } catch (e) {
        console.warn("[quotes/new] change-request lookup failed:", e);
      }
      if (cancelled) return;

      // 1) Hydrate from the saved quote.
      quoteHydratedRef.current = true;
      hydrateFromQuote(data);
      setQuoteId(data.id);
      setQuoteNumber(data.quote_number);
      setStatus(data.status as any);
      setIsRevisingNonDraft((data as any).status && (data as any).status !== "draft");
      setPersistedTotalAtLoad(
        typeof data.total === "number"
          ? data.total
          : typeof data.total_amount === "number"
            ? data.total_amount
            : 0,
      );
      setContentSignatureAtLoad(quoteContentSignatureFromPayload(data));
      // The first payment always reopens at the deposit % (default 50%).
      // Restoring an old typed amount meant edited quotes went out asking
      // for the wrong deposit unless someone remembered to reset it. A
      // saved amount that differs is offered as "Keep saved R…" instead.
      {
        const savedFirst = Number((data as any).initial_payment_amount);
        const savedTotal = Number((data as any).total ?? (data as any).total_amount);
        const savedPct = Number((data as any).deposit_percentage) > 0 ? Number((data as any).deposit_percentage) : 50;
        const suggestedForSaved = Number.isFinite(savedTotal)
          ? Math.round(Math.max(0, savedTotal) * Math.min(100, savedPct)) / 100
          : NaN;
        const isDeliberate = (data as any).initial_payment_amount != null
          && Number.isFinite(savedFirst)
          && savedFirst > 0.01
          && !(Number.isFinite(suggestedForSaved) && Math.abs(savedFirst - suggestedForSaved) <= 0.01);
        setInitialPaymentAmountOverride(null);
        setSavedFirstPaymentAmount(isDeliberate ? savedFirst : null);
      }

      // 2) Overlay the client's requested changes (same tick, so these win).
      if (cr?.status === "pending") {
        const rc = (cr.requested_changes || {}) as any;
        if (!quoteUserEditedRef.current && rc.event_date) setEventDate(String(rc.event_date));
        if (typeof rc.guest_count === "number") setGuestCount(rc.guest_count);
        if (rc.waiter_service === true) setWaiterServiceRequired(true);
        const proposedPlan = cr.reviewed_service_sittings || rc.service_sittings;
        if (Array.isArray(proposedPlan) && proposedPlan.length) { setServicePlan(proposedPlan); setEventTime(proposedPlan[0].serviceTime); }
        if (rc.venue_address) setVenueAddress(String(rc.venue_address));
        if (Array.isArray(rc.menu_items)) {
          setMenuItems(
            rc.menu_items.map((m: any, i: number) => ({
              id: `CR_L_${i}`,
              menu_item_id: m.menu_item_id ?? null,
              name: m.item_name ?? m.name ?? "",
              description: undefined,
              image_url: m.image_url ?? null,
              category: m.category || "main",
              dietary_tags: null,
              pricingMode: "per_portion" as PricingMode,
              unitPrice: safeNum(m.unit_price ?? m.unitPrice),
              quantity: safeNum(m.quantity),
              service_sitting_sequence: m.service_sitting_sequence ?? m.serviceSittingSequence ?? null,
              discountPct: 0,
            })),
          );
        }
        if (Array.isArray(rc.equipment_items)) {
          setEquipment(
            rc.equipment_items.map((e: any, i: number) => ({
              id: `CR_E_${i}`,
              equipment_id: e.equipment_id ?? null,
              name: e.name ?? "",
              category: null,
              quantity: safeNum(e.quantity),
              service_sitting_sequence: e.service_sitting_sequence ?? e.serviceSittingSequence ?? null,
              quantityOverridden: !!e.quantity_overridden || safeNum(e.quantity) !== safeNum(
                proposedPlan?.find((s: any, index: number) => index + 1 === Number(e.service_sitting_sequence))?.guestCount ?? data.guest_count,
              ),
              unitPrice: safeNum(e.unit_price ?? e.unitPrice),
              hireInCost: 0,
            })),
          );
        }
        // The request row is the internal audit record. quotes.notes is
        // explicitly client-visible, so copying the client's request into
        // it leaked workflow text onto the revised document and StrictMode
        // hydration could append it twice.
        setAppliedChangeRequest({
          id: cr.id,
          created_at: cr.created_at,
          message: cr.message || null,
          servicePlanSummary: Array.isArray(proposedPlan) ? describeServiceSittings(proposedPlan) : null,
        });
      }

      // Quote snapshots omit the menu catalogue's review timestamp. Restore
      // the current status after hydration (including a change-request menu)
      // so the badge and send gate reflect the reviewed catalogue item.
      const loadedMenu = cr?.status === "pending" && Array.isArray(cr?.requested_changes?.menu_items)
        ? cr.requested_changes.menu_items
        : data.menu_items;
      const menuIds = [...new Set((Array.isArray(loadedMenu) ? loadedMenu : [])
        .map((line: any) => line.menu_item_id)
        .filter(Boolean))] as string[];
      if (companyId && menuIds.length) {
        const { data: reviews, error: reviewError } = await supabase
          .from("menu_items")
          .select("id, allergens_reviewed_at")
          .eq("company_id", companyId)
          .in("id", menuIds);
        if (!cancelled && !reviewError) {
          const reviewedAt = new Map((reviews ?? []).map((item) => [item.id, item.allergens_reviewed_at]));
          setMenuItems((lines) => lines.map((line) => ({
            ...line,
            allergensReviewedAt: line.menu_item_id ? reviewedAt.get(line.menu_item_id) ?? null : null,
          })));
        }
      }

      // 3) Linked-order lookup (non-critical; after the editable state is
      //    set so its await can't delay the overlay).
      const linkedId = (data as any).converted_to_order_id ?? null;
      setLinkedOrderId(linkedId);
      if (linkedId) {
        try {
          const { data: ord } = await supabase
            .from("orders")
            .select("order_number")
            .eq("id", linkedId)
            .maybeSingle();
          if (!cancelled) setLinkedOrderNumber((ord as any)?.order_number ?? null);
        } catch { /* non-blocking */ }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromQuoteId, changeRequestId, hydrateRetryTick]);

  function hydrateFromQuote(q: any) {
    setServicePlan(q.service_sittings?.length ? [...q.service_sittings].sort((a: any,b: any) => a.sequence_number-b.sequence_number).map((s: any) => ({guestCount:s.guest_count,serviceTime:s.service_time.slice(0,5),venueName:s.venue_name,venueAddress:s.venue_address,venueLat:s.venue_lat,venueLng:s.venue_lng,deliveryFee:s.delivery_fee ?? 0,collectionFee:s.collection_fee ?? 0,deliveryFeeManual:!!s.delivery_fee_manual,collectionFeeManual:!!s.collection_fee_manual})) : null);
    setClientId(q.client_id || null);
    // Saved quote currency is part of the agreed price. Legacy quotes
    // without it continue to inherit the company default.
    setQuoteCurrencyOverride(asCurrencyCode(q.currency));
    setClientName(q.client_name || "");
    setClientCompanyName(q.client_company_name || "");
    setEmail(q.client_email || "");
    if (q.client_phone) setPhone(q.client_phone);
    // Restore the saved kitchen/region so the picker and buildPayload
    // both reflect the original branch (Pic 108 region-reset fix).
    // Must run before any other state restore so the branch-settings
    // effect reads the right region from the start. Setting
    // kitchenManualRef=true prevents the branch-settings effect from
    // clobbering the saved delivery rate with the branch default.
    if (q.region_id) {
      setKitchenId(q.region_id);
      kitchenManualRef.current = true;
    }
    // A slow quote/change-request fetch must never overwrite a value the
    // operator has already started editing in the form.
    if (!quoteUserEditedRef.current && q.event_date) setEventDate(q.event_date);
    // event_time on the quote is HH:MM (or HH:MM:SS); the <input
    // type="time"> only accepts HH:MM so trim seconds if present.
    if (q.event_time) setEventTime(String(q.event_time).slice(0, 5));
    // Setup time is calculated from the eating time and delivery buffer;
    // it is not editable in this form. Older quotes have a persisted
    // setup_time from when it was editable. Restoring that old value makes
    // the hidden validation compare it to a newly changed eating time and
    // can trap the operator behind a time error / disabled Save button.
    // Leave this empty so buildPayload always derives the current value.
    setSetupTime("");
    // "Untitled" is the placeholder we persist when the operator left
    // the event name blank (see buildPayload). Never load that literal
    // back into the input - it would show as a value the operator has
    // to delete before they can type. Treat it as empty so the field
    // stays clean with just its placeholder.
    if (q.quote_name && q.quote_name !== "Untitled") setEventName(q.quote_name);
    if (typeof q.guest_count === "number") setGuestCount(q.guest_count);
    if (q.venue_address) setVenueAddress(q.venue_address);
    if (q.venue_lat) setVenueLat(safeNum(q.venue_lat));
    if (q.venue_lng) setVenueLng(safeNum(q.venue_lng));
    if (q.dispatch_origin_is_custom) {
      setDriverPickupMode("custom");
      setDriverPickupAddress(q.dispatch_origin_address || "");
      setDriverPickupLat(q.dispatch_origin_lat == null ? null : safeNum(q.dispatch_origin_lat));
      setDriverPickupLng(q.dispatch_origin_lng == null ? null : safeNum(q.dispatch_origin_lng));
    } else {
      setDriverPickupMode("kitchen");
      setDriverPickupAddress("");
      setDriverPickupLat(null);
      setDriverPickupLng(null);
      const savedLat = q.dispatch_origin_lat == null ? null : safeNum(q.dispatch_origin_lat);
      const savedLng = q.dispatch_origin_lng == null ? null : safeNum(q.dispatch_origin_lng);
      if (savedLat != null && savedLng != null) setHydratedKitchenOrigin({ lat: savedLat, lng: savedLng });
    }
    if (q.valid_until) setValidUntil(q.valid_until);
    if (q.notes) setInternalNotes(q.notes);
    // Restore the saved quote-level discount. It persists as a single
    // discount_amount (percent + flat combined at save time), so it
    // reloads into the flat-discount field. Without this, reopening a
    // discounted quote recomputed WITHOUT the discount - the stale-
    // totals banner fired and the next save silently repriced the
    // quote upward. (The surge % has no column and still can't be
    // restored; see the audit note in the report.)
    if (typeof q.discount_amount === "number" && q.discount_amount > 0) {
      setDiscountFlat(safeNum(q.discount_amount));
    }
    // Restore the delivery fee state. We keep three pieces of state
    // (distance, rate, fee) and a flag for "operator has manually
    // overridden the auto-calc". On reopen we trust the saved fee
    // and turn the override flag on so the auto-recalc effect doesn't
    // silently clobber what the operator (or the client) saw on the
    // saved quote.
    if (typeof q.delivery_distance_km === "number") setDeliveryDistance(q.delivery_distance_km);
    // Website-lead drafts (source "embed") arrive with venue coordinates
    // but no distance yet; the first distance run must fill it in.
    savedDistanceRef.current = Number(q.delivery_distance_km) > 0 || Number(q.collection_distance_km) > 0;
    if (typeof q.delivery_rate_per_km === "number") setDeliveryCostPerKm(q.delivery_rate_per_km);
    if (typeof q.delivery_fee === "number") {
      setDeliveryFee(q.delivery_fee);
      // If the saved fee doesn't match the canonical round-trip
      // formula, treat it as a manual / flat-fee override - otherwise
      // let the auto-calc keep owning it as distances or rates
      // change. Anchored on round-trip math so legacy one-way quotes
      // (saved before the Phase 30 round-trip switch) land as frozen
      // overrides on reopen rather than silently doubling.
      const dist = Number(q.delivery_distance_km) || 0;
      const rate = Number(q.delivery_rate_per_km) || 0;
      const roundTrip = dist * 2 * rate;
      if (Math.abs(q.delivery_fee - roundTrip) > 0.01) setDeliveryFeeOverridden(true);
    }
    // Collection fee mirrors the same load + override-detect as delivery.
    if (typeof q.collection_distance_km === "number") setCollectionDistance(q.collection_distance_km);
    if (typeof q.collection_rate_per_km === "number") {
      collectionRateManualRef.current = true;
      setCollectionCostPerKm(q.collection_rate_per_km);
    }
    if (typeof q.collection_fee === "number") {
      setCollectionFee(q.collection_fee);
      const cDist = Number(q.collection_distance_km) || 0;
      const cRate = Number(q.collection_rate_per_km) || 0;
      const cRoundTrip = cDist * 2 * cRate;
      if (Math.abs(q.collection_fee - cRoundTrip) > 0.01) setCollectionFeeOverridden(true);
    }
    // Saved choice, or for quotes from before the field the old guess
    // (waiter on the job -> waiter brings it back; else driver collects).
    setEquipmentReturn(resolveEquipmentReturn(q));
    if (typeof q.waiter_service_required === "boolean") setWaiterServiceRequired(q.waiter_service_required);
    if (typeof q.waiter_count === "number") setWaiterCount(Math.max(1, Math.min(50, q.waiter_count)));
    if (typeof q.waiter_duration_hours === "number") setWaiterDurationHours(Math.max(0, q.waiter_duration_hours));
    if (typeof q.waiter_hourly_rate === "number") setWaiterHourlyRate(Math.max(0, q.waiter_hourly_rate));
    if (Array.isArray(q.menu_items)) {
      setMenuItems(
        q.menu_items.map((m: any, i: number) => {
          const pricingMode = (m.pricingMode || m.pricing_mode || "per_person") as PricingMode;
          const quantity = safeNum(m.quantity);
          return {
            id: `L_${i}`,
            menu_item_id: m.menu_item_id ?? null,
            name: m.item_name ?? m.name ?? "",
            description: m.description ?? undefined,
            image_url: m.image_url ?? null,
            category: m.category ?? "main",
            dietary_tags: Array.isArray(m.dietary_tags) ? m.dietary_tags : null,
            pricingMode,
            unitPrice: safeNum(m.unit_price ?? m.unitPrice ?? m.pricePerPerson),
            quantity,
            service_sitting_sequence: m.service_sitting_sequence ?? m.serviceSittingSequence ?? null,
            quantityOverridden: m.quantity_overridden === true || savedQuantityWasOverridden(
              pricingMode,
              quantity,
              safeNum(q.service_sittings?.find((s: any) => Number(s.sequence_number) === Number(m.service_sitting_sequence))?.guest_count ?? q.guest_count),
            ),
            discountPct: safeNum(m.discountPct ?? m.discount_pct),
          };
        }),
      );
    }
    if (Array.isArray(q.equipment_items)) {
      setEquipment(
        (q.lead_id && q.status === "draft" && !q.converted_to_order_id ? orderPlaceSettingItems(q.equipment_items) : q.equipment_items).map((e: any, i: number) => ({
          id: `E_${i}`,
          equipment_id: e.equipment_id ?? null,
          name: e.name ?? "",
          category: e.category ?? null,
          quantity: safeNum(e.quantity),
          service_sitting_sequence: e.service_sitting_sequence ?? e.serviceSittingSequence ?? null,
          quantityOverridden: e.quantity_overridden === true || safeNum(e.quantity) !== safeNum(
            q.service_sittings?.find((s: any) => Number(s.sequence_number) === Number(e.service_sitting_sequence))?.guest_count ?? q.guest_count,
          ),
          unitPrice: safeNum(e.unit_price ?? e.rentalPrice ?? e.unitPrice),
          hireInCost: safeNum(e.hire_in_cost_per_unit),
        })),
      );
    }
  }

  // ── Resolve effective settings (VAT, delivery, deposit) for the
  // currently picked branch. Re-runs when the operator switches
  // kitchen on a multi-branch quote so the totals reflect the right
  // branch's overrides instead of head-office defaults.
  useEffect(() => {
    if (!companyId) return;
    let cancelled = false;
    const regionForResolver =
      selectedKitchen && selectedKitchen.source === "region"
        ? selectedKitchen.id
        : null;
    // Resolve the per-tenant pricing convention once per quote. Not
    // a branch-level override - this is a company-wide accounting
    // decision so it stays on companies.pricing_includes_vat.
    (async () => {
      try {
        const { data: co } = await supabase
          .from("companies")
          .select("pricing_includes_vat")
          .eq("id", companyId)
          .maybeSingle();
        if (!cancelled) {
          setPricingIncludesVat((co as any)?.pricing_includes_vat === true);
        }
      } catch (e) {
        console.warn("[quotes/new] pricing convention load failed:", e);
      }
    })();
    (async () => {
      try {
        const s = await resolveBranchSettings(companyId, regionForResolver);
        if (cancelled) return;
        // When EDITING a saved quote, the delivery rate the operator
        // agreed on is part of the quote - don't let the branch default
        // clobber it on reopen (Pic 64). Only re-apply the branch rate
        // when they actively switch kitchen/branch in this session.
        const preserveSavedRate = !!fromQuoteId && !kitchenManualRef.current;
        if (!preserveSavedRate && typeof s.deliveryCostPerKm === "number" && s.deliveryCostPerKm > 0) {
          setDeliveryCostPerKm(s.deliveryCostPerKm);
        }
        // Collection inherits the configured delivery rate unless the
        // quote contains an explicit collection rate or the operator has
        // changed it manually in this session.
        if (!collectionRateManualRef.current && typeof s.deliveryCostPerKm === "number" && s.deliveryCostPerKm >= 0) {
          setCollectionCostPerKm(s.deliveryCostPerKm);
        }
        if (typeof s.minDeliveryFee === "number" && s.minDeliveryFee >= 0) {
          setMinDeliveryFee(s.minDeliveryFee);
        }
        if (typeof s.vatRate === "number" && s.vatRate >= 0) {
          // s.vatRegistered=false should still produce 0 VAT on the
          // total even if vatRate is populated, so respect that flag.
          setTaxRate(s.vatRegistered ? s.vatRate : 0);
        }
        if (typeof s.depositPercent === "number" && s.depositPercent >= 0) {
          setDepositPercent(s.depositPercent);
        }
      } catch (e) {
        console.warn("[quotes/new] branch settings load failed:", e);
      }
    })();
    return () => { cancelled = true; };
  }, [companyId, selectedKitchen?.id, selectedKitchen?.source]);

  // ── Geocode fallback: address text -> lat/lng. ───────────────────
  // The distance auto-fill needs venue coordinates. We only get those
  // when the operator PICKS a Google suggestion. If the address was
  // typed by hand, or loaded from a saved client/lead that never
  // stored coordinates, lat/lng stay null and the distance field sits
  // empty even though "we already have the address". This looks the
  // coordinates up from the address text so the haversine below can
  // run. No-op when coords are already known, the address is too short
  // to resolve, or the Maps key isn't configured (geocodeAddress
  // returns null and the operator types the distance manually).
  useEffect(() => {
    if (typeof venueLat === "number" && typeof venueLng === "number") return;
    const addr = venueAddress.trim();
    if (addr.length < 6) return;
    let cancelled = false;
    const handle = setTimeout(async () => {
      const coords = await googleMapsService.geocodeAddress(addr);
      if (cancelled || !coords) return;
      setVenueLat(coords.lat);
      setVenueLng(coords.lng);
    }, 600);
    return () => { cancelled = true; clearTimeout(handle); };
  }, [venueAddress, venueLat, venueLng]);

  // ── Auto-distance from selected kitchen to venue (road distance). ──
  // Uses Google Distance Matrix (actual driving km) when the Maps key
  // is configured and both kitchen + venue addresses are known.
  // Falls back to the Haversine straight-line formula when:
  //   - Google Maps isn't loaded / key not set
  //   - address strings aren't available but lat/lng are
  // This gives accurate road-distance pricing (avoids systematic
  // undercharging on routes with rivers, mountains, or highways).
  //
  // havInitRef guards the FIRST run after mount so reopening a saved
  // quote with a flat-fee override doesn't clear it via a loader-
  // triggered distance recompute. Real user-driven changes (switching
  // kitchen or picking a new venue) still re-run and clear the override.
  const havInitRef = useRef(false);
  const servicePlanVenueKey = servicePlan?.map(sitting => `${sitting.venueAddress || ""}:${sitting.venueLat ?? ""}:${sitting.venueLng ?? ""}`).join("|") || "";
  useEffect(() => {
    if (!pickupOriginCoordinates || (!venueAddress.trim() && (typeof venueLat !== "number" || typeof venueLng !== "number"))) {
      setDistanceStatus("idle");
      return;
    }

    let cancelled = false;
    setDistanceStatus("loading");

    // Route from the exact pickup pin (the selected kitchen by default).
    // Keep labels out of Distance Matrix so it cannot resolve an ambiguous
    // address to a same-named place in another country.
    const kitchenOrigin = pickupOriginCoordinates;
    const pickupLat = Number(pickupOrigin.lat);
    const pickupLng = Number(pickupOrigin.lng);
    const primaryAddress = venueAddress.trim() || `${venueLat},${venueLng}`;
    const sittingRows = servicePlan?.length ? servicePlan : [{ venueAddress: null, venueLat: null, venueLng: null }];
    const routes = sittingRows.map(sitting => {
      const sittingAddress = sitting.venueAddress?.trim() || "";
      const inheritsPrimary = !sittingAddress || sittingAddress.toLocaleLowerCase() === venueAddress.trim().toLocaleLowerCase();
      return {
        address: inheritsPrimary ? primaryAddress : sittingAddress,
        lat: inheritsPrimary ? venueLat : sitting.venueLat ?? null,
        lng: inheritsPrimary ? venueLng : sitting.venueLng ?? null,
      };
    });

    const applyDistance = (kmRounded: number) => {
      if (cancelled) return;
      setDistanceStatus("ready");
      if (havInitRef.current) {
        // Real user-driven change: re-enable auto-fee.
        setDeliveryDistance(kmRounded);
        setDeliveryFeeOverridden(false);
        setCollectionDistance(kmRounded);
        setCollectionFeeOverridden(false);
      } else {
        // First run after mount. For a NEW quote set the computed
        // distance; for an EDITED quote keep the saved distance so
        // reopening doesn't silently reprice (Pic 64). A quote with no
        // saved distance (e.g. a draft from a website lead) gets the
        // computed one, otherwise its delivery fee stays empty.
        havInitRef.current = true;
        if (!fromQuoteId || !savedDistanceRef.current || routes.length > 1) {
          setDeliveryDistance(kmRounded);
          setCollectionDistance(kmRounded);
        }
      }
    };

    const directLineKm = (destinationLat: number, destinationLng: number) => {
      const kitchenLat = pickupLat;
      const kitchenLng = pickupLng;
      if (![kitchenLat, kitchenLng, destinationLat, destinationLng].every(Number.isFinite)) return null;
      const toRad = (degrees: number) => (degrees * Math.PI) / 180;
      const deltaLat = toRad(destinationLat - kitchenLat);
      const deltaLng = toRad(destinationLng - kitchenLng);
      const h = Math.sin(deltaLat / 2) ** 2
        + Math.cos(toRad(kitchenLat)) * Math.cos(toRad(destinationLat)) * Math.sin(deltaLng / 2) ** 2;
      return 2 * 6371 * Math.asin(Math.sqrt(h));
    };
    const straightLineKm = (destinationLat: number, destinationLng: number) => {
      const direct = directLineKm(destinationLat, destinationLng);
      return direct == null ? null : direct * 1.3;
    };

    void (async () => {
      try {
        const locatedRoutes = await Promise.all(routes.map(async route => {
          if (typeof route.lat === "number" && typeof route.lng === "number") return route;
          const point = route.address.length >= 6 ? await googleMapsService.geocodeAddress(route.address) : null;
          return point ? { ...route, lat: point.lat, lng: point.lng } : null;
        }));
        if (cancelled) return;
        if (locatedRoutes.some(route => !route)) {
          setDistanceStatus("error");
          return;
        }
        let implausibleRouteFound = false;
        const distances = await Promise.all(locatedRoutes.map(async route => {
          if (!route) return null;
          // route.lat/lng were selected from Places or geocoded with ZA
          // restrictions above. Keep those exact coordinates for routing;
          // do not ask Distance Matrix to resolve the free-text address a
          // second time (it can choose a different place, even in India).
          const destination = formatMapCoordinates(route.lat, route.lng);
          if (!destination) return null;
          const directKm = directLineKm(Number(route.lat), Number(route.lng));
          const road = await googleMapsService.calculateDistance(kitchenOrigin, destination);
          const roadKm = road ? road.distance / 1000 : null;
          if (roadKm != null && directKm != null && needsDeliveryDistanceReview(roadKm * 2, directKm)) {
            implausibleRouteFound = true;
            return null;
          }
          return roadKm ?? straightLineKm(Number(route.lat), Number(route.lng));
        }));
        if (cancelled) return;
        if (implausibleRouteFound) {
          setDistanceStatus("review");
          return;
        }
        if (distances.some(distance => distance == null || !Number.isFinite(distance))) {
          setDistanceStatus("error");
          return;
        }
        if (servicePlan?.length) {
          setServicePlan(current => {
            if (!current || current.length !== locatedRoutes.length) return current;
            let changed = false;
            const next = current.map((sitting, index) => {
              const address = sitting.venueAddress?.trim() || "";
              const isSeparate = address && address.toLocaleLowerCase() !== venueAddress.trim().toLocaleLowerCase();
              const route = locatedRoutes[index];
              if (!isSeparate || sitting.venueLat != null || sitting.venueLng != null || !route
                || typeof route.lat !== "number" || typeof route.lng !== "number") return sitting;
              changed = true;
              return { ...sitting, venueLat: route.lat, venueLng: route.lng };
            });
            return changed ? next : current;
          });
        }
        const totalKm = Number(distances.reduce((sum, distance) => sum + Number(distance), 0).toFixed(2));
        applyDistance(totalKm);
      } catch {
        if (!cancelled) setDistanceStatus("error");
      }
    })();

    return () => { cancelled = true; };
  }, [selectedKitchen?.id, selectedKitchen?.lat, selectedKitchen?.lng, selectedKitchen?.address, driverPickupMode, driverPickupLat, driverPickupLng, pickupOriginCoordinates, venueLat, venueLng, venueAddress, servicePlanVenueKey]); // eslint-disable-line react-hooks/exhaustive-deps -- fee edits do not change delivery routes

  // ── Auto-fee from distance × 2 (round-trip) × per-km, floored at
  // min fee. The ×2 covers the return leg - a venue 10km away costs
  // 20km of fuel + driver time. Skipped once the operator has typed
  // a flat-fee override into the delivery fee input.
  useEffect(() => {
    if (deliveryFeeOverridden) return;
    const calc = deliveryDistance * 2 * deliveryCostPerKm;
    setDeliveryFee(Number(Math.max(calc, minDeliveryFee).toFixed(2)));
  }, [deliveryDistance, deliveryCostPerKm, minDeliveryFee, deliveryFeeOverridden]);

  // Same auto-fee math for collection (distance × 2 × per-km). No min
  // floor - collection is optional and the operator can type a flat fee.
  useEffect(() => {
    if (collectionFeeOverridden) return;
    const calc = collectionDistance * 2 * collectionCostPerKm;
    setCollectionFee(Number(Math.max(calc, 0).toFixed(2)));
  }, [collectionDistance, collectionCostPerKm, collectionFeeOverridden]);

  // Split shared route fees by sitting guest count. The quote and invoice
  // keep one total, while dispatch can see the amount attributed to each stop.
  useEffect(() => {
    if (!servicePlan || servicePlan.length < 2) return;
    const deliverySplit = servicePlan.some(sitting => sitting.deliveryFeeManual)
      ? null
      : allocateSittingMoney(deliveryFee, servicePlan.map(sitting => sitting.guestCount));
    const collectionSplit = servicePlan.some(sitting => sitting.collectionFeeManual)
      ? null
      : allocateSittingMoney(collectionFee, servicePlan.map(sitting => sitting.guestCount));
    if (!deliverySplit && !collectionSplit) return;
    setServicePlan(previous => {
      if (!previous || previous.length !== servicePlan.length) return previous;
      let changed = false;
      const next = previous.map((sitting, index) => {
        const nextDelivery = deliverySplit ? deliverySplit[index] : sitting.deliveryFee ?? 0;
        const nextCollection = collectionSplit ? collectionSplit[index] : sitting.collectionFee ?? 0;
        if (Math.abs(nextDelivery - (sitting.deliveryFee ?? 0)) > 0.005 || Math.abs(nextCollection - (sitting.collectionFee ?? 0)) > 0.005) changed = true;
        return { ...sitting, deliveryFee: nextDelivery, collectionFee: nextCollection };
      });
      return changed ? next : previous;
    });
  }, [deliveryFee, collectionFee, servicePlan]);

  // ── Cascade guest count to per_person lines ───────────────────────
  // Only cascades into lines the operator hasn't overridden. Sitting-bound
  // lines track that sitting's guest count; shared lines track the full event.
  useEffect(() => {
    setMenuItems((prev) =>
      prev.map((it) => {
        if (it.pricingMode !== "per_person" || it.quantityOverridden) return it;
        const sequence = Number(it.service_sitting_sequence || 0);
        const targetGuests = sequence > 0 ? servicePlan?.[sequence - 1]?.guestCount : guestCount;
        return targetGuests != null && it.quantity !== targetGuests ? { ...it, quantity: targetGuests } : it;
      }),
    );
  }, [guestCount, servicePlan]);

  // Default equipment quantities track either the full event or the sitting
  // they are assigned to. Explicit quantities remain untouched.
  useEffect(() => {
    setEquipment((items) => items.map((item) => {
      if (item.quantityOverridden) return item;
      const sequence = Number(item.service_sitting_sequence || 0);
      const targetGuests = sequence > 0 ? servicePlan?.[sequence - 1]?.guestCount : guestCount;
      return targetGuests != null && item.quantity !== targetGuests ? { ...item, quantity: targetGuests } : item;
    }));
  }, [guestCount, servicePlan]);

  // ── Client typeahead pick ─────────────────────────────────────────
  const handleClientPick = useCallback(async (pick: KnownClientResult) => {
    if (!companyId) return;
    try {
      const snap = await quoteIntelligenceService.getClientSnapshot(companyId, {
        client_id: pick.client_id,
        email: pick.email,
        name: pick.display_name,
      });
      if (!snap) return;
      setClientSnapshot(snap);
      setClientId(snap.client_id);
      setQuoteCurrencyOverride(asCurrencyCode(snap.preferred_currency));
      setClientName(snap.full_name || pick.display_name || "");
      setClientCompanyName(snap.company_name || "");
      setEmail(snap.email || "");
      setPhone(snap.phone || "");
      if (!quoteUserEditedRef.current && !eventDate && snap.last_event_date) setEventDate(snap.last_event_date);
      if (!eventName && snap.last_event_type) setEventName(snap.last_event_type);
      if (!guestCount && snap.last_guest_count) setGuestCount(snap.last_guest_count);
      if (!venueAddress && snap.last_venue_address) setVenueAddress(snap.last_venue_address);
      if (!venueLat && snap.last_venue_lat) setVenueLat(snap.last_venue_lat);
      if (!venueLng && snap.last_venue_lng) setVenueLng(snap.last_venue_lng);
      toast({
        title: "Client loaded",
        description: snap.recent_quotes.length
          ? `${snap.recent_quotes.length} previous quote${snap.recent_quotes.length === 1 ? "" : "s"}, use one as a template below.`
          : "Form pre-filled.",
      });
    } catch (e: any) {
      toast({ title: "Could not load client", description: e?.message ?? "", variant: "destructive" });
    }
  }, [companyId, eventDate, eventName, guestCount, venueAddress, venueLat, venueLng, toast]);

  // Typing in the name field must UNLINK a previously-picked client when
  // the text no longer matches them. Without this, picking "Beverley
  // Page" then editing the name to "Callum Rogers" left client_id
  // pointing at Beverley while client_name said Callum - the order
  // inherited both and the auto-invoice (which resolves the client via
  // order.client_id) was billed to the wrong person. Once client_id is
  // cleared, the save path re-matches or creates the right client from
  // the typed name + email.
  const handleClientNameChange = useCallback((v: string) => {
    setClientName(v);
    if (clientId) {
      const linked = (clientSnapshot?.full_name || "").trim().toLowerCase();
      if (linked && v.trim().toLowerCase() !== linked) {
        setClientId(null);
        setClientSnapshot(null);
        setClientCompanyName("");
        setQuoteCurrencyOverride(null);
      }
    }
  }, [clientId, clientSnapshot]);

  const applyTemplate = useCallback((q: ClientSnapshot["recent_quotes"][number]) => {
    const menu = Array.isArray(q.menu_items) ? q.menu_items : [];
    if (menu.length === 0) {
      toast({ title: "Nothing to copy from that quote", description: "It had no menu items." });
      return;
    }
    setMenuItems(
      menu.map((m: any, i: number) => ({
        id: `L_tpl_${Date.now()}_${i}`,
        menu_item_id: m.menu_item_id ?? null,
        name: m.item_name ?? m.name ?? "",
        image_url: m.image_url ?? null,
        category: m.category ?? "main",
        dietary_tags: Array.isArray(m.dietary_tags) ? m.dietary_tags : null,
        pricingMode: (m.pricing_mode || m.pricingMode || "per_person") as PricingMode,
        unitPrice: safeNum(m.unit_price ?? m.pricePerPerson),
        quantity:
          (m.pricing_mode || m.pricingMode) === "flat"
            ? 1
            : safeNum(m.quantity) || guestCount,
        service_sitting_sequence: m.service_sitting_sequence ?? m.serviceSittingSequence ?? null,
        quantityOverridden: m.quantity_overridden === true
          || (m.pricing_mode || m.pricingMode || "per_person") !== "per_person",
        discountPct: 0,
      })),
    );
    toast({ title: "Template applied", description: `${menu.length} lines, tweak prices then save.` });
  }, [guestCount, toast]);

  // ── Line item handlers ────────────────────────────────────────────
  const addLine = (category: string = "main") =>
    setMenuItems((prev) => [
      ...prev,
      {
        id: `L_${Date.now()}`,
        menu_item_id: null,
        name: "",
        category,
        dietary_tags: null,
        pricingMode: "per_person",
        unitPrice: 0,
        quantity: guestCount,
        service_sitting_sequence: null,
        discountPct: 0,
      },
    ]);

  const removeLine = (id: string) =>
    setMenuItems((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== id) : prev));

  const updateLine = (id: string, patch: Partial<LineItem>) =>
    setMenuItems((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  const applyMenuItemPick = (lineId: string, pick: MenuItemPick) => {
    updateLine(lineId, {
      menu_item_id: pick.id,
      name: pick.name,
      description: pick.description ?? undefined,
      image_url: pick.imageUrl,
      // pick.category is already the lowercase form-enum value.
      // Our form's LINE_CATEGORIES include extra options (starter,
      // salad, other) that the typeahead doesn't emit, but every
      // value the typeahead returns IS in the form's set.
      category: pick.category || "main",
      dietary_tags: pick.dietaryTags ?? null,
      allergensReviewedAt: pick.allergensReviewedAt ?? null,
      unitPrice: safeNum(pick.pricePerPerson),
      // A package catalogue price covers one complete recipe (for
      // example one on-site lamb feeding 25 people). Start at one
      // editable package: per_portion retains quantity controls so an
      // operator can sell 2+ packages, whereas flat is permanently 1.
      pricingMode: pick.soldAsPackage ? "per_portion" : "per_person",
      quantity: pick.soldAsPackage ? 1 : guestCount,
      quantityOverridden: pick.soldAsPackage,
      // Cost-per-unit isn't in the typeahead payload; the menu picker
      // doesn't currently surface it. Leaving costPerUnit unset so
      // the future margin tracker reads from menu_items directly.
    });
  };

  const addEquip = () =>
    setEquipment((prev) => [
      ...prev,
      {
        id: `E_${Date.now()}`,
        equipment_id: null,
        name: "",
        category: null,
        // Equipment is almost always 1-per-guest (plate, fork, napkin,
        // glass). Default the new line to the event's guest count;
        // the operator can override for table-level kit (carving
        // station x1, gas burner x2).
        quantity: guestCount > 0 ? guestCount : 1,
        service_sitting_sequence: null,
        unitPrice: 0,
      },
    ]);
  const removeEquip = (id: string) =>
    setEquipment((prev) => prev.filter((e) => e.id !== id));
  const updateEquip = (id: string, patch: Partial<EquipmentLineItem>) =>
    setEquipment((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  const applyEquipmentPick = (lineId: string, pick: EquipmentPick) => {
    updateEquip(lineId, {
      equipment_id: pick.id,
      name: pick.name,
      category: pick.category,
      unitPrice: pick.rentalPrice,
      availableQuantity: pick.availableQuantity,
      hireInCost: (pick as any).hireInCost,
    });
  };

  // Fetch live availability whenever an equipment line gets linked to
  // the catalog AND we have an event date. Stays cheap because we only
  // hit Supabase on (equipment_id, eventDate, quoteId) changes.
  //
  // Wave 16 audit: cache key was line.id alone, so when the operator
  // swapped the linked catalog item on a row (typeahead pick) the
  // line.id stayed the same and the previous equipment's availability
  // (often "0 free" with a hire-in implied) hung around. Combine
  // line.id + equipment_id in the cache key so the swap forces a fresh
  // fetch - and so the rendering code can detect a stale snapshot
  // even when the join in the dependency array misses an edit.
  // The cache key MUST include the event date. Availability is
  // date-specific - "how many plates are free?" is a different question
  // on a different day. Omitting the date meant a date change couldn't
  // invalidate the cache: the stale-closure check in the fetch effect
  // below saw the previous date's snapshot under the same key and skipped
  // the refetch, freezing "200 reserved on this date" across date edits.
  const availKey = (line: { id: string; equipment_id: string | null }) =>
    `${line.id}::${line.equipment_id || "none"}::${eventDate || "nodate"}`;
  useEffect(() => {
    if (!companyId || !eventDate) return;
    let cancelled = false;
    (async () => {
      for (const line of equipment) {
        if (!line.equipment_id) continue;
        const key = availKey(line);
        const cached = availability[key];
        if (cached && cached !== "loading") continue;
        setAvailability((prev) => ({ ...prev, [key]: "loading" }));
        try {
          const av = await getEquipmentAvailability(
            companyId,
            line.equipment_id,
            eventDate,
            { excludeOrderId: quoteId },
          );
          if (cancelled) return;
          setAvailability((prev) => ({ ...prev, [key]: av }));
        } catch {
          if (!cancelled) {
            setAvailability((prev) => ({ ...prev, [key]: undefined }));
          }
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, eventDate, equipment.map((e) => `${e.id}:${e.equipment_id}`).join("|"), quoteId]);

  // Refresh hire_in_cost from the live catalog. The stored quote's
  // equipment_items JSON includes a hire_in_cost_per_unit snapshot from
  // whenever it was last saved. If the operator hadn't entered a
  // hire-in cost back then it stays 0 forever and the "Set hire-in
  // cost on this catalog item" warning fires on every duplicate, even
  // after the catalog row has been priced. Re-resolve the per-line
  // cost from equipment.hire_in_cost so the catalog is the source of
  // truth.
  useEffect(() => {
    if (!companyId) return;
    const stalelines = equipment.filter(
      (e) => e.equipment_id && (e.hireInCost == null || e.hireInCost === 0),
    );
    if (stalelines.length === 0) return;
    let cancelled = false;
    (async () => {
      const updates: Record<string, number> = {};
      for (const line of stalelines) {
        try {
          const meta = await getEquipmentMeta(companyId, line.equipment_id!);
          if (meta && meta.hire_in_cost > 0) updates[line.id] = meta.hire_in_cost;
        } catch {
          // Best-effort - if the catalog read fails the line just
          // keeps whatever it had, which is the same state as before.
        }
      }
      if (cancelled || Object.keys(updates).length === 0) return;
      setEquipment((prev) =>
        prev.map((e) =>
          updates[e.id] != null ? { ...e, hireInCost: updates[e.id] } : e,
        ),
      );
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, equipment.map((e) => `${e.id}:${e.equipment_id}`).join("|")]);

  // NB: no "clear cache on date change" effect any more. The event date
  // is now part of availKey, so a date change naturally produces fresh
  // keys and the fetch effect above refetches each line against the new
  // date. The old clear-effect raced with that fetch (it ran *after* it
  // and wiped the just-scheduled result), which is what left the stale
  // "reserved on this date" figure stuck.

  // ── Persistence ──────────────────────────────────────────────────
  const buildPayload = useCallback(() => {
    const menuJson = sortByCourse(menuItems.filter((l) => l.name), (l) => l.category)
      .map((l) => {
        // Audit (May 2026, Wave 3): the per-person branch previously
        // wrote q = guestCount unconditionally, but the displayed
        // `computed` totals used `line.quantity > 0 ? line.quantity :
        // guestCount`. An operator who set "vegetarian for 5 of 100"
        // saw R12,500 on screen but the row saved R15,000 (5 vs 60).
        // Mirror the same resolution branch here so the persisted
        // quantity matches what was priced.
        const q =
          l.pricingMode === "per_person"
            ? (l.quantity > 0 ? l.quantity : guestCount)
            : l.pricingMode === "flat"
              ? 1
              : l.quantity;
        const gross = l.unitPrice * q;
        const net = gross * (1 - l.discountPct / 100);
        return {
          menu_item_id: l.menu_item_id,
          item_name: l.name,
          name: l.name,
          description: l.description ?? null,
          image_url: l.image_url ?? null,
          category: l.category,
          dietary_tags: l.dietary_tags,
          pricing_mode: l.pricingMode,
          unit_price: l.unitPrice,
          pricePerPerson: l.unitPrice,
          quantity: q,
          service_sitting_sequence: l.service_sitting_sequence ?? null,
          quantity_overridden: !!l.quantityOverridden,
          discount_pct: l.discountPct,
          line_total: net,
        };
      });
    const equipJson = equipment
      .filter((e) => e.name)
      .map((e) => {
        // Compute the from-stock vs hire-in split at save time, using
        // the live availability snapshot if we have one. Persisting
        // the split means kitchen + driver views can render the
        // OWNED / HIRE-IN badges without recomputing availability.
        const av = e.equipment_id ? availability[availKey(e)] : undefined;
        const liveAv = av && av !== "loading" ? av : null;
        const split = liveAv
          ? splitQuantity(e.quantity, liveAv.available)
          : { fromStock: e.quantity, fromHire: 0 };
        const hireCost = split.fromHire * (e.hireInCost ?? 0);
        return {
          equipment_id: e.equipment_id,
          name: e.name,
          category: e.category,
          quantity: e.quantity,
          service_sitting_sequence: e.service_sitting_sequence ?? null,
          quantity_overridden: !!e.quantityOverridden,
          unit_price: e.unitPrice,
          rentalPrice: e.unitPrice,
          line_total: e.unitPrice * e.quantity,
          // Split metadata - read by the kitchen prep-list and the
          // driver deliveries view to render OWNED / HIRE-IN badges.
          from_stock_qty: split.fromStock,
          from_hire_qty: split.fromHire,
          hire_in_cost_per_unit: e.hireInCost ?? 0,
          hire_in_cost_total: hireCost,
        };
      });
    // Region propagation: a kitchen with source='region' carries a
    // real regions.id; the 'hq' fallback is a virtual origin (no
    // regions row), so we leave region_id null for those quotes.
    const resolvedRegionId =
      selectedKitchen && selectedKitchen.source === "region"
        ? selectedKitchen.id
        : null;
    return {
      company_id: companyId,
      currency: quoteCurrencyCode,
      region_id: resolvedRegionId,
      lead_id: typeof leadId === "string" ? leadId : null,
      client_id: clientId,
      client_name: clientName || "Client",
      contact_name: clientName || null,
      client_company_name: clientCompanyName.trim() || null,
      client_email: email || null,
      client_phone: phone || null,
      // TIGHTEN I.112 (2026-06-02): persist null instead of the literal
      // string "Quote" when the operator left the field blank. The
      // placeholder leaked into customer-facing emails ("Thanks for
      // letting X quote on Quote.") and dashboard tiles. NULL means
      // "no event name set" - downstream renderers fall back to the
      // quote number or a friendly "Untitled" label.
      quote_name: eventName.trim() || "Untitled",
      event_date: eventDateRef.current || null,
      event_time: eventTime || null,
      // setup_time defaults to suggestedSetupTime when the operator
      // hasn't typed an explicit value - means a quote with a 5pm
      // start time and a 30 min buffer auto-saves a 16:30 setup
      // even if the operator never touched the field.
      setup_time: setupTime || suggestedSetupTime || null,
      guest_count: guestCount || null,
      venue_address: venueAddress || null,
      venue_lat: venueLat,
      venue_lng: venueLng,
      dispatch_origin_is_custom: driverPickupMode === "custom",
      dispatch_origin_address: pickupOrigin.address || null,
      dispatch_origin_lat: pickupOriginCoordinates ? Number(pickupOrigin.lat) : null,
      dispatch_origin_lng: pickupOriginCoordinates ? Number(pickupOrigin.lng) : null,
      menu_items: menuJson,
      equipment_items: equipJson,
      delivery_distance_km: deliveryDistance || null,
      delivery_rate_per_km: deliveryCostPerKm || null,
      delivery_fee: deliveryFee,
      collection_distance_km: collectionDistance || null,
      collection_rate_per_km: collectionCostPerKm || null,
      collection_fee: collectionFee || 0,
      collection_next_day: equipmentReturn === "driver_next_day",
      equipment_return_method: equipmentReturn,
      waiter_service_required: waiterServiceRequired,
      waiter_count: Math.max(1, Math.min(50, waiterCount)),
      waiter_duration_hours: waiterServiceRequired ? waiterDurationHours : null,
      waiter_hourly_rate: waiterServiceRequired ? waiterHourlyRate : null,
      waiter_total_fee: waiterTotalFee,
      subtotal: computed.subtotal,
      discount_amount: computed.pctDiscount + computed.flatDiscount,
      tax_amount: computed.tax,
      tax: computed.tax,
      // Persist both the branch percentage and the admin's final fixed
      // first-payment amount. Conversion and every later invoice use the
      // fixed amount when present, with 50% as the default policy.
      deposit_percentage: depositPercent,
      initial_payment_amount: firstPaymentAmount,
      total_amount: computed.total,
      total: computed.total,
      valid_until: validUntil || null,
      notes: internalNotes || null,
      external_source: null,
    } as any;
  }, [
    menuItems, equipment, guestCount, companyId, leadId, clientId, clientName, clientCompanyName, email, phone,
    selectedKitchen, eventName, eventDate, eventTime, setupTime, suggestedSetupTime,
    venueAddress, venueLat, venueLng,
    driverPickupMode, driverPickupAddress, driverPickupLat, driverPickupLng, pickupOriginCoordinates,
    deliveryDistance, deliveryCostPerKm, deliveryFee, depositPercent,
    firstPaymentAmount,
    collectionDistance, collectionCostPerKm, collectionFee, equipmentReturn,
    waiterServiceRequired, waiterCount, waiterDurationHours, waiterHourlyRate, waiterTotalFee,
    computed.subtotal, computed.pctDiscount, computed.flatDiscount, computed.tax, computed.total,
    quoteCurrencyCode,
    validUntil, internalNotes,
    // The equipment split reads the live availability snapshot; without
    // this dep a stale closure could persist yesterday's from-stock /
    // hire-in split.
    availability,
  ]);

  const quoteContentHasChanged = useCallback(() => {
    if (!contentSignatureAtLoad) return true;
    return quoteContentSignatureFromPayload({...buildPayload(),service_sittings:servicePlan}) !== contentSignatureAtLoad;
  }, [buildPayload, contentSignatureAtLoad, servicePlan]);

  // First save = INSERT, all subsequent = UPDATE.
  const persistQuote = useCallback(async (override: { status?: string; sent_at?: string; __skipSentEmail?: boolean; __contentChanged?: boolean } = {}): Promise<string | null> => {
    if (!companyId || !user?.id) return null;
    if (!clientName) return null;          // never save an empty husk
    if (servicePlan?.some(sitting => sitting.venueAddress === "")) {
      toast({ title: "Choose a sitting address", description: "Select a delivery address for each separate location, or switch that sitting back to the primary venue.", variant: "destructive" });
      return null;
    }
    if (!customPickupReady) {
      revealSection(document.getElementById("quote-delivery-distance"), true);
      toast({
        title: "Choose the pickup location",
        description: "Select a pickup address from the map suggestions so the delivery distance, driver directions and mileage review use the correct starting point.",
        variant: "destructive",
      });
      return null;
    }
    const invalidSittingAllocation = [...menuItems, ...equipment].some(line => {
      if (line.service_sitting_sequence == null || line.service_sitting_sequence === ("" as any)) return false;
      const sequence = Number(line.service_sitting_sequence);
      return !Number.isSafeInteger(sequence) || sequence < 1 || !servicePlan || sequence > servicePlan.length;
    });
    if (invalidSittingAllocation) {
      toast({ title: "Review sitting allocations", description: "A menu or equipment line is assigned to a sitting that is no longer in this plan. Choose a valid sitting, or leave food shared across sittings and equipment at the primary venue.", variant: "destructive" });
      return null;
    }
    const feePlan = servicePlan?.map((sitting, index) => ({
      ...sitting,
      deliveryFee: servicePlan.length === 1 ? deliveryFee : sitting.deliveryFee ?? 0,
      collectionFee: servicePlan.length === 1 ? collectionFee : sitting.collectionFee ?? 0,
      ...(servicePlan.length === 1 ? { deliveryFeeManual: false, collectionFeeManual: false } : {}),
    }));
    const parsedPlan = feePlan ? normaliseServiceSittings(feePlan, guestCount) : {};
    if (parsedPlan.error) { toast({title:"Check the serving times",description:parsedPlan.error,variant:"destructive"}); return null; }
    // Time sanity gate: never persist a quote whose setup / delivery
    // time isn't at least 30 min before the start. Blocks the explicit
    // Save buttons (autosave skips silently - see the effect below).
    if (setupTimeError) {
      revealSection(document.getElementById("quote-client-event"), true);
      toast({
        title: "Check the event times",
        description: setupTimeError,
        variant: "destructive",
      });
      return null;
    }
    const canKeepSavedDistance = Boolean(fromQuoteId) && !quoteUserEditedRef.current && deliveryDistance > 0;
    if (distanceStatus === "loading" || distanceStatus === "review" || (distanceStatus === "error" && !canKeepSavedDistance)) {
      revealSection(document.getElementById("quote-delivery-distance"), true);
      toast({
        title: distanceStatus === "review" ? "Review the delivery route" : "Confirm the route distance",
        description: distanceStatus === "review"
          ? "Google Maps returned a route far beyond the distance between the pickup and venue pins. Verify those pins or enter the correct distance manually before saving."
          : "Google Maps could not return a driving distance. Add the Google Maps key or enter the distance manually before saving.",
        variant: "destructive",
      });
      return null;
    }
    setSaving(true);
    try {
      const payload = buildPayload();
      // Strip function-only control flags before Object.assign. They
      // are not columns on quotes, so leaking one into the payload makes
      // Supabase reject Save & Send with a schema-cache column error.
      const { __skipSentEmail, __contentChanged, ...dbOverride } = override;
      Object.assign(payload, dbOverride);
      // quotes.region_id is NOT NULL since migration 20260521110000.
      // When the operator didn't pick a region-backed kitchen
      // (e.g. selectedKitchen.source === 'hq'), buildPayload leaves
      // region_id null. Fall back to the tenant's default region
      // here so the insert satisfies the constraint. Same fallback
      // is reused for the auto-linked lead row below.
      if (!payload.region_id) {
        payload.region_id = await resolveDefaultRegionId(companyId);
      }
      if (!payload.region_id) {
        toast({
          title: "No region configured",
          description: "Set up at least one region in Settings -> Regions before creating quotes.",
          variant: "destructive",
        });
        setSaving(false);
        return null;
      }
      // DB constraint quote_has_lead_or_client requires lead_id OR
      // client_id to be set. The fromQuoteId duplicate flow can land
      // here with both null when the source quote was a legacy row
      // without proper lifecycle linkage. Find-or-create a lead by
      // email so the constraint always passes.
      //
      // Wave 11 #4: this find-or-create used to run on every save,
      // including UPDATEs. The autosave debounce + email field edits
      // meant a tenant could end up with N orphan lead rows for the
      // same quote - "Jane wedding" lead, "Jane wedding " (typo
      // recovered) lead, etc. Restrict to the INSERT branch only;
      // once the quote has a row, the constraint is already satisfied
      // and the linkage is fixed for the lifetime of the quote.
      if (!quoteId && !payload.lead_id && !payload.client_id) {
        // DB constraint quote_has_lead_or_client requires at least one FK.
        // Previously this only ran when email was set, so quotes created
        // without an email field triggered the constraint violation.
        // Now: always try to satisfy the constraint when we have a name.
        try {
          // Try to find an existing lead by email first (dedup).
          if (email) {
            const { data: existingLead, error: findLeadErr } = await supabase
              .from("leads")
              .select("id")
              .eq("company_id", companyId)
              .eq("email", email.trim().toLowerCase())
              .is("deleted_at", null)
              .maybeSingle();
            if (findLeadErr) {
              console.warn("[quotes/new] lead lookup failed:", findLeadErr.message);
            } else if ((existingLead as any)?.id) {
              payload.lead_id = (existingLead as any).id;
            }
          }
          // Still no lead_id - create a new one with whatever we have.
          if (!payload.lead_id && clientName) {
            const { data: newLead, error: newLeadErr } = await supabase
              .from("leads")
              .insert({
                company_id: companyId,
                region_id: payload.region_id,
                contact_name: clientName,
                company_name: clientCompanyName.trim() || null,
                email: email || null,
                phone: phone || null,
                status: "new",
                source: "quote_builder",
              } as any)
              .select("id")
              .single();
            if (newLeadErr) {
              console.warn("[quotes/new] lead create failed:", newLeadErr.message);
            } else if ((newLead as any)?.id) {
              payload.lead_id = (newLead as any).id;
            }
          }
        } catch (linkErr) {
          console.warn("[quotes/new] lead auto-link failed:", linkErr);
        }
        // If we still have no lead_id AND no client_id after the link
        // attempt, the DB constraint will fire. Surface a clear message
        // now rather than letting the insert fail with a cryptic error.
        if (!payload.lead_id && !payload.client_id) {
          toast({
            title: "Cannot save quote",
            description: "Could not link this quote to a lead or client. Check that the email is valid and try again.",
            variant: "destructive",
          });
          setSaving(false);
          return null;
        }
      }
      if (quoteId) {
        const previousQuoteTotal = Number(persistedTotalAtLoad || 0);
        const updatedQuoteTotal = Number(payload.total ?? payload.total_amount ?? 0);
        // Read current status + converted_to_order_id BEFORE the
        // update so we can detect the draft -> sent transition AND
        // the cancel-order cascade for revised-after-acceptance.
        // Lifecycle audit (May 2026) found this page used to write
        // status='sent' directly without ever firing the client
        // email; now we route the side-effect through
        // quoteService._fireQuoteSentEmail.
        //
        // TIGHTEN I.118 (2026-06-02): always read the current row so
        // we can also block any "Save draft" call from downgrading a
        // converted quote to draft. The previous code only read on
        // override.status === "sent", which left handleSaveDraft
        // free to write status='draft' on a quote whose linked order
        // was already confirmed - producing the inconsistent state
        // Bobby flagged on QT-20260503-7N868C (draft quote + live
        // confirmed order). The DB now has a CHECK constraint that
        // would reject that write; this guard catches the same case
        // client-side so the operator sees a clean toast instead of
        // a constraint error.
        let prevStatus: string | null = null;
        let prevConvertedOrderId: string | null = null;
        try {
          const { data: cur } = await supabase
            .from("quotes")
            .select("status, converted_to_order_id")
            .eq("id", quoteId)
            .maybeSingle();
          prevStatus = (cur as any)?.status ?? null;
          prevConvertedOrderId = (cur as any)?.converted_to_order_id ?? null;
        } catch (readErr) {
          console.warn("[quotes/new] pre-update status read failed:", readErr);
        }
        // TIGHTEN I.120 (2026-06-02): "the quote drives the order" is
        // a single coherent rule once the quote has a linked order.
        // The previous code split this into Case A vs Case B based on
        // whether the operator clicked Save & Send vs Save draft, but
        // that split produced two bad behaviours on the Save draft
        // path: (a) the quote silently downgraded to draft (fixed in
        // I.118), and (b) propagation to the linked order never
        // fired, so the order kept showing the pre-edit values
        // (Bobby caught this on ORD-003832 - quote moved to 26
        // guests / 5 Jun, order stayed on 8 / 4 Jun).
        //
        // Unified rule when prevConvertedOrderId IS set:
        //   * preserve prevStatus regardless of override (never move
        //     a converted quote back to draft or down to sent)
        //   * preserve accepted_at + viewed_at (client already
        //     accepted; no re-acceptance needed)
        //   * always propagate to the linked order (the operator
        //     mutated the source of truth; the order must mirror)
        //   * never fire the quote-sent email (client owns the
        //     order page, not the quote view)
        //
        // When prevConvertedOrderId IS NULL:
        //   * pre-acceptance "Revise & resend" flow stays intact.
        //     Save & Send clears accepted_at + viewed_at, fires the
        //     quote-sent email, lets the client re-accept.
        const isConvertedQuote = !!prevConvertedOrderId;
        if (isConvertedQuote && prevStatus) {
          payload.status = prevStatus;
          (dbOverride as any).status = prevStatus;
        } else if (override.status === "sent" && override.__contentChanged !== false) {
          // Pre-acceptance revise-and-resend: reset the public view.
          payload.accepted_at = null;
          payload.viewed_at = null;
        } else if (prevStatus === "accepted") {
          // TIGHTEN (2026-06-12): accepted-but-unconverted quote (eg.
          // conversion refused on no_guest_count). The I.118 guard
          // above only protects CONVERTED quotes, so "Save draft" here
          // silently downgraded an accepted quote to draft - it fell
          // out of the Won group and the Convert-to-order button
          // vanished, with the client's acceptance lost. Operators
          // land in this editor precisely to fix the missing field and
          // convert; preserve the acceptance unless they explicitly
          // chose Save & Send (the revise-and-resend branch above).
          payload.status = "accepted";
          (dbOverride as any).status = "accepted";
        }
        // Never null out lead_id / client_id on UPDATE - these FKs are
        // set on INSERT and must satisfy quote_has_lead_or_client for the
        // lifetime of the quote. leadId comes from the URL query param
        // (only present on create-from-lead), so it's null on every edit.
        // Stripping null FKs here preserves whatever the DB already has.
        const updatePayload = { ...payload };
        delete updatePayload.company_id;
        if (updatePayload.lead_id == null) delete updatePayload.lead_id;
        if (updatePayload.client_id == null) delete updatePayload.client_id;
        if (parsedPlan.value && !isConvertedQuote) {
          const response = await fetch(`/api/admin/quotes/${quoteId}/service-plan`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({plan:parsedPlan.value,patch:updatePayload,requestId:appliedChangeRequest?.id || null})});
          const result = await response.json();
          if (!response.ok || !result.ok) throw new Error(result.error || "Serving times could not be saved.");
        } else {
          const { error } = await supabase.from("quotes").update(updatePayload).eq("id", quoteId);
          if (error) throw error;
        }
        if (!isConvertedQuote && Math.abs(updatedQuoteTotal - previousQuoteTotal) > 0.009) {
          const amountChange = await recordDocumentAmountChange(supabase, {
            companyId,
            quoteId,
            previousTotal: previousQuoteTotal,
            newTotal: updatedQuoteTotal,
            reason: "Quote pricing was updated in the quote editor.",
          });
          if (amountChange.error) console.warn("[quotes/new] quote amount audit failed:", amountChange.error);
        }

        if (shouldSendQuotePriceUpdate({
          previousStatus: prevStatus, converted: isConvertedQuote,
          previousTotal: previousQuoteTotal, updatedTotal: updatedQuoteTotal, email,
          manualSendPending: override.__skipSentEmail === true,
        })) {
          try {
            const { data: updatedQuote } = await supabase
              .from("quotes")
              .select("public_token, quote_number, updated_at")
              .eq("id", quoteId)
              .maybeSingle();
            const quoteNumberForEmail = (updatedQuote as any)?.quote_number || quoteNumber || quoteId;
            const quoteUrl = (updatedQuote as any)?.public_token
              ? `${window.location.origin}${company?.slug ? `/${encodeURIComponent(company.slug)}` : ""}/q/${(updatedQuote as any).public_token}`
              : "";
            const emailResponse = await fetch("/api/send-email", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(buildQuotePriceUpdateEmail({
                companyId, companyName: company?.company_name || "Your catering team", quoteId,
                quoteNumber: quoteNumberForEmail, updatedAt: (updatedQuote as any)?.updated_at,
                quoteUrl, clientName, email, eventName, eventDate, guestCount,
                currency: quoteCurrencyCode || "ZAR", previousTotal: previousQuoteTotal, updatedTotal: updatedQuoteTotal,
              })),
            });
            const emailResult = await emailResponse.json().catch(() => ({} as any));
            if (!emailResponse.ok || emailResult.success !== true) {
              toast({ title: "Quote updated, but the client email failed", description: emailResult.error || "Review the quote and retry the email.", variant: "destructive" });
            } else if (emailResult.skipped_by_settings) {
              toast({ title: "Quote saved", description: "The automatic quote price-update email is off. Use Save & Send when you want to email the revised quote." });
            } else {
              toast({ title: "Updated quote emailed", description: "The client was sent the updated total and quote PDF." });
            }
          } catch (emailError: any) {
            console.warn("[quotes/new] updated quote email failed:", emailError);
            toast({ title: "Quote updated, but the client email failed", description: emailError?.message || "Review the quote and retry the email.", variant: "destructive" });
          }
        }
        void notifyQuoteUpdated({
          quote: { ...payload, id: quoteId, quote_number: quoteNumber, company_id: companyId },
          updates: updatePayload as any,
        });
        // TIGHTEN I.52 (2026-06-01): explicitly fire the JS-side
        // quote -> order propagation cascade after the quote UPDATE
        // for Case B (admin edited a converted quote). The block
        // above explicitly relied on the Wave 51 Postgres trigger
        // (tg_propagate_quote_edits_to_order) to mirror date / venue /
        // totals to the linked order, but the trigger functions were
        // defined in pg_proc without ever being CREATE TRIGGER'd onto
        // the table. Net: every admin-edit-of-converted-quote
        // silently desynced the order (and every downstream surface
        // that reads event_date - kitchen prep, driver assignments,
        // pre-event reminders, cleaning handovers). Bobby caught this
        // when an order kept showing 29 May after the quote was moved
        // to 4 June.
        //
        // propagateQuoteEditToOrder rereads the freshly-updated quote,
        // compares the relevant fields against the linked order, and
        // mirrors changes including:
        //   - the 20 booking fields (date, time, venue, client, totals)
        //   - balance_due_date recompute
        //   - kitchen_prep_tasks force-replan
        //   - equipment_bookings re-sync
        //   - collection driver_assignment re-stamp
        //   - pending pre_event reminder rows re-stamp
        //   - audit row in order_amendment_requests
        //
        // Post-dispatch refusal is built into the propagator - if the
        // order is already in_transit/delivered/completed/cancelled
        // it returns ok:false and opens an amendment_request row
        // instead of mutating the live in-flight order.
        // TIGHTEN I.120 (2026-06-02): propagate on EVERY save of a
        // converted quote, not just Save & Send. Previously the
        // propagation was gated on isAdminEditOfConvertedQuote which
        // required override.status==='sent', so Save draft + autosave
        // both skipped propagation - the operator changed guest count
        // on the quote and the order silently stayed on the old
        // count, breaking kitchen prep, deposit/balance math, and the
        // client's order page.
        if (isConvertedQuote && prevConvertedOrderId) {
          // TIGHTEN I.127 (2026-06-03): defensive double-fire. The
          // browser-side propagator runs first (richer cascade -
          // prep tasks, driver assignments, balance due date) but
          // historically it could silently skip the menu_items
          // rebuild and equipment qty resync. The server endpoint
          // /api/quotes/{id}/resync-order runs under SERVICE ROLE
          // so it can't be blocked by RLS, and it focuses on the
          // single thing the JS propagator missed: line items +
          // equipment booking quantities matching the quote.
          let propReceipt: any = null;
          try {
            propReceipt = await propagateQuoteEditToOrder(quoteId, null);
            if (propReceipt?.refusedPostDispatch) {
              toast({
                title: "Edit blocked",
                description: "The order is already in dispatch / delivered. We've opened an amendment request for dispatch review.",
                variant: "destructive",
              });
            }
          } catch (propErr) {
            console.error("[quotes/new] propagateQuoteEditToOrder failed:", propErr);
          }
          // Server-side resync ALWAYS fires - if the JS propagator
          // succeeded the server call is a no-op cleanup; if it
          // failed silently this catches the gap. Both paths post-
          // process through audit_logs so we can trace which save
          // touched the order.
          try {
            const res = await fetch(`/api/quotes/${quoteId}/resync-order`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                previousTotal: propReceipt?.previousTotal,
                // Never email the client from here (2026-10-15). "Save" is
                // promised as silent ("No email goes out"), and "Save &
                // Notify" sends its own reviewed email from the send
                // dialog - this automatic one went out on every save and
                // doubled up on Save & Notify.
                notifyClient: false,
              }),
            });
            const json = await res.json();
            if (!res.ok || json?.ok === false) {
              if (json?.refusedPostDispatch) {
                // Already toasted above by propagateQuoteEditToOrder.
              } else {
                console.warn("[quotes/new] server resync returned non-ok:", json);
              }
            }
          } catch (e) {
            console.warn("[quotes/new] server resync threw:", e);
            // Only surface a hard toast if BOTH propagators failed.
            if (!propReceipt) {
              toast({
                title: "Order not yet mirrored",
                description: "Quote saved but the linked order didn't pick up the change. Refresh, then click Save once more.",
                variant: "destructive",
              });
            }
          }
        }
        setSavedAt(new Date());
        // Refresh the persisted-total snapshot so the stale-totals
        // banner clears now that the public view is back in sync.
        setPersistedTotalAtLoad(Number(payload.total ?? payload.total_amount ?? 0));
        if (override.status) setStatus((dbOverride as any).status ?? override.status as any);
        // Fire the quote-sent email only on pre-acceptance Save &
        // Send. Converted quotes skip the email - the client already
        // accepted and owns the order page; firing the quote-ready
        // email would confuse them.
        if (override.status === "sent" && prevStatus !== "sent" && !isConvertedQuote && !override.__skipSentEmail) {
          void quoteService._fireQuoteSentEmail(quoteId).catch((e) =>
            console.warn("[quotes/new] sent-email fire failed:", e),
          );
        }
        // Wave 14 audit: pending change requests auto-address on
        // every Save & Send - whether the quote is being resent or
        // just admin-edited, the operator has effectively responded.
        if (override.status === "sent") {
          void (async () => {
            try {
              await (supabase as any)
                .from("quote_change_requests")
                .update({
                  status: "addressed",
                  addressed_at: new Date().toISOString(),
                })
                .eq("quote_id", quoteId)
                .eq("status", "pending");
            } catch (crErr) {
              console.warn("[quotes/new] change-request auto-address failed:", crErr);
            }
          })();
        }
        // Surface a clear "order updated" toast so the operator
        // knows the edit mirrored to the existing order rather than
        // spawning a fresh one. Runs on every save of a converted
        // quote (Save draft, Save & Send, autosave - they all
        // propagate via the block above).
        if (isConvertedQuote && prevConvertedOrderId) {
          void (async () => {
            try {
              const { data: linkedOrd } = await (supabase as any)
                .from("orders")
                .select("order_number")
                .eq("id", prevConvertedOrderId)
                .maybeSingle();
              const ordNum = (linkedOrd as any)?.order_number || "the existing order";
              toast({
                title: "Order updated",
                description: `Changes mirrored to ${ordNum}. No new order or invoice was created; the deposit / balance carry over.`,
              });
            } catch (descErr) {
              console.warn("[quotes/new] propagation-summary fetch failed:", descErr);
            }
          })();
        }
        return quoteId;
      } else {
        // Wave 11 #9: route the INSERT through quoteService.createQuote
        // so per-tenant numbering, lead-status atomic advance and any
        // future logic added to createQuote benefit this builder
        // automatically. skipClientNotification keeps the
        // "we received your request" template (intended for the
        // client-initiated flow) from firing on every admin draft.
        // Lead-status guard for empty / R0 saves stays here - the
        // builder has more context about whether the operator has
        // actually priced something.
        const insert: any = {
          ...payload,
          status: override.status || "draft",
          prepared_by: user.id,
          user_id: user.id,
        };
        const computedTotal = Number(insert.total || insert.total_amount || 0);
        const hasPricedContent =
          computedTotal > 0 ||
          (Array.isArray(insert.menu_items) && insert.menu_items.length > 0);
        const operatorPressedSend = override.status === "sent";
        const created: any = await quoteService.createQuote(insert, {
          skipClientNotification: true,
          // Don't auto-advance the lead to 'quoted' on an empty / R0
          // autosave - linkage stays, status doesn't move until the
          // operator has actually priced something OR hit Send.
          skipLeadAdvance: !hasPricedContent && !operatorPressedSend,
        });
        if (!created?.id) throw new Error("Quote create returned no id");
        setQuoteId(created.id);
        setQuoteNumber(created.quote_number);
        if (parsedPlan.value) {
          const response = await fetch(`/api/admin/quotes/${created.id}/service-plan`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({plan:parsedPlan.value})});
          const result = await response.json();
          if (!response.ok || !result.ok) throw new Error(result.error || "Serving times could not be saved.");
        }
        setStatus(created.status as any);
        setSavedAt(new Date());
        // First save with status='sent' (Save & Send on a brand-new
        // quote) - fire the client email through the existing
        // _fireQuoteSentEmail path. NULL prev-status acts like a
        // transition from draft.
        if (operatorPressedSend && !override.__skipSentEmail) {
          void quoteService._fireQuoteSentEmail(created.id).catch((e) =>
            console.warn("[quotes/new] sent-email fire failed:", e),
          );
        }
        // Update the URL silently so a refresh doesn't create a duplicate.
        try {
          router.replace(
            { pathname: "/admin/quotes/new", query: { fromQuoteId: created.id } },
            undefined,
            { shallow: true },
          );
        } catch { /* ignore router edge cases */ }
        return created.id;
      }
    } catch (e: any) {
      toast({
        title: "Save failed",
        description: e?.message || "Try again",
        variant: "destructive",
      });
      return null;
    } finally {
      setSaving(false);
    }
  }, [buildPayload, clientName, companyId, company?.company_name, company?.slug, eventName, eventDate, quoteCurrencyCode, leadId, quoteId, quoteNumber, router, toast, user?.id, setupTimeError, fromQuoteId, deliveryDistance, distanceStatus, email, phone, servicePlan, guestCount, appliedChangeRequest]);

  // Auto-save: 1.5s debounced, only for active drafts with a name AND
  // an email. Audit (May 2026): the email check was on handleSaveDraft
  // only, so autosave silently created quote rows without an email
  // that then failed convertQuoteToOrder's gate later. Mirror the same
  // "no deal without email" rule here so we never persist a row the
  // pipeline can't process.
  const dirtyRef = useRef(false);
  // Keep the debounce cancellable so an explicit save cannot race a
  // pending timer created by an earlier render and write stale form data.
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPendingAutoSave = useCallback(() => {
    if (autoSaveTimerRef.current !== null) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
  }, []);
  // Audit fix (2026-07-02): internalNotes (the client-visible note,
  // quotes.notes) was missing from the dirty deps, so a note-only edit
  // never marked the form dirty and never autosaved - the note was
  // silently lost unless the operator clicked Save explicitly.
  useEffect(() => { dirtyRef.current = true; }, [menuItems, equipment, guestCount, surgePct, discountPct, discountFlat, deliveryFee, collectionFee, equipmentReturn, waiterServiceRequired, waiterCount, waiterDurationHours, waiterHourlyRate, validUntil, eventName, eventDate, venueAddress, driverPickupMode, driverPickupAddress, driverPickupLat, driverPickupLng, clientName, clientCompanyName, email, internalNotes]);
  useEffect(() => {
    if (status !== "draft") return;
    // Existing quotes are loaded asynchronously from ?fromQuoteId. A
    // background write during that hydration window can persist the
    // pre-hydration defaults over a field the operator just edited.
    // Existing quotes therefore save only through the explicit Save
    // button; brand-new drafts retain the debounced convenience save.
    if (fromQuoteId) return;
    if (!clientName) return;
    if (!email || !email.trim()) return;
    if (!customPickupReady) return;
    if (!dirtyRef.current) return;
    if (distanceStatus === "loading" || distanceStatus === "error" || distanceStatus === "review") return;
    // Don't autosave a quote with an invalid setup/start time - the
    // inline error already flags it; persistQuote would just toast.
    if (setupTimeError) return;
    cancelPendingAutoSave();
    const handle = setTimeout(() => {
      autoSaveTimerRef.current = null;
      dirtyRef.current = false;
      void persistQuote().then((id) => {
        if (!id) dirtyRef.current = true;
      });
    }, AUTOSAVE_DELAY_MS);
    autoSaveTimerRef.current = handle;
    return () => {
      clearTimeout(handle);
      if (autoSaveTimerRef.current === handle) autoSaveTimerRef.current = null;
    };
  }, [status, clientName, menuItems, equipment, guestCount, surgePct, discountPct, discountFlat, deliveryFee, collectionFee, equipmentReturn, waiterServiceRequired, waiterCount, waiterDurationHours, waiterHourlyRate, validUntil, eventName, eventDate, venueAddress, driverPickupMode, driverPickupAddress, driverPickupLat, driverPickupLng, customPickupReady, clientCompanyName, email, internalNotes, servicePlan, persistQuote, setupTimeError, cancelPendingAutoSave, fromQuoteId, distanceStatus]);

  const handleSaveDraft = async () => {
    // No deal without email - the follow-up engine, invoice flow,
    // amendment + cancellation workflows all assume an addressable
    // client. Gate Save draft on it too so we never persist a row
    // that fails the DB NOT NULL the moment it goes out.
    if (!email || !email.trim()) {
      revealSection(document.getElementById("quote-client-email"), true);
      toast({
        title: "Client email required",
        description: "Every quote needs a client email. The follow-up + invoice flows depend on it. No deal without one.",
        variant: "destructive",
      });
      return;
    }
    cancelPendingAutoSave();
    dirtyRef.current = false;
    const id = await persistQuote({ status: "draft" });
    if (!id) dirtyRef.current = true;
    // persistQuote refuses to downgrade an accepted quote, so don't
    // tell the operator it became a draft when it didn't.
    if (id) toast({ title: status === "accepted" ? "Saved - quote stays accepted" : "Saved as draft" });
  };

  // Phase 3 #1: allergen gate. Sending a quote with menu items whose
  // allergens have never been reviewed sends the kitchen blind;
  // there's no signed-off statement of what's in each dish. We block
  // the send until either the staffer goes back and reviews the
  // flagged items, or explicitly accepts the risk. The detection
  // (line.menu_item_id set + line.allergensReviewedAt null) reuses
  // the data threaded through from Phase 2 #7.
  const unreviewedAllergenLines = useMemo(() => {
    return menuItems.filter(
      (l) => !!l.menu_item_id && !l.allergensReviewedAt,
    );
  }, [menuItems]);

  // TIGHTEN I.66 (2026-06-01): Save & Send now goes through a
  // preview dialog so the operator sees and can edit the email body
  // BEFORE it goes to the client. Bobby flagged that "this popup
  // dialogue is cool, but I have no idea what I'm sending to the
  // client. I need to see and be able to edit." Previously the flow
  // was: click Save & Send -> allergens check -> instant email fire
  // (no chance to review or edit). Now: click Save & Send ->
  // allergens check -> persist quote WITHOUT auto-firing the email
  // -> open QuoteSendDialog (existing component that's used on
  // /admin/quotes index but wasn't wired to the edit page) ->
  // operator reviews + edits subject + body -> dialog confirms +
  // sends + stamps sent_at + status='sent'.
  const [sendDialogQuote, setSendDialogQuote] = useState<any | null>(null);

  const handleSend = async (opts: { bypassAllergenGate?: boolean } = {}) => {
    if (!email || !email.trim()) {
      revealSection(document.getElementById("quote-client-email"), true);
      toast({
        title: "Client email required",
        description: "No deal without an email. The follow-up + invoice + reminder flows depend on it.",
        variant: "destructive",
      });
      return;
    }
    // Acceptance converts the quote into an order, and orders require an
    // event date, guest count and venue. Sending without them let the
    // client accept, but conversion then refused - no order, no deposit
    // invoice, no payment email.
    const missingForOrder = [
      !eventDate && "event date",
      !(Number(guestCount) > 0) && "guest count",
      !venueAddress.trim() && "venue address",
    ].filter(Boolean) as string[];
    if (missingForOrder.length > 0) {
      revealSection(document.getElementById("quote-client-event"), true);
      toast({
        title: `Add the ${missingForOrder.join(", ")}`,
        description: "The client can't accept and pay until the quote has an event date, guest count and venue address.",
        variant: "destructive",
      });
      return;
    }
    if (computed.total <= 0) {
      revealSection(document.getElementById("quote-menu-items"), true);
      toast({ title: "Add at least one priced line", variant: "destructive" });
      return;
    }
    if (!opts.bypassAllergenGate) {
      // Recheck at send time: a catalogue review can change while this form
      // remains open, and saved quote lines do not contain that timestamp.
      const menuIds = [...new Set(menuItems.map((line) => line.menu_item_id).filter(Boolean))] as string[];
      if (companyId && menuIds.length) {
        const { data: reviews, error: reviewError } = await supabase
          .from("menu_items")
          .select("id, allergens_reviewed_at")
          .eq("company_id", companyId)
          .in("id", menuIds);
        if (reviewError) {
          toast({ title: "Could not verify allergen reviews", variant: "destructive" });
          return;
        }
        const reviewedAt = new Map((reviews ?? []).map((item) => [item.id, item.allergens_reviewed_at]));
        setMenuItems((lines) => lines.map((line) => ({
          ...line,
          allergensReviewedAt: line.menu_item_id ? reviewedAt.get(line.menu_item_id) ?? null : null,
        })));
        if (menuItems.some((line) => line.menu_item_id && !reviewedAt.get(line.menu_item_id))) {
          setAllergenGateOpen(true);
          return;
        }
      } else if (unreviewedAllergenLines.length > 0) {
        setAllergenGateOpen(true);
        return;
      }
    }
    setSending(true);
    try {
      const contentChangedForSend = quoteContentHasChanged();
      cancelPendingAutoSave();
      dirtyRef.current = false;
      // Persist the latest edits but DON'T auto-fire the email -
      // the preview dialog will fire it when the operator confirms.
      const id = await persistQuote({
        __skipSentEmail: true,
        __contentChanged: contentChangedForSend,
      });
      if (!id) dirtyRef.current = true;
      if (id) {
        // Open the preview-and-edit dialog with the current quote
        // state. The dialog resolves the template, lets the operator
        // edit subject + body, and posts to /api/send-email with the
        // operator's content verbatim on confirm.
        // TIGHTEN I.111: also pull the persisted public_token so the
        // dialog can embed the /q/{token} client view link in the
        // email body. Previously omitted, so the email had no clickable
        // link - just a PDF attachment.
        let publicToken: string | null = null;
        try {
          const { data: row } = await supabase
            .from("quotes")
            .select("public_token")
            .eq("id", id)
            .maybeSingle();
          publicToken = (row as any)?.public_token ?? null;
        } catch {
          /* leave null - dialog will render fallback body without link */
        }
        setSendDialogQuote({
          id,
          quote_number: quoteNumber || id,
          client_name: clientName || null,
          client_company_name: clientCompanyName.trim() || null,
          client_email: email,
          total: computed.total,
          total_amount: computed.total,
          currency: quoteCurrencyCode,
          event_name: eventName || null,
          quote_name: eventName || "Untitled",
          user_id: user?.id || null,
          public_token: publicToken,
          // TIGHTEN I.128 (2026-06-03): pass the live guest count +
          // event date so the email body can render "30 guests on
          // 6 June" rather than the stale figure the template alone
          // would carry. Also forward is_converted so the body copy
          // switches to "I've updated your booking" when the quote
          // already has a linked order.
          guest_count: guestCount,
          event_date: eventDate || null,
          is_converted: isConvertedQuote,
          // `status` here is still the PRE-send value (persistQuote above
          // flips it to 'sent' but the closure keeps the old value), so a
          // non-draft status means this quote was already sent before ->
          // use the "Revised quote" template, not "Quote just sent".
          already_sent: !!status && status !== "draft",
          content_changed: contentChangedForSend,
        });
      }
    } finally {
      setSending(false);
    }
  };

  // ── UI helpers ────────────────────────────────────────────────────
  const validityDays = useMemo(() => {
    if (!validUntil) return null;
    // Whole-day diff anchored on the tenant-local calendar date
    // (todayISO -> toLocalISO). The previous now-vs-UTC-midnight math
    // could be a day off around midnight in non-UTC timezones.
    const ms = new Date(validUntil).getTime() - new Date(todayISO()).getTime();
    return Math.round(ms / (1000 * 60 * 60 * 24));
  }, [validUntil]);

  const dirty = !savedAt || dirtyRef.current;

  // Shared price breakdown - rendered identically in the Running total
  // card AND the sticky action bar popover so the two surfaces can never
  // disagree (money must sum + agree everywhere). Pure render helper.
  const renderTotalsBreakdown = () => {
    const incVat = pricingIncludesVat;
    const hasLineDiscounts = computed.lineDiscounts > 0;
    const itemsLabel = incVat ? "Items (incl VAT)" : "Items";
    return (
      <>
        {hasLineDiscounts ? (
          <>
            <Row label={`${itemsLabel} (gross)`} value={fmtR(computed.itemsGross)} />
            <Row label="Line discounts" value={`- ${fmtR(computed.lineDiscounts)}`} tone="discount" />
            <Row label={`${itemsLabel} (net of line discount)`} value={fmtR(computed.itemsNet)} muted />
          </>
        ) : (
          <Row label={itemsLabel} value={fmtR(computed.itemsNet)} />
        )}
        {computed.surge !== 0 && (
          <Row label={`Surge (+${surgePct}%)`} value={`+ ${fmtR(computed.surge)}`} tone="warm" />
        )}
        {computed.pctDiscount > 0 && (
          <Row label={`Discount (-${discountPct}%)`} value={`- ${fmtR(computed.pctDiscount)}`} tone="discount" />
        )}
        {computed.flatDiscount > 0 && (
          <Row label="Flat discount" value={`- ${fmtR(computed.flatDiscount)}`} tone="discount" />
        )}
        <Row
          label={
            deliveryFeeOverridden || deliveryDistance === 0
              ? "Delivery"
              : `Delivery (${deliveryDistance.toFixed(1)}km × 2 @ ${quoteCurrencySymbol}${deliveryCostPerKm}/km)`
          }
          value={fmtR(deliveryFee)}
          muted
        />
        {computed.collectionFee > 0 && (
          <Row
            label={
              collectionFeeOverridden || collectionDistance === 0
                ? "Collection"
              : `Collection (${collectionDistance.toFixed(1)}km × 2 @ ${quoteCurrencySymbol}${collectionCostPerKm}/km)`
            }
            value={fmtR(computed.collectionFee)}
            muted
          />
        )}
        {computed.waiterTotalFee > 0 && (
          <Row label={`Waiter service (${waiterCount} × ${waiterDurationHours}h)`} value={fmtR(computed.waiterTotalFee)} muted />
        )}
        <div className="my-1 border-t border-slate-200" />
        {incVat ? (
          <Row label="Subtotal (incl VAT)" value={fmtR(computed.total)} />
        ) : (
          <>
            <Row label="Subtotal" value={fmtR(computed.subtotal)} />
            <Row label={`VAT (${(taxRate * 100).toFixed(0)}%)`} value={fmtR(computed.tax)} muted />
          </>
        )}
        <div className="my-1 border-t border-slate-200" />
        <Row label={`Total${pricingIncludesVat || taxRate > 0 ? " incl. VAT" : ""}`} value={fmtR(computed.total)} tone="bold" />
        {incVat && computed.tax > 0 && (
          <p className="text-[11px] text-slate-500 text-right pt-1">
            Includes VAT ({(taxRate * 100).toFixed(0)}%) of {fmtR(computed.tax)}
          </p>
        )}
      </>
    );
  };

  // ── Render ────────────────────────────────────────────────────────
  return (
    <>
      <NoIndexMeta />
      <Head>
        <title>{`${quoteNumber ? `${quoteNumber} - Quote` : "New quote"} - CateringMS`}</title>
      </Head>

      <AdminNav />

      <div className="admin-page-shell">
        {/* pt-24/lg:pt-16 on the shell clears the pinned action bar
            below - the bar is fixed to the viewport, so without the
            extra top padding the header renders underneath it. */}
        <PortalShell className="min-h-0 bg-transparent dark:bg-transparent pt-24 lg:pt-16">
          {/* Pinned action bar (Raj, 2026-06-25): the live quote total +
              Save buttons stay in view as the operator scrolls a long
              quote. MUST be `fixed` not `sticky` - the page wrapper's
              overflow-x-hidden makes it a scroll container, which breaks
              position:sticky (the bar just scrolled away). Fixed pins to
              the viewport regardless. Sits below the mobile nav (top-14)
              and flush at the top on desktop (lg:top-0, aligned to the
              content via lg:pl-72). The PortalShell above carries extra
              top padding (pt-24/lg:pt-16) to clear it. Tapping the total
              drops the same price breakdown as the Running total card
              (shared renderTotalsBreakdown). */}
          <div className="fixed left-0 right-0 top-14 lg:top-0 z-30 lg:pl-72 xl:pl-80 px-4 pt-2">
            <div className="relative">
              <div className="rounded-xl border border-slate-200 bg-white/95 backdrop-blur shadow-lg px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setBreakdownOpen((v) => !v)}
                  className="flex items-center gap-2 min-w-0 text-left"
                >
                  <span className="p-2 rounded-lg bg-gradient-to-br from-brand-primary to-brand-secondary flex-shrink-0">
                    <Banknote className="w-4 h-4 text-white" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[11px] text-slate-500 leading-tight">
                      Quote total{pricingIncludesVat || taxRate > 0 ? " incl. VAT" : ""} · tap for breakdown
                    </span>
                    <span className="flex items-center gap-1 font-bold text-lg text-slate-900 leading-tight">
                      {fmtR(computed.total)}
                      {breakdownOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                    </span>
                  </span>
                </button>
                <label className="flex items-center gap-2 flex-shrink-0 rounded-lg bg-brand-primary/5 px-2.5 py-1.5 border border-brand-primary/15">
                  <span className="text-[11px] leading-tight text-slate-600 whitespace-nowrap">
                    <span className="block font-semibold text-slate-800">First payment</span>
                    <span className="hidden sm:block">client pays now</span>
                  </span>
                  <span className="relative">
                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">{quoteCurrencySymbol}</span>
                    <Input
                      type="number"
                      min={computed.total > 0 ? 0.01 : 0}
                      max={computed.total}
                      step="0.01"
                      value={firstPaymentAmount}
                      onChange={(e) => {
                        const value = e.currentTarget.value;
                        if (value === "") {
                          setInitialPaymentAmountOverride(null);
                          return;
                        }
                        const parsed = Number(value);
                        if (Number.isFinite(parsed)) setInitialPaymentAmountOverride(parsed);
                      }}
                      onBlur={() => {
                        if (initialPaymentAmountOverride != null) {
                          setInitialPaymentAmountOverride(firstPaymentAmount);
                        }
                      }}
                      aria-label="First payment amount requested from the client"
                      className="h-9 w-24 sm:w-32 pl-6 text-sm font-semibold tabular-nums"
                    />
                  </span>
                  {/* Show what share of the total this is, so a first
                      payment that silently equals the whole total ("pay in
                      full") is visible, with a one-click way back to the
                      deposit %. */}
                  {computed.total > 0 && (
                    <span className="text-[11px] leading-tight whitespace-nowrap">
                      <span className={`block font-semibold tabular-nums ${firstPaymentAmount >= computed.total - 0.01 ? "text-amber-700" : "text-slate-600"}`}>
                        {firstPaymentAmount >= computed.total - 0.01
                          ? "Full payment"
                          : `${Math.round((firstPaymentAmount / computed.total) * 100)}% of total`}
                      </span>
                      {initialPaymentAmountOverride != null && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            setInitialPaymentAmountOverride(null);
                          }}
                          className="block text-brand-primary hover:underline"
                        >
                          Reset to {depositPercent > 0 ? depositPercent : 50}%
                        </button>
                      )}
                      {initialPaymentAmountOverride == null && savedFirstPaymentAmount != null
                        && Math.abs(savedFirstPaymentAmount - firstPaymentAmount) > 0.01 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            setInitialPaymentAmountOverride(savedFirstPaymentAmount);
                            setSavedFirstPaymentAmount(null);
                          }}
                          title="This quote was saved with a different first payment. It now uses the deposit %."
                          className="block text-slate-500 hover:text-brand-primary hover:underline"
                        >
                          Keep saved {fmtR(savedFirstPaymentAmount)}
                        </button>
                      )}
                    </span>
                  )}
                </label>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleSaveDraft}
                    disabled={saving || !clientName || !!setupTimeError}
                  >
                    {saving ? <Loader2 className="w-4 h-4 sm:mr-2 animate-spin" /> : <Save className="w-4 h-4 sm:mr-2" />}
                    <span className="hidden sm:inline">
                      {isConvertedQuote || status === "accepted" ? "Save" : "Save draft"}
                    </span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleSend()}
                    disabled={sending || saving || computed.total <= 0 || !email || !!setupTimeError}
                    className="bg-brand-primary"
                  >
                    {sending ? <Loader2 className="w-4 h-4 sm:mr-2 animate-spin" /> : <Send className="w-4 h-4 sm:mr-2" />}
                    <span className="hidden sm:inline">{isConvertedQuote ? "Save & Notify" : "Save & Send"}</span>
                  </Button>
                </div>
              </div>
              {breakdownOpen && (
                <div className="absolute left-0 top-full mt-2 w-full max-w-sm rounded-xl border border-slate-200 bg-white/95 backdrop-blur shadow-2xl p-4 space-y-1.5 text-sm max-h-[55vh] overflow-y-auto z-10">
                  <div className="flex items-center justify-between mb-1">
                    <p className="font-semibold text-slate-900">Why this price</p>
                    <button
                      type="button"
                      onClick={() => setBreakdownOpen(false)}
                      className="text-slate-400 hover:text-slate-600"
                      aria-label="Close breakdown"
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                  </div>
                  {renderTotalsBreakdown()}
                </div>
              )}
            </div>
          </div>

          {/* Command-centre hero band: dark slate washed in the
              tenant's brand colours. Subtitle carries the live save
              state; chips show the live total, guests and validity
              from the form state itself (no extra queries). */}
          <ImportReadinessBanner quoteId={quoteId || undefined} menuIds={menuItems.map((item) => item.menu_item_id).filter(Boolean)} />
          <PortalHeader
            variant="hero"
            title={quoteId ? "Edit Quote" : "Create Quote"}
            icon={Banknote}
            subtitle={
              <span className="flex items-center gap-2 flex-wrap">
                {quoteNumber && (
                  <span className="font-mono text-white">{quoteNumber}</span>
                )}
                {status !== "draft" && (
                  <Badge className="bg-white/10 text-white border-white/20 capitalize">{status}</Badge>
                )}
                {savedAt && (
                  <span className="inline-flex items-center gap-1 text-emerald-300 text-xs">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Saved {savedAt.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}
                  </span>
                )}
                {saving && (
                  <span className="inline-flex items-center gap-1 text-slate-300 text-xs">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...
                  </span>
                )}
                {dirty && !saving && status === "draft" && (
                  <span className="text-xs text-amber-300">Unsaved changes</span>
                )}
              </span>
            }
            meta={
              <>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {fmtR(computed.total)} total
                </span>
                {guestCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                    {guestCount} guest{guestCount === 1 ? "" : "s"}
                  </span>
                )}
                {validityDays !== null && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                    {validityDays < 0
                      ? `Expired ${Math.abs(validityDays)}d ago`
                      : `Expires in ${validityDays}d`}
                  </span>
                )}
              </>
            }
            actions={
              <>
                <Link href={withSlug("/admin/quotes")}>
                  <Button variant="ghost" className="h-11 w-11 px-0 text-sm sm:h-9 sm:w-auto sm:px-3" aria-label="Back to quotes" title="Back to quotes">
                    <ArrowLeft className="h-4 w-4 sm:mr-2" />
                    <span className="sr-only sm:not-sr-only">Back to Quotes</span>
                  </Button>
                </Link>
                {/* Client preview hidden for now (Raj, 2026-06-25): no
                    toggle button, the preview card below never renders
                    because previewOpen stays false. Kept in place so it
                    can be switched back on later without rebuilding it. */}
                {/* TIGHTEN I.120: when the quote already has a linked
                    order, the operator's intent is "update the order".
                    Save = mirror without notifying; Save & Notify =
                    mirror + send a "your booking has been updated"
                    email. Original Save draft / Save & Send labels stay
                    for non-converted quotes. */}
                {isConvertedQuote ? (
                  <>
                    <div className="flex items-center gap-1">
                      <Button variant="outline" className="h-11 w-11 px-0 sm:h-9 sm:w-auto sm:px-3" aria-label="Save quote" title="Save quote" onClick={handleSaveDraft} disabled={saving || !clientName || !!setupTimeError}>
                        <Save className="h-4 w-4 sm:mr-2" />
                        <span className="sr-only sm:not-sr-only">Save</span>
                      </Button>
                      <InfoTooltip content={"Save your changes to the quote and mirror them straight to the linked order. Re-plans kitchen prep, re-syncs equipment bookings, recalculates balance due. No email goes out - use Save & Notify for that."} />
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        onClick={() => handleSend()}
                        aria-label="Save and notify client"
                        title="Save and notify client"
                        className="h-11 w-11 px-0 sm:h-9 sm:w-auto sm:px-3 sm:bg-brand-primary"
                        disabled={sending || saving || computed.total <= 0 || !email || !!setupTimeError}
                      >
                        {sending ? <Loader2 className="h-4 w-4 animate-spin sm:mr-2" /> : <Send className="h-4 w-4 sm:mr-2" />}
                        <span className="sr-only sm:not-sr-only">Save &amp; Notify</span>
                      </Button>
                      <InfoTooltip content={"Save + mirror to the order AND email the client a 'your booking has been updated' message with a link to the live order page.\n\nThe client doesn't need to re-accept - the booking is already confirmed."} />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-1">
                      <Button variant="outline" className="h-11 w-11 px-0 sm:h-9 sm:w-auto sm:px-3" aria-label={status === "accepted" ? "Save quote" : "Save quote draft"} title={status === "accepted" ? "Save quote" : "Save quote draft"} onClick={handleSaveDraft} disabled={saving || !clientName || !!setupTimeError}>
                        <Save className="h-4 w-4 sm:mr-2" />
                        <span className="sr-only sm:not-sr-only">{status === "accepted" ? "Save" : "Save draft"}</span>
                      </Button>
                      {/* Accepted-but-unconverted: Save keeps the
                          acceptance (the operator is usually here to fix
                          a missing field like guest count before
                          converting). Save & Send is the explicit
                          "revise and ask the client to re-accept" path. */}
                      <InfoTooltip content={status === "accepted"
                        ? "Save your changes and keep the quote accepted - the client does not need to re-accept. Use this to fill in a missing field (e.g. guest count) before converting to an order.\n\nUse Save & Send instead if the pricing changed and the client must re-accept."
                        : "Save current state of the quote with status = 'draft'. The client doesn't get an email and the quote doesn't appear on their portal. It's parked privately for you to come back to.\n\nGreat when you're partway through and need to step away."} />
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        onClick={() => handleSend()}
                        aria-label="Save and send quote"
                        title="Save and send quote"
                        className="h-11 w-11 px-0 sm:h-9 sm:w-auto sm:px-3 sm:bg-brand-primary"
                        disabled={sending || saving || computed.total <= 0 || !email || !!setupTimeError}
                      >
                        {sending ? <Loader2 className="h-4 w-4 animate-spin sm:mr-2" /> : <Send className="h-4 w-4 sm:mr-2" />}
                        <span className="sr-only sm:not-sr-only">Save &amp; Send</span>
                      </Button>
                      <InfoTooltip content={"Save the quote with status = 'sent', generate a public link, and email the client a branded message with a 'View Quote' button.\n\nThe quote shows up on their portal too. Disabled until the client has an email + the total is greater than zero.\n\nResending an already-sent quote sends a fresh email. The client gets a 'we've updated your quote' message."} />
                    </div>
                  </>
                )}
              </>
            }
          />

          <PageWorkbench />

          {/* Context banners - moved out of the old ad-hoc header block,
              same conditions + copy. empty:hidden collapses the wrapper
              (and its margin) when no banner is active. */}
          <div className="mb-6 space-y-2 empty:hidden">
                {/* Live-order warning (2026-07-04): a converted quote IS
                    a live order. Editing it mirrors straight onto that
                    order. This was only surfaced once the operator toggled
                    "revise" mode; drivers/admins kept editing the booking
                    thinking they were on a fresh quote. Always-on, top of
                    the form, unmissable. */}
                {isConvertedQuote && (
                  <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-sm text-amber-900 flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 mt-0.5 flex-shrink-0 text-amber-600" />
                    <div>
                      <strong className="font-semibold">
                        This is a live order{linkedOrderNumber ? ` (${linkedOrderNumber})` : ""}, not a fresh quote.
                      </strong>{" "}
                      Any change you save here updates the booking itself, re-plans kitchen prep and re-syncs equipment.
                      To book a <strong>separate event</strong> for this client, go to <em>Quotes → New Quote</em> and start a new one.
                      {linkedOrderId && (
                        <>
                          {" "}
                          <a
                            href={withSlug(`/admin/orders?orderId=${linkedOrderId}`)}
                            className="underline font-medium whitespace-nowrap"
                          >
                            Open order
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                )}
                {/* Hydrate-failure banner: the quote being edited did
                    NOT load. Everything below is a blank form, so stop
                    the operator before they retype (and duplicate) it. */}
                {hydrateError && (
                  <div className="p-3 rounded-md border border-rose-200 bg-rose-50 text-xs text-rose-900 max-w-xl flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                    <div className="flex-1">
                      <strong className="font-semibold block">Couldn't load the quote you're editing.</strong>
                      <span>{hydrateError}</span>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => setHydrateRetryTick((n) => n + 1)}>
                      Retry
                    </Button>
                  </div>
                )}
                {/* Wave 14 audit + TIGHTEN I.120: banner copy reflects
                    what actually happens. Pre-acceptance revisions
                    reset the public lifecycle and email the client.
                    Converted quotes (linked order live) mirror to the
                    order without re-acceptance - the client already
                    accepted and owns the order page now. */}
                {appliedChangeRequest && (
                  <div className="p-2.5 rounded-md border border-brand-primary/30 bg-brand-primary/10 text-xs text-brand-primary max-w-xl space-y-1">
                    <strong className="font-semibold">Loaded the client's requested changes.</strong>{" "}
                    The date, guests, venue, and items below now reflect what the client asked for. Review the pricing (and re-pick the venue if the address changed, so delivery/collection recompute), then Save &amp; Send to return the updated quote. This marks the change request as addressed.
                    {appliedChangeRequest.message && (
                      <p className="text-slate-700">
                        <strong>Client note:</strong> {appliedChangeRequest.message}
                      </p>
                    )}
                    {appliedChangeRequest.servicePlanSummary && <p className="text-slate-700"><strong>Requested serving times:</strong> {appliedChangeRequest.servicePlanSummary}. Review and edit both sittings below. Your saved plan is carried into the updated quote.</p>}
                  </div>
                )}
                {isRevisingNonDraft && (
                  <div className="p-2.5 rounded-md border border-brand-primary/20 bg-brand-primary/10 text-xs text-brand-primary max-w-xl">
                    {isConvertedQuote ? (
                      <>
                        <strong className="font-semibold">Editing the booking behind {linkedOrderNumber ? `order ${linkedOrderNumber}` : "the linked order"}.</strong>{" "}
                        Save mirrors your changes (date, guests, menu, totals) straight to the order, re-plans kitchen prep, re-syncs equipment bookings, and updates the client's order page. No re-acceptance, no new invoice, and no email to the client unless you use Save & Notify.
                      </>
                    ) : (
                      <>
                        <strong className="font-semibold">Revising a {status === "accepted" ? "previously-accepted" : "sent"} quote.</strong>{" "}
                        Save &amp; Send will email the updated version to {email || "the client"}, reset the public link to "awaiting your response", and mark any pending change requests as addressed.
                      </>
                    )}
                  </div>
                )}
                {/* Wave 12 audit: stale-totals warning. Customer-facing
                    /q/[token] reads quote.subtotal / tax_amount / total
                    directly from the row. If the live recompute drifts
                    away from the persisted figure (e.g. the items were
                    edited under a different VAT mode, or pricing
                    convention flipped on the company), the public view
                    keeps showing the stale number until the operator
                    saves. Surface it inline so the operator knows. */}
                {quoteId && persistedTotalAtLoad !== null && Math.abs((computed.total || 0) - persistedTotalAtLoad) > 0.01 && (
                  <div className="p-2.5 rounded-md border border-amber-200 bg-amber-50 text-xs text-amber-900 max-w-xl">
                    <strong className="font-semibold">Totals out of sync.</strong>{" "}
                    The live total is <span className="font-mono">{quoteCurrencySymbol}{computed.total.toFixed(2)}</span>,
                    but the customer-facing quote still shows the saved <span className="font-mono">{quoteCurrencySymbol}{persistedTotalAtLoad.toFixed(2)}</span>.
                    {/* Wave 15 audit: when revising a non-draft quote,
                        Save draft alone leaves accepted_at intact and
                        the customer would see "accepted" with new
                        higher numbers - broken state. Steer the
                        operator to Save & Send so the public
                        lifecycle resets in step with the totals. */}
                    {isRevisingNonDraft
                      ? <> Hit <em>Save &amp; Send</em> to push the new numbers and email the client.</>
                      : <> Hit <em>Save draft</em> to refresh the public view.</>}
                  </div>
                )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left column: form */}
            <div
              className="lg:col-span-2 space-y-6"
              onFocusCapture={() => { if (fromQuoteId) quoteUserEditedRef.current = true; }}
              onChangeCapture={() => { if (fromQuoteId) quoteUserEditedRef.current = true; }}
            >
              {/* Client + Event */}
              <Card collapsible defaultOpen={true} collapseLabel="Client + event" id="quote-client-event">
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-brand-primary" />
                    Client + event
                  </CardTitle>
                  <CardDescription>
                    Start typing, we'll match against existing clients, leads and past quotes.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <CustomerIdentityFields contactName={clientName} companyName={clientCompanyName} onContactNameChange={handleClientNameChange} onCompanyNameChange={setClientCompanyName} idPrefix="quote-client" contactInput={<ClientTypeahead
                      id="quote-client-contact-name"
                      companyId={companyId}
                      value={clientName}
                      onChange={handleClientNameChange}
                      onPick={handleClientPick}
                      placeholder="Search contacts or companies, or type a name"
                    />} />
                  <div className="max-w-sm">
                    <Label className="text-xs">Currency for this quote</Label>
                    <select
                      value={quoteCurrencyOverride || ""}
                      onChange={(e) => setQuoteCurrencyOverride(asCurrencyCode(e.target.value))}
                      className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
                    >
                      <option value="">Company default ({tenantCurrency.code})</option>
                      {Object.entries(CURRENCY_CONFIG).map(([code, config]) => (
                        <option key={code} value={code}>{code} - {config.name}</option>
                      ))}
                    </select>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {clientSnapshot?.preferred_currency
                        ? `Client preference: ${clientSnapshot.preferred_currency}. This quote keeps its saved currency after acceptance.`
                        : "Uses the company default unless you choose a currency for this quote."}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="quote-client-email" className="text-xs flex items-center gap-1"><Mail className="w-3 h-3" /> Email</Label>
                      <Input id="quote-client-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="client@example.com" />
                    </div>
                    <div>
                      <Label className="text-xs flex items-center gap-1"><Phone className="w-3 h-3" /> Phone</Label>
                      <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+27 ..." />
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="text-xs">
                        Event name / type
                        <span className="ml-1 text-[10px] text-slate-500 font-normal">- shows up in the client's email subject + dashboards</span>
                      </Label>
                      <Input
                        value={eventName}
                        onChange={(e) => setEventName(e.target.value)}
                        placeholder="Untitled - e.g. Bobby's 40th braai, Sarah & James wedding"
                      />
                    </div>
                    <div>
                      <Label className="text-xs flex items-center gap-1"><Calendar className="w-3 h-3" /> Event date</Label>
                      <Input
                        type="date"
                        value={eventDate}
                        onChange={(e) => {
                          const nextDate = e.target.value;
                          quoteUserEditedRef.current = true;
                          eventDateRef.current = nextDate;
                          setEventDate(nextDate);
                        }}
                      />
                      {(eventCapacityChecking || eventCapacity) && (
                        <div
                          className={`mt-2 flex items-start gap-1.5 rounded-md border px-2.5 py-2 text-[11px] ${
                            eventCapacityChecking
                              ? "border-slate-200 bg-slate-50 text-slate-600"
                              : eventCapacity?.status === "over_capacity"
                                ? "border-rose-200 bg-rose-50 text-rose-800"
                                : eventCapacity?.status === "at_capacity"
                                  ? "border-amber-200 bg-amber-50 text-amber-800"
                                  : (eventCapacity?.bookedOrders || 0) + (eventCapacity?.openQuotes || 0) > 0
                                    ? "border-amber-200 bg-amber-50 text-amber-800"
                                    : "border-brand-primary/20 bg-brand-primary/10 text-brand-primary"
                          }`}
                        >
                          {eventCapacityChecking ? (
                            <Loader2 className="mt-0.5 h-3.5 w-3.5 animate-spin shrink-0" />
                          ) : eventCapacity?.status !== "available" ? (
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <Calendar className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>
                            {eventCapacityChecking
                              ? "Checking diary capacity for this date..."
                              : eventCapacity?.status === "over_capacity"
                                ? `Over capacity: ${eventCapacity.limitReasons.join("; ")}. Admin can still save/send, but the public accept button will block until capacity is freed, the quote changes, or the cap is raised.`
                                : eventCapacity?.status === "at_capacity"
                                  ? `At capacity: ${eventCapacity.bookedOrders} of ${eventCapacity.maxConcurrentEvents} confirmed events booked${eventCapacity.maxKitchenLoadPerDay ? `; kitchen load ${eventCapacity.projectedKitchenLoad}/${eventCapacity.maxKitchenLoadPerDay}` : ""}${eventCapacity.maxGuestsPerEvent ? `; this quote ${eventCapacity.candidateGuests}/${eventCapacity.maxGuestsPerEvent} guests` : ""}. Send only if admin is deliberately using the remaining capacity.`
                                  : (eventCapacity?.bookedOrders || 0) + (eventCapacity?.openQuotes || 0) > 0
                                    ? `${eventCapacity?.bookedOrders || 0} confirmed event${(eventCapacity?.bookedOrders || 0) === 1 ? "" : "s"} and ${eventCapacity?.openQuotes || 0} open quote${(eventCapacity?.openQuotes || 0) === 1 ? "" : "s"} on this date. ${eventCapacity?.remainingSlots || 0} event slot${(eventCapacity?.remainingSlots || 0) === 1 ? "" : "s"} left; booked guests ${eventCapacity?.bookedGuests || 0}${eventCapacity?.maxKitchenLoadPerDay ? `/${eventCapacity.maxKitchenLoadPerDay} kitchen capacity` : ""}.`
                                    : `Open date: no confirmed events or open quotes found. Max is ${eventCapacity?.maxConcurrentEvents || 0} event${(eventCapacity?.maxConcurrentEvents || 0) === 1 ? "" : "s"} for the day${eventCapacity?.maxKitchenLoadPerDay ? ` and ${eventCapacity.maxKitchenLoadPerDay} kitchen guest-units` : ""}.`}
                          </span>
                        </div>
                      )}
                    </div>
                    <div>
                      <Label className="text-xs flex items-center gap-1">
                        Start time (optional)
                        <InfoTooltip content={"Time the event begins for guests, e.g. 17:00 for an evening function.\n\nThis is the moment the food + service has to be ready. The team's setup / arrival time is worked out automatically from this (start time minus your delivery buffer)."} />
                      </Label>
                      <Input
                        type="time"
                        value={eventTime}
                        onChange={(e) => {
                          // Setup time is now derived, not editable. A legacy
                          // quote can still carry a manually saved setup time;
                          // retaining it after a start-time change can make it
                          // invalid while leaving the field hidden, trapping
                          // the operator behind a disabled Save button.
                          setEventTime(e.target.value);
                          setServicePlan(previous => previous?.map((s,index) => index === 0 ? {...s,serviceTime:e.target.value} : s) || null);
                          setSetupTime("");
                        }}
                      />
                    </div>
                    {/* Setup / delivery time field hidden (Raj,
                        2026-06-25): no manual selection, no error. The
                        setup time auto-derives from the start time minus
                        the delivery buffer in buildPayload (setup_time:
                        setupTime || suggestedSetupTime). */}
                    <div>
                      <Label className="text-xs flex items-center gap-1"><Users className="w-3 h-3" /> Guest count</Label>
                      <Input
                        type="number"
                        min={0}
                        value={guestCount || ""}
                        onChange={(e) => setGuestCount(safeNum(e.target.value))}
                        placeholder="60"
                      />
                    </div>
                    <div>
                      <Label className="text-xs flex items-center gap-1"><Clock className="w-3 h-3" /> Valid until</Label>
                      <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
                      {validityDays !== null && (
                        <p className={`text-[11px] mt-1 ${validityDays < 0 ? "text-rose-600" : validityDays <= 7 ? "text-amber-600" : "text-slate-500"}`}>
                          {validityDays < 0
                            ? `Expired ${Math.abs(validityDays)}d ago`
                            : `Expires in ${validityDays}d`}
                        </p>
                      )}
                    </div>
                  </div>
                  <div>
                    <Label className="text-xs flex items-center gap-1"><MapPin className="w-3 h-3" /> Primary venue / first delivery address</Label>
                    <AddressAutocomplete
                      value={venueAddress}
                      placeholder="Search for the main event address..."
                      countryCode="za"
                      onChange={(pick) => {
                        setVenueAddress(pick.address);
                        setVenueLat(pick.lat);
                        setVenueLng(pick.lng);
                      }}
                    />
                    <p className="mt-1 text-xs text-slate-500">Used as the booking's main address. Sitting locations inherit it unless you choose a separate address. Sitting route fees roll up into the one client total.</p>
                  </div>
                  {leadRequestedLocations.length > 0 && <div className="rounded-md border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
                    <p className="font-semibold">The client requested additional sitting locations</p>
                    <ul className="mt-1 list-inside list-disc text-xs text-sky-900">
                      {leadRequestedLocations.map((location, index) => <li key={`${location.venueAddress}-${index}`}>{location.venueName ? `${location.venueName} — ` : ""}{location.venueAddress}{location.guestCount != null ? ` · ${location.guestCount} guests` : ""}{location.serviceTime ? ` · ${location.serviceTime}` : ""}</li>)}
                    </ul>
                    <p className="mt-2 text-xs text-sky-900">Use the client’s requested guest split and times as a starting plan. Review every location and pick map suggestions before sending.</p>
                    <Button type="button" variant="outline" className="mt-2" disabled={!!linkedOrderId || saving || guestCount < 1} onClick={() => {
                      const plan = buildRequestedSittingPlan({ totalGuests: guestCount, mainVenueAddress: venueAddress, mainServiceTime: eventTime, locations: leadRequestedLocations });
                      if ("error" in plan) {
                        toast({ title: "Review the sitting plan", description: plan.error, variant: "destructive" });
                        return;
                      }
                      if (!venueAddress.trim()) setVenueAddress(plan.primaryVenueAddress);
                      setServicePlan(plan.sittings.map(sitting => ({ ...sitting, venueLat: null, venueLng: null })));
                      setEventTime(plan.sittings[0]?.serviceTime || "");
                      setSetupTime("");
                    }}>Use locations, guest split &amp; times</Button>
                  </div>}
                  <AdminServicePlanEditor
                    value={servicePlan || [{guestCount,serviceTime:eventTime}]}
                    totalGuests={guestCount}
                    defaultVenueAddress={venueAddress}
                    menuItems={menuItems.filter(line => line.name).map(line => ({ name: line.name, serviceSittingSequence: line.service_sitting_sequence }))}
                    equipmentItems={equipment.filter(line => line.name).map(line => ({ name: line.name, serviceSittingSequence: line.service_sitting_sequence }))}
                    onRouteFeeChange={(kind, index, amount) => {
                      const current = servicePlan || [{ guestCount, serviceTime: eventTime }];
                      const feeKey = kind === "delivery" ? "deliveryFee" : "collectionFee";
                      const manualKey = kind === "delivery" ? "deliveryFeeManual" : "collectionFeeManual";
                      const next = current.map((sitting, sittingIndex) => sittingIndex === index
                        ? { ...sitting, [feeKey]: amount, [manualKey]: true }
                        : sitting);
                      setServicePlan(next);
                      const combined = Number(next.reduce((sum, sitting) => sum + Number(sitting[feeKey] || 0), 0).toFixed(2));
                      if (kind === "delivery") { setDeliveryFee(combined); setDeliveryFeeOverridden(true); }
                      else { setCollectionFee(combined); setCollectionFeeOverridden(true); }
                    }}
                    disabled={!!linkedOrderId || saving}
                    onSittingRemoved={removedIndex => {
                      const currentPlan = servicePlan || [{ guestCount, serviceTime: eventTime }];
                      const removedSequence = removedIndex + 1;
                      const remainingCount = currentPlan.length - 1;
                      const remainingPlan = currentPlan.filter((_, index) => index !== removedIndex);
                      const remapLine = <T extends { service_sitting_sequence?: number | null; quantity?: number; quantityOverridden?: boolean; pricingMode?: PricingMode }>(line: T): T => {
                        const sequence = Number(line.service_sitting_sequence || 0);
                        if (!sequence) return line;
                        let nextSequence: number | null;
                        if (remainingCount <= 1) nextSequence = null;
                        else if (sequence === removedSequence) nextSequence = Math.min(removedSequence, remainingCount);
                        else nextSequence = sequence > removedSequence ? sequence - 1 : sequence;
                        const targetGuests = nextSequence ? (remainingPlan[nextSequence - 1]?.guestCount ?? line.quantity) : guestCount;
                        return {
                          ...line,
                          service_sitting_sequence: nextSequence,
                          ...(!line.quantityOverridden && (!line.pricingMode || line.pricingMode === "per_person") && targetGuests != null ? { quantity: targetGuests } : {}),
                        };
                      };
                      setMenuItems(previous => previous.map(remapLine));
                      setEquipment(previous => previous.map(remapLine));
                    }}
                    onChange={plan => {setServicePlan(plan);setEventTime(plan[0]?.serviceTime || "");setSetupTime("");}}
                  />

                  {/* Distance + delivery fee. Auto-calculated from
                      kitchen -> venue once both lat/lng are set; the
                      operator can override either field manually. The
                      override flag stops auto-recalc from clobbering
                      a manual fee until they pick a fresh address. */}
                  {(venueAddress.trim() || venueLat || deliveryDistance > 0) && (
                    <div className="rounded-lg border border-brand-primary/20 bg-brand-primary/10 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs text-brand-primary gap-2">
                        <span className="font-semibold flex-shrink-0">Delivery distance + fee</span>
                        <span className="text-brand-primary/80 text-right">
                          From {pickupOrigin.address || (driverPickupMode === "custom" ? "Choose a pickup pin" : selectedKitchen?.name || "Kitchen pin not set")}
                        </span>
                      </div>
                      <div>
                        <Label htmlFor="quote-driver-pickup-mode" className="text-[11px] text-brand-primary">Driver pickup location</Label>
                        <select
                          id="quote-driver-pickup-mode"
                          value={driverPickupMode}
                          onChange={(e) => setDriverPickupMode(e.target.value === "custom" ? "custom" : "kitchen")}
                          className="w-full h-9 px-2 rounded-md border border-brand-primary/20 bg-white text-sm"
                        >
                          <option value="kitchen">
                            Selected kitchen: {selectedKitchen?.address || selectedKitchen?.name || "kitchen location not set up"}
                          </option>
                          <option value="custom">Another pickup location</option>
                        </select>
                        {driverPickupMode === "custom" ? (
                          <div className="mt-2 space-y-1">
                            <AddressAutocomplete
                              value={driverPickupAddress}
                              placeholder="Search for the driver's pickup address..."
                              countryCode="za"
                              hint="Choose a map suggestion so distance and driver directions use the exact pickup pin."
                              onChange={(pick) => {
                                setDriverPickupAddress(pick.address);
                                setDriverPickupLat(pick.lat);
                                setDriverPickupLng(pick.lng);
                              }}
                            />
                            {!customPickupReady && (
                              <p className="text-[11px] text-rose-700" role="alert">Choose a pickup address from the map suggestions before saving.</p>
                            )}
                          </div>
                        ) : (
                          <p className="text-[11px] text-brand-primary/80 mt-1">
                            Driver starts here by default. Change this only when the delivery will leave from another pickup point.
                          </p>
                        )}
                      </div>
                      {/* Kitchen picker only renders when there are
                          multiple branches with coords. Single-branch
                          tenants get the silent "From {name}" badge
                          above instead. */}
                      {kitchens.length > 1 && selectedKitchen && (
                        <div>
                          <Label className="text-[11px] text-brand-primary">From kitchen / branch</Label>
                          <select
                            value={selectedKitchen.id}
                            onChange={(e) => { kitchenManualRef.current = true; setKitchenId(e.target.value); }}
                            className="w-full h-9 px-2 rounded-md border border-brand-primary/20 bg-white text-sm"
                          >
                            {kitchens.map((k) => (
                              <option key={k.id} value={k.id}>
                                {k.name}{k.address ? ` · ${k.address}` : ""}
                              </option>
                            ))}
                          </select>
                          <p className="text-[11px] text-brand-primary/80 mt-1">
                            Picking a different kitchen recalculates distance + fee.
                          </p>
                          {capacitySuggestion?.meaningful
                            && capacitySuggestion.leastLoadedRegionId
                            && capacitySuggestion.leastLoadedRegionId !== selectedKitchen.id && (() => {
                              const lighterKitchen = kitchens.find(
                                (k) => k.id === capacitySuggestion.leastLoadedRegionId,
                              );
                              const currentLoad = capacitySuggestion.loads.find(
                                (l) => l.regionId === selectedKitchen.id,
                              );
                              const lighterLoad = capacitySuggestion.loads.find(
                                (l) => l.regionId === capacitySuggestion.leastLoadedRegionId,
                              );
                              if (!lighterKitchen) return null;
                              return (
                                <button
                                  type="button"
                                  onClick={() => { kitchenManualRef.current = true; setKitchenId(lighterKitchen.id); }}
                                  className="mt-2 w-full text-left rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 hover:border-amber-400 hover:bg-amber-100"
                                  title="Switch to the lighter branch"
                                >
                                  💡 {selectedKitchen.name} has {currentLoad?.orderCount ?? 0} order{(currentLoad?.orderCount ?? 0) === 1 ? "" : "s"} + {currentLoad?.openQuoteCount ?? 0} open quote{(currentLoad?.openQuoteCount ?? 0) === 1 ? "" : "s"} on this date.{" "}
                                  {lighterKitchen.name} is lighter ({lighterLoad?.orderCount ?? 0} order{(lighterLoad?.orderCount ?? 0) === 1 ? "" : "s"} + {lighterLoad?.openQuoteCount ?? 0} quote{(lighterLoad?.openQuoteCount ?? 0) === 1 ? "" : "s"}).{" "}
                                  <span className="font-medium underline">Switch to {lighterKitchen.name}</span>
                                </button>
                              );
                            })()}
                        </div>
                      )}
                      {kitchens.length === 0 && (
                        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                          No kitchen with coordinates set up. Open Company profile and pin your HQ address (or add a Region with lat/lng) so distance auto-calculates.
                        </p>
                      )}
                      {servicePlan && servicePlan.length > 1 && <p className="text-[11px] text-brand-primary/80">Total distance covers a return route to every sitting. Route fees split across sittings and appear as one total on the quote and invoice.</p>}
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <Label htmlFor="quote-delivery-distance" className="text-[11px] text-brand-primary">{servicePlan && servicePlan.length > 1 ? "Total route distance (km)" : "Distance (km)"}</Label>
                          <Input id="quote-delivery-distance"
                            type="number"
                            min={0}
                            step="0.1"
                            value={deliveryDistance || (distanceStatus === "manual" ? 0 : "")}
                            disabled={distanceStatus === "loading"}
                            onChange={(e) => {
                              const entered = e.target.value.trim();
                              const km = Number(entered);
                              const manual = entered !== "" && Number.isFinite(km) && km >= 0;
                              setDeliveryDistance(manual ? km : 0);
                              setDistanceStatus(manual ? "manual" : "error");
                              setDeliveryFeeOverridden(false);
                              setServicePlan(previous => previous?.map(sitting => ({ ...sitting, deliveryFeeManual: false })) || null);
                            }}
                            className="bg-white"
                          />
                        </div>
                        <div>
                          <Label className="text-[11px] text-brand-primary">{quoteCurrencySymbol} per km</Label>
                          <Input
                            type="number"
                            min={0}
                            step="0.5"
                            value={deliveryCostPerKm || ""}
                            onChange={(e) => {
                              setDeliveryCostPerKm(safeNum(e.target.value));
                              setDeliveryFeeOverridden(false);
                            }}
                            className="bg-white"
                          />
                        </div>
                        <div>
                          <Label className="text-[11px] text-brand-primary flex items-center gap-1">
                            Fee ({quoteCurrencySymbol})
                            {deliveryFeeOverridden && (
                              <span className="text-[10px] text-rose-700 font-normal">(flat fee)</span>
                            )}
                          </Label>
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={deliveryFee || ""}
                            onChange={(e) => {
                              setDeliveryFee(safeNum(e.target.value));
                              setDeliveryFeeOverridden(true);
                              setServicePlan(previous => previous?.map(sitting => ({ ...sitting, deliveryFeeManual: false })) || null);
                            }}
                            className="bg-white"
                          />
                        </div>
                      </div>
                      <p className="text-[11px] text-brand-primary/80">
                        {distanceStatus === "loading" && "Finding the Google Maps driving distance… "}
                        {distanceStatus === "error" && "Google Maps could not calculate this route. Enter the distance manually. "}
                        {distanceStatus === "review" && "Google Maps returned an implausible route for the selected kitchen and venue pins. Verify the pins or enter the correct distance manually before saving. "}
                        {deliveryFeeOverridden
                          ? `Flat fee active. ${fmtR(deliveryFee)} covers this booking. Clear the box and re-enter distance to switch back to the route estimate.`
                          : deliveryDistance > 0
                            ? `Auto: ${deliveryDistance.toFixed(1)}km across ${Math.max(1, servicePlan?.length || 1)} sitting route${(servicePlan?.length || 1) === 1 ? "" : "s"} × 2 (return legs) × ${quoteCurrencySymbol}${deliveryCostPerKm}/km${minDeliveryFee > 0 ? `, floor ${quoteCurrencySymbol}${minDeliveryFee}` : ""} = ${fmtR(deliveryFee)}`
                            : `Pick a venue or type a distance to auto-calculate; or type a flat fee directly into the Fee box.`}
                      </p>
                    </div>
                  )}

                  {/* Collection fees - mirrors the delivery block above,
                      for jobs where the caterer collects (equipment /
                      drop-back) or the client collects from the kitchen.
                      Same distance × 2 × per-km auto-calc; adds to total. */}
                  {(venueLat || deliveryDistance > 0 || collectionDistance > 0) && (
                    <div className="rounded-lg border border-brand-primary/20 bg-brand-primary/10 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs text-brand-primary gap-2">
                        <span className="font-semibold flex-shrink-0">Collection Fees</span>
                        {selectedKitchen && kitchens.length === 1 && (
                          <span className="text-brand-primary/80 text-right">
                            From {selectedKitchen.address || selectedKitchen.name}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <Label className="text-[11px] text-brand-primary">Distance (km)</Label>
                          <Input
                            type="number"
                            min={0}
                            step="0.1"
                            value={collectionDistance || ""}
                            onChange={(e) => {
                              setCollectionDistance(safeNum(e.target.value));
                              setCollectionFeeOverridden(false);
                              setServicePlan(previous => previous?.map(sitting => ({ ...sitting, collectionFeeManual: false })) || null);
                              setServicePlan(previous => previous?.map(sitting => ({ ...sitting, collectionFeeManual: false })) || null);
                            }}
                            className="bg-white"
                          />
                        </div>
                        <div>
                          <Label className="text-[11px] text-brand-primary">{quoteCurrencySymbol} per km</Label>
                          <Input
                            type="number"
                            min={0}
                            step="0.5"
                            value={collectionCostPerKm || ""}
                            onChange={(e) => {
                              collectionRateManualRef.current = true;
                              setCollectionCostPerKm(safeNum(e.target.value));
                              setCollectionFeeOverridden(false);
                            }}
                            className="bg-white"
                          />
                        </div>
                        <div>
                          <Label className="text-[11px] text-brand-primary flex items-center gap-1">
                            Fee ({quoteCurrencySymbol})
                            {collectionFeeOverridden && (
                              <span className="text-[10px] text-rose-700 font-normal">(flat fee)</span>
                            )}
                          </Label>
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={collectionFee || ""}
                            onChange={(e) => {
                              setCollectionFee(safeNum(e.target.value));
                              setCollectionFeeOverridden(true);
                              setServicePlan(previous => previous?.map(sitting => ({ ...sitting, collectionFeeManual: false })) || null);
                            }}
                            className="bg-white"
                          />
                        </div>
                      </div>
                      <p className="text-[11px] text-brand-primary/80">
                        {collectionFeeOverridden
                          ? `Flat fee active. Fee = ${fmtR(collectionFee)}. Clear the box and re-enter distance to switch back to auto.`
                          : collectionDistance > 0
                            ? `Auto: ${collectionDistance.toFixed(1)}km × 2 (round-trip) × ${quoteCurrencySymbol}${collectionCostPerKm}/km = ${fmtR(collectionFee)}`
                            : `Type a distance to auto-calculate, or type a flat fee directly into the Fee box.`}
                      </p>
                    </div>
                  )}

                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-3">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={waiterServiceRequired}
                        onChange={(e) => setWaiterServiceRequired(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-amber-600"
                      />
                      <span>
                        <span className="block text-sm font-semibold text-amber-950">Include on-site waiter service</span>
                        <span className="block text-[11px] leading-4 text-amber-800">Show this service on the quote and carry it into the accepted order for assignment.</span>
                      </span>
                    </label>
                    {waiterServiceRequired && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pl-6">
                        <div>
                          <Label className="text-[11px] text-amber-900">Waiters</Label>
                          <Input type="number" min={1} max={50} step={1} value={waiterCount} onChange={(e) => setWaiterCount(Math.max(1, Math.min(50, safeNum(e.target.value) || 1)))} className="bg-white" />
                        </div>
                        <div>
                          <Label className="text-[11px] text-amber-900">Hours each</Label>
                          <Input type="number" min={0.5} step={0.5} value={waiterDurationHours || ""} onChange={(e) => setWaiterDurationHours(Math.max(0, safeNum(e.target.value)))} className="bg-white" />
                        </div>
                        <div>
                          <Label className="text-[11px] text-amber-900">Rate / hour ({quoteCurrencySymbol})</Label>
                          <Input type="number" min={0} step={0.01} value={waiterHourlyRate || ""} onChange={(e) => setWaiterHourlyRate(Math.max(0, safeNum(e.target.value)))} className="bg-white" />
                        </div>
                      </div>
                    )}
                    {waiterServiceRequired && (
                      <p className="pl-6 text-[11px] font-medium text-amber-900">Waiter service fee: {fmtR(waiterTotalFee)}. The client must accept the updated quote before assignment.</p>
                    )}
                  </div>

                  {/* Equipment return: who brings the equipment back. */}
                  <div id="quote-equipment-return" className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Equipment return - who brings it back?</p>
                      <p className="text-[11px] text-slate-500">
                        Shown on the quote, the order and the driver / waiter screens, so everyone knows who is responsible.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {EQUIPMENT_RETURN_METHODS.map((m) => (
                        <label
                          key={m}
                          className={`flex items-start gap-2 rounded-md border p-2 cursor-pointer ${equipmentReturn === m ? "border-brand-primary bg-brand-primary/5" : "border-slate-200 hover:bg-slate-50"}`}
                        >
                          <input
                            type="radio"
                            name="equipment-return"
                            value={m}
                            checked={equipmentReturn === m}
                            onChange={() => setEquipmentReturn(m)}
                            className="mt-0.5"
                          />
                          <span>
                            <span className="block text-xs font-semibold text-slate-900">{EQUIPMENT_RETURN_OPTIONS[m].label}</span>
                            <span className="block text-[11px] leading-4 text-slate-500">{EQUIPMENT_RETURN_OPTIONS[m].detail}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                    {equipmentReturn === "waiter" && !waiterServiceRequired && (
                      <p className="text-[11px] font-medium text-amber-800">
                        No waiter is on this quote. Tick "Include on-site waiter service" above, or choose a driver collection.
                      </p>
                    )}
                    {!isDriverCollection(equipmentReturn) && collectionFee > 0 && (
                      <p className="text-[11px] font-medium text-amber-800">
                        A collection fee of {fmtR(collectionFee)} is charged, but no collection trip will be booked with this option.
                        Clear the collection fee or choose a driver collection.
                      </p>
                    )}
                  </div>

                  {/* Recent-quote templates from the picked client. */}
                  {clientSnapshot && clientSnapshot.recent_quotes.length > 0 && (
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                      <p className="text-xs font-semibold text-slate-700 mb-2 flex items-center gap-1.5">
                        <Wand2 className="w-3.5 h-3.5 text-slate-600" />
                        Use a previous quote as the starting point
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {clientSnapshot.recent_quotes.slice(0, 4).map((q, i) => (
                          <Button
                            key={(q as any).id || i}
                            type="button"
                            size="sm"
                            variant="outline"
                            className="bg-white"
                            onClick={() => applyTemplate(q)}
                          >
                            {(q as any).quote_name || (q as any).quote_number || `Quote ${i + 1}`}
                            {(q as any).total != null && (
                              <span className="ml-2 text-brand-primary">{fmtR(safeNum((q as any).total))}</span>
                            )}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Menu lines */}
              <Card collapsible defaultOpen={true} collapseLabel="Menu items" id="quote-menu-items">
                <CardHeader>
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <CardTitle className="text-base">Menu items</CardTitle>
                      <CardDescription>Each line picks a pricing mode, qty and per-line discount.{servicePlan && servicePlan.length > 1 ? " Choose which sitting receives each dish, or leave it shared across all sittings." : ""}</CardDescription>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => addLine()}>
                      <Plus className="w-4 h-4 mr-1" /> Add line
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Lines grouped by course (Starters, Mains, Sides,
                      Salads, Desserts...) with an Add line per course,
                      matching the website quote form. */}
                  {LINE_CATEGORIES.map((course) => {
                    const courseLines = menuItems.filter((l) => normLineCategory(l.category) === course.value);
                    if (courseLines.length === 0) return null;
                    const courseTotal = courseLines.reduce((sum, l) => {
                      const q = l.pricingMode === "per_person"
                        ? (typeof l.quantity === "number" && l.quantity > 0 ? l.quantity : guestCount)
                        : l.pricingMode === "flat" ? 1 : l.quantity;
                      return sum + l.unitPrice * q * (1 - l.discountPct / 100);
                    }, 0);
                    return (
                      <div key={course.value} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
                          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                            {COURSE_HEADINGS[course.value] || course.label}
                            <span className="rounded-full bg-brand-primary/10 px-2 py-0.5 text-[11px] font-semibold text-brand-primary">{courseLines.length}</span>
                          </h4>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold tabular-nums text-slate-700">{fmtR(courseTotal)}</span>
                            <Button size="sm" className="h-7 rounded-full bg-brand-primary px-3 text-xs hover:bg-brand-primary/90" onClick={() => addLine(course.value)}>
                              <Plus className="w-3.5 h-3.5 mr-1" /> Add line
                            </Button>
                          </div>
                        </div>
                        <div className="divide-y divide-slate-100">
                  {courseLines.map((line) => {
                    const idx = menuItems.indexOf(line);
                    const computedQty =
                      line.pricingMode === "per_person"
                        ? (typeof line.quantity === "number" && line.quantity > 0 ? line.quantity : guestCount)
                        : line.pricingMode === "flat"
                          ? 1
                          : line.quantity;
                    const gross = line.unitPrice * computedQty;
                    const net = gross * (1 - line.discountPct / 100);
                    return (
                      <div key={line.id} className="p-3 sm:p-4">
                        <div className="flex items-start justify-between mb-2 gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-slate-500">Line {idx + 1}</span>
                            {/* Phase 2 #7: surface unreviewed allergen state
                                inline so the staffer building the quote knows
                                this menu item still needs a sign-off. */}
                            {line.menu_item_id && (
                              <AllergenReviewBadge
                                reviewedAt={line.allergensReviewedAt}
                                compact
                                hideWhenReviewed
                              />
                            )}
                          </div>
                          {menuItems.length > 1 && (
                            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => removeLine(line.id)}>
                              <Trash2 className="w-4 h-4 text-rose-600" />
                            </Button>
                          )}
                        </div>
                        <div className="space-y-2">
                          <div>
                            <Label className="text-xs">Item</Label>
                            <MenuItemTypeahead
                              companyId={companyId}
                              value={line.name}
                              onChange={(v) => updateLine(line.id, { name: v })}
                              onPick={(pick) => applyMenuItemPick(line.id, pick)}
                              placeholder="Search the menu..."
                            />
                          </div>
                          {line.image_url && (
                            <div className="flex items-center gap-2 text-xs text-slate-500">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={line.image_url} alt={line.name ? `${line.name} photo` : "Menu item photo"} className="h-12 w-12 rounded-md border border-slate-200 object-cover" />
                              Catalogue photo
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                            <div className="sm:col-span-3">
                              <Label className="text-xs">Category</Label>
                              <select
                                value={normLineCategory(line.category)}
                                onChange={(e) => updateLine(line.id, { category: e.target.value })}
                                className="w-full h-10 px-2 rounded-md border border-slate-200 bg-white text-sm"
                              >
                                {LINE_CATEGORIES.map((c) => (
                                  <option key={c.value} value={c.value}>{c.label}</option>
                                ))}
                              </select>
                            </div>
                            <div className="sm:col-span-3">
                              <Label className="text-xs">Pricing mode</Label>
                              <select
                                value={line.pricingMode}
                                onChange={(e) => updateLine(line.id, { pricingMode: e.target.value as PricingMode })}
                                className="w-full h-10 px-2 rounded-md border border-slate-200 bg-white text-sm"
                              >
                                <option value="per_person">Per guest</option>
                                <option value="per_portion">Per portion</option>
                                <option value="flat">Flat fee</option>
                              </select>
                            </div>
                            <div className="sm:col-span-2">
                              <Label className="text-xs">Unit price ({quoteCurrencySymbol})</Label>
                              <Input
                                type="number"
                                min={0}
                                step="0.01"
                                value={line.unitPrice || ""}
                                onChange={(e) => updateLine(line.id, { unitPrice: safeNum(e.target.value) })}
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <Label className="text-xs">Qty</Label>
                              <Input
                                type="number"
                                min={0}
                                disabled={line.pricingMode === "flat"}
                                placeholder={
                                  line.pricingMode === "per_person"
                                    ? `${guestCount || 0} (default)`
                                    : ""
                                }
                                value={
                                  line.pricingMode === "flat"
                                    ? 1
                                    : line.quantity || ""
                                }
                                onChange={(e) => updateLine(line.id, {
                                  quantity: safeNum(e.target.value),
                                  // Mark sticky - the guestCount cascade now
                                  // leaves this row alone for the lifetime of
                                  // the quote.
                                  quantityOverridden: true,
                                })}
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <Label className="text-xs flex items-center gap-1"><Percent className="w-3 h-3" /> Discount</Label>
                              <Input
                                type="number"
                                min={0}
                                max={100}
                                value={line.discountPct || ""}
                                onChange={(e) => updateLine(line.id, { discountPct: Math.min(100, Math.max(0, safeNum(e.target.value))) })}
                              />
                            </div>
                          </div>
                          {servicePlan && servicePlan.length > 1 && <div className="max-w-sm">
                            <Label className="text-xs">Served at</Label>
                            <select
                              value={line.service_sitting_sequence ?? ""}
                              onChange={event => {
                                const nextSequence = event.target.value ? Number(event.target.value) : null;
                                const nextGuests = nextSequence ? servicePlan[nextSequence - 1]?.guestCount : guestCount;
                                updateLine(line.id, {
                                  service_sitting_sequence: nextSequence,
                                  ...(line.pricingMode === "per_person" && !line.quantityOverridden && nextGuests != null ? { quantity: nextGuests } : {}),
                                });
                              }}
                              className="mt-1 min-h-10 w-full rounded-md border border-slate-200 bg-white px-2 text-sm"
                            >
                              <option value="">All sittings (shared)</option>
                              {servicePlan.map((sitting, sittingIndex) => <option key={sittingIndex} value={sittingIndex + 1}>Sitting {sittingIndex + 1} · {sitting.guestCount} guests{sitting.venueName ? ` · ${sitting.venueName}` : ""}</option>)}
                            </select>
                          </div>}
                          <div className="text-xs text-slate-500 flex justify-between flex-wrap gap-2 pt-1">
                            <span>
                              {fmtR(line.unitPrice)} {PRICING_LABEL[line.pricingMode]} × {computedQty}
                              {line.discountPct > 0 && <> &nbsp;-&nbsp; {line.discountPct}% off</>}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {line.discountPct > 0 ? (
                                <>
                                  <span className="line-through text-slate-400 mr-1.5">{fmtR(gross)}</span>
                                  <span className="text-brand-primary">{fmtR(net)}</span>
                                </>
                              ) : (
                                fmtR(net)
                              )}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                        </div>
                      </div>
                    );
                  })}
                  {/* Quick-add for courses that have no lines yet. */}
                  {(() => {
                    const empty = LINE_CATEGORIES.filter((c) => !menuItems.some((l) => normLineCategory(l.category) === c.value));
                    if (empty.length === 0) return null;
                    return (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-xs font-medium text-slate-500">Add a course:</span>
                        {empty.map((c) => (
                          <Button key={c.value} size="sm" variant="outline" className="h-7 text-xs" onClick={() => addLine(c.value)}>
                            <Plus className="w-3 h-3 mr-1" /> {COURSE_HEADINGS[c.value] || c.label}
                          </Button>
                        ))}
                      </div>
                    );
                  })()}
                </CardContent>
              </Card>

              {/* Equipment */}
              <Card collapsible defaultOpen={false} collapseLabel="Equipment">
                <CardHeader>
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <CardTitle className="text-base">Equipment</CardTitle>
                      <CardDescription>Chafing dishes, serving ware, hire add-ons.</CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                      {/* TIGHTEN I.127 (2026-06-03): bulk-match guests
                          on equipment lines. Most events scale cutlery
                          + crockery 1:1 with guests, but the operator
                          shouldn't have to retype Qty on every line
                          when guests move. The button is only shown
                          when there's at least one equipment row AND
                          at least one row's quantity doesn't already
                          match the guest count, so it never nags. */}
                      {guestCount > 0
                        && equipment.length > 0
                        && equipment.some((e) => e.name && e.quantity !== (e.service_sitting_sequence ? servicePlan?.[e.service_sitting_sequence - 1]?.guestCount ?? guestCount : guestCount)) && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-brand-primary/30 text-brand-primary hover:bg-brand-primary/10"
                          onClick={() => {
                            setEquipment((prev) =>
                              prev.map((e) => (e.name ? {
                                ...e,
                                quantity: e.service_sitting_sequence ? servicePlan?.[e.service_sitting_sequence - 1]?.guestCount ?? guestCount : guestCount,
                                quantityOverridden: false,
                              } : e)),
                            );
                            toast({
                              title: "Equipment quantities matched",
                              description: "Each line now matches the guest count for its sitting, or the full event if it is shared.",
                            });
                          }}
                          title="Match each equipment line to the full guest count or its assigned sitting."
                        >
                          <Users className="w-3.5 h-3.5 mr-1" />
                          Match {guestCount} guests
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={addEquip}>
                        <Plus className="w-4 h-4 mr-1" /> Add equipment
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {equipment.length === 0 && (
                    <p className="text-sm text-slate-500 italic">No equipment lines.</p>
                  )}
                  {equipment.map((e, idx) => {
                    // Live availability for this line at the current
                    // event date. "loading" while we're fetching;
                    // undefined if the line isn't linked to the catalog
                    // OR there's no event date yet.
                    const liveAvail = e.equipment_id ? availability[availKey(e)] : undefined;
                    const av =
                      liveAvail && liveAvail !== "loading" ? liveAvail : null;
                    const split = av
                      ? splitQuantity(e.quantity, av.available)
                      : { fromStock: e.quantity, fromHire: 0 };
                    const hireCost = split.fromHire * (e.hireInCost ?? 0);
                    return (
                      <div key={e.id} className="p-3 border border-slate-200 rounded-lg bg-slate-50">
                        <div className="flex items-start justify-between mb-2">
                          <span className="text-xs text-slate-500">Item {idx + 1}</span>
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => removeEquip(e.id)}>
                            <Trash2 className="w-4 h-4 text-rose-600" />
                          </Button>
                        </div>
                        <div className="space-y-2">
                          <div>
                            <Label className="text-xs">Equipment</Label>
                            <EquipmentTypeahead
                              companyId={companyId}
                              value={e.name}
                              onChange={(v) => updateEquip(e.id, { name: v })}
                              onPick={(pick) => applyEquipmentPick(e.id, pick)}
                              placeholder="Search your catalog, chafing dish, table, chair..."
                            />
                            {e.equipment_id && (
                              <div className="mt-1 text-[11px] text-brand-primary flex items-center gap-1">
                                <span className="inline-block w-1.5 h-1.5 rounded-full bg-brand-primary" />
                                Linked to your catalog.
                              </div>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <div className="sm:col-span-4">
                              <Label className="text-xs">Category</Label>
                              <Input
                                value={e.category || ""}
                                onChange={(ev) => updateEquip(e.id, { category: ev.target.value })}
                                placeholder="e.g. chafing, tables, lighting"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <Label className="text-xs">Qty</Label>
                              <Input
                                type="number"
                                min={0}
                                value={e.quantity || ""}
                                onChange={(ev) => updateEquip(e.id, {
                                  quantity: safeNum(ev.target.value),
                                  quantityOverridden: true,
                                })}
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <Label className="text-xs">Unit price client pays ({quoteCurrencySymbol})</Label>
                              <Input
                                type="number"
                                min={0}
                                step="0.01"
                                value={e.unitPrice || ""}
                                onChange={(ev) => updateEquip(e.id, { unitPrice: safeNum(ev.target.value) })}
                              />
                            </div>
                          </div>
                          {servicePlan && servicePlan.length > 1 && <div className="max-w-sm">
                            <Label className="text-xs">Delivered to</Label>
                            <select
                              value={e.service_sitting_sequence ?? ""}
                              onChange={event => {
                                const nextSequence = event.target.value ? Number(event.target.value) : null;
                                const nextGuests = nextSequence ? servicePlan[nextSequence - 1]?.guestCount : guestCount;
                                updateEquip(e.id, {
                                  service_sitting_sequence: nextSequence,
                                  ...(!e.quantityOverridden && nextGuests != null ? { quantity: nextGuests } : {}),
                                });
                              }}
                              className="mt-1 min-h-10 w-full rounded-md border border-slate-200 bg-white px-2 text-sm"
                            >
                              <option value="">Primary venue (not assigned to a sitting)</option>
                              {servicePlan.map((sitting, sittingIndex) => <option key={sittingIndex} value={sittingIndex + 1}>Sitting {sittingIndex + 1} · {sitting.guestCount} guests{sitting.venueName ? ` · ${sitting.venueName}` : ""}</option>)}
                            </select>
                          </div>}

                          {/*
                            Live availability + split. Only renders when
                            the line is linked to the catalog AND we have
                            an event date. Otherwise the team is in custom-
                            line territory and we don't pretend to know
                            what's in stock.
                          */}
                          {e.equipment_id && eventDate && (
                            <div className="rounded-md bg-white border border-slate-200 px-3 py-2 text-xs">
                              {liveAvail === "loading" ? (
                                <span className="text-slate-500 inline-flex items-center gap-1">
                                  <Loader2 className="w-3 h-3 animate-spin" /> Checking stock for {new Date(eventDate).toLocaleDateString("en-ZA")}...
                                </span>
                              ) : !av ? (
                                <span className="text-slate-500">Stock check unavailable.</span>
                              ) : (
                                <div className="space-y-1.5">
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <span className="text-slate-700">
                                      <span className="font-semibold text-slate-900">{av.owned}</span> owned
                                    </span>
                                    <span className="text-slate-500">·</span>
                                    <span className="text-slate-700">
                                      <span className="font-semibold text-amber-700">{av.reserved}</span> reserved on this date
                                    </span>
                                    <span className="text-slate-500">·</span>
                                    <span className="text-brand-primary">
                                      <span className="font-semibold">{av.available}</span> free
                                    </span>
                                  </div>
                                  {/* Split display when we have a quantity.
                                      Wave 16 audit: Bobby's brief,
                                      "if I have 200 and need 8 it should
                                      say 'you have enough', not push
                                      hire-in messaging". When the requested
                                      qty fits in stock with room to spare,
                                      collapse to a clear green confirmation
                                      and skip the noise. Hire-in only
                                      surfaces when actually needed. */}
                                  {e.quantity > 0 && (
                                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                                      {split.fromHire === 0 && split.fromStock > 0 ? (
                                        <span className="inline-flex items-center gap-1 text-[11px] text-brand-primary font-medium">
                                          <span aria-hidden>✓</span>
                                          You have enough: {split.fromStock} from stock ({av.available - split.fromStock} still free after this run)
                                        </span>
                                      ) : (
                                        <>
                                          {split.fromStock > 0 && (
                                            <Badge variant="outline" className="text-[10px] bg-brand-primary/10 text-brand-primary border-brand-primary/20">
                                              {split.fromStock} from stock
                                            </Badge>
                                          )}
                                          {split.fromHire > 0 && (
                                            <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-800 border-amber-300">
                                              {split.fromHire} hire-in
                                            </Badge>
                                          )}
                                          {split.fromHire > 0 && (e.hireInCost ?? 0) > 0 && (
                                            <span className="text-[11px] text-amber-700">
                                              Extra cost to you: {fmtR(hireCost)}
                                              <span className="text-slate-400 ml-1">({fmtR(e.hireInCost ?? 0)} × {split.fromHire})</span>
                                            </span>
                                          )}
                                          {split.fromHire > 0 && (e.hireInCost ?? 0) === 0 && (
                                            <span className="text-[11px] text-amber-700">
                                              Set hire-in cost on this catalog item to track the margin hit.
                                            </span>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  )}
                                  {av.conflicts.length > 0 && (
                                    <div className="text-[11px] text-slate-500 pt-1">
                                      Reserved by: {av.conflicts.slice(0, 3).map((c) => c.client_name || "Order").join(", ")}
                                      {av.conflicts.length > 3 && ` +${av.conflicts.length - 3} more`}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="text-xs text-slate-600 mt-1.5 text-right">
                          {fmtR(e.unitPrice * e.quantity)}
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>

              {/* Adjustments */}
              <Card collapsible defaultOpen={false} collapseLabel="Pricing adjustments">
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-amber-600" />
                    Pricing adjustments
                  </CardTitle>
                  <CardDescription>Surge / weekend uplift, quote-level discounts.</CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label className="text-xs flex items-center gap-1">Surge / uplift (%)</Label>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      value={surgePct || ""}
                      onChange={(e) => setSurgePct(Math.max(0, safeNum(e.target.value)))}
                      placeholder="0"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">Weekend / public-holiday uplift, applied to items.</p>
                  </div>
                  <div>
                    <Label className="text-xs">Discount (%)</Label>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      value={discountPct || ""}
                      onChange={(e) => setDiscountPct(Math.min(100, Math.max(0, safeNum(e.target.value))))}
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Discount ({quoteCurrencySymbol})</Label>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={discountFlat || ""}
                      onChange={(e) => setDiscountFlat(Math.max(0, safeNum(e.target.value)))}
                      placeholder="0.00"
                    />
                  </div>
                </CardContent>
              </Card>

              {/* Notes.
                  Audit fix (2026-07-02, data-leak): this card used to
                  show TWO textareas with swapped semantics. The one
                  labelled "Internal note ... never go to the client"
                  persisted into quotes.notes, which the public quote
                  page /q/[token] renders to the CLIENT as "A note from
                  us" - so kitchen/account context leaked straight onto
                  the client-facing quote. Meanwhile the "Note for
                  client" textarea was never persisted anywhere (no
                  column, no email path) and silently vanished on
                  reload. Fixed by collapsing to ONE honestly-labelled
                  client-visible note (bound to quotes.notes and hydrated
                  on edit). */}
              <Card collapsible defaultOpen={false} collapseLabel="Notes">
                <CardHeader>
                  <CardTitle className="text-base">Notes</CardTitle>
                  <CardDescription>
                    This note is client-visible on the quote.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div>
                    <Label className="text-xs">Note to the client (shown on their quote page as "A note from us")</Label>
                    <Textarea
                      rows={3}
                      value={internalNotes}
                      onChange={(e) => setInternalNotes(e.target.value)}
                      placeholder="Optional message that goes out with the quote."
                    />
                    <p className="text-[11px] text-slate-500 mt-1">Do not include private kitchen or account information.</p>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Right column: sticky summary + preview */}
            <div className="lg:col-span-1">
              <div className="lg:sticky lg:top-6 space-y-4">
                {/* Internal items summary (Raj, 2026-06-25): the client
                    preview is hidden, but the operator still needs to see
                    WHAT is on the quote - the dishes + equipment with
                    quantities and line money - not just the totals below.
                    Always visible, uses the same per-line math as the
                    Running total / public quote. */}
                {(menuItems.some((l) => l.name) || equipment.some((e) => e.name)) && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Items in this quote</CardTitle>
                      <CardDescription>Dishes + equipment on this quote and what each adds up to. Sitting-specific items stay on the assigned delivery.</CardDescription>
                    </CardHeader>
                    <CardContent className="text-sm space-y-3">
                      {menuItems.some((l) => l.name) && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1">Dishes</p>
                          <ul className="space-y-1">
                            {menuItems.filter((l) => l.name).map((l, i) => {
                              // Same qty resolution as `computed` +
                              // buildPayload: a per-person line with an
                              // operator override ("vegetarian for 5 of
                              // 100") keeps its own quantity. This card
                              // previously used the raw guest count, so
                              // its line money disagreed with the total.
                              const q =
                                l.pricingMode === "per_person"
                                  ? (typeof l.quantity === "number" && l.quantity > 0 ? l.quantity : guestCount)
                                  : l.pricingMode === "flat" ? 1 : l.quantity;
                              const net = l.unitPrice * q * (1 - l.discountPct / 100);
                              return (
                                <li key={i} className="flex justify-between text-xs gap-2">
                                  <span className="text-slate-700">{l.service_sitting_sequence ? `Sitting ${l.service_sitting_sequence} · ` : ""}{l.name} × {q}</span>
                                  <span className="text-slate-900 font-medium flex-shrink-0">{fmtR(net)}</span>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                      {equipment.some((e) => e.name) && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1">Equipment</p>
                          <ul className="space-y-1">
                            {equipment.filter((e) => e.name).map((e, i) => (
                              <li key={`e${i}`} className="flex justify-between text-xs gap-2">
                                <span className="text-slate-700">{e.service_sitting_sequence ? `Sitting ${e.service_sitting_sequence} · ` : ""}{e.name} × {e.quantity}</span>
                                <span className="text-slate-900 font-medium flex-shrink-0">{fmtR(e.unitPrice * e.quantity)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Running total</CardTitle>
                  </CardHeader>
                  {/* Wave 15 audit: under inc-VAT mode the previous layout
                      ("Items net" + "Subtotal" + "VAT" + "Total") buried
                      a confusing ex-VAT extraction line between the line
                      items and the gross total - e.g. Items 2100 +
                      Delivery 99.71 = 2199.71, but Subtotal showed
                      1912.79. Align with the public quote view + the
                      [id] editor: under inc-VAT show gross items +
                      delivery + Subtotal (incl VAT) + Total with a
                      "Includes VAT of R X" footnote. ex-VAT keeps the
                      legacy "Items net + Delivery + Subtotal + VAT
                      added on top + Total" layout. Also collapse the
                      "Items (gross)" + "Items net" duplicate row into
                      one "Items" line when there are no per-line
                      discounts (the typical case) - two identical
                      R-figures one under the other was visual noise. */}
                  <CardContent className="space-y-1.5 text-sm">
                    {renderTotalsBreakdown()}
                  </CardContent>
                </Card>

                {previewOpen && (
                  <Card collapsible defaultOpen={false} collapseLabel="Client preview">
                    <CardHeader>
                      <CardTitle className="text-base flex items-center gap-2">
                        <Eye className="w-4 h-4" /> Client preview
                      </CardTitle>
                      <CardDescription>What goes out in the quote email.</CardDescription>
                    </CardHeader>
                    <CardContent className="text-sm space-y-2">
                      <div className="rounded-lg border border-slate-200 p-3 bg-white">
                        <div className="flex items-center justify-between mb-2">
                          <p className="font-semibold">{eventName || "Untitled quote"}</p>
                          {quoteNumber && <span className="text-[11px] text-slate-500">{quoteNumber}</span>}
                        </div>
                        <p className="text-xs text-slate-500 mb-3">
                          {eventDate ? new Date(eventDate).toLocaleDateString("en-ZA") : "-"}
                          {eventTime ? ` at ${formatClock(eventTime)}` : ""}
                          {servicePlan && servicePlan.length > 1 && <span className="mt-2 block text-sm font-semibold">{describeServiceSittings(servicePlan)}</span>}
                          {guestCount ? ` • ${guestCount} guests` : ""}
                        </p>
                        <ul className="space-y-1 mb-3">
                          {menuItems.filter((l) => l.name).map((l, i) => {
                            // Same qty resolution as `computed` so the
                            // preview's line money matches the total
                            // (per-person override honoured).
                            const q =
                              l.pricingMode === "per_person"
                                ? (typeof l.quantity === "number" && l.quantity > 0 ? l.quantity : guestCount)
                                : l.pricingMode === "flat" ? 1 : l.quantity;
                            const net = l.unitPrice * q * (1 - l.discountPct / 100);
                            return (
                              <li key={i} className="flex justify-between text-xs">
                                <span className="text-slate-700">{l.service_sitting_sequence ? `Sitting ${l.service_sitting_sequence} · ` : ""}{l.name} × {q}</span>
                                <span className="text-slate-900 font-medium">{fmtR(net)}</span>
                              </li>
                            );
                          })}
                          {equipment.filter((e) => e.name).map((e, i) => (
                            <li key={`e${i}`} className="flex justify-between text-xs">
                              <span className="text-slate-700">{e.service_sitting_sequence ? `Sitting ${e.service_sitting_sequence} · ` : ""}{e.name} × {e.quantity}</span>
                              <span className="text-slate-900 font-medium">{fmtR(e.unitPrice * e.quantity)}</span>
                            </li>
                          ))}
                          {/* Delivery line mirrors what shows on the
                              public quote PDF + email. Hidden when
                              there's no fee so on-site / collection
                              quotes stay clean. */}
                          {computed.deliveryFee > 0 && (
                            // Distance intentionally omitted from the
                            // client-facing line. The kitchen-to-venue
                            // km is internal context the operator uses
                            // to validate the fee, not something the
                            // client needs to see (and it can prompt
                            // unnecessary back-and-forth on quotes).
                            <li className="flex justify-between text-xs">
                              <span className="text-slate-700">Delivery</span>
                              <span className="text-slate-900 font-medium">{fmtR(computed.deliveryFee)}</span>
                            </li>
                          )}
                          {computed.collectionFee > 0 && (
                            <li className="flex justify-between text-xs">
                              <span className="text-slate-700">Collection</span>
                              <span className="text-slate-900 font-medium">{fmtR(computed.collectionFee)}</span>
                            </li>
                          )}
                        </ul>
                        <div className="flex justify-between font-semibold border-t pt-2">
                          <span>Total (incl. VAT)</span>
                          <span className="text-brand-primary">{fmtR(computed.total)}</span>
                        </div>
                        {internalNotes && (
                          <p className="mt-3 text-xs text-slate-600 italic whitespace-pre-wrap border-t pt-2">{internalNotes}</p>
                        )}
                      </div>
                      {validityDays !== null && validityDays >= 0 && (
                        <p className="text-[11px] text-slate-500 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Quote valid for {validityDays} day{validityDays === 1 ? "" : "s"}.
                        </p>
                      )}
                    </CardContent>
                  </Card>
                )}

                {!email && clientName && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                    <span>Add a client email so we can send the branded quote when you hit Save & Send.</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </PortalShell>

        <Footer />
      </div>

      <ChatBot userRole="admin" companyId={companyId || undefined} />

      {/* Phase 3 #1: allergen gate. Triggered from handleSend when one
       *  or more picked menu items has allergens_reviewed_at = NULL.
       *  The staffer can either go back and review (Cancel) or accept
       *  the risk (Send anyway). The bypass path also stamps a console
       *  warning so the action is at least observable in dev. */}
      <AlertDialog open={allergenGateOpen} onOpenChange={setAllergenGateOpen}>
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-amber-700">
              <AlertTriangle className="w-5 h-5" />
              Allergens not reviewed
            </AlertDialogTitle>
            <AlertDialogDescription>
              {unreviewedAllergenLines.length === 1 ? "1 item" : `${unreviewedAllergenLines.length} items`}{" "}
              on this quote haven't had their allergen declaration signed off:
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="text-sm text-slate-700 list-disc pl-6 space-y-1 max-h-40 overflow-y-auto">
            {unreviewedAllergenLines.map((l) => (
              <li key={l.id}>{l.name || "(unnamed line)"}</li>
            ))}
          </ul>
          <p className="text-xs text-slate-500">
            Sending now puts the client and kitchen on the hook without a signed allergen statement. Open each item on{" "}
            <Link href={withSlug("/admin/menu")} className="underline" target="_blank">Menu</Link>{" "}
            and save it to mark it reviewed, or send anyway if the risk is accepted.
          </p>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setAllergenGateOpen(false)}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setAllergenGateOpen(false);
                console.warn(
                  "[quotes/new] allergen gate bypassed - send with unreviewed items:",
                  unreviewedAllergenLines.map((l) => ({ id: l.menu_item_id, name: l.name })),
                );
                void handleSend({ bypassAllergenGate: true });
              }}
              className="bg-amber-600 hover:bg-amber-700"
            >
              Review email next
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* TIGHTEN I.66: preview-and-edit dialog. Opens after Save & Send
          + the allergens check passes. Operator sees the resolved
          template, edits the subject and body if they want, then
          clicks Send to actually email the client. If they Cancel,
          the quote is already persisted (so their content edits
          aren't lost) but the email doesn't fire. */}
      {companyId && (
        <QuoteSendDialog
          open={!!sendDialogQuote}
          onOpenChange={(open) => {
            if (!open) setSendDialogQuote(null);
          }}
          companyId={companyId}
          quote={{
            ...sendDialogQuote,
            menu_items: (sendDialogQuote as any)?.menu_items ?? null,
            equipment_items: (sendDialogQuote as any)?.equipment_items ?? null,
          }}
          tenantName={null}
          onSent={() => {
            setAppliedChangeRequest(null);
            setSendDialogQuote(null);
            router.push(withSlug("/admin/quotes"));
          }}
        />
      )}
    </>
  );
}

// Small summary-row component used in the running-total card.
function Row({ label, value, muted, tone }: { label: string; value: string; muted?: boolean; tone?: "warm" | "discount" | "bold" }) {
  const valueClass =
    tone === "warm" ? "text-amber-600 font-medium" :
    tone === "discount" ? "text-rose-600 font-medium" :
    tone === "bold" ? "text-brand-primary font-bold text-lg" :
    "text-slate-900 font-medium";
  return (
    <div className="flex items-baseline justify-between">
      <span className={`text-xs ${muted ? "text-slate-500" : "text-slate-600"}`}>{label}</span>
      <span className={valueClass}>{value}</span>
    </div>
  );
}
