import { VisitorMasthead } from "@/components/landing/VisitorMasthead";
import { visitorContainer } from "@/components/landing/VisitorGuide";
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { MarketingBrand } from "@/components/landing/MarketingBrand";
import Link from "next/link";
import Head from "next/head";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ArrowRight, ArrowUpRight, Check, CheckCircle, ChevronDown, Mail, MapPin, Phone, Send } from "lucide-react";
import { Header } from "@/components/Header";
import { LandingFooter } from "@/components/landing/LandingFooter";

export default function ContactPage() {
  const router = useRouter();
  const preferredSubject = router.query.subject === "demo" ? "demo" : router.query.subject === "sales" ? "sales" : null;
  const isDemo = preferredSubject === "demo";
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    company: "",
    message: "",
    subject: "general"
  });
  useEffect(() => { if (preferredSubject) setFormData(current => ({ ...current, subject: preferredSubject })); }, [preferredSubject]);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Honeypot field - bots fill every input; humans never see it
  // because it's hidden. If it's non-empty when we POST, the API
  // treats the request as spam.
  const [website, setWebsite] = useState("");

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const resp = await fetch("/api/contact-form", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...formData, website }),
      });
      if (!resp.ok) {
        const j = await resp.json().catch(() => ({}));
        throw new Error(j?.error || "Could not send your message.");
      }
      setSubmitted(true);
      setFormData({ name: "", email: "", phone: "", company: "", message: "", subject: "general" });
      setWebsite("");
    } catch (err: any) {
      setSubmitError(err?.message || "Could not send your message. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const isSales = preferredSubject === "sales";
  const fieldClass = "min-h-11 border-[var(--linen-200)] bg-[var(--linen-50)] text-base";
  const messageHelp = isDemo ? "Helpful details: your city, team size, workflows to see, and times that suit you."
    : isSales ? "Helpful details: team size, how many events you handle, and what you want to improve."
      : "Please don’t include passwords or payment details.";
  const helpTopics = isSales ? [
    "Choose a plan for your team and order volume.",
    "Set up your first workspace or coordinate several kitchens.",
    "Ask about the trial and onboarding.",
  ] : isDemo ? [
    "Pick the workflows and roles you want to see.",
    "Tell us how your team handles bookings today.",
  ] : [
    "Open a support ticket for help with an existing account.",
    "Use this form for setup, sales, or general questions.",
  ];
  const contactMethods = [
    { icon: Mail, title: "Email", value: "support@cateringms.com", href: "mailto:support@cateringms.com" },
    { icon: Phone, title: "Phone", value: "083 652 5755", description: "Mon–Fri, 08:00–17:00 SAST", href: "tel:+27836525755" },
    { icon: MapPin, title: "Office", value: "17 Swalle Street, Golden Acre", description: "South Africa", href: "https://maps.google.com/?q=17+Swalle+Street+Golden+Acre", external: true },
  ];
  const contactFaqs = [
    { question: "Where can I compare plans?", answer: "See plan features, limits and regional pricing.", href: "/pricing", linkLabel: "View pricing" },
    { question: "Where can I get help with my account?", answer: "Visit Support to open or check a ticket.", href: "/support", linkLabel: "Go to Support" },
    { question: "Can I see the software before booking a call?", answer: "Yes. Browse the tutorial videos and written guides.", href: "/page/how-to#video-library", linkLabel: "Explore the video library" },
  ];

  const organizationSchema = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "name": "CateringMS",
    "legalName": "CateringMS (A product of Skylight Digital)",
    "url": "https://cateringms.com",
    "contactPoint": [
      {
        "@type": "ContactPoint",
        "telephone": "+27-83-652-5755",
        "contactType": "customer support",
        "areaServed": "ZA",
        "availableLanguage": ["English", "Afrikaans"],
        "hoursAvailable": {
          "@type": "OpeningHoursSpecification",
          "dayOfWeek": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
          "opens": "08:00",
          "closes": "17:00"
        }
      },
      {
        "@type": "ContactPoint",
        "email": "support@cateringms.com",
        "contactType": "customer support"
      }
    ],
    "address": {
      "@type": "PostalAddress",
      "streetAddress": "17 Swalle Street",
      "addressLocality": "Golden Acre",
      "addressCountry": "ZA"
    }
  };

  return (
    <MarketingBrand>
      <Head>
        <title>Contact us - CateringMS</title>
        <meta name="description" content="Get in touch with CateringMS support team. Email, phone, or visit us. We're here to help you succeed with your catering business. Use the contact form to tell us what you need." />
        <meta name="keywords" content="contact cateringms, catering software support, get help, customer service" />
        <link rel="canonical" href="https://cateringms.com/contact" />

        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationSchema) }}
        />
      </Head>

      <Header branded />

      <main className="bg-[var(--linen-50)] text-[var(--ink-950)]">
        <VisitorMasthead
          eyebrow={isDemo ? "Live demo" : isSales ? "Sales" : "Contact"}
          title={isDemo ? "Book a live demo" : isSales ? "Talk to sales" : "Contact our team"}
          description={isDemo
            ? "Tell us which jobs or team roles you’d like to see in CateringMS."
            : isSales
              ? "Get help choosing a plan or setting up CateringMS for one kitchen or several."
              : "Get help with workspace setup, product questions, or an existing account."}
        />
        <div className={visitorContainer + " pb-10 pt-6 sm:pb-14 sm:pt-9 lg:pt-11"}>
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.85fr)_minmax(16rem,1fr)] lg:gap-7">
            {submitted ? (
              <section id="contact-form" aria-labelledby="message-sent" className="scroll-mt-24 rounded-2xl border border-[var(--linen-200)] bg-white p-6 sm:p-8">
                <div role="status">
                  <CheckCircle size={32} aria-hidden="true" className="mb-3 text-[#226B2E]" />
                  <h2 id="message-sent" className="font-display text-2xl font-bold tracking-tight">Message sent</h2>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--linen-600)]">Thanks for getting in touch. Our team will reply to the email address you provided.</p>
                </div>
                <Button type="button" onClick={() => {
                  setFormData(current => ({ ...current, subject: preferredSubject ?? "general" }));
                  setSubmitted(false);
                }} className="mt-5 min-h-11 bg-brand-primary text-primary-foreground hover:bg-[var(--brand-primary-hover)]">
                  Send another message
                </Button>
              </section>
            ) : (
              <form id="contact-form" aria-labelledby="contact-form-title" onSubmit={handleSubmit} className="min-w-0 scroll-mt-24 overflow-hidden rounded-2xl border border-[var(--linen-200)] bg-white">
                <div className="border-b border-[var(--linen-200)] px-4 py-4 sm:px-7 sm:py-5">
                  <p className="text-xs font-bold uppercase tracking-widest text-[var(--brand-link)]">{isDemo ? "Product walkthrough" : isSales ? "Sales enquiry" : "Get in touch"}</p>
                  <h2 id="contact-form-title" className="mt-1.5 font-display text-2xl font-bold tracking-tight sm:text-3xl">{isDemo ? "Request a live demo" : isSales ? "Tell us about your business" : "Send us a message"}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--linen-600)]">{isDemo ? "Include any workflows or roles you’d like us to cover." : isSales ? "Share what your team needs and we’ll help you find the right setup." : "Choose a subject so we know how to help."} Fields marked * are required.</p>
                </div>

                <div className="space-y-4 px-4 py-5 sm:space-y-5 sm:px-7 sm:py-6">
                  <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-5">
                    <div className="min-w-0 space-y-2">
                      <Label htmlFor="name">Full name *</Label>
                      <Input id="name" name="name" autoComplete="name" value={formData.name} onChange={handleChange} required className={fieldClass} />
                    </div>
                    <div className="min-w-0 space-y-2">
                      <Label htmlFor="email">Email address *</Label>
                      <Input id="email" name="email" type="email" autoComplete="email" value={formData.email} onChange={handleChange} required className={fieldClass} />
                    </div>
                    <div className="min-w-0 space-y-2">
                      <Label htmlFor="company">Company <span className="font-normal text-[var(--linen-600)]">(optional)</span></Label>
                      <Input id="company" name="company" autoComplete="organization" value={formData.company} onChange={handleChange} className={fieldClass} />
                    </div>
                    <div className="min-w-0 space-y-2">
                      <Label htmlFor="phone">Phone <span className="font-normal text-[var(--linen-600)]">(optional)</span></Label>
                      <Input id="phone" name="phone" type="tel" autoComplete="tel" value={formData.phone} onChange={handleChange} className={fieldClass} />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="subject">Subject *</Label>
                    <select id="subject" name="subject" value={formData.subject} onChange={handleChange} required className={fieldClass + " block w-full rounded-lg border border-[var(--linen-200)] px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"}>
                      <option value="general">General Inquiry</option>
                      <option value="sales">Sales Question</option>
                      <option value="support">Technical Support</option>
                      <option value="demo">Request a Demo</option>
                      <option value="pricing">Pricing Information</option>
                      <option value="partnership">Partnership Opportunities</option>
                    </select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="message">Message *</Label>
                    <Textarea id="message" name="message" value={formData.message} onChange={handleChange} aria-describedby="contact-message-help" rows={4} required className="min-h-28 resize-y border-[var(--linen-200)] bg-[var(--linen-50)] text-base" />
                    <p id="contact-message-help" className="text-xs leading-relaxed text-[var(--linen-600)]">{messageHelp}</p>
                  </div>

                  {/* Keep the existing spam honeypot out of the visual layout and tab order. */}
                  <input type="text" name="website" value={website} onChange={e => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1, opacity: 0 }} />

                  {submitError && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" role="alert">{submitError}</p>}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-[var(--linen-200)] pt-4">
                    <Button type="submit" disabled={submitting} className="min-h-11 w-full bg-brand-primary px-5 font-semibold text-primary-foreground hover:bg-[var(--brand-primary-hover)] sm:w-auto">
                      <Send size={16} aria-hidden="true" /> {submitting ? "Sending…" : "Send message"}
                    </Button>
                    <p className="max-w-[42ch] text-xs leading-relaxed text-[var(--linen-600)]">By submitting this form, you agree to our <Link href="/privacy" className="font-semibold text-[var(--brand-link)] underline underline-offset-2">Privacy Policy</Link>.</p>
                  </div>
                </div>
              </form>
            )}

            <aside aria-label="Contact options" className="min-w-0 space-y-4">
              <section className="rounded-2xl border border-[var(--linen-200)] bg-[var(--green-50)] p-5 text-[var(--ink-950)] sm:p-6">
                <p className="text-xs font-bold uppercase tracking-widest text-[var(--green-700)]">{isSales ? "Talk through your options" : isDemo ? "Plan your demo" : "Find the right team"}</p>
                <h2 className="mt-2 font-display text-xl font-bold tracking-tight">{isSales ? "What can we help with?" : isDemo ? "Make the walkthrough useful" : "Already using CateringMS?"}</h2>
                <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-[var(--linen-600)]">
                  {helpTopics.map(topic => <li key={topic} className="flex items-start gap-2"><Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--green-700)]" /><span>{topic}</span></li>)}
                </ul>
                <Link href={isSales ? "/pricing" : "/support"} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded text-sm font-bold text-[var(--brand-link)] underline underline-offset-4 hover:text-[var(--ink-950)]">
                  {isSales ? "Compare pricing plans" : "Go to account support"} <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </section>
              <section className="rounded-2xl border border-[var(--linen-200)] bg-white px-4 py-4 sm:px-5">
                <h2 className="mb-2 font-display text-lg font-bold">Prefer to reach us directly?</h2>
                <ul className="divide-y divide-[var(--linen-200)]">
                  {contactMethods.map(({ icon: Icon, title, value, description, href, external }) => <li key={title}>
                    <a href={href} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined} className="group flex min-h-12 items-start gap-3 rounded py-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--linen-100)] text-[var(--brand-link)]"><Icon aria-hidden="true" size={16} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs text-[var(--linen-600)]">{title}</span>
                        <span className="mt-0.5 block break-words text-sm font-semibold group-hover:underline">{value}</span>
                        {description && <span className="mt-0.5 block text-xs leading-relaxed text-[var(--linen-600)]">{description}</span>}
                      </span>
                      <ArrowUpRight aria-hidden="true" size={15} className="mt-1 shrink-0 text-[var(--brand-link)]" />
                    </a>
                  </li>)}
                </ul>
              </section>
            </aside>
          </div>

          <section id="contact-faqs" aria-labelledby="contact-faq-title" className="mt-6 grid scroll-mt-24 items-start gap-3 rounded-2xl border border-[var(--linen-200)] bg-[var(--linen-100)] p-4 sm:mt-8 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:gap-7">
            <div>
              <h2 id="contact-faq-title" className="font-display text-xl font-bold tracking-tight sm:text-2xl">Quick answers</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--linen-600)]">Find the right place to go before sending a message.</p>
            </div>
            <div className="divide-y divide-[var(--linen-200)]">
              {contactFaqs.map(({ question, answer, href, linkLabel }) => <details key={question} className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">{question}<ChevronDown aria-hidden="true" size={16} className="shrink-0 text-[var(--brand-link)] transition-transform group-open:rotate-180" /></summary>
                <p className="pb-3 pr-4 text-sm leading-relaxed text-[var(--linen-600)]">{answer} <Link href={href} className="font-semibold text-[var(--brand-link)] underline underline-offset-2">{linkLabel}</Link></p>
              </details>)}
            </div>
          </section>
        </div>
      </main>
      <LandingFooter branded />
    </MarketingBrand>
  );
}
