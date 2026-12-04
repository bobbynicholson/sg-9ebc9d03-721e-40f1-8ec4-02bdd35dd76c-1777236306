import Head from "next/head";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowRight, Building2, CheckCircle2 } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const fieldClass = "min-h-11 border-[var(--linen-200)] bg-[var(--linen-50)] text-base";
const linkClass = "font-semibold text-[var(--brand-link)] underline underline-offset-4";

export default function CompanySignupPage() {
  const [status, setStatus] = useState<"idle" | "pending" | "sent">("idle");
  const [error, setError] = useState("");

  async function requestTrial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "pending") return;
    const values = new FormData(event.currentTarget);
    const read = (key: string) => String(values.get(key) ?? "").trim();
    const name = read("name"), email = read("email"), company = read("company");
    if (!name || !email || !company) {
      setError("Enter your name, email address and company name.");
      return;
    }
    setError("");
    setStatus("pending");
    const notes = read("message");
    try {
      const response = await fetch("/api/contact-form", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name, email, company, phone: read("phone"),
          subject: "sales",
          message: notes ? "Company trial request.\n\n" + notes : "Company trial request.",
          website: read("website"),
        }),
      });
      if (!response.ok) throw new Error("Couldn’t send your request. Try again or email our team.");
      setStatus("sent");
    } catch {
      setError("Couldn’t send your request. Try again or email our team.");
      setStatus("idle");
    }
  }

  return (
    <AuthShell
      formHasTitle
      headline="Get your catering team set up."
      subcopy="Tell us about your business. We’ll confirm the trial details, create your company workspace, and send the first invitation."
      pills={["Guided workspace setup", "Separate company workspaces", "Company-managed staff invitations"]}
    >
      <Head>
        <title>Request a company trial | CateringMS</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <div className="w-full max-w-lg rounded-2xl border border-[var(--linen-200)] bg-white p-5 sm:p-7">
        {status === "sent" ? (
          <div role="status">
            <CheckCircle2 size={28} aria-hidden="true" className="mb-4 text-[var(--green-700)]" />
            <h1 className="font-display text-2xl font-bold tracking-tight">Trial request sent</h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--linen-600)]">Our team will email you to confirm the next steps. Your workspace and sign-in aren’t active yet.</p>
            <Link href="/" className={linkClass + " mt-4 inline-flex min-h-11 items-center"}>Back to CateringMS</Link>
          </div>
        ) : (
          <>
            <div className="mb-4 grid size-10 place-items-center rounded-xl bg-[var(--linen-100)] text-[var(--brand-link)]">
              <Building2 size={20} aria-hidden="true" />
            </div>
            <h1 id="trial-request-heading" className="font-display text-2xl font-bold tracking-tight sm:text-3xl">Request a company trial</h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--linen-600)]">New companies can request a trial below. The CateringMS team sets up the workspace and invites the first administrator.</p>
            <form method="post" aria-labelledby="trial-request-heading" onSubmit={requestTrial} className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0 space-y-2">
                  <Label htmlFor="trial-name">Full name</Label>
                  <Input id="trial-name" name="name" autoComplete="name" maxLength={200} required className={fieldClass} />
                </div>
                <div className="min-w-0 space-y-2">
                  <Label htmlFor="trial-company">Company name</Label>
                  <Input id="trial-company" name="company" autoComplete="organization" maxLength={200} required className={fieldClass} />
                </div>
                <div className="min-w-0 space-y-2">
                  <Label htmlFor="trial-email">Work email</Label>
                  <Input id="trial-email" type="email" name="email" autoComplete="email" maxLength={200} required className={fieldClass} />
                </div>
                <div className="min-w-0 space-y-2">
                  <Label htmlFor="trial-phone">Phone <span className="font-normal text-[var(--linen-600)]">(optional)</span></Label>
                  <Input id="trial-phone" type="tel" name="phone" autoComplete="tel" maxLength={50} className={fieldClass} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="trial-notes">Anything we should know? <span className="font-normal text-[var(--linen-600)]">(optional)</span></Label>
                <Textarea id="trial-notes" name="message" rows={3} maxLength={4800} placeholder="For example, team size or how many kitchens you run." className={fieldClass + " resize-y"} />
              </div>
              <input type="text" name="website" autoComplete="off" tabIndex={-1} aria-hidden="true" className="absolute left-[-9999px] h-px w-px opacity-0" />
              {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                {error} <a href="mailto:support@cateringms.com" className="font-semibold underline">Email support</a>
              </p>}
              <Button type="submit" disabled={status === "pending"} className="min-h-11 w-full rounded-xl bg-brand-primary font-semibold text-primary-foreground hover:bg-[var(--brand-primary-hover)]">
                {status === "pending" ? "Sending request…" : "Send trial request"} <ArrowRight size={16} aria-hidden="true" />
              </Button>
              <p className="text-xs leading-relaxed text-[var(--linen-600)]">Read our <Link href="/privacy" className={linkClass}>Privacy Policy</Link> to see how we handle your information.</p>
            </form>
            <p className="mt-4 border-t border-[var(--linen-200)] pt-3 text-sm text-[var(--linen-600)]">Already have a workspace invitation? <Link href="/auth/login" className={linkClass}>Sign in</Link>. Staff access is managed by your company.</p>
          </>
        )}
      </div>
    </AuthShell>
  );
}
