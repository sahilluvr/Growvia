import type { Metadata } from "next";
import { SitePage } from "@/components/site/SitePage";
import { FreeAuditForm } from "./client";

export const metadata: Metadata = {
  title: "Free website audit — search, AI search and security in one page",
  description: "Check any business website in about 30 seconds: search basics, readiness for ChatGPT and Google AI answers, and security. Get a shareable one-page audit with what to fix first.",
  alternates: { canonical: "/free-website-audit" },
};

export default function FreeAuditPage() {
  return (
    <SitePage>
      <section className="relative overflow-hidden pb-20 pt-16 sm:pt-24">
        <div className="grid-bg pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,black,transparent)]" />
        <div className="container-x relative max-w-3xl text-center">
          <span className="eyebrow">Free tool</span>
          <h1 className="h-section mt-5">Free website audit</h1>
          <p className="lead mx-auto mt-5 max-w-2xl">Type any business website. In about 30 seconds you get a one-page audit — search basics, AI-search readiness and security — with the fixes that matter most, ready to share.</p>
          <div className="mx-auto mt-8 max-w-xl"><FreeAuditForm /></div>
          <p className="mt-4 text-[13px] text-stone-500">One free audit a day. Growvia users audit the businesses they want as clients and send the audit with their first email.</p>
        </div>
        <div className="container-x mt-14 grid max-w-4xl gap-4 sm:grid-cols-3">
          {[
            ["Search basics", "Titles, descriptions, sitemap, robots.txt, broken links, mobile set-up and server speed."],
            ["AI search", "Whether ChatGPT, Gemini and Google AI answers can read and quote the site: structured data, clear answers, AI crawler access."],
            ["Security", "Certificate, security headers, and whether others can send email pretending to be the business (SPF, DMARC)."],
          ].map(([t, d]) => (
            <div key={t} className="card p-5 text-left"><p className="font-medium">{t}</p><p className="mt-1 text-[14px] text-stone-600">{d}</p></div>
          ))}
        </div>
      </section>
    </SitePage>
  );
}
