/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Platform-subscription service. CateringMS-level billing (catering
 * companies paying us for SaaS access), NOT order-level payments
 * (which flow through orderService.recordPayment + the `payments`
 * table).
 *
 * A.17 #3 (2026-05-18 audit): two columns track subscription state
 * and they are purpose-distinct, not redundant:
 *
 *   companies.subscription_status (enum, NOT NULL)
 *     - Denormalised snapshot on the tenant row. JOIN-free filter
 *       for "which tenants are in trial / active / past_due /
 *       cancelled / suspended". Drives the trial banner, the
 *       financial-dashboard tile, every gate that asks "can this
 *       tenant use feature X".
 *     - Always populated (default 'trial' on company insert).
 *
 *   subscriptions (table, currently 0 rows)
 *     - The ledger - one row per subscription instance with
 *       period start/end, stripe ids, billing cycle, plan
 *       lineage, cancellation feedback. The source of truth for
 *       "what is this tenant actually being billed for".
 *     - Populated by the future Stripe / PayFast platform-
 *       subscription webhook (the one that fires on
 *       customer.subscription.created etc). That webhook is the
 *       intended caller of createSubscription + createBillingRecord
 *       below; until it ships, both functions are deliberate dead
 *       code (the scaffold is correct, just unfed).
 *
 * Invariant the future webhook MUST maintain: every write to
 * subscriptions also bumps companies.subscription_status atomically
 * (transaction or DB trigger). The application code consistently
 * reads companies.subscription_status as the "current" answer; if
 * the two diverge, the trial banner / feature gates / KPIs all
 * lie. Treat companies.subscription_status as the cache and
 * subscriptions as the canonical record - the cache must be
 * refreshed every time the canonical changes.
 *
 * subscriptions.status is a TEXT column with a CHECK constraint
 * for (trial, active, past_due, cancelled, suspended); it
 * intentionally mirrors the companies.subscription_status enum
 * values so a future migration could fold them onto the same
 * type without renaming literals.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Subscription = Database["public"]["Tables"]["subscriptions"]["Row"];
type SubscriptionInsert = Database["public"]["Tables"]["subscriptions"]["Insert"];
type SubscriptionUpdate = Database["public"]["Tables"]["subscriptions"]["Update"];
type BillingHistory = Database["public"]["Tables"]["billing_history"]["Row"];
type CancellationRequest = Database["public"]["Tables"]["cancellation_requests"]["Row"];
type AccountDeletionRequest = Database["public"]["Tables"]["account_deletion_requests"]["Row"];

async function providerManagesSubscription(subscriptionId: string): Promise<boolean> {
  const query = new URLSearchParams({ subscriptionId });
  const response = await fetch(`/api/subscription/manage?${query.toString()}`, { cache: "no-store" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Could not check the billing provider.");
  return result.providerManaged === true;
}

export const subscriptionService = {
  // ==================== SUBSCRIPTION MANAGEMENT ====================
  
  // opts.throwOnError: the swallow-and-return-null default hides DB
  // failures behind the "no subscription" empty state. Surfaces that
  // render an error + retry (the admin subscription page) pass true;
  // best-effort callers (checkTrialStatus banner) keep the default.
  async getSubscription(userId: string, opts: { throwOnError?: boolean } = {}): Promise<Subscription | null> {
    const { data, error } = await supabase
      .from("subscriptions")
      .select("*")
      .eq("user_id", userId)
      .in("status", ["trial", "active", "past_due"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error("Error fetching subscription:", error);
      if (opts.throwOnError) throw error;
      return null;
    }

    return data;
  },

  async getAllSubscriptions(): Promise<(Subscription & { profiles: { full_name: string | null, email: string | null } | null })[]> {
    const { data, error } = await supabase
      .from("subscriptions")
      .select(`
        *,
        profiles (
          full_name,
          email
        )
      `)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Error fetching all subscriptions:", error);
      return [];
    }

    return data as any;
  },

  async createSubscription(subscription: SubscriptionInsert): Promise<Subscription | null> {
    const { data, error } = await supabase
      .from("subscriptions")
      .insert([subscription])
      .select()
      .single();

    if (error) {
      console.error("Error creating subscription:", error);
      throw error;
    }

    return data;
  },

  async updateSubscription(subscriptionId: string, updates: SubscriptionUpdate): Promise<Subscription | null> {
    const { data, error } = await supabase
      .from("subscriptions")
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq("id", subscriptionId)
      .select()
      .single();

    if (error) {
      console.error("Error updating subscription:", error);
      throw error;
    }

    return data;
  },

  async upgradePlan(subscriptionId: string, newPlanId: string, newAmount: number): Promise<Subscription | null> {
    const now = new Date();
    const updates: SubscriptionUpdate = {
      plan_id: newPlanId,
      plan_name: this.getPlanName(newPlanId),
      amount: newAmount,
      updated_at: now.toISOString()
    };

    return this.updateSubscription(subscriptionId, updates);
  },

  async downgradePlan(subscriptionId: string, newPlanId: string, newAmount: number): Promise<Subscription | null> {
    const now = new Date();
    const subscription = await supabase
      .from("subscriptions")
      .select("current_period_end")
      .eq("id", subscriptionId)
      .single();

    if (!subscription.data) {
      throw new Error("Subscription not found");
    }

    const updates: SubscriptionUpdate = {
      plan_id: newPlanId,
      plan_name: this.getPlanName(newPlanId),
      pending_price_change: true,
      new_amount: newAmount,
      price_change_effective_date: subscription.data.current_period_end,
      updated_at: now.toISOString()
    };

    return this.updateSubscription(subscriptionId, updates);
  },

  // ==================== CANCELLATION MANAGEMENT ====================

  async requestCancellation(
    subscriptionId: string, 
    userId: string, 
    immediate: boolean,
    reason?: string,
    feedback?: string
  ): Promise<CancellationRequest | null> {
    const { data: linkedSubscription } = await supabase.from("subscriptions").select("*").eq("id", subscriptionId).single();
    if (linkedSubscription) {
      // Provider-managed plans (PayFast token, Stripe, Yoco) must change
      // through the server so the provider and our rows stay in step.
      if (await providerManagesSubscription(subscriptionId) || (linkedSubscription as any).stripe_subscription_id ||
          (linkedSubscription as any).payment_provider === "yoco") {
        const response = await fetch("/api/subscription/manage", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "cancel", subscriptionId, immediate, reason, feedback }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not change billing");
        return null;
      }
    }
    const { data: subscription, error: subscriptionErr } = await supabase
      .from("subscriptions")
      .select("status")
      .eq("id", subscriptionId)
      .single();
    if (subscriptionErr) console.error("[subscriptionService/requestCancellation] subscriptions lookup failed:", subscriptionErr);

    const { data, error } = await supabase
      .from("cancellation_requests")
      .insert([{
        subscription_id: subscriptionId,
        user_id: userId,
        cancellation_type: immediate ? "immediate" : "end_of_period",
        reason: reason || null,
        feedback: feedback || null,
        status: "pending"
      }])
      .select()
      .single();

    if (error) {
      console.error("Error creating cancellation request:", error);
      throw error;
    }

    const updates: SubscriptionUpdate = {
      cancel_at_period_end: !immediate,
      cancelled_at: immediate ? new Date().toISOString() : null,
      status: immediate ? "cancelled" : (subscription?.status || "active"),
      cancellation_reason: reason || null,
      cancellation_feedback: feedback || null
    };

    await this.updateSubscription(subscriptionId, updates);

    return data;
  },

  async reactivateSubscription(subscriptionId: string): Promise<Subscription | null> {
    const { data: linkedSubscription } = await supabase.from("subscriptions").select("*").eq("id", subscriptionId).single();
    if (linkedSubscription) {
      // Provider-managed plans (PayFast token, Stripe, Yoco) must change
      // through the server so the provider and our rows stay in step.
      if (await providerManagesSubscription(subscriptionId) || (linkedSubscription as any).stripe_subscription_id ||
          (linkedSubscription as any).payment_provider === "yoco") {
        const response = await fetch("/api/subscription/manage", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "resume", subscriptionId }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not resume billing");
        return result.subscription;
      }
    }
    const updates: SubscriptionUpdate = {
      cancel_at_period_end: false,
      status: "active",
      cancelled_at: null,
      cancellation_reason: null,
      updated_at: new Date().toISOString()
    };

    return this.updateSubscription(subscriptionId, updates);
  },

  async getCancellationRequests(userId: string): Promise<CancellationRequest[]> {
    const { data, error } = await supabase
      .from("cancellation_requests")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Error fetching cancellation requests:", error);
      return [];
    }

    return data || [];
  },

  // ==================== BILLING HISTORY ====================

  async getBillingHistory(userId: string, opts: { throwOnError?: boolean } = {}): Promise<BillingHistory[]> {
    const { data, error } = await supabase
      .from("billing_history")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Error fetching billing history:", error);
      if (opts.throwOnError) throw error;
      return [];
    }

    return data || [];
  },

  /**
   * Insert a row into billing_history. A.17 #2 (2026-05-18 audit):
   * no production code path currently calls this. The function is
   * the intended write-side for a future Stripe / PayFast platform-
   * subscription webhook (the one that captures CateringMS-platform
   * payments - catering companies paying us for SaaS access, NOT
   * order-level payments which already flow through orderService
   * .recordPayment + the payments table).
   *
   * Until that webhook ships, billing_history stays empty and
   * /super-admin/admin/dashboard's monthly-revenue tile reads 0.
   * Don't remove this function - it's the right shape for the
   * future caller and removing it just costs us a re-build later.
   * Status literals must be in (pending, completed, failed,
   * refunded) per the billing_history_status_check constraint.
   */
  async createBillingRecord(record: Database["public"]["Tables"]["billing_history"]["Insert"]): Promise<BillingHistory | null> {
    const { data, error } = await supabase
      .from("billing_history")
      .insert([record])
      .select()
      .single();

    if (error) {
      console.error("Error creating billing record:", error);
      throw error;
    }

    return data;
  },

  // ==================== ACCOUNT DELETION ====================

  async requestAccountDeletion(
    userId: string, 
    reason?: string, 
    exportData: boolean = false
  ): Promise<AccountDeletionRequest | null> {
    const scheduledDeletion = new Date();
    scheduledDeletion.setDate(scheduledDeletion.getDate() + 30);

    const { data, error } = await supabase
      .from("account_deletion_requests")
      .insert([{
        user_id: userId,
        reason: reason || null,
        data_export_requested: exportData,
        status: "pending",
        scheduled_deletion_date: scheduledDeletion.toISOString()
      }])
      .select()
      .single();

    if (error) {
      console.error("Error creating account deletion request:", error);
      throw error;
    }

    return data;
  },

  async cancelAccountDeletion(requestId: string): Promise<boolean> {
    const { error } = await supabase
      .from("account_deletion_requests")
      .update({ status: "cancelled" })
      .eq("id", requestId);

    if (error) {
      console.error("Error cancelling account deletion:", error);
      return false;
    }

    return true;
  },

  async getAccountDeletionRequest(userId: string, opts: { throwOnError?: boolean } = {}): Promise<AccountDeletionRequest | null> {
    const { data, error } = await supabase
      .from("account_deletion_requests")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error("Error fetching account deletion request:", error);
      if (opts.throwOnError) throw error;
      return null;
    }

    return data;
  },

  // ==================== TRIAL MANAGEMENT ====================

  async checkTrialStatus(userId: string): Promise<{
    isInTrial: boolean;
    daysRemaining: number;
    trialEndsAt: string | null;
    hasUnreadNotifications: boolean;
  }> {
    const subscription = await this.getSubscription(userId);

    if (!subscription || subscription.status !== "trial" || !subscription.trial_ends_at) {
      return { 
        isInTrial: false, 
        daysRemaining: 0, 
        trialEndsAt: null,
        hasUnreadNotifications: false 
      };
    }

    const now = new Date();
    const trialEnd = new Date(subscription.trial_ends_at);
    const daysRemaining = Math.max(0, Math.ceil((trialEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));

    // Check for unread trial notifications
    const { data: user } = await supabase.auth.getUser();
    const { data: profile } = await supabase
      .from("profiles")
      .select("company_id")
      .eq("id", user?.user?.id || "")
      .single();

    let hasUnreadNotifications = false;
    if (profile?.company_id) {
      const { data: notifications, error: notificationsErr } = await (supabase as any)
        .from("trial_expiry_notifications")
        .select("id")
        .eq("company_id", profile.company_id)
        .eq("dashboard_seen", false)
        .not("sent_at", "is", null)
        .limit(1)
        .maybeSingle();
      if (notificationsErr) console.error("[subscriptionService] trial_expiry_notifications unread lookup failed:", notificationsErr);

      hasUnreadNotifications = !!notifications;
    }

    return {
      isInTrial: daysRemaining > 0,
      daysRemaining,
      trialEndsAt: subscription.trial_ends_at,
      hasUnreadNotifications
    };
  },

  async getTrialExpiryNotifications(companyId: string): Promise<any[]> {
    const { data, error } = await supabase
      .from("trial_expiry_notifications")
      .select("*")
      .eq("company_id", companyId)
      .not("sent_at", "is", null)
      .order("sent_at", { ascending: false })
      .limit(10);

    if (error) {
      console.error("Error fetching trial notifications:", error);
      return [];
    }

    return data || [];
  },

  async markTrialNotificationSeen(notificationId: string): Promise<boolean> {
    const { error } = await supabase
      .from("trial_expiry_notifications")
      .update({
        dashboard_seen: true,
        dashboard_seen_at: new Date().toISOString()
      } as any)
      .eq("id", notificationId);

    if (error) {
      console.error("Error marking notification as seen:", error);
      return false;
    }

    return true;
  },

  async triggerTrialExpiryCheck(): Promise<{ success: boolean; message: string }> {
    try {
      const { error } = await supabase.rpc("check_trial_expiry_notifications");

      if (error) {
        console.error("Error triggering trial expiry check:", error);
        return {
          success: false,
          message: `Failed to check trial expirations: ${error.message}`
        };
      }

      return {
        success: true,
        message: "Trial expiry notifications checked successfully"
      };
    } catch (err) {
      console.error("Error in triggerTrialExpiryCheck:", err);
      return {
        success: false,
        message: "An unexpected error occurred while checking trial expirations"
      };
    }
  },

  async getCompanyTrialStatus(companyId: string): Promise<{
    isInTrial: boolean;
    daysRemaining: number;
    trialEndsAt: string | null;
    subscriptionStatus: string;
    notificationsSent: number;
    lastNotificationType: string | null;
  }> {
    // Get company info
    const { data: company, error: companyError } = await supabase
      .from("companies")
      .select("trial_ends_at, subscription_status")
      .eq("id", companyId)
      .single();

    if (companyError || !company) {
      return {
        isInTrial: false,
        daysRemaining: 0,
        trialEndsAt: null,
        subscriptionStatus: "unknown",
        notificationsSent: 0,
        lastNotificationType: null
      };
    }

    const now = new Date();
    const trialEnd = company.trial_ends_at ? new Date(company.trial_ends_at) : null;
    const daysRemaining = trialEnd 
      ? Math.max(0, Math.ceil((trialEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
      : 0;

    // Get notification stats
    const { data: notifications, error: notificationsErr } = await supabase
      .from("trial_expiry_notifications")
      .select("notification_type")
      .eq("company_id", companyId)
      .not("sent_at", "is", null)
      .order("sent_at", { ascending: false });
    if (notificationsErr) console.error("[subscriptionService] trial_expiry_notifications stats lookup failed:", notificationsErr);

    return {
      isInTrial: company.subscription_status === "trial" && daysRemaining > 0,
      daysRemaining,
      trialEndsAt: company.trial_ends_at,
      subscriptionStatus: company.subscription_status || "unknown",
      notificationsSent: notifications?.length || 0,
      lastNotificationType: notifications?.[0]?.notification_type || null
    };
  },

  // ==================== USAGE TRACKING ====================

  async updateUsageMetrics(subscriptionId: string, activeClients: number, ordersThisQuarter: number): Promise<void> {
    await supabase
      .from("subscriptions")
      .update({
        active_clients_count: activeClients,
        orders_this_quarter: ordersThisQuarter,
        updated_at: new Date().toISOString()
      })
      .eq("id", subscriptionId);
  },

  async checkUsageLimits(subscription: Subscription): Promise<{
    withinLimits: boolean;
    activeClientsLimit: number;
    ordersLimit: number;
    currentActiveClients: number;
    currentOrders: number;
    limitReachedType?: "clients" | "orders";
  }> {
    const planLimits = this.getPlanLimits(subscription.plan_id || 'starter');
    
    const currentActiveClients = subscription.active_clients_count || 0;
    const currentOrders = subscription.orders_this_quarter || 0;

    const activeClientsWithinLimit = currentActiveClients <= planLimits.activeClients;
    const ordersWithinLimit = currentOrders <= planLimits.ordersPerQuarter;
    
    const withinLimits = activeClientsWithinLimit && ordersWithinLimit;
    
    let limitReachedType: "clients" | "orders" | undefined;
    if (!activeClientsWithinLimit) limitReachedType = "clients";
    if (!ordersWithinLimit) limitReachedType = "orders";

    return {
      withinLimits,
      activeClientsLimit: planLimits.activeClients,
      ordersLimit: planLimits.ordersPerQuarter,
      currentActiveClients: currentActiveClients,
      currentOrders: currentOrders,
      limitReachedType
    };
  },

  // ==================== PRICE CHANGE MANAGEMENT ====================

  async getPendingPriceChanges(userId: string): Promise<Subscription | null> {
    const { data, error } = await supabase
      .from("subscriptions")
      .select("*")
      .eq("user_id", userId)
      .eq("pending_price_change", true)
      .maybeSingle();

    if (error) {
      console.error("Error fetching pending price changes:", error);
      return null;
    }

    return data;
  },

  async acceptPriceChange(subscriptionId: string): Promise<boolean> {
    const { error } = await (supabase as any)
      .rpc('accept_price_change', {
        p_subscription_id: subscriptionId
      });
      
    if (error) {
      console.error("Error accepting price change:", error);
    }
    return !error;
  },

  // ==================== PRICING PLANS ====================

  getPricingPlans() {
    return [
      {
        id: "starter",
        name: "Starter",
        monthlyPriceZAR: 399,
        annualPriceZAR: 3990,
        features: [
          "Up to 50 active clients OR 150 orders/quarter",
          "Unlimited client database storage",
          "Lead & quote management",
          "Order processing & calendar",
          "Basic inventory tracking",
          "Email automation (quotes & follow-ups)",
          "Driver management & GPS tracking",
          "Client portal",
          "Kitchen & shopping lists",
          "Email support"
        ],
        limits: {
          activeClients: 50,
          ordersPerQuarter: 150,
          users: 5,
          regions: 1
        }
      },
      {
        id: "professional",
        name: "Professional",
        monthlyPriceZAR: 699,
        annualPriceZAR: 6990,
        popular: true,
        features: [
          "Up to 200 active clients OR 600 orders/quarter",
          "Everything in Starter, plus:",
          "Multi-region support",
          "Advanced inventory with expiry alerts",
          "Receipt scanning & price tracking",
          "Equipment shortage management",
          "After-sales email automation (6 campaigns)",
          "Priority email support",
          "Custom branding (logo & colors)",
          "Advanced analytics dashboard"
        ],
        limits: {
          activeClients: 200,
          ordersPerQuarter: 600,
          users: 15,
          regions: 5
        }
      },
      {
        id: "enterprise",
        name: "Enterprise",
        monthlyPriceZAR: null,
        annualPriceZAR: null,
        features: [
          "Unlimited active clients & orders",
          "Everything in Professional, plus:",
          "White-label branding (remove CateringMS)",
          "Dedicated account manager",
          "Priority phone & email support",
          "Custom integrations",
          "API access",
          "Custom training sessions",
          "SLA guarantee"
        ],
        limits: {
          activeClients: 999999,
          ordersPerQuarter: 999999,
          users: 999999,
          regions: 999999
        }
      }
    ];
  },

  getPlanLimits(planId: string) {
    const plans = this.getPricingPlans();
    const plan = plans.find(p => p.id === planId);
    return plan?.limits || { activeClients: 50, ordersPerQuarter: 150, users: 5, regions: 1 };
  },

  getPlanName(planId: string): string {
    const plans = this.getPricingPlans();
    const plan = plans.find(p => p.id === planId);
    return plan?.name || "Unknown Plan";
  },

  // ==================== UTILITY FUNCTIONS ====================

  calculateNextBillingDate(currentDate: Date, billingCycle: "monthly" | "annual"): Date {
    const nextDate = new Date(currentDate);
    if (billingCycle === "monthly") {
      nextDate.setMonth(nextDate.getMonth() + 1);
    } else {
      nextDate.setFullYear(nextDate.getFullYear() + 1);
    }
    return nextDate;
  },

  calculateProration(
    currentAmount: number,
    newAmount: number,
    daysRemaining: number,
    totalDaysInPeriod: number
  ): number {
    const dailyCurrentRate = currentAmount / totalDaysInPeriod;
    const dailyNewRate = newAmount / totalDaysInPeriod;
    const currentPeriodCost = dailyCurrentRate * daysRemaining;
    const newPeriodCost = dailyNewRate * daysRemaining;
    return newPeriodCost - currentPeriodCost;
  },

  getCurrentQuarter(): { start: Date; end: Date; quarter: number } {
    const now = new Date();
    const month = now.getMonth();
    const year = now.getFullYear();
    
    let quarter: number;
    let startMonth: number;
    
    if (month < 3) {
      quarter = 1;
      startMonth = 0;
    } else if (month < 6) {
      quarter = 2;
      startMonth = 3;
    } else if (month < 9) {
      quarter = 3;
      startMonth = 6;
    } else {
      quarter = 4;
      startMonth = 9;
    }
    
    const start = new Date(year, startMonth, 1);
    const end = new Date(year, startMonth + 3, 0);
    
    return { start, end, quarter };
  }
};
