import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PortalCard, PortalCardHeader } from "@/components/portal/ui";
import { PLATFORM_TRIAL_DAYS, TRIAL_DAYS_CONFIG_KEY, parsePlatformTrialDays } from "@/lib/platformBilling";

const endpoint = "/api/platform/app-config";

export function TrialPolicyCard() {
  const [saved, setSaved] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(endpoint + "?key=" + TRIAL_DAYS_CONFIG_KEY, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load trial settings.");
      const days = parsePlatformTrialDays(data.entries?.[0]?.value) ?? PLATFORM_TRIAL_DAYS;
      setSaved(days);
      setDraft(String(days));
    } catch {
      setError("Could not load the current trial length.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saved === null || saving) return;
    const days = parsePlatformTrialDays(draft);
    setError("");
    setNotice("");
    if (days === null) { setError("Enter a whole number between 1 and 365 days."); return; }
    setSaving(true);
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: TRIAL_DAYS_CONFIG_KEY, value: String(days) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save trial settings.");
      setSaved(days);
      setDraft(String(days));
      setNotice("Saved for new signups.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save trial settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PortalCard className="mb-6">
      <PortalCardHeader title="Trial settings" />
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        <form onSubmit={save} className="space-y-2" aria-busy={loading || saving}>
          <Label htmlFor="default-trial-days">Default length for new signups</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input id="default-trial-days" type="number" min={1} max={365} step={1} required
              value={draft} className="w-24 tabular-nums" disabled={loading || saving || saved === null}
              aria-describedby="trial-length-help"
              onChange={(e) => { setDraft(e.target.value); setError(""); setNotice(""); }} />
            <span className="text-sm text-muted-foreground">days</span>
            <Button type="submit" disabled={loading || saving || saved === null || parsePlatformTrialDays(draft) === saved}>
              {saving ? "Saving…" : "Save trial length"}
            </Button>
          </div>
          <p id="trial-length-help" className="text-sm text-muted-foreground">
            {loading ? "Loading trial length…" : "Existing trial dates do not change."}
          </p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {!loading && saved === null && <Button type="button" variant="outline" size="sm" onClick={load}>Retry</Button>}
          {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
        </form>
        <dl className="space-y-3 border-t pt-4 text-sm lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
          <div><dt className="font-medium">Reminder</dt><dd className="text-muted-foreground">Email the company owner two days before expiry.</dd></div>
          <div><dt className="font-medium">After expiry</dt><dd className="text-muted-foreground">Workspace access resumes after payment is confirmed.</dd></div>
        </dl>
      </div>
    </PortalCard>
  );
}
