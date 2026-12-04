/**
 * /admin/kitchen-schedule - weekly grid view of every kitchen
 * staffer's planned roster for the selected week.
 *
 * Wave 36.1. Mirrors /admin/driver-schedule.tsx 1:1 - same week
 * navigation, same Mon-Sun grid, same click-empty-cell-to-roster
 * pattern. Uses the kitchen_shifts table (planned + actual per
 * chef per day).
 *
 * What's different from driver-schedule:
 *   - Cells render planned hours (e.g. "9.0h planned") not actual
 *   - When actual_start has been stamped, the cell flips to a
 *     two-line "8a-5p / 8h actual" so the operator can see lateness
 *     at a glance.
 *   - Late / missed status badges (status='missed' or planned_start
 *     was past with no actual_start)
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { UserRole } from "@/types/app";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { DynamicNav } from "@/components/DynamicNav";
import { PortalShell, PortalHeader, StatTile } from "@/components/portal/ui";
import { Footer } from "@/components/Footer";
import { NoIndexMeta } from "@/components/NoIndexMeta";
import { useAuth } from "@/contexts/AuthContext";
import { useOrderRefreshSignal } from "@/hooks/useOrderRefreshSignal";
import { supabase } from "@/integrations/supabase/client";
import { CalendarClock, CalendarPlus, ChevronLeft, ChevronRight, Loader2, Download, RefreshCw, AlertTriangle, Users, LayoutGrid, Calendar as CalendarIcon, Clock, MessageSquare } from "lucide-react";
import Link from "next/link";
import { useTenantHref } from "@/lib/tenantUrl";
import { staffOrderHref } from "@/lib/orderUrls";
import { DEFAULT_TENANT_TIMEZONE, tenantToday, toLocalISO, toZonedISO } from "@/lib/localDate";
import { LogKitchenShiftModal, type EditableShift } from "@/components/admin/LogKitchenShiftModal";
import { ShiftTasksChips } from "@/components/admin/ShiftTasksChips";
import { WhatsAppTemplateSend } from "@/components/messaging/WhatsAppTemplateSend";
import { WhatsAppManualStaffSend } from "@/components/messaging/WhatsAppManualStaffSend";
import { formatDate } from "@/lib/formatters";
import { AddShiftTaskModal } from "@/components/admin/AddShiftTaskModal";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  listTasksForShifts,
  type ShiftTaskRow,
} from "@/services/staffShiftTasksService";
import {
  displayRosterRole,
  filterRosterStaff,
  rosterDepartmentAliases,
  resolveRosterProfileId,
  type RosterDepartmentRow,
} from "@/lib/rosterStaff";

import { kitchenRoleStartForDay, type KitchenRoleAttendance, roleAttendanceWindow, projectCompletedRoleAttendance } from "@/lib/kitchenRoleAttendance";

interface Staffer {
  id: string;
  full_name: string;
  email: string;
  role: string;
  active_role: string | null;
  /** Login-backed staff keep their profile id here. Tablet-only staff do not. */
  profile_id: string | null;
  /** Kitchen staff-directory id. Present for tablet-only staff. */
  staff_member_id: string | null;
  phone: string | null;
  phone_number?: string | null;
  mobile_number?: string | null;
}

interface ShiftRow {
  id: string;
  staff_id: string | null;
  staff_member_id: string | null;
  shift_date: string;
  planned_start: string | null;
  planned_end: string | null;
  actual_start: string | null;
  actual_end: string | null;
  status: string;
  rate_multiplier: number | null;
  notes: string | null;
  // Wave 43 T1: delivery shifts link to the order they served.
  // Surfaced on the order detail panel "Assigned shifts" list.
  order_id: string | null;
}

// The kitchen tablet and the legacy self-service duty page record live
// attendance in separate tables.  The roster remains the source of planned
// coverage, but the schedule must project either live clock into the matching
// roster row so an on-duty person is never shown as missed.
interface DutyAttendanceRow {
  staff_id: string | null;
  shift_start: string | null;
}

interface TileAttendanceRow {
  staff_member_id: string | null;
  shift_start: string | null;
}

interface StaffMemberLinkRow {
  id: string;
  linked_profile_id: string | null;
  email: string | null;
  full_name: string | null;
  role_title: string | null;
  phone: string | null;
}

function staffRosterKey(profileId: string | null | undefined, staffMemberId: string | null | undefined): string {
  return profileId || (staffMemberId ? `member:${staffMemberId}` : "");
}

async function loadKitchenShifts(
  companyId: string,
  fromIso: string,
  toIso: string,
): Promise<{ data: ShiftRow[] | null; error: any }> {
  const base = (columns: string) => (supabase as any)
    .from("kitchen_shifts")
    .select(columns)
    .eq("company_id", companyId)
    .in("shift_type", ["kitchen", "kitchen_and_cleaning"])
    .gte("shift_date", fromIso)
    .lte("shift_date", toIso)
    .is("deleted_at", null);

  const current = await base("id, staff_id, staff_member_id, shift_date, planned_start, planned_end, actual_start, actual_end, status, rate_multiplier, notes, order_id");
  if (!current.error) return current as { data: ShiftRow[] | null; error: any };

  // Deploys can reach the web app before the Supabase migration is applied.
  // Fall back to the legacy query instead of blanking the entire schedule in
  // that short window. The new staff-member capability becomes active as
  // soon as the migration is present.
  const legacy = await base("id, staff_id, shift_date, planned_start, planned_end, actual_start, actual_end, status, rate_multiplier, notes, order_id");
  if (legacy.error) return legacy as { data: ShiftRow[] | null; error: any };
  return {
    data: ((legacy.data || []) as Omit<ShiftRow, "staff_member_id">[]).map((shift) => ({
      ...shift,
      staff_member_id: null,
    })),
    error: null,
  };
}

// Wave 66.2 - event overlay rows. The schedule needs to surface the
// demand side (orders booked for the day) alongside the supply side
// (chefs rostered) so the operator can see "16 May has a 43-guest
// event and zero chefs" at a glance instead of bouncing between
// /admin/orders and this page.
interface OrderForCal {
  id: string;
  order_number: string | null;
  client_name: string | null;
  event_date: string;
  guest_count: number | null;
  status: string;
}

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function startOfWeek(d: Date): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (out.getDay() + 6) % 7; // Mon=0, Sun=6
  out.setDate(out.getDate() - day);
  return out;
}

function addDays(d: Date, n: number): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() + n);
  return out;
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function endOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

function plannedHours(start: string | null, end: string | null): number {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 0;
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  return Math.max(0, (endMin - startMin) / 60);
}

function actualHours(start: string | null, end: string | null): number {
  if (!start || !end) return 0;
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  if (isNaN(s) || isNaN(e) || e <= s) return 0;
  return (e - s) / 3_600_000;
}

function fmtTime(t: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":");
  return `${h}:${m}`;
}

function KitchenScheduleGrid() {
  const { user } = useAuth() as any;
  const userRole = ((user as any)?.active_role || (user as any)?.role || UserRole.ADMIN).toString();
  const router = useRouter();
  const { withSlug } = useTenantHref();
  const companyId = user?.company_id;
  // TIGHTEN I.119 (2026-06-02): refetch when an order edit lands in any tab.
  const refreshSignal = useOrderRefreshSignal(companyId);
  const [weekStart, setWeekStart] = useState<Date>(startOfWeek(new Date()));
  const [selectedDayIso, setSelectedDayIso] = useState(() => toLocalISO(new Date()));
  const [isFullScheduleOpen, setIsFullScheduleOpen] = useState(false);

  // Wave 66.6 - honour ?date=YYYY-MM-DD URL param. The Wave 66.4
  // timeline rewrite repointed the kitchen_prep_in_progress dot to
  // /admin/kitchen-schedule?date={event_date}, but the page ignored
  // the param and always landed on the current week. Now: when the
  // URL carries a parseable date, jump to the week that contains it.
  useEffect(() => {
    if (!router.isReady) return;
    const raw = typeof router.query.date === "string" ? router.query.date : null;
    if (!raw) return;
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return;
    setWeekStart(startOfWeek(parsed));
    setSelectedDayIso(raw);
  }, [router.isReady, router.query.date]);
  // Wave 66.2 - view mode. Week = the original Mon-Sun grid.
  // Month = a 4-6 row calendar overview showing chef count + event
  // count per day; click a day to drop back into week view for that
  // week. Operators planning the next two months reach for the
  // month view first; daily ops stay on week.
  const [viewMode, setViewMode] = useState<"week" | "month">("week");
  const [monthCursor, setMonthCursor] = useState<Date>(startOfMonth(new Date()));
  const [staff, setStaff] = useState<Staffer[]>([]);
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [orders, setOrders] = useState<OrderForCal[]>([]);
  const [loading, setLoading] = useState(true);
  // Silent-failure audit: a swallowed load error left the grid
  // reading "no kitchen staff". Keep the failure visible with Retry.
  const [loadError, setLoadError] = useState<string | null>(null);
  // Tenant wall clock for the "today" column highlight + missed-shift
  // detection, so a travelling operator's browser timezone can't
  // shift the roster day (same pattern as the admin dashboard).
  const [tenantTimezone, setTenantTimezone] = useState<string | null>(null);
  const [logTarget, setLogTarget] = useState<{ staffId: string | null; staffMemberId: string | null; staffName: string; date: string } | null>(null);
  // Audit fix (2026-07-05): edit / remove an existing rostered shift.
  // Before this the page could only create; a wrong roster was stuck.
  const [editTarget, setEditTarget] = useState<{ staffId: string | null; staffMemberId: string | null; staffName: string; date: string; shift: EditableShift } | null>(null);
  // Wave 41 Phase 3: per-shift task chips (kitchen / cleaning /
  // delivery / shopping / waitering / setup / breakdown / admin).
  // Indexed by shift_id for O(1) cell render lookup.
  const [tasksByShift, setTasksByShift] = useState<Map<string, ShiftTaskRow[]>>(new Map());
  const [addTaskTarget, setAddTaskTarget] = useState<{ shiftId: string; assignedUserId: string | null } | null>(null);

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  // Wave 66.2 - compute the date range we need to fetch for. Week
  // view pulls 7 days; month view pulls the whole month grid (which
  // can run Mon of week containing the 1st through Sun of week
  // containing the last day, up to 42 days).
  const fetchRange = useMemo(() => {
    if (viewMode === "month") {
      const monthFirst = startOfMonth(monthCursor);
      const monthLast = endOfMonth(monthCursor);
      const gridStart = startOfWeek(monthFirst);
      const gridEnd = addDays(startOfWeek(monthLast), 6);
      return { from: gridStart, to: gridEnd };
    }
    return { from: weekStart, to: addDays(weekStart, 6) };
  }, [viewMode, monthCursor, weekStart]);

  useEffect(() => {
    if (!companyId) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await (supabase as any)
        .from("companies")
        .select("timezone")
        .eq("id", companyId)
        .maybeSingle();
      if (!cancelled && !error) setTenantTimezone((data as any)?.timezone || null);
    })();
    return () => { cancelled = true; };
  }, [companyId]);

  const load = async () => {
    if (!companyId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const fromIso = toLocalISO(fetchRange.from);
      const toIso = toLocalISO(fetchRange.to);
      const clockWindow = roleAttendanceWindow(fromIso, toIso);
      const [staffRes, shiftsRes, ordersRes, dutyAttendanceRes, tileAttendanceRes, kitchenMembersRes, roleAttendanceRes] = await Promise.all([
        // Kitchen roster eligibility is department-specific. Admins
        // can manage the page, but they should not appear as chefs
        // unless their assigned role or department includes kitchen.
        (supabase as any)
          .from("profiles")
          .select("id, full_name, email, role, active_role, is_active, phone_number, mobile_number")
          .eq("company_id", companyId)
          .is("deleted_at", null)
          .order("full_name", { ascending: true }),
        // Wave 40.4: kitchen_shifts now backs both kitchen + cleaning
        // rosters via the shift_type column. This page stays
        // kitchen-only via the IN filter; the cleaning equivalent
        // lives at /admin/cleaning-schedule.
        loadKitchenShifts(companyId, fromIso, toIso),
        // Wave 66.2 - pull orders within the range so the calendar
        // shows the demand side (events booked) alongside the supply
        // side (chefs rostered). Excludes cancelled so the overlay
        // doesn't include a dead-and-buried run.
        (supabase as any)
          .from("orders")
          .select("id, order_number, client_name, event_date, guest_count, status")
          .eq("company_id", companyId)
          .is("deleted_at", null)
          .gte("event_date", fromIso)
          .lte("event_date", toIso)
          .neq("status", "cancelled")
          .order("event_date", { ascending: true }),
        // Legacy per-login duty clock-ins.
        (supabase as any)
          .from("kitchen_duty_shifts")
          .select("staff_id, shift_start")
          .eq("company_id", companyId)
          .eq("is_active", true)
          .is("shift_end", null),
        // The primary kitchen tablet clock-in flow. Its staff_member_id is
        // resolved to a profile below before it is joined to the roster.
        (supabase as any)
          .from("kitchen_staff_shifts")
          .select("staff_member_id, shift_start")
          .eq("company_id", companyId)
          .eq("department", "kitchen")
          .is("shift_end", null)
          .is("deleted_at", null),
        // The kitchen staff directory is another valid source of roster
        // eligibility. Some older staff accounts were added here but never
        // received a matching user_departments row, which previously made
        // them disappear from the shift planner.
        (supabase as any)
          .from("kitchen_staff_members")
          .select("id, linked_profile_id, email, full_name, role_title, phone")
          .eq("company_id", companyId)
          .eq("is_active", true)
          .contains("departments", ["kitchen"])
          .is("deleted_at", null),
        (supabase as any)
          .from("role_work_sessions")
          .select("user_id, role, started_at, ended_at")
          .eq("company_id", companyId)
          .in("role", ["kitchen", "kitchen_manager"])
          .gte("started_at", clockWindow.from).lt("started_at", clockWindow.to),
      ]);
      if (roleAttendanceRes.error) throw roleAttendanceRes.error;
      if (staffRes.error) throw staffRes.error;
      if (shiftsRes.error) throw shiftsRes.error;
      if (ordersRes.error) throw ordersRes.error;
      // Attendance is an enhancement to the roster, not a reason to hide
      // the roster. Keep the planned schedule visible if an older tenant's
      // row-level policy does not expose one of the live-clock tables yet.
      if (dutyAttendanceRes.error) console.warn("Could not load legacy kitchen duty attendance:", dutyAttendanceRes.error);
      if (tileAttendanceRes.error) console.warn("Could not load kitchen tablet attendance:", tileAttendanceRes.error);
      if (kitchenMembersRes.error) console.warn("Could not load kitchen staff directory:", kitchenMembersRes.error);
      const staffRows = ((staffRes.data || []) as Array<Omit<Staffer, "profile_id" | "staff_member_id"> & { is_active?: boolean | null }>)
        .filter((row) => row.is_active !== false || ((shiftsRes.data || []) as ShiftRow[]).some((shift) => shift.staff_id === row.id))
        .map((row) => ({
        ...row,
        profile_id: row.id,
        staff_member_id: null,
        phone: row.mobile_number || row.phone_number || null,
      }));
      let departmentRows: RosterDepartmentRow[] = [];
      if (staffRows.length > 0) {
        const departmentRes = await (supabase as any)
          .from("user_departments")
          .select("user_id, department")
          .in("user_id", staffRows.map((row) => row.id))
          .in("department", rosterDepartmentAliases("kitchen"));
        // Do not blank the full roster if this supporting mapping is
        // temporarily unavailable: direct kitchen roles and the kitchen
        // staff directory below remain valid eligibility sources.
        if (departmentRes.error) {
          console.warn("Could not load kitchen department assignments:", departmentRes.error);
        } else {
          departmentRows = (departmentRes.data || []) as RosterDepartmentRow[];
        }
      }
      const staffMemberLinks = (kitchenMembersRes.data || []) as StaffMemberLinkRow[];
      const kitchenProfileIds = new Set(
        filterRosterStaff(staffRows, departmentRows, "kitchen").map((row) => row.id),
      );
      // A saved roster assignment is evidence of department membership too.
      // Keep scheduled managers visible even if their primary role changed.
      for (const shift of (shiftsRes.data || []) as ShiftRow[]) {
        if (shift.staff_id) kitchenProfileIds.add(shift.staff_id);
      }
      for (const session of (roleAttendanceRes.data || []) as KitchenRoleAttendance[]) {
        kitchenProfileIds.add(session.user_id);
      }
      const kitchenProfileForMember = (member: StaffMemberLinkRow) =>
        resolveRosterProfileId(member, staffRows, kitchenProfileIds);
      const rosterStaff = new Map<string, Staffer>();
      for (const profile of staffRows) {
        if (kitchenProfileIds.has(profile.id)) rosterStaff.set(profile.id, profile);
      }
      for (const member of staffMemberLinks) {
        const profileId = kitchenProfileForMember(member);
        if (profileId) {
          const profile = staffRows.find((row) => row.id === profileId);
          if (profile) rosterStaff.set(profile.id, { ...profile, phone: profile.phone || member.phone });
        } else {
          // Kitchen tablet staff do not need their own application login.
          // Keep them in the roster as first-class people, keyed by their
          // staff-directory id, so their planned hours and live tile clock
          // are visible instead of disappearing simply because no profile
          // exists for them.
          rosterStaff.set(`member:${member.id}`, {
            id: `member:${member.id}`,
            profile_id: null,
            staff_member_id: member.id,
            full_name: member.full_name || member.email || "Kitchen team member",
            email: member.email || "",
            role: member.role_title || "kitchen staff",
            active_role: null,
            phone: member.phone,
          });
        }
      }
      setStaff(Array.from(rosterStaff.values()).sort((a, b) => a.full_name.localeCompare(b.full_name)));
      const profileIdByStaffMember = new Map<string, string>();
      for (const member of staffMemberLinks) {
        const profileId = kitchenProfileForMember(member);
        if (profileId) profileIdByStaffMember.set(member.id, profileId);
      }
      const kitchenMemberIds = new Set(staffMemberLinks.map((member) => member.id));
      const shiftRows = ((shiftsRes.data || []) as ShiftRow[]).flatMap((shift) => {
        if (shift.staff_member_id && kitchenMemberIds.has(shift.staff_member_id)) {
          // Keep the directory identity when its profile is not a kitchen
          // role; a stale email/profile link must never relabel the shift.
          return [{
            ...shift,
            staff_id: profileIdByStaffMember.get(shift.staff_member_id) || null,
          }];
        }
        if (shift.staff_id && !kitchenProfileIds.has(shift.staff_id)) return [];
        return [shift];
      });
      const tileAttendance = (tileAttendanceRes.data || []) as TileAttendanceRow[];

      // Keep the earliest live start if a person has entries in both clock-in
      // systems. This avoids double-counting while preserving their real
      // on-duty time.
      const activeStartByStaff = new Map<string, string>();
      const recordActiveStart = (staffKey: string, start: string | null) => {
        if (!staffKey || !start || Number.isNaN(new Date(start).getTime())) return;
        const current = activeStartByStaff.get(staffKey);
        if (!current || new Date(start).getTime() < new Date(current).getTime()) {
          activeStartByStaff.set(staffKey, start);
        }
      };
      for (const row of (dutyAttendanceRes.data || []) as DutyAttendanceRow[]) {
        recordActiveStart(staffRosterKey(row.staff_id, null), row.shift_start);
      }
      const profileByStaffMember = new Map(
        staffMemberLinks.map((row) => [row.id, row]),
      );
      for (const row of tileAttendance) {
        const staffMember = profileByStaffMember.get(row.staff_member_id || "");
        // Older staff tiles may predate linked_profile_id. Resolve those
        // email-only links against kitchen-eligible profiles only.
        const profileId = staffMember ? kitchenProfileForMember(staffMember) : null;
        // Keep both identities when they exist. Older shifts may be keyed
        // to the profile while new tablet-only roster rows are keyed to the
        // staff-directory member id.
        recordActiveStart(staffRosterKey(profileId, null), row.shift_start);
        recordActiveStart(staffRosterKey(null, row.staff_member_id), row.shift_start);
      }

      const roleAttendance = (roleAttendanceRes.data || []) as KitchenRoleAttendance[];
      const attendanceTimezone = tenantTimezone || DEFAULT_TENANT_TIMEZONE;
      for (const row of roleAttendance) {
        const date = toZonedISO(new Date(row.started_at), attendanceTimezone);
        const start = kitchenRoleStartForDay(roleAttendance, row.user_id, date, attendanceTimezone);
        recordActiveStart(staffRosterKey(row.user_id, null), start);
        for (const member of staffMemberLinks) {
          if (kitchenProfileForMember(member) === row.user_id) {
            recordActiveStart(staffRosterKey(null, member.id), start);
          }
        }
      }

      const scheduleRows = shiftRows.map((shift) => {
        const liveStart = activeStartByStaff.get(staffRosterKey(shift.staff_id, shift.staff_member_id));
        // Attendance only belongs on the roster shift for the date on which
        // it started; otherwise an overnight/open clock would incorrectly
        // mark a future shift as active.
        if (!liveStart || shift.actual_end || ["cancelled", "completed"].includes(shift.status) || toZonedISO(new Date(liveStart), attendanceTimezone) !== shift.shift_date) return shift;
        return {
          ...shift,
          actual_start: shift.actual_start || liveStart,
          status: shift.actual_end ? shift.status : "active",
        };
      });
      // If someone used the tablet clock before a roster row was created,
      // show the real on-duty session rather than hiding them. This is also
      // the safe fallback during the short period before the staff-member
      // migration reaches the database; these synthetic rows are read-only.
      const scheduledKeys = new Set(scheduleRows.map((shift) => `${staffRosterKey(shift.staff_id, shift.staff_member_id)}|${shift.shift_date}`));
      for (const [key, liveStart] of activeStartByStaff) {
        const shiftDate = toZonedISO(new Date(liveStart), attendanceTimezone);
        if (shiftDate < fromIso || shiftDate > toIso || scheduledKeys.has(`${key}|${shiftDate}`)) continue;
        const person = rosterStaff.get(key);
        if (!person) continue;
        scheduleRows.push({
          id: `live:${key}:${shiftDate}`,
          staff_id: person.profile_id,
          staff_member_id: person.staff_member_id,
          shift_date: shiftDate,
          planned_start: null,
          planned_end: null,
          actual_start: liveStart,
          actual_end: null,
          status: "active",
          rate_multiplier: null,
          notes: null,
          order_id: null,
        });
      }
      setShifts(projectCompletedRoleAttendance(scheduleRows, roleAttendance, "kitchen", (row) => row.staff_id || profileIdByStaffMember.get(row.staff_member_id || "") || null, attendanceTimezone));
      setOrders((ordersRes.data || []) as OrderForCal[]);
      // Phase 3: pull tasks for every shift in this week in one
      // batch. Empty map until shifts exist, no extra round-trip.
      const shiftIds = shiftRows.map((s) => s.id);
      if (shiftIds.length > 0) {
        const taskMap = await listTasksForShifts(supabase as any, shiftIds);
        setTasksByShift(taskMap);
      } else {
        setTasksByShift(new Map());
      }
    } catch (e: any) {
      // Surface the failure instead of quietly rendering an empty
      // grid that reads as "no staff rostered".
      setLoadError(e?.message || "Could not load the kitchen schedule. Please try again.");
      setStaff([]);
      setShifts([]);
      setOrders([]);
      setTasksByShift(new Map());
    } finally {
      setLoading(false);
    }
  };

  const refreshTasks = async () => {
    const shiftIds = shifts.map((s) => s.id);
    if (shiftIds.length === 0) return;
    const taskMap = await listTasksForShifts(supabase as any, shiftIds);
    setTasksByShift(taskMap);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, weekStart, monthCursor, viewMode, refreshSignal, tenantTimezone]);

  useEffect(() => {
    if (!companyId) return;

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void load();
      }, 400);
    };

    const channelSuffix = Math.random().toString(36).slice(2, 10);
    const channel = supabase
      .channel(`admin-kitchen-schedule-${companyId}-${channelSuffix}`)
      .on("postgres_changes" as any, {
        event: "*",
        schema: "public",
        table: "orders",
        filter: `company_id=eq.${companyId}`,
      }, refresh)
      .on("postgres_changes" as any, {
        event: "*",
        schema: "public",
        table: "kitchen_shifts",
        filter: `company_id=eq.${companyId}`,
      }, refresh)
      .on("postgres_changes" as any, {
        event: "*",
        schema: "public",
        table: "kitchen_duty_shifts",
        filter: `company_id=eq.${companyId}`,
      }, refresh)
      .on("postgres_changes" as any, {
        event: "*",
        schema: "public",
        table: "role_work_sessions",
        filter: `company_id=eq.${companyId}`,
      }, refresh)
      .on("postgres_changes" as any, {
        event: "*",
        schema: "public",
        table: "kitchen_staff_shifts",
        filter: `company_id=eq.${companyId}`,
      }, refresh)
      .on("postgres_changes" as any, {
        event: "*",
        schema: "public",
        table: "staff_shift_tasks",
        filter: `company_id=eq.${companyId}`,
      }, refresh)
      .on("postgres_changes" as any, {
        event: "*",
        schema: "public",
        table: "profiles",
        filter: `company_id=eq.${companyId}`,
      }, refresh)
      .subscribe();

    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener("focus", refresh);
      if (debounceTimer) clearTimeout(debounceTimer);
      void channel.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, weekStart, monthCursor, viewMode, tenantTimezone]);

  const shiftIndex = useMemo(() => {
    const map: Record<string, ShiftRow[]> = {};
    for (const s of shifts) {
      const key = `${staffRosterKey(s.staff_id, s.staff_member_id)}|${s.shift_date}`;
      if (!map[key]) map[key] = [];
      map[key].push(s);
    }
    return map;
  }, [shifts]);

  // Wave 66.2 - orders bucketed by event_date for O(1) cell lookup.
  // Shape: 'YYYY-MM-DD' -> [event rows]. Drives both the week-view
  // events row and the month-view per-day chips.
  const ordersByDate = useMemo(() => {
    const map = new Map<string, OrderForCal[]>();
    for (const o of orders) {
      if (!o.event_date) continue;
      const arr = map.get(o.event_date);
      if (arr) arr.push(o); else map.set(o.event_date, [o]);
    }
    return map;
  }, [orders]);

  // Wave 66.2 - shifts bucketed by date (ignoring staff_id) so the
  // month view can render a single chef-count chip per day without
  // walking the full shift list per cell.
  const shiftsByDate = useMemo(() => {
    const map = new Map<string, ShiftRow[]>();
    for (const s of shifts) {
      const arr = map.get(s.shift_date);
      if (arr) arr.push(s); else map.set(s.shift_date, [s]);
    }
    return map;
  }, [shifts]);

  const dayTotals = useMemo(() => {
    return weekDays.map((d) => {
      const iso = toLocalISO(d);
      let h = 0;
      for (const s of shifts) {
        if (s.shift_date !== iso) continue;
        h += plannedHours(s.planned_start, s.planned_end);
      }
      return h;
    });
  }, [shifts, weekDays]);

  const weekLabel = `${weekStart.toLocaleDateString("en-ZA", { day: "numeric", month: "short" })} - ${addDays(weekStart, 6).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })}`;

  // "Today" follows the tenant's wall clock, not the browser's.
  const todayIso = toLocalISO(tenantToday(tenantTimezone || DEFAULT_TENANT_TIMEZONE));
  const selectedDay = new Date(`${selectedDayIso}T12:00:00`);
  const selectedDayShifts = shifts
    .filter((shift) => shift.shift_date === selectedDayIso)
    .sort((a, b) => (a.planned_start || "").localeCompare(b.planned_start || ""));
  const selectedDayOrders = ordersByDate.get(selectedDayIso) || [];

  // Command-centre stat row: real aggregates over the fetched range
  // (week or month grid). Missed = flagged by the clock sweep OR a
  // past scheduled shift never clocked in.
  const stats = useMemo(() => {
    let plannedH = 0;
    let missed = 0;
    for (const s of shifts) {
      plannedH += plannedHours(s.planned_start, s.planned_end);
      const isPast = s.shift_date < todayIso;
      if (!s.actual_start && (s.status === "missed" || (isPast && s.status === "scheduled"))) missed += 1;
    }
    return { plannedH, missed };
  }, [shifts, todayIso]);

  return (
    <>
      <Head><title>Kitchen schedule - CateringMS</title></Head>
      <NoIndexMeta />
      <DynamicNav userRole={userRole} />
      <div className="admin-page-shell">
        <PortalShell className="min-h-0 bg-transparent dark:bg-transparent">
          <div className="space-y-4">
            <PortalHeader
              variant="hero"
              title="Kitchen schedule"
              icon={CalendarClock}
              subtitle="Plan kitchen shifts and review staffing and event coverage."
              meta={
                !loading && !loadError ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      {staff.length} kitchen member{staff.length === 1 ? "" : "s"} on the roster
                    </span>
                    {staff.some((person) => !person.profile_id) && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/40 bg-amber-100/15 px-2.5 py-1 text-[11px] font-semibold text-white">
                        {staff.filter((person) => !person.profile_id).length} admin-managed · no login
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                      {shifts.length} shift{shifts.length === 1 ? "" : "s"} in view
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
                      {orders.length} event{orders.length === 1 ? "" : "s"} booked
                    </span>
                  </>
                ) : undefined
              }

            />

            <section
              aria-label="Schedule controls"
              className="grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:grid-cols-[auto_minmax(15rem,1fr)_auto] lg:items-center lg:gap-4"
            >
              <label className="min-w-0 text-xs font-semibold text-slate-600 dark:text-slate-300 lg:hidden">
                Schedule view
                <select
                  aria-label="Schedule view"
                  value={viewMode}
                  onChange={(event) => setViewMode(event.target.value as "week" | "month")}
                  className="mt-1 min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-base font-medium text-slate-900 focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="week">Week view</option>
                  <option value="month">Month view</option>
                </select>
              </label>

              <div className="hidden shrink-0 items-center rounded-md border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950 lg:inline-flex">
                <button
                  type="button"
                  onClick={() => setViewMode("week")}
                  aria-pressed={viewMode === "week"}
                  className={`inline-flex min-h-9 items-center gap-2 rounded px-3 text-sm font-medium transition ${viewMode === "week" ? "bg-white text-brand-primary shadow-sm dark:bg-slate-800" : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"}`}
                  title="One week of kitchen shifts"
                >
                  <LayoutGrid className="h-4 w-4" aria-hidden="true" /> Week
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("month")}
                  aria-pressed={viewMode === "month"}
                  className={`inline-flex min-h-9 items-center gap-2 rounded px-3 text-sm font-medium transition ${viewMode === "month" ? "bg-white text-brand-primary shadow-sm dark:bg-slate-800" : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"}`}
                  title="Monthly staffing and event overview"
                >
                  <CalendarIcon className="h-4 w-4" aria-hidden="true" /> Month
                </button>
              </div>

              <div className="grid min-w-0 grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2 lg:flex lg:justify-center">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-11 w-11"
                  aria-label={viewMode === "week" ? "Previous week" : "Previous month"}
                  title={viewMode === "week" ? "Previous week" : "Previous month"}
                  onClick={() => viewMode === "week"
                    ? setWeekStart(addDays(weekStart, -7))
                    : setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() - 1, 1))}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
                <p className="min-w-0 text-center text-sm font-semibold tabular-nums text-slate-900 dark:text-white lg:min-w-[15rem]">
                  {viewMode === "week" ? weekLabel : monthCursor.toLocaleDateString("en-ZA", { month: "long", year: "numeric" })}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-11 w-11"
                  aria-label={viewMode === "week" ? "Next week" : "Next month"}
                  title={viewMode === "week" ? "Next week" : "Next month"}
                  onClick={() => viewMode === "week"
                    ? setWeekStart(addDays(weekStart, 7))
                    : setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1))}
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-2 lg:flex lg:shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 w-full lg:w-auto"
                  onClick={() => viewMode === "week"
                    ? setWeekStart(startOfWeek(new Date()))
                    : setMonthCursor(startOfMonth(new Date()))}
                >
                  {viewMode === "week" ? "This week" : "This month"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 w-full gap-1.5 lg:w-auto"
                  onClick={() => {
                    if (staff.length === 0) return;
                    const esc = (value: unknown) => {
                      if (value == null) return "";
                      const text = String(value).replace(/"/g, '""');
                      return /[",\n]/.test(text) ? `"${text}"` : text;
                    };
                    const lines = [["Kitchen staff member", "Email", "Day", "Date", "Planned start", "Planned end", "Planned hours", "Actual hours", "Status", "Rate multiplier"].join(",")];
                    const exportDays: Date[] = [];
                    for (let day = fetchRange.from; day <= fetchRange.to; day = addDays(day, 1)) exportDays.push(day);
                    for (const person of staff) {
                      for (const day of exportDays) {
                        const iso = toLocalISO(day);
                        for (const shift of shiftIndex[`${person.id}|${iso}`] || []) {
                          lines.push([
                            esc(person.full_name || ""), esc(person.email || ""),
                            esc(DAY_LABELS[(day.getDay() + 6) % 7]), esc(iso),
                            esc(fmtTime(shift.planned_start)), esc(fmtTime(shift.planned_end)),
                            esc(plannedHours(shift.planned_start, shift.planned_end).toFixed(2)),
                            esc(actualHours(shift.actual_start, shift.actual_end).toFixed(2)),
                            esc(shift.status || ""), esc(shift.rate_multiplier ?? 1),
                          ].join(","));
                        }
                      }
                    }
                    if (lines.length === 1) return;
                    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
                    const url = URL.createObjectURL(blob);
                    const anchor = document.createElement("a");
                    anchor.href = url;
                    anchor.download = `kitchen-schedule-${toLocalISO(fetchRange.from)}.csv`;
                    document.body.appendChild(anchor);
                    anchor.click();
                    document.body.removeChild(anchor);
                    URL.revokeObjectURL(url);
                  }}
                  disabled={staff.length === 0 || shifts.length === 0}
                >
                  <Download className="h-4 w-4" aria-hidden="true" /> Export CSV
                </Button>
              </div>
            </section>

            {/* Range summary stays permanently visible so the four operational totals are always available. */}
            <Card className="mb-4 border-slate-200 shadow-sm dark:border-slate-800">
              <CardHeader className="py-3">
                <div><CardTitle className="text-sm">Range summary</CardTitle><CardDescription className="max-w-3xl text-xs">Kitchen shifts in the selected range. Shift count includes active clock-ins without a saved roster shift; planned hours use saved start and end times.</CardDescription></div>
              </CardHeader>
              <CardContent className="border-t border-slate-200 pt-4 dark:border-slate-800"><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatTile
                label="Kitchen members"
                value={loading ? "…" : staff.length}
                icon={Users}
                hint="Kitchen-eligible staff"
              />
              <StatTile
                label="Kitchen shifts in view"
                value={loading ? "…" : shifts.length}
                icon={CalendarClock}
                hint={viewMode === "week" ? "This week" : "This month"}
              />
              <StatTile
                label="Planned hours"
                value={loading ? "…" : `${stats.plannedH.toFixed(1)}h`}
                icon={Clock}
                hint="Sum of rostered time"
              />
              <StatTile
                label="Events booked"
                value={loading ? "…" : orders.length}
                icon={CalendarIcon}
                hint={stats.missed > 0 ? `${stats.missed} missed shift${stats.missed === 1 ? "" : "s"} in range` : "Demand in this range"}
              />
              </div></CardContent>
            </Card>

            {!loading && staff.length > 0 && (
              <section aria-label="Kitchen roster" className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 md:hidden">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Kitchen roster</h2>
                  <p className="text-xs text-slate-500">
                    {staff.length} member{staff.length === 1 ? "" : "s"}
                    {staff.some((person) => !person.profile_id) ? ` · ${staff.filter((person) => !person.profile_id).length} admin-managed without login` : ""}
                  </p>
                </div>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {staff.map((person) => (
                    <li key={person.id} className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <span className="max-w-[14rem] truncate font-medium">{person.full_name || person.email}</span>
                      {!person.profile_id && <Badge variant="outline" className="border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">No login · admin-managed</Badge>}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <Card className="mb-4 border-brand-primary/20 shadow-sm">
              <CardHeader className="flex flex-row items-start justify-between gap-3 border-b border-brand-primary/10 bg-brand-primary/5 pb-3 dark:bg-brand-primary/10">
                <div className="min-w-0">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                    {selectedDayIso === todayIso ? "Today" : selectedDay.toLocaleDateString("en-ZA", { weekday: "long" })}
                    <Badge variant="outline" className="border-brand-primary/25 bg-white text-brand-primary dark:bg-slate-900">{selectedDay.toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}</Badge>
                  </CardTitle>
                  <CardDescription className="mt-1 text-xs">Day details open first. Use the full schedule only when you need wider planning.</CardDescription>
                </div>
                <Button type="button" size="sm" onClick={() => setIsFullScheduleOpen(true)} className="h-9 shrink-0 gap-1.5">Open full schedule <ChevronRight className="h-3.5 w-3.5" /></Button>
              </CardHeader>
              <CardContent className="p-4 sm:p-5">
                <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"><p className="text-[11px] text-slate-500">Events</p><p className="mt-1 text-xl font-semibold tabular-nums">{loading ? "…" : selectedDayOrders.length}</p></div>
                  <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"><p className="text-[11px] text-slate-500">Shifts</p><p className="mt-1 text-xl font-semibold tabular-nums">{loading ? "…" : selectedDayShifts.length}</p></div>
                  <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"><p className="text-[11px] text-slate-500">Kitchen team</p><p className="mt-1 text-xl font-semibold tabular-nums">{loading ? "…" : new Set(selectedDayShifts.map((shift) => staffRosterKey(shift.staff_id, shift.staff_member_id))).size}</p></div>
                  <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"><p className="text-[11px] text-slate-500">Planned hours</p><p className="mt-1 text-xl font-semibold tabular-nums">{loading ? "…" : `${selectedDayShifts.reduce((sum, shift) => sum + plannedHours(shift.planned_start, shift.planned_end), 0).toFixed(1)}h`}</p></div>
                </div>
                {selectedDayOrders.length > 0 && <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-900 dark:bg-blue-950/20"><p className="text-xs font-semibold uppercase tracking-wide text-blue-800 dark:text-blue-200">Booked events</p><div className="mt-2 flex flex-wrap gap-2">{selectedDayOrders.map((order) => <Link key={order.id} href={withSlug(`/admin/orders/${order.id}`)} className="rounded-md bg-white px-2 py-1 text-xs font-medium text-blue-800 shadow-sm hover:underline dark:bg-slate-900 dark:text-blue-200">{order.order_number || order.client_name || "Event"} · {order.guest_count ?? "?"} guests</Link>)}</div></div>}
                {selectedDayShifts.length === 0 ? <div className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-700">No kitchen shifts planned for this day. Open the full schedule to add coverage.</div> : <div className="grid gap-2 sm:grid-cols-2">{selectedDayShifts.map((shift) => { const chef = staff.find((person) => person.id === staffRosterKey(shift.staff_id, shift.staff_member_id)); return <div key={shift.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{chef?.full_name || chef?.email || "Kitchen team member"}</p><p className="text-xs text-slate-500">{fmtTime(shift.planned_start)} - {fmtTime(shift.planned_end)}</p></div><Badge variant="outline" className="shrink-0 capitalize">{(shift.status || "scheduled").replace(/_/g, " ")}</Badge></div>; })}</div>}
              </CardContent>
            </Card>

            {loadError && (
              <Alert variant="destructive">
                <AlertDescription className="flex flex-wrap items-center gap-3">
                  <span>{loadError}</span>
                  <Button variant="outline" size="sm" onClick={load} disabled={loading}>
                    <RefreshCw className="w-3.5 h-3.5 mr-2" />
                    Try again
                  </Button>
                </AlertDescription>
              </Alert>
            )}

            {isFullScheduleOpen && <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  {staff.length} kitchen member{staff.length === 1 ? "" : "s"}
                </CardTitle>
                <CardDescription className="text-xs">
                  Cells show planned hours. A clock-in from the team portal or staff tablet updates actual hours and lateness here.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {loading ? (
                  <div className="text-center py-12 text-slate-500 text-sm">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" /> Loading...
                  </div>
                ) : staff.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 text-sm">
                    <p>No kitchen staff assigned yet. Add a kitchen worker or assign a kitchen department.</p>
                    <Link href={withSlug("/admin/users")}>
                      <Button variant="outline" size="sm" className="mt-3 gap-1.5">
                        <Users className="w-3.5 h-3.5" />
                        Open Users
                      </Button>
                    </Link>
                  </div>
                ) : viewMode === "week" ? (
                  <>
                  {/* Kitchen persona follow-up (kitchen.md 5.1):
                      mobile card-stack. The 7-day-by-N-chef grid
                      below needs ~1200px to render without scroll.
                      On mobile we collapse to one card per day with
                      that day's chef list, total hours and event
                      overlay. Sticky-day-picker is the next polish.
                      md+ falls through to the existing table. */}
                  <div className="md:hidden space-y-3">
                    {weekDays.map((d, dayIdx) => {
                      const iso = toLocalISO(d);
                      const dayOrders = ordersByDate.get(iso) || [];
                      const isToday = iso === todayIso;
                      const cellsForDay = staff
                        .map((p) => {
                          const cellShifts = shiftIndex[`${p.id}|${iso}`] || [];
                          const totalPlanned = cellShifts.reduce(
                            (acc, s) => acc + plannedHours(s.planned_start, s.planned_end),
                            0,
                          );
                          return { p, shifts: cellShifts, totalPlanned };
                        })
                        .filter((c) => c.shifts.length > 0);
                      const dayTotalHours = cellsForDay.reduce((acc, c) => acc + c.totalPlanned, 0);
                      const dayHasChef = cellsForDay.length > 0;
                      const needsCover = dayOrders.length > 0 && !dayHasChef;
                      return (
                        <Card
                          key={dayIdx}
                          className={`border ${
                            isToday ? "border-brand-primary/40 ring-1 ring-brand-primary/20" :
                            needsCover ? "border-rose-300 ring-1 ring-rose-200" :
                            "border-slate-200"
                          }`}
                        >
                          <CardContent className="p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <p className={`text-sm font-semibold ${isToday ? "text-brand-primary" : "text-slate-900"}`}>
                                  {DAY_LABELS[dayIdx]}
                                </p>
                                <p className="text-xs text-slate-500 tabular-nums">
                                  {d.toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}
                                  {isToday ? " (today)" : ""}
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="text-sm font-semibold tabular-nums">
                                  {dayTotalHours.toFixed(1)}h
                                </p>
                                <p className="text-[11px] text-slate-500">{cellsForDay.length} kitchen member{cellsForDay.length === 1 ? "" : "s"} rostered</p>
                              </div>
                            </div>

                            {dayOrders.length > 0 && (
                              <div className={`rounded-md border px-2 py-1.5 ${needsCover ? "border-rose-200 bg-rose-50" : "border-blue-200 bg-blue-50"}`}>
                                <p className={`text-[10px] uppercase tracking-wider font-semibold mb-1 ${needsCover ? "text-rose-700" : "text-blue-700"}`}>
                                  Events ({dayOrders.length}){needsCover ? " - needs cover" : ""}
                                </p>
                                <ul className="space-y-1">
                                  {dayOrders.map((o) => (
                                    <li key={o.id} className="text-xs flex items-center justify-between gap-2">
                                      <Link
                                        href={withSlug(staffOrderHref(o.id, "kitchen_staff"))}
                                        className={`truncate ${needsCover ? "text-rose-900" : "text-blue-900"} font-medium`}
                                      >
                                        {o.client_name || o.order_number || "Event"}
                                      </Link>
                                      <span className={`tabular-nums ${needsCover ? "text-rose-700" : "text-blue-700"}`}>
                                        <Users className="w-3 h-3 inline mr-0.5" />
                                        {o.guest_count ?? "?"}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {cellsForDay.length === 0 ? (
                              <p className="text-xs text-slate-400 italic">No shifts rostered.</p>
                            ) : (
                              <ul className="space-y-1">
                                {cellsForDay.map((c) => (
                                  <li key={c.p.id} className="flex min-w-0 items-center justify-between gap-2 text-xs">
                                    <span className="flex min-w-0 flex-wrap items-center gap-1 font-medium text-slate-900">
                                      <span className="max-w-full truncate">{c.p.full_name || c.p.email}</span>
                                      {!c.p.profile_id && <Badge variant="outline" className="border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] text-amber-800">No login · admin-managed</Badge>}
                                    </span>
                                    <span className="shrink-0 text-slate-600 tabular-nums">
                                      {c.totalPlanned.toFixed(1)}h
                                    </span>
                                    {c.p.profile_id && c.shifts[0]?.id && !c.shifts[0].id.startsWith("live:") && <WhatsAppTemplateSend
                                      entityType="kitchen_shift"
                                      entityId={c.shifts[0].id}
                                      companyId={companyId}
                                      recipientName={c.p.full_name || c.p.email}
                                      buttonLabel="Send shift details"
                                      className="h-8 shrink-0 gap-1.5 px-2 text-xs"
                                    />}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>

                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left">
                          <th className="px-3 py-2 text-[10px] uppercase tracking-wider text-slate-500 font-semibold sticky left-0 bg-white">
                            Kitchen staff
                          </th>
                          {weekDays.map((d, i) => {
                            const iso = toLocalISO(d);
                            const isToday = iso === todayIso;
                            return (
                              <th key={i} className={`px-2 py-2 text-[10px] uppercase tracking-wider font-semibold text-center min-w-[110px] ${isToday ? "text-brand-primary" : "text-slate-500"}`}>
                                <div>{DAY_LABELS[i]}</div>
                                <div className={`text-[10px] tabular-nums ${isToday ? "text-brand-primary" : "text-slate-400"}`}>
                                  {d.toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}
                                </div>
                              </th>
                            );
                          })}
                          <th className="px-3 py-2 text-[10px] uppercase tracking-wider text-slate-500 font-semibold text-right">Total</th>
                        </tr>
                      </thead>
                      {/* Wave 66.2 - events overlay row. Surfaces the
                          demand side (orders booked on each day) so
                          the operator can see "16 May: ORD-003828,
                          43 guests, no chefs rostered - needs cover"
                          without bouncing to /admin/orders. Red ring
                          fires when an event exists with zero chef
                          shifts on the same date. */}
                      <tbody className="border-b-2 border-slate-200">
                        <tr className="bg-slate-50/60">
                          <td className="px-3 py-2 text-[10px] uppercase tracking-wider text-slate-500 font-semibold sticky left-0 bg-slate-50/60">
                            Events
                          </td>
                          {weekDays.map((d, i) => {
                            const iso = toLocalISO(d);
                            const dayOrders = ordersByDate.get(iso) || [];
                            const dayHasChef = (shiftsByDate.get(iso) || []).length > 0;
                            const needsCover = dayOrders.length > 0 && !dayHasChef;
                            return (
                              <td key={i} className="px-1.5 py-1.5 align-top text-center">
                                {dayOrders.length === 0 ? (
                                  <span className="text-slate-300 text-xs">-</span>
                                ) : (
                                  <div className={`space-y-1 ${needsCover ? "ring-1 ring-rose-300 bg-rose-50 rounded-md p-1" : ""}`}>
                                    {dayOrders.map((o) => (
                                      <Link
                                        key={o.id}
                                        href={withSlug(staffOrderHref(o.id, "kitchen_staff"))}
                                        className={`block text-left rounded-md border px-1.5 py-1 text-[10px] leading-tight hover:bg-blue-50 transition ${needsCover ? "border-rose-200 bg-white" : "border-blue-200 bg-blue-50"}`}
                                        title={`${o.order_number || "Order"} - ${o.client_name || ""} - ${o.guest_count ?? "?"} guests`}
                                      >
                                        <div className={`font-semibold truncate ${needsCover ? "text-rose-900" : "text-blue-900"}`}>
                                          {o.client_name || o.order_number || "Event"}
                                        </div>
                                        <div className={`tabular-nums inline-flex items-center gap-0.5 ${needsCover ? "text-rose-700" : "text-blue-700"}`}>
                                          <Users className="w-2.5 h-2.5" />
                                          {o.guest_count ?? "?"}
                                        </div>
                                      </Link>
                                    ))}
                                    {needsCover && (
                                      <div className="text-[10px] text-rose-700 font-medium inline-flex items-center gap-0.5 mt-0.5">
                                        <AlertTriangle className="w-2.5 h-2.5" /> Needs cover
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                          <td className="px-3 py-2 text-right tabular-nums text-xs text-slate-500">
                            {orders.length > 0 ? `${orders.length} event${orders.length === 1 ? "" : "s"}` : "-"}
                          </td>
                        </tr>
                      </tbody>
                      <tbody className="divide-y divide-slate-100">
                        {staff.map((p) => {
                          let staffTotal = 0;
                          return (
                            <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                              <td className="px-3 py-2 sticky left-0 bg-white">
                                <div className="font-medium text-slate-900 truncate">{p.full_name || p.email}</div>
                                <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                                  <span className="truncate capitalize">{displayRosterRole(p)}</span>
                                  {!p.profile_id && <Badge variant="outline" className="border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] text-amber-800">No login · admin-managed</Badge>}
                                </div>
                              </td>
                              {weekDays.map((day, i) => {
                                const iso = toLocalISO(day);
                                const cellShifts = shiftIndex[`${p.id}|${iso}`] || [];
                                const totalPlanned = cellShifts.reduce((acc, s) => acc + plannedHours(s.planned_start, s.planned_end), 0);
                                staffTotal += totalPlanned;
                                const hasShift = cellShifts.length > 0;
                                const isPastDay = iso < todayIso;
                                return (
                                  <td key={i} className="px-1.5 py-1.5 text-center align-top">
                                    {hasShift ? (
                                      <div className="space-y-0.5">
                                        {cellShifts.map((s) => {
                                          const aHours = actualHours(s.actual_start, s.actual_end);
                                          const hasActual = !!s.actual_start;
                                          const isMissed = !hasActual && (s.status === "missed" || (isPastDay && s.status === "scheduled"));
                                          return (
                                            <div
                                              key={s.id}
                                              className={`rounded-md border px-2 py-1.5 text-left ${
                                                isMissed
                                                  ? "border-rose-200 bg-rose-50"
                                                  : hasActual
                                                    ? "border-brand-primary/20 bg-brand-primary/10"
                                                    : "border-slate-200 bg-slate-50"
                                              }`}
                                            >
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  if (s.id.startsWith("live:")) return;
                                                  setEditTarget({
                                                    staffId: p.profile_id,
                                                    staffMemberId: p.staff_member_id,
                                                    staffName: p.full_name || p.email,
                                                    date: iso,
                                                    shift: {
                                                      id: s.id,
                                                      planned_start: s.planned_start,
                                                      planned_end: s.planned_end,
                                                      rate_multiplier: s.rate_multiplier,
                                                      notes: s.notes,
                                                    },
                                                  });
                                                }}
                                                title={s.id.startsWith("live:") ? "Live tablet attendance - add a rostered shift after the database migration" : "Edit or remove this shift"}
                                                className="flex w-full items-center justify-between gap-1 hover:opacity-80"
                                              >
                                                <span className={`text-xs font-semibold tabular-nums ${
                                                  isMissed ? "text-rose-900" :
                                                  hasActual ? "text-brand-primary" :
                                                              "text-slate-900"
                                                }`}>
                                                  {s.planned_start && s.planned_end
                                                    ? `${fmtTime(s.planned_start)}-${fmtTime(s.planned_end)}`
                                                    : "Live attendance"}
                                                </span>
                                                {(s.rate_multiplier ?? 1) > 1 && (
                                                  <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] px-1 py-0">
                                                    x{Number(s.rate_multiplier ?? 1)}
                                                  </Badge>
                                                )}
                                              </button>
                                              {hasActual ? (
                                                <div className="text-[10px] text-brand-primary mt-0.5 tabular-nums">
                                                  {s.actual_end ? `Actual ${aHours.toFixed(1)}h` : "On duty"}
                                                </div>
                                              ) : isMissed ? (
                                                <div className="text-[10px] text-rose-700 font-medium mt-0.5 inline-flex items-center gap-0.5">
                                                  <AlertTriangle className="w-2.5 h-2.5" /> Missed
                                                </div>
                                              ) : (
                                                <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                                                  {plannedHours(s.planned_start, s.planned_end).toFixed(1)}h planned
                                                </div>
                                              )}
                                              {/* Wave 41 Phase 3: typed task chips. */}
                                              {!s.id.startsWith("live:") && (
                                                <>
                                                  <ShiftTasksChips
                                                    tasks={tasksByShift.get(s.id) || []}
                                                    onAddClick={() => setAddTaskTarget({ shiftId: s.id, assignedUserId: s.staff_id })}
                                                    onChanged={refreshTasks}
                                                  />
                                                  {(p.profile_id || p.phone) && (
                                                    <Popover>
                                                      <PopoverTrigger asChild>
                                                        <Button
                                                          type="button"
                                                          size="sm"
                                                          variant="outline"
                                                          className="mt-1 h-7 gap-1 px-2 text-xs"
                                                        >
                                                          <MessageSquare className="h-3.5 w-3.5" />
                                                          Messages
                                                        </Button>
                                                      </PopoverTrigger>
                                                      <PopoverContent align="start" className="w-56 p-2">
                                                        <p className="mb-2 px-1 text-xs font-semibold text-slate-700">
                                                          Messages for {p.full_name || p.email}
                                                        </p>
                                                        <div className="space-y-1.5">
                                                          {p.profile_id && <WhatsAppTemplateSend
                                                            entityType="kitchen_shift"
                                                            entityId={s.id}
                                                            companyId={companyId}
                                                            recipientName={p.full_name || p.email}
                                                            buttonLabel="Send shift details"
                                                            className="h-8 w-full justify-start gap-1.5 px-2 text-xs"
                                                          />}
                                                          {p.phone && !p.profile_id && <WhatsAppManualStaffSend
                                                            messageKey="whatsapp_staff_shift_confirm"
                                                            recipientName={p.full_name || p.email}
                                                            recipientPhone={p.phone}
                                                            variables={{
                                                              shift_date: formatDate(s.shift_date, { year: true }),
                                                              shift_time: s.planned_start
                                                                ? `${fmtTime(s.planned_start)}${s.planned_end ? ` - ${fmtTime(s.planned_end)}` : ""}`
                                                                : "the scheduled time",
                                                            }}
                                                            buttonLabel="Confirm shift"
                                                            className="h-8 w-full justify-start gap-1.5 px-2 text-xs"
                                                          />}
                                                          {p.phone && <WhatsAppManualStaffSend
                                                            messageKey="whatsapp_staff_schedule_change"
                                                            recipientName={p.full_name || p.email}
                                                            recipientPhone={p.phone}
                                                            variables={{ shift_date: formatDate(s.shift_date, { year: true }) }}
                                                            buttonLabel="Notify of shift change"
                                                            className="h-8 w-full justify-start gap-1.5 px-2 text-xs"
                                                          />}
                                                        </div>
                                                      </PopoverContent>
                                                    </Popover>
                                                  )}
                                                </>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setLogTarget({ staffId: p.profile_id, staffMemberId: p.staff_member_id, staffName: p.full_name || p.email, date: iso })}
                                        className="w-full text-slate-400 hover:text-brand-primary hover:bg-brand-primary/10 rounded-md py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
                                        title={`Add kitchen shift for ${p.full_name || p.email} on ${iso}`}
                                        aria-label={`Add kitchen shift for ${p.full_name || p.email} on ${iso}`}
                                      >
                                        <CalendarPlus className="w-4 h-4 mx-auto" />
                                      </button>
                                    )}
                                  </td>
                                );
                              })}
                              <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-700">
                                {staffTotal > 0 ? `${staffTotal.toFixed(1)}h` : "-"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-200">
                          <td className="px-3 py-2 text-[10px] uppercase tracking-wider text-slate-500 font-semibold sticky left-0 bg-white">
                            Day total
                          </td>
                          {dayTotals.map((h, i) => (
                            <td key={i} className="px-2 py-2 text-center text-sm font-semibold tabular-nums text-slate-700">
                              {h > 0 ? `${h.toFixed(1)}h` : "-"}
                            </td>
                          ))}
                          <td className="px-3 py-2 text-right text-sm font-bold tabular-nums text-slate-900">
                            {dayTotals.reduce((a, b) => a + b, 0).toFixed(1)}h
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  </>
                ) : (
                  // Wave 66.2 - month view. 5-6 row calendar grid
                  // showing chef count + event count per day. The
                  // overview a planner reaches for when slotting
                  // staff into next month's bookings. Click a day to
                  // drop back into week view for that week.
                  (() => {
                    const monthFirst = startOfMonth(monthCursor);
                    const monthLast = endOfMonth(monthCursor);
                    const gridStart = startOfWeek(monthFirst);
                    const gridEnd = addDays(startOfWeek(monthLast), 6);
                    const totalDays = Math.round((gridEnd.getTime() - gridStart.getTime()) / 86400000) + 1;
                    const cells = Array.from({ length: totalDays }, (_, i) => addDays(gridStart, i));
                    // TIGHTEN I.28 (admin.md section 6 + section 7
                    // item 2): mobile redesign. Pre-fix the month grid
                    // wrapped in `overflow-x-auto + min-w-[700px]`,
                    // which forced a horizontal scroll on every mobile
                    // viewport. Now: the grid is fluid (no min-width)
                    // and cell sizing + label visibility tier through
                    // a few breakpoints so a phone shows compact-but-
                    // readable cells and a desktop keeps the spacious
                    // 88px min-height the planner is used to.
                    return (
                      <div>
                        <div className="grid grid-cols-7 gap-px bg-slate-200 border border-slate-200 rounded-md overflow-hidden">
                          {DAY_LABELS.map((lbl) => (
                            <div key={lbl} className="bg-slate-50 px-1 sm:px-2 py-1.5 text-[10px] sm:text-[10px] uppercase tracking-wider text-slate-500 font-semibold text-center">
                              <span className="hidden sm:inline">{lbl}</span>
                              <span className="sm:hidden">{lbl.slice(0, 1)}</span>
                            </div>
                          ))}
                          {cells.map((d) => {
                            const iso = toLocalISO(d);
                            const isToday = iso === todayIso;
                            const inMonth = d.getMonth() === monthCursor.getMonth();
                            const dayOrders = ordersByDate.get(iso) || [];
                            const dayShifts = shiftsByDate.get(iso) || [];
                            const distinctChefs = new Set(dayShifts.map((s) => staffRosterKey(s.staff_id, s.staff_member_id))).size;
                            const needsCover = dayOrders.length > 0 && distinctChefs === 0;
                            return (
                              <button
                                key={iso}
                                type="button"
                                onClick={() => {
                                  // Jump into week view for the
                                  // week containing this day so
                                  // the operator can roster.
                                  setSelectedDayIso(iso);
                                  setWeekStart(startOfWeek(d));
                                  setViewMode("week");
                                  setIsFullScheduleOpen(true);
                                }}
                                className={`text-left min-h-[60px] sm:min-h-[88px] p-1 sm:p-1.5 transition ${
                                  !inMonth ? "bg-slate-50 text-slate-400" :
                                  needsCover ? "bg-rose-50 hover:bg-rose-100 ring-1 ring-inset ring-rose-200" :
                                  isToday ? "bg-brand-primary/10 hover:bg-brand-primary/15" :
                                  "bg-white hover:bg-slate-50"
                                }`}
                                title={`${d.toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long" })} - click to open the week`}
                              >
                                <div className={`text-[11px] sm:text-xs font-semibold tabular-nums ${isToday ? "text-brand-primary" : inMonth ? "text-slate-700" : "text-slate-400"}`}>
                                  {d.getDate()}
                                </div>
                                {/* Event labels: 1 row on mobile, up
                                    to 2 on sm+. The "+N more" overflow
                                    indicator surfaces the rest. */}
                                <div className="mt-1 space-y-0.5">
                                  {dayOrders.slice(0, 1).map((o) => (
                                    <div
                                      key={o.id}
                                      className={`text-[9px] sm:text-[10px] truncate rounded px-1 ${needsCover ? "bg-rose-100 text-rose-900" : "bg-blue-100 text-blue-900"}`}
                                    >
                                      {o.client_name || o.order_number || "Event"}
                                    </div>
                                  ))}
                                  {dayOrders.slice(1, 2).map((o) => (
                                    <div
                                      key={o.id}
                                      className={`hidden sm:block text-[10px] truncate rounded px-1 ${needsCover ? "bg-rose-100 text-rose-900" : "bg-blue-100 text-blue-900"}`}
                                    >
                                      {o.client_name || o.order_number || "Event"}
                                    </div>
                                  ))}
                                  {/* Overflow indicator: mobile (>=1
                                      hidden), desktop (>=2 hidden). */}
                                  {dayOrders.length > 1 && (
                                    <div className="text-[9px] sm:text-[10px] text-slate-500 sm:hidden">
                                      +{dayOrders.length - 1} more
                                    </div>
                                  )}
                                  {dayOrders.length > 2 && (
                                    <div className="hidden sm:block text-[10px] text-slate-500">
                                      +{dayOrders.length - 2} more
                                    </div>
                                  )}
                                </div>
                                {distinctChefs > 0 && (
                                  <div className="text-[9px] sm:text-[10px] text-brand-primary mt-1 inline-flex items-center gap-0.5">
                                    <Users className="w-2.5 h-2.5" />
                                    <span className="hidden sm:inline">{distinctChefs} kitchen member{distinctChefs === 1 ? "" : "s"}</span>
                                    <span className="sm:hidden tabular-nums">{distinctChefs}</span>
                                  </div>
                                )}
                                {needsCover && (
                                  <div className="text-[9px] sm:text-[10px] text-rose-700 font-medium mt-0.5 inline-flex items-center gap-0.5">
                                    <AlertTriangle className="w-2.5 h-2.5" />
                                    <span className="hidden sm:inline"> No cover</span>
                                  </div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-2 flex flex-wrap gap-3">
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2.5 h-2.5 rounded-sm bg-blue-100 border border-blue-200"></span>
                            Event booked
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2.5 h-2.5 rounded-sm bg-rose-100 border border-rose-200"></span>
                            No kitchen staff rostered
                          </span>
                          <span className="inline-flex items-center gap-1">
                            {/* Swatch matches the actual today-cell tint. */}
                            <span className="w-2.5 h-2.5 rounded-sm bg-brand-primary/10 border border-brand-primary/20"></span>
                            Today
                          </span>
                          <span className="hidden sm:inline ml-auto text-slate-400">Click a day to open the week and roster shifts.</span>
                        </div>
                      </div>
                    );
                  })()
                )}
              </CardContent>
            </Card>}
          </div>
        </PortalShell>
        <Footer />
      </div>

      {logTarget && companyId && (
        <LogKitchenShiftModal
          open={!!logTarget}
          onOpenChange={(o) => !o && setLogTarget(null)}
          companyId={companyId}
          staffId={logTarget.staffId}
          staffMemberId={logTarget.staffMemberId}
          staffName={logTarget.staffName}
          defaultDate={logTarget.date}
          actorUserId={user?.id ?? null}
          onCreated={() => { setLogTarget(null); void load(); }}
        />
      )}

      {/* Edit / remove an existing rostered shift (audit fix 2026-07-05). */}
      {editTarget && companyId && (
        <LogKitchenShiftModal
          open={!!editTarget}
          onOpenChange={(o) => !o && setEditTarget(null)}
          companyId={companyId}
          staffId={editTarget.staffId}
          staffMemberId={editTarget.staffMemberId}
          staffName={editTarget.staffName}
          defaultDate={editTarget.date}
          existingShift={editTarget.shift}
          actorUserId={user?.id ?? null}
          onCreated={() => { setEditTarget(null); void load(); }}
        />
      )}

      {/* Wave 41 Phase 3 - add-task modal. Defaults to 'kitchen'
          on this page; operator can pick any of the 8 task types. */}
      {addTaskTarget && companyId && (
        <AddShiftTaskModal
          open={!!addTaskTarget}
          onOpenChange={(o) => !o && setAddTaskTarget(null)}
          companyId={companyId}
          shiftId={addTaskTarget.shiftId}
          assignedUserId={addTaskTarget.assignedUserId}
          defaultType="kitchen"
          actorUserId={user?.id ?? null}
          onCreated={() => { setAddTaskTarget(null); void refreshTasks(); }}
        />
      )}
    </>
  );
}

export default function ProtectedKitchenSchedulePage() {
  return (
    <ProtectedRoute allowedRoles={[UserRole.SUPER_ADMIN, UserRole.OWNER, UserRole.COMPANY_ADMIN, UserRole.ADMIN, UserRole.KITCHEN_MANAGER]}>
      <KitchenScheduleGrid />
    </ProtectedRoute>
  );
}
