/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Kitchen staff service: the people-and-clock layer for the kitchen tablet.
 *
 * Phase 5 model:
 *   - Kitchen runs off ONE login per company (the tablet on the wall).
 *   - Every staff member is a `kitchen_staff_members` row, NOT an auth user.
 *   - The board lists all active staff as tiles. Tap = clock in. Tap again
 *     = clock out. Long-press / pencil = manual override (back-date or fix
 *     a missed clock-out).
 *   - Each shift is split into `standard_min` and `overtime_min` at
 *     clock-out using the staff member's daily threshold (default 9h).
 *
 * Two views of the same row:
 *   - Kitchen surface: name + on-duty + live timer + hours. NO rates.
 *   - Owner surface: same plus hourly_rate / overtime_rate / wage rollup.
 *
 * RLS on the table allows any company member to read names + shifts; only
 * owner / admin / super_admin can mutate the staff table itself. Rates live
 * on the same row - the kitchen surface simply never selects those columns.
 */
import { supabase } from "@/integrations/supabase/client";
import { managerShiftPayroll } from "@/lib/managerShiftPayroll";
import { monthlySalaryFraction } from "@/lib/payroll/payTypes";
import { toLocalISO } from "@/lib/localDate";

// ── Types ───────────────────────────────────────────────────────────────────

export type StaffPayType = "hourly" | "monthly" | "shift";

export interface KitchenStaffMember {
  id: string;
  company_id: string;
  full_name: string;
  role_title: string | null;
  phone: string | null;
  email: string | null;
  // Rate fields - only fetched on the owner surface.
  hourly_rate: number | null;
  overtime_rate: number | null;
  sunday_holiday_rate: number | null;
  sunday_holiday_shift_rate: number | null;
  standard_hours_per_day: number;
  // Pay model: hourly (default), monthly (flat salary), shift (per-shift fee).
  pay_type: StaffPayType;
  monthly_salary: number | null;
  shift_rate: number | null;
  // Departments this staff member can be clocked into. Default ['kitchen'];
  // a person who also does cleaning can be ['kitchen','cleaning'].
  departments: string[];
  id_number: string | null;
  start_date: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  is_active: boolean;
  linked_profile_id: string | null;
  notes: string | null;
  // STA-C: per-branch staff scoping. Nullable so staff who work
  // across branches (or single-branch tenants) stay visible
  // everywhere. The /admin/staff list filters by this when a
  // region is active.
  region_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

/** Public view of a staff member - what the kitchen tablet sees. */
export type KitchenStaffPublic = Omit<
  KitchenStaffMember,
  "hourly_rate" | "overtime_rate" | "sunday_holiday_rate" | "sunday_holiday_shift_rate" | "standard_hours_per_day"
>;

export interface KitchenShift {
  id: string;
  company_id: string;
  staff_member_id: string;
  shift_start: string;
  shift_end: string | null;
  department?: string | null;
  break_started_at: string | null;
  total_break_min: number;
  standard_min: number | null;
  overtime_min: number | null;
  /** BCEA Sunday + public-holiday minutes. 2x rate. Stamped at clock-out. */
  sunday_holiday_min: number | null;
  clocked_in_by: string | null;
  clocked_out_by: string | null;
  manual_override: boolean;
  override_reason: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

/** Long or internally inconsistent clock rows need correction before their
 * recorded minutes can be treated as payable working time. */
export function needsKitchenShiftReview(shift: KitchenShift): boolean {
  const startMs = new Date(shift.shift_start).getTime();
  const endMs = shift.shift_end ? new Date(shift.shift_end).getTime() : Date.now();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return true;
  const activeBreakMin = shift.break_started_at
    ? Math.max(0, (endMs - new Date(shift.break_started_at).getTime()) / 60_000)
    : 0;
  const workedHours = Math.max(0, (endMs - startMs) / 3_600_000 - ((Number(shift.total_break_min) || 0) + activeBreakMin) / 60);
  if (!shift.shift_end) return workedHours > 24;
  const recordedHours = ((Number(shift.standard_min) || 0) + (Number(shift.overtime_min) || 0) + (Number(shift.sunday_holiday_min) || 0)) / 60;
  return workedHours > 24 || Math.abs(recordedHours - workedHours) > 0.05;
}

/**
 * Roll-up shape for the owner wage dashboard. Hours and minutes mirrored so
 * the UI can show "8h 15m" without re-doing the math in the component.
 */
export interface StaffWageSummary {
  staff_id: string;
  linked_profile_id: string | null;
  full_name: string;
  login_status: "linked" | "unlinked" | "none" | "ambiguous";
  role_title: string | null;
  // WAGE-A: departments[] now surfaces on the wage summary so the
  // /admin/wages page can render a department badge alongside the
  // role_title in the Top-5 list, by-person table, and CSV. Pre-
  // WAGE-A the only label was role_title which is free-text - a
  // tenant entering "Other" for everyone (a real data pattern)
  // gave the owner no idea which team a wage line belonged to.
  departments: string[];
  pay_type: StaffPayType;
  hourly_rate: number | null;
  overtime_rate: number | null;
  sunday_holiday_rate: number | null;
  sunday_holiday_shift_rate: number | null;
  monthly_salary: number | null;
  shift_rate: number | null;
  shifts_count: number;
  review_shifts_count: number;
  sunday_holiday_shifts_count: number;
  standard_min: number;
  overtime_min: number;
  sunday_holiday_min: number;
  break_min: number;
  total_min: number;
  standard_wage: number;
  overtime_wage: number;
  sunday_holiday_wage: number;
  total_wage: number;
  open_shift: boolean; // true if a shift is currently in progress
}

// ── Pure helpers ────────────────────────────────────────────────────────────

/**
 * Effective overtime rate: explicit override, otherwise hourly_rate × 1.5
 * (SA BCEA default). Null in, null out - the wage column stays empty until
 * the owner sets a rate.
 */
export function effectiveOvertimeRate(staff: { hourly_rate: number | null; overtime_rate: number | null }): number | null {
  if (staff.overtime_rate != null) return Number(staff.overtime_rate);
  if (staff.hourly_rate != null) return Number(staff.hourly_rate) * 1.5;
  return null;
}

/**
 * Split worked minutes into standard / overtime based on a daily threshold.
 * Pure - used at clock-out and again at the owner roll-up.
 *
 * Kept for back-compat. New code should call splitBCEA which also handles
 * Sundays + public holidays (2x) and the weekly 45h ordinary-hours cap.
 */
export function splitStandardOvertime(workedMin: number, standardHoursPerDay: number): { standard_min: number; overtime_min: number } {
  const cap = Math.max(0, Math.round(standardHoursPerDay * 60));
  const standard_min = Math.min(workedMin, cap);
  const overtime_min = Math.max(0, workedMin - cap);
  return { standard_min, overtime_min };
}

/**
 * BCEA-correct split. Three buckets:
 *   - standard_min: ordinary hours (≤ 9h/day AND week-to-date ≤ 45h)
 *   - overtime_min: hours over the daily cap, OR ordinary hours that
 *                   would push the week-to-date past 45h
 *   - sunday_holiday_min: every minute of a Sunday or public-holiday
 *                         shift, no daily/weekly cap applied
 *
 * Sunday detection runs against the shift_start (local time of the
 * server - same approach as the existing daily threshold). Public
 * holidays come from the caller (db lookup).
 */
export function splitBCEA(args: {
  shiftStart: Date;
  workedMin: number;
  standardHoursPerDay: number;        // default 9
  weeklyOrdinaryHours: number;        // default 45
  isPublicHoliday: boolean;
  /** Total ordinary minutes already worked this ISO week BEFORE this
   *  shift. Used to compute how many ordinary minutes are left under
   *  the weekly cap. Sundays + holidays don't count toward this. */
  weekToDateOrdinaryMin: number;
}): { standard_min: number; overtime_min: number; sunday_holiday_min: number } {
  const isSunday = args.shiftStart.getDay() === 0;
  if (isSunday || args.isPublicHoliday) {
    return { standard_min: 0, overtime_min: 0, sunday_holiday_min: Math.max(0, args.workedMin) };
  }
  const dailyCap = Math.max(0, Math.round(args.standardHoursPerDay * 60));
  const weeklyCap = Math.max(0, Math.round(args.weeklyOrdinaryHours * 60));
  const dailyOvertime = Math.max(0, args.workedMin - dailyCap);
  const standardCandidate = Math.min(args.workedMin, dailyCap);
  // Anything beyond the weekly ordinary cap also becomes overtime.
  const remainingWeekly = Math.max(0, weeklyCap - args.weekToDateOrdinaryMin);
  const weeklyOvertime = Math.max(0, standardCandidate - remainingWeekly);
  return {
    standard_min: Math.max(0, standardCandidate - weeklyOvertime),
    overtime_min: dailyOvertime + weeklyOvertime,
    sunday_holiday_min: 0,
  };
}

/** ISO week start (Monday 00:00 local) for a given date. */
export function isoWeekStart(d: Date): Date {
  const day = d.getDay();              // 0 Sun .. 6 Sat
  const offset = day === 0 ? 6 : day - 1;
  const start = new Date(d);
  start.setDate(d.getDate() - offset);
  start.setHours(0, 0, 0, 0);
  return start;
}

/** Current worked minutes on an in-progress shift, accounting for any open break. */
export function liveWorkedMinutes(shift: { shift_start: string; break_started_at: string | null; total_break_min: number }, now: Date = new Date()): number {
  const start = new Date(shift.shift_start).getTime();
  const grossMin = Math.max(0, Math.floor((now.getTime() - start) / 60_000));
  const onBreakMin = shift.break_started_at
    ? Math.max(0, Math.floor((now.getTime() - new Date(shift.break_started_at).getTime()) / 60_000))
    : 0;
  return Math.max(0, grossMin - shift.total_break_min - onBreakMin);
}

// ── Service ─────────────────────────────────────────────────────────────────

export const kitchenStaffService = {
  // ── Staff records (owner manages, kitchen reads) ─────────────────────────

  /**
   * Owner view - pulls every column including rates. Used by the admin
   * Staff & Rates page and the wage dashboard. Optional department filter
   * narrows to staff who can work that department (e.g. cleaning duty
   * board only shows people whose departments[] contains 'cleaning').
   */
  async listStaffWithRates(
    companyId: string,
    opts: { includeArchived?: boolean; department?: string; region_id?: string | null } = {},
  ): Promise<KitchenStaffMember[]> {
    let q = supabase
      .from("kitchen_staff_members")
      .select("*")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .order("full_name", { ascending: true });
    if (!opts.includeArchived) q = q.eq("is_active", true);
    if (opts.department) q = q.contains("departments", [opts.department]);
    // STA-C (staff deferred, 2026-05-23): region scoping. The
    // kitchen_staff_members.region_id column has been on the schema
    // since the earliest migrations but the service ignored it. Now
    // we honour it when the caller passes one. Staff with
    // region_id IS NULL stay visible in every region (safer default
    // for tenants who don't tag every row).
    if (opts.region_id) {
      q = q.or(`region_id.eq.${opts.region_id},region_id.is.null`);
    }
    const { data, error } = await q;
    if (error) {
      console.error("listStaffWithRates failed:", error);
      return [];
    }
    return (data || []) as KitchenStaffMember[];
  },

  /**
   * STA-C: per-staff activity rollup for the /admin/staff list.
   * Returns a Map keyed by kitchen_staff_members.id with last
   * clocked-in date, hours worked this calendar month, and the
   * count of unpaid work sessions (the latter sourced from
   * staff_work_sessions via linked_profile_id since
   * staff_work_sessions joins to profiles, not kitchen_staff_members).
   *
   * Two parallel queries, both narrow:
   *   - kitchen_staff_shifts: last shift_start + sum of standard +
   *     overtime + sunday/holiday minutes for the current month
   *   - staff_work_sessions: count of payment_status='unpaid' rows
   *     grouped by staff_id (= profiles.id)
   */
  async getStaffActivityRollup(companyId: string): Promise<Map<string, {
    last_clocked_at: string | null;
    hours_this_month_min: number;
    unpaid_session_count: number;
  }>> {
    const out = new Map<string, {
      last_clocked_at: string | null;
      hours_this_month_min: number;
      unpaid_session_count: number;
    }>();

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

    // First, the staff_member_id -> linked_profile_id map so we can
    // join the staff_work_sessions data back. Lazy: only kitchen_
    // staff_members with a login show unpaid sessions, since manager-
    // clocked-only staff don't have a profile row to attach to.
    type StaffLink = { id: string; linked_profile_id: string | null };
    const [shiftsRes, staffLinkRes] = await Promise.all([
      supabase
        .from("kitchen_staff_shifts")
        .select("staff_member_id, shift_start, shift_end, standard_min, overtime_min, sunday_holiday_min")
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .gte("shift_start", monthStart),
      supabase
        .from("kitchen_staff_members")
        .select("id, linked_profile_id")
        .eq("company_id", companyId)
        .is("deleted_at", null),
    ]);

    const links = ((staffLinkRes.data || []) as StaffLink[])
      .filter((s) => !!s.linked_profile_id);
    const profileToStaff = new Map<string, string>();
    for (const s of links) profileToStaff.set(s.linked_profile_id as string, s.id);

    // Also pull the absolute-last clock-in across history (not just
    // this month) so a quiet staff member's last-clocked date is
    // honest. Cheap: one row per staff_member_id via max().
    const { data: lastClockedRows } = await supabase
      .from("kitchen_staff_shifts")
      .select("staff_member_id, shift_start")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .order("shift_start", { ascending: false });
    const lastClockedByStaff = new Map<string, string>();
    for (const r of (lastClockedRows || []) as Array<{ staff_member_id: string; shift_start: string }>) {
      if (!lastClockedByStaff.has(r.staff_member_id)) {
        lastClockedByStaff.set(r.staff_member_id, r.shift_start);
      }
    }

    // Hours this month: sum standard + overtime + sunday/holiday.
    const hoursByStaff = new Map<string, number>();
    for (const r of (shiftsRes.data || []) as Array<{
      staff_member_id: string;
      standard_min: number | null;
      overtime_min: number | null;
      sunday_holiday_min: number | null;
    }>) {
      const m = (r.standard_min || 0) + (r.overtime_min || 0) + (r.sunday_holiday_min || 0);
      hoursByStaff.set(r.staff_member_id, (hoursByStaff.get(r.staff_member_id) || 0) + m);
    }

    // Unpaid session counts keyed by profile id, then mapped back to
    // staff_member_id via the link table.
    const profileIds = links.map((s) => s.linked_profile_id as string);
    const unpaidByStaffId = new Map<string, number>();
    if (profileIds.length > 0) {
      const { data: unpaidRows } = await supabase
        .from("staff_work_sessions")
        .select("staff_id")
        .eq("company_id", companyId)
        .eq("payment_status", "unpaid")
        .in("staff_id", profileIds);
      for (const r of (unpaidRows || []) as Array<{ staff_id: string }>) {
        const staffMemberId = profileToStaff.get(r.staff_id);
        if (!staffMemberId) continue;
        unpaidByStaffId.set(staffMemberId, (unpaidByStaffId.get(staffMemberId) || 0) + 1);
      }
    }

    // Union of every staff_member_id that has any activity.
    const allIds = new Set<string>([
      ...lastClockedByStaff.keys(),
      ...hoursByStaff.keys(),
      ...unpaidByStaffId.keys(),
    ]);
    for (const id of allIds) {
      out.set(id, {
        last_clocked_at: lastClockedByStaff.get(id) || null,
        hours_this_month_min: hoursByStaff.get(id) || 0,
        unpaid_session_count: unpaidByStaffId.get(id) || 0,
      });
    }
    return out;
  },

  /**
   * Kitchen view - explicitly omits rate columns so they never enter the
   * client bundle. Used by the tablet board. Optional department arg
   * narrows to staff whose departments[] includes the given value.
   */
  async listStaffPublic(companyId: string, opts: { department?: string } = {}): Promise<KitchenStaffPublic[]> {
    let q = supabase
      .from("kitchen_staff_members")
      .select(
        "id, company_id, full_name, role_title, phone, email, is_active, linked_profile_id, notes, departments, created_at, updated_at, deleted_at",
      )
      .eq("company_id", companyId)
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("full_name", { ascending: true });
    if (opts.department) q = q.contains("departments", [opts.department]);
    const { data, error } = await q;
    if (error) {
      console.error("listStaffPublic failed:", error);
      return [];
    }
    return (data || []) as KitchenStaffPublic[];
  },

  async upsertStaff(payload: Partial<KitchenStaffMember> & { company_id: string; full_name: string }): Promise<KitchenStaffMember | null> {
    const { data, error } = await supabase
      .from("kitchen_staff_members")
      .upsert(payload, { onConflict: "id" })
      .select()
      .single();
    if (error) {
      console.error("upsertStaff failed:", error);
      throw error;
    }
    return data as KitchenStaffMember;
  },

  /** Soft-archive: flips is_active off and stamps deleted_at. */
  async archiveStaff(id: string): Promise<void> {
    const { error } = await supabase
      .from("kitchen_staff_members")
      .update({ is_active: false, deleted_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw error;
  },

  // ── Shifts ───────────────────────────────────────────────────────────────

  /** All currently-open shifts (shift_end NULL) for the company. Pass
   *  `department` to narrow to one duty board (e.g. 'cleaning'). */
  async listOpenShifts(companyId: string, opts: { department?: string } = {}): Promise<KitchenShift[]> {
    let q = supabase
      .from("kitchen_staff_shifts")
      .select("*")
      .eq("company_id", companyId)
      .is("shift_end", null)
      .is("deleted_at", null)
      .order("shift_start", { ascending: true });
    if (opts.department) q = q.eq("department", opts.department);
    const { data, error } = await q;
    if (error) {
      console.error("listOpenShifts failed:", error);
      return [];
    }
    return (data || []) as KitchenShift[];
  },

  /** Closed shifts within a window - feeds the wage roll-up. Optional
   *  `department` narrows to one duty board (kitchen / cleaning / etc). */
  async listShiftsInRange(companyId: string, fromISO: string, toISO: string, opts: { department?: string } = {}): Promise<KitchenShift[]> {
    let q = supabase
      .from("kitchen_staff_shifts")
      .select("*")
      .eq("company_id", companyId)
      .gte("shift_start", fromISO)
      .lt("shift_start", toISO)
      .is("deleted_at", null)
      .order("shift_start", { ascending: false });
    if (opts.department) q = q.eq("department", opts.department);
    const { data, error } = await q;
    if (error) {
      console.error("listShiftsInRange failed:", error);
      return [];
    }
    const [members, sessions, company, holidays] = await Promise.all([
      supabase.from("kitchen_staff_members").select("id, linked_profile_id, pay_type").eq("company_id", companyId).eq("pay_type", "shift").is("deleted_at", null),
      (supabase as any).from("role_work_sessions").select("id, user_id, role, started_at, ended_at")
        .eq("company_id", companyId).in("role", ["kitchen", "kitchen_manager", "cleaning", "cleaning_manager"])
        .gte("started_at", fromISO).lt("started_at", toISO),
      supabase.from("companies").select("timezone").eq("id", companyId).maybeSingle(),
      supabase.from("public_holidays").select("date, is_recurring").or(`company_id.is.null,company_id.eq.${companyId}`),
    ]);
    for (const result of [members, sessions, company, holidays]) if (result.error) throw result.error;
    return managerShiftPayroll({ companyId, fromISO, toISO, timezone: company.data?.timezone || "Africa/Johannesburg",
      shifts: (data || []) as KitchenShift[], members: members.data || [], sessions: sessions.data || [], holidays: holidays.data || [],
    }).filter((shift) => !opts.department || shift.department === opts.department);
  },

  /**
   * Clock the staff member in. Refuses if there's already an open shift --
   * caller should handle the conflict (usually by closing the old one).
   * `manualOverride` lets the owner back-date a clock-in.
   */
  async clockIn(args: {
    companyId: string;
    staffMemberId: string;
    clockedInBy: string | null;
    overrideStartAt?: string;
    manualOverride?: boolean;
    overrideReason?: string;
    /** Which department this shift belongs to. Defaults to 'kitchen'.
     *  Drives wages + analytics so a person who works both kitchen and
     *  cleaning can have their hours split per department. */
    department?: string;
    /** Allows trusted server routes to use their company-scoped service client. */
    client?: any;
  }): Promise<KitchenShift> {
    const db = args.client || supabase;
    // Defensive check - RLS won't catch a duplicate open shift since both
    // are valid rows. The kitchen UI relies on this.
    const { data: existing, error: existingErr } = await db
      .from("kitchen_staff_shifts")
      .select("id")
      .eq("company_id", args.companyId)
      .eq("staff_member_id", args.staffMemberId)
      .is("shift_end", null)
      .is("deleted_at", null)
      .maybeSingle();
    if (existingErr) console.error("[kitchenStaffService] open shift lookup failed:", existingErr);
    if (existing) {
      throw new Error("Staff member is already clocked in");
    }

    const payload = {
      company_id: args.companyId,
      staff_member_id: args.staffMemberId,
      shift_start: args.overrideStartAt || new Date().toISOString(),
      clocked_in_by: args.clockedInBy,
      manual_override: !!args.manualOverride,
      override_reason: args.manualOverride ? args.overrideReason || null : null,
      department: args.department || "kitchen",
    };
    const { data, error } = await db
      .from("kitchen_staff_shifts")
      .insert([payload])
      .select()
      .single();
    if (error) throw error;
    return data as KitchenShift;
  },

  /**
   * Clock out - closes the shift, computes worked time and splits it into
   * standard / overtime using the staff member's threshold.
   */
  async clockOut(args: {
    shiftId: string;
    clockedOutBy: string | null;
    overrideEndAt?: string;
    extraBreakMin?: number;
    manualOverride?: boolean;
    overrideReason?: string;
    notes?: string;
    client?: any;
  }): Promise<KitchenShift> {
    const db = args.client || supabase;
    const { data: shift, error: gErr } = await db
      .from("kitchen_staff_shifts")
      .select("*, staff:staff_member_id ( standard_hours_per_day, weekly_ordinary_hours )")
      .eq("id", args.shiftId)
      .single();
    if (gErr || !shift) throw gErr || new Error("Shift not found");

    const stdHours = Number((shift as any).staff?.standard_hours_per_day ?? 9);
    const weeklyHours = Number((shift as any).staff?.weekly_ordinary_hours ?? 45);
    const endIso = args.overrideEndAt || new Date().toISOString();
    const endMs = new Date(endIso).getTime();
    const startMs = new Date(shift.shift_start).getTime();
    const grossMin = Math.max(0, Math.floor((endMs - startMs) / 60_000));

    // Close any open break by adding its elapsed time, then add explicit
    // extra-break minutes the closer wants to log.
    const openBreakMin = shift.break_started_at
      ? Math.max(0, Math.floor((endMs - new Date(shift.break_started_at).getTime()) / 60_000))
      : 0;
    const totalBreakMin = (shift.total_break_min || 0) + openBreakMin + (args.extraBreakMin || 0);
    const workedMin = Math.max(0, grossMin - totalBreakMin);

    // BCEA split: detect Sunday / public holiday + look up week-to-date
    // ordinary minutes from this staff member's other closed shifts in
    // the same ISO week.
    const shiftStart = new Date(shift.shift_start);
    const dateStr = shiftStart.toISOString().slice(0, 10);
    const { data: holidayRow, error: holidayRowErr } = await db
      .from("public_holidays")
      .select("id")
      .eq("date", dateStr)
      .or(`company_id.is.null,company_id.eq.${shift.company_id}`)
      .limit(1)
      .maybeSingle();
    if (holidayRowErr) console.error("[kitchenStaffService] public_holidays lookup failed:", holidayRowErr);
    const isPublicHoliday = !!holidayRow;

    const weekStart = isoWeekStart(shiftStart);
    const { data: weekShifts, error: weekShiftsErr } = await db
      .from("kitchen_staff_shifts")
      .select("standard_min, shift_start")
      .eq("staff_member_id", shift.staff_member_id)
      .eq("company_id", shift.company_id)
      .gte("shift_start", weekStart.toISOString())
      .lt("shift_start", new Date(weekStart.getTime() + 7 * 86400000).toISOString())
      .neq("id", shift.id)
      .is("deleted_at", null);
    if (weekShiftsErr) console.error("[kitchenStaffService] kitchen_staff_shifts week lookup failed:", weekShiftsErr);
    const weekToDateOrdinaryMin = (weekShifts || []).reduce(
      (sum: number, w: any) => sum + (Number(w.standard_min) || 0),
      0,
    );

    const { standard_min, overtime_min, sunday_holiday_min } = splitBCEA({
      shiftStart,
      workedMin,
      standardHoursPerDay: stdHours,
      weeklyOrdinaryHours: weeklyHours,
      isPublicHoliday,
      weekToDateOrdinaryMin,
    });

    const patch: any = {
      shift_end: endIso,
      total_break_min: totalBreakMin,
      break_started_at: null,
      standard_min,
      overtime_min,
      sunday_holiday_min,
      clocked_out_by: args.clockedOutBy,
    };
    if (args.manualOverride) {
      patch.manual_override = true;
      patch.override_reason = args.overrideReason || null;
    }
    if (args.notes) patch.notes = args.notes;

    const { data, error } = await db
      .from("kitchen_staff_shifts")
      .update(patch)
      .eq("id", args.shiftId)
      .is("shift_end", null)
      .select()
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("This kitchen shift has already been clocked out. Refresh the roster to see the latest status.");
    return data as KitchenShift;
  },

  /**
   * Close a manager's own payroll shift when they turn off their manager
   * work clock. Directory links are sometimes missing on older staff rows,
   * so a unique same-company email match is used as a safe fallback.
   */
  async clockOutOpenShiftForProfile(args: {
    companyId: string;
    userId: string;
    department: string;
    clockedOutBy: string | null;
    endedAt?: string;
    notes?: string;
    client?: any;
  }): Promise<KitchenShift | null> {
    const db = args.client || supabase;
    const [{ data: profile, error: profileError }, { data: members, error: memberError }] = await Promise.all([
      db.from("profiles").select("email").eq("id", args.userId).maybeSingle(),
      db.from("kitchen_staff_members")
        .select("id, linked_profile_id, email")
        .eq("company_id", args.companyId)
        .contains("departments", [args.department])
        .is("deleted_at", null),
    ]);
    if (profileError) throw profileError;
    if (memberError) throw memberError;

    const rows = (members || []) as Array<{ id: string; linked_profile_id: string | null; email: string | null }>;
    const linked = rows.filter((row) => row.linked_profile_id === args.userId);
    const profileEmail = String(profile?.email || "").trim().toLowerCase();
    const emailMatches = profileEmail
      ? rows.filter((row) => String(row.email || "").trim().toLowerCase() === profileEmail)
      : [];
    const candidates = linked.length ? linked : emailMatches;
    if (candidates.length > 1) {
      throw new Error("This login matches multiple staff records. Link the correct staff profile before clocking out.");
    }
    const staffMemberId = candidates[0]?.id;
    if (!staffMemberId) return null;

    const { data: openShifts, error: shiftError } = await db.from("kitchen_staff_shifts")
      .select("id")
      .eq("company_id", args.companyId)
      .eq("staff_member_id", staffMemberId)
      .eq("department", args.department)
      .is("shift_end", null)
      .is("deleted_at", null)
      .order("shift_start", { ascending: false })
      .limit(2);
    if (shiftError) throw shiftError;
    if (!openShifts?.length) return null;
    if (openShifts.length > 1) {
      throw new Error("Multiple open staff shifts need review before this manager clock can close.");
    }

    return kitchenStaffService.clockOut({
      shiftId: openShifts[0].id,
      clockedOutBy: args.clockedOutBy,
      overrideEndAt: args.endedAt,
      notes: args.notes,
      client: db,
    });
  },

  /** Toggle break on an open shift. */
  async toggleBreak(shiftId: string): Promise<void> {
    const { data: shift, error: gErr } = await supabase
      .from("kitchen_staff_shifts")
      .select("break_started_at, total_break_min")
      .eq("id", shiftId)
      .single();
    if (gErr || !shift) throw gErr || new Error("Shift not found");

    if (shift.break_started_at) {
      const elapsedMin = Math.max(0, Math.floor((Date.now() - new Date(shift.break_started_at).getTime()) / 60_000));
      const { error } = await supabase
        .from("kitchen_staff_shifts")
        .update({
          break_started_at: null,
          total_break_min: (shift.total_break_min || 0) + elapsedMin,
        })
        .eq("id", shiftId);
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from("kitchen_staff_shifts")
        .update({ break_started_at: new Date().toISOString() })
        .eq("id", shiftId);
      if (error) throw error;
    }
  },

  /**
   * Manual override edit - owner can adjust shift_start, shift_end, breaks
   * after the fact (missed clock-out, forgot to clock in). Recomputes the
   * standard / overtime split if the shift is closed.
   */
  async manualEditShift(args: {
    shiftId: string;
    shift_start?: string;
    shift_end?: string | null;
    total_break_min?: number;
    notes?: string;
    override_reason: string;
    edited_by: string | null;
    client?: any;
  }): Promise<KitchenShift> {
    const db = args.client || supabase;
    const { data: shift, error: gErr } = await db
      .from("kitchen_staff_shifts")
      .select("*, staff:staff_member_id ( standard_hours_per_day, weekly_ordinary_hours )")
      .eq("id", args.shiftId)
      .single();
    if (gErr || !shift) throw gErr || new Error("Shift not found");

    const stdHours = Number((shift as any).staff?.standard_hours_per_day ?? 9);
    const newStart = args.shift_start ?? shift.shift_start;
    const newEnd = args.shift_end !== undefined ? args.shift_end : shift.shift_end;
    const newBreakMin = args.total_break_min !== undefined ? args.total_break_min : shift.total_break_min;

    const patch: any = {
      shift_start: newStart,
      shift_end: newEnd,
      total_break_min: newBreakMin,
      manual_override: true,
      override_reason: args.override_reason,
      clocked_out_by: args.edited_by,
      break_started_at: newEnd ? null : shift.break_started_at,
    };
    if (args.notes !== undefined) patch.notes = args.notes;

    if (newEnd) {
      const grossMin = Math.max(0, Math.floor((new Date(newEnd).getTime() - new Date(newStart).getTime()) / 60_000));
      const workedMin = Math.max(0, grossMin - newBreakMin);

      // Mirror clockOut's BCEA split EXACTLY. The old code used
      // splitStandardOvertime (no Sunday/holiday bucket), so editing a
      // Sunday/public-holiday shift left a stale sunday_holiday_min on
      // the row while re-deriving standard/overtime from the full worked
      // minutes - double-counting the 2x hours and producing an
      // internally inconsistent wage record. Re-detect holiday +
      // week-to-date ordinary minutes against the (possibly edited)
      // start and stamp all three buckets together.
      const weeklyHours = Number((shift as any).staff?.weekly_ordinary_hours ?? 45);
      const shiftStart = new Date(newStart);
      const dateStr = shiftStart.toISOString().slice(0, 10);
      const { data: holidayRow, error: holidayRowErr } = await db
        .from("public_holidays")
        .select("id")
        .eq("date", dateStr)
        .or(`company_id.is.null,company_id.eq.${(shift as any).company_id}`)
        .limit(1)
        .maybeSingle();
      if (holidayRowErr) console.error("[kitchenStaffService] public_holidays lookup failed:", holidayRowErr);
      const isPublicHoliday = !!holidayRow;

      const weekStart = isoWeekStart(shiftStart);
      const { data: weekShifts, error: weekShiftsErr } = await db
        .from("kitchen_staff_shifts")
        .select("standard_min, shift_start")
        .eq("staff_member_id", (shift as any).staff_member_id)
        .eq("company_id", (shift as any).company_id)
        .gte("shift_start", weekStart.toISOString())
        .lt("shift_start", new Date(weekStart.getTime() + 7 * 86400000).toISOString())
        .neq("id", args.shiftId)
        .is("deleted_at", null);
      if (weekShiftsErr) console.error("[kitchenStaffService] kitchen_staff_shifts week lookup failed:", weekShiftsErr);
      const weekToDateOrdinaryMin = (weekShifts || []).reduce(
        (sum: number, w: any) => sum + (Number(w.standard_min) || 0),
        0,
      );

      const split = splitBCEA({
        shiftStart,
        workedMin,
        standardHoursPerDay: stdHours,
        weeklyOrdinaryHours: weeklyHours,
        isPublicHoliday,
        weekToDateOrdinaryMin,
      });
      patch.standard_min = split.standard_min;
      patch.overtime_min = split.overtime_min;
      patch.sunday_holiday_min = split.sunday_holiday_min;
    } else {
      patch.standard_min = null;
      patch.overtime_min = null;
      patch.sunday_holiday_min = null;
    }

    const { data, error } = await db
      .from("kitchen_staff_shifts")
      .update(patch)
      .eq("id", args.shiftId)
      .select()
      .single();
    if (error) throw error;
    return data as KitchenShift;
  },

  // ── Wage rollup (owner only) ─────────────────────────────────────────────

  /**
   * Per-staff hours + wages over a window. Closed shifts contribute to the
   * standard/overtime split using the values stamped at clock-out; open
   * shifts surface as `open_shift: true` but contribute zero wage so live
   * estimates don't overstate the bill.
   */
  async getWageSummary(
    companyId: string,
    fromISO: string,
    toISO: string,
    opts: { department?: string; region_id?: string | null } = {},
  ): Promise<StaffWageSummary[]> {
    // region_id is accepted for forward-compat with multi-branch dashboards
    // but kitchen_staff_members rows aren't region-tagged today, so it's
    // a no-op at the data layer. Caller still uses it to badge the UI.
    void opts.region_id;
    const [staff, shifts, profileResult] = await Promise.all([
      this.listStaffWithRates(companyId, { includeArchived: true, department: opts.department }),
      this.listShiftsInRange(companyId, fromISO, toISO, { department: opts.department }),
      supabase.from("profiles").select("id, email").eq("company_id", companyId).is("deleted_at", null),
    ]);
    const staffMap = new Map<string, KitchenStaffMember>(staff.map(s => [s.id, s] as const));
    const profileEmailCounts = new Map<string, number>();
    for (const profile of profileResult.data || []) {
      const email = profile.email?.trim().toLowerCase();
      if (email) profileEmailCounts.set(email, (profileEmailCounts.get(email) || 0) + 1);
    }
    const rosterEmailCounts = new Map<string, number>();
    for (const member of staff) {
      const email = member.email?.trim().toLowerCase();
      if (email) rosterEmailCounts.set(email, (rosterEmailCounts.get(email) || 0) + 1);
    }

    const buckets = new Map<string, StaffWageSummary>();
    const seedFor = (id: string): StaffWageSummary => {
      const s = staffMap.get(id);
      const hourly = s ? Number(s.hourly_rate ?? 0) || null : null;
      const explicitSunday = s?.sunday_holiday_rate ?? null;
      const sundayRate = explicitSunday != null
        ? Number(explicitSunday)
        : hourly != null ? hourly * 2 : null;
      return {
        staff_id: id,
        linked_profile_id: s?.linked_profile_id || null,
        full_name: s?.full_name || "Unknown",
        login_status: s?.linked_profile_id ? "linked" : s?.email
          ? (rosterEmailCounts.get(s.email.trim().toLowerCase()) || 0) > 1 || (profileEmailCounts.get(s.email.trim().toLowerCase()) || 0) > 1
            ? "ambiguous"
            : profileEmailCounts.has(s.email.trim().toLowerCase()) ? "unlinked" : "none"
          : "none",
        role_title: s?.role_title || null,
        departments: s?.departments || [],
        pay_type: (s?.pay_type as StaffPayType) || "hourly",
        hourly_rate: hourly,
        overtime_rate: s ? effectiveOvertimeRate(s) : null,
        sunday_holiday_rate: sundayRate,
        sunday_holiday_shift_rate: s?.sunday_holiday_shift_rate != null ? Number(s.sunday_holiday_shift_rate) : null,
        monthly_salary: s?.monthly_salary != null ? Number(s.monthly_salary) : null,
        shift_rate: s?.shift_rate != null ? Number(s.shift_rate) : null,
        shifts_count: 0,
        review_shifts_count: 0,
        sunday_holiday_shifts_count: 0,
        standard_min: 0,
        overtime_min: 0,
        sunday_holiday_min: 0,
        break_min: 0,
        total_min: 0,
        standard_wage: 0,
        overtime_wage: 0,
        sunday_holiday_wage: 0,
        total_wage: 0,
        open_shift: false,
      };
    };

    for (const sh of shifts) {
      const b = buckets.get(sh.staff_member_id) || seedFor(sh.staff_member_id);
      if (sh.shift_end) {
        b.shifts_count += 1;
        if (needsKitchenShiftReview(sh)) {
          b.review_shifts_count += 1;
          b.total_min = b.standard_min + b.overtime_min + b.sunday_holiday_min;
          buckets.set(sh.staff_member_id, b);
          continue;
        }
        b.break_min += sh.total_break_min || 0;
        b.standard_min += sh.standard_min || 0;
        b.overtime_min += sh.overtime_min || 0;
        b.sunday_holiday_min += (sh as any).sunday_holiday_min || 0;
        if ((sh.sunday_holiday_min || 0) > 0) b.sunday_holiday_shifts_count += 1;
      } else {
        b.open_shift = true;
        if (needsKitchenShiftReview(sh)) b.review_shifts_count += 1;
      }
      b.total_min = b.standard_min + b.overtime_min + b.sunday_holiday_min;
      buckets.set(sh.staff_member_id, b);
    }

    // Wage math runs once at the end so we don't recompute per shift.
    // Pay type drives the formula: hourly = clocked time × rate (with
    // overtime split); monthly = flat salary prorated to the window;
    // shift = flat per-shift fee × shifts_count.
    // Both admin pages select calendar dates in the viewer's local zone.
    // Convert the shared [start, end-exclusive) timestamps back to those
    // same inclusive dates before prorating monthly pay. Iterating UTC
    // instants directly shifted ranges across month boundaries for users
    // outside UTC and made Wages disagree with settlement payslips.
    const endDate = new Date(new Date(toISO).getTime() - 1);
    const monthFraction = monthlySalaryFraction(toLocalISO(new Date(fromISO)), toLocalISO(endDate));

    // Active roster members appear even without shifts. Archived members
    // appear only when their recorded work falls in the selected period.
    // Otherwise a removed monthly employee would keep accruing salary.
    for (const s of staff) {
      if (s.is_active && !buckets.has(s.id)) {
        buckets.set(s.id, seedFor(s.id));
      }
    }

    for (const b of buckets.values()) {
      if (b.pay_type === "monthly") {
        const sal = b.monthly_salary || 0;
        b.standard_wage = Math.round(sal * monthFraction * 100) / 100;
        b.overtime_wage = 0;
        // The monthly amount already covers ordinary pay. When an
        // explicit full 2x Sunday/holiday rate exists, add its 1x
        // premium portion for the recorded holiday minutes.
        b.sunday_holiday_wage = b.sunday_holiday_rate != null
          ? Math.round((b.sunday_holiday_rate * b.sunday_holiday_min / 60 / 2) * 100) / 100
          : 0;
        b.total_wage = Math.round((b.standard_wage + b.sunday_holiday_wage) * 100) / 100;
        continue;
      }
      if (b.pay_type === "shift") {
        const rate = b.shift_rate || 0;
        b.standard_wage = Math.round(rate * b.shifts_count * 100) / 100;
        b.overtime_wage = 0;
        // Per-shift pay covers the base shift amount; add the 1x
        // premium component of the full holiday rate when holiday
        // minutes are recorded for that employee.
        const holidayFullShift = b.sunday_holiday_shift_rate ?? (b.shift_rate != null ? b.shift_rate * 2 : null);
        b.sunday_holiday_wage = holidayFullShift != null && b.shift_rate != null
          ? Math.round(Math.max(0, holidayFullShift - b.shift_rate) * b.sunday_holiday_shifts_count * 100) / 100
          : 0;
        b.total_wage = Math.round((b.standard_wage + b.sunday_holiday_wage) * 100) / 100;
        continue;
      }
      // Default: hourly with overtime + Sunday/holiday split.
      const hr = b.hourly_rate;
      const otHr = b.overtime_rate;
      const sunHr = b.sunday_holiday_rate;
      b.standard_wage = hr ? Math.round((b.standard_min / 60) * hr * 100) / 100 : 0;
      b.overtime_wage = otHr ? Math.round((b.overtime_min / 60) * otHr * 100) / 100 : 0;
      b.sunday_holiday_wage = sunHr ? Math.round((b.sunday_holiday_min / 60) * sunHr * 100) / 100 : 0;
      b.total_wage = Math.round((b.standard_wage + b.overtime_wage + b.sunday_holiday_wage) * 100) / 100;
    }

    return Array.from(buckets.values()).sort((a, b) => b.total_wage - a.total_wage || a.full_name.localeCompare(b.full_name));
  },
};
