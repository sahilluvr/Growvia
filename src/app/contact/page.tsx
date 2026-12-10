import type { Metadata } from "next";
import { SitePage, JsonLd } from "@/components/site/SitePage";
import { GrowviaForm } from "@/components/site/GrowviaForm";
import { AgencyForm } from "@/components/PricingClient";
import { CONTACT_EMAIL, SITE } from "@/lib/site/features";

export const metadata: Metadata = {
  title: "Contact Growvia: support, demos and agency plans",
  description: "Talk to the Growvia team — questions, demos, agency plans and support for businesses in the USA and UAE. We reply within one business day.",
  alternates: { canonical: "/contact" },
};

export default function Contact({ searchParams }: { searchParams: { topic?: string } }) {
  const agency = searchParams.topic === "agency";
  const mail = <a href={`mailto:${CONTACT_EMAIL}`} className="text-ink underline">{CONTACT_EMAIL}</a>;
  return (
    <SitePage>
      <JsonLd data={[{ "@context": "https://schema.org", "@type": "ContactPage", name: "Contact Growvia", url: `${SITE}/contact`, about: { "@type": "Organization", name: "Growvia", url: SITE, email: CONTACT_EMAIL, areaServed: [{ "@type": "Country", name: "United States" }, { "@type": "Country", name: "United Arab Emirates" }] } }]} />
      <div className="container-x grid max-w-5xl gap-10 py-16 sm:py-24 lg:grid-cols-[1fr_440px] lg:gap-16">
        <div>
          <h1 className="text-[36px] font-semibold tracking-tightest sm:text-[48px]">Talk to us</h1>
          <p className="mt-4 max-w-md text-[16px] leading-relaxed text-stone-600">Questions, a quick demo, or help getting set up — send us a note and a real person replies within one business day.</p>
          <div className="mt-10 grid gap-6 text-[15px] leading-relaxed text-stone-600">
            <section>
              <h2 className="text-[17px] font-semibold tracking-tight text-ink">Support, billing and refunds</h2>
              <p className="mt-1">{mail} — please include the email on your Growvia account.</p>
            </section>
            <section>
              <h2 className="text-[17px] font-semibold tracking-tight text-ink">Agencies and partnerships</h2>
              <p className="mt-1">Use this form, &ldquo;Talk to us&rdquo; under <a href="/#agency" className="text-ink underline">Agency or custom</a> on the pricing page, or write to {mail}.</p>
            </section>
            <section data-testid="presence">
              <h2 className="text-[17px] font-semibold tracking-tight text-ink">Serving businesses in the USA &amp; UAE</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-line p-4">
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-lime-800">United States</p>
                  <p className="mt-1.5 text-[14px]">Local businesses and agencies in every state, from dentists and law firms to contractors. <a href="/local-marketing" className="text-ink underline">US market guides</a></p>
                </div>
                <div className="rounded-2xl border border-line p-4">
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-lime-800">United Arab Emirates</p>
                  <p className="mt-1.5 text-[14px]">Businesses in Dubai, Abu Dhabi, Sharjah and the other emirates. <a href="/local-marketing/dubai-uae" className="text-ink underline">Dubai guide</a></p>
                </div>
              </div>
              <p className="mt-3 text-[14px]">Growvia is an online service, so there&apos;s no office to visit. Our team works from India, which overlaps with the whole UAE working day and the US morning.</p>
            </section>
          </div>
        </div>
        <section className="lg:col-span-2 grid gap-5 text-[15px] leading-relaxed text-stone-600 lg:order-last">
          <h2 className="text-[22px] font-semibold tracking-tight text-ink">Common questions</h2>
          {[
            ["How fast will I hear back?", "Within one business day, usually much sooner. Our team works on India time, 1½ hours ahead of the UAE, so UAE messages are usually answered the same day. US messages get answered in our evening, which is your morning."],
            ["Do you work with businesses in the UAE?", "Yes. Growvia works the same in the UAE as in the US: site audits, Google Maps and AI-search tracking, the lead finder, follow-ups and security checks. Plans are priced in US dollars and you pay by card. Our UAE guides cover WhatsApp, Arabic and English content, and local data rules."],
            ["Can I get a demo?", "Yes. Tell us your business and what you want to fix in the form, and we'll send a short walkthrough or book a call. Most people start with the free plan and see their first audit in minutes."],
            ["I have a billing or refund question.", "Email us from the address on your Growvia account. Plan changes and cancellations are also self-serve under Plan & billing, and our refund policy is on the refunds page."],
            ["I run an agency — can you help move my clients over?", "Yes. Tell us how many clients you manage and we'll set up a custom Agency plan with the limits you need, help you import clients and set up their workspaces."],
          ].map(([q, a]) => (<div key={q}><h3 className="text-[16px] font-semibold text-ink">{q}</h3><p className="mt-1">{a}</p></div>))}
        </section>
        <div className="grid content-start gap-5">
          {agency && (
            <section id="agency" className="scroll-mt-24 rounded-[20px] border border-lime-500/50 bg-lime/10 p-5" aria-label="Agency plan" data-testid="agency-contact">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-lime-800">Agency or custom plan</p>
              <h2 className="mt-1 text-[18px] font-semibold tracking-tight text-ink">Tell us about your clients</h2>
              <p className="mt-1 text-[14px] text-stone-600">Custom limits, volume pricing and onboarding for agencies. We reply within one business day, or email <a className="underline" href={`mailto:${CONTACT_EMAIL}?subject=Agency%20plan`}>{CONTACT_EMAIL}</a>.</p>
              <AgencyForm startOpen />
            </section>
          )}
          <section id="form" className="scroll-mt-24 rounded-[20px] border border-line p-4 shadow-sm sm:p-5" aria-label="Contact form">
            <GrowviaForm />
          </section>
        </div>
      </div>
    </SitePage>
  );
}
