import type { Metadata } from "next";
import Link from "next/link";
import { SitePage } from "@/components/site/SitePage";
import { CASE_STUDIES } from "@/lib/site/case-studies";
import { CONTACT_EMAIL } from "@/lib/site/features";

export const metadata: Metadata = {
  title: "Customer stories",
  description: "How agencies, consultants and service businesses use Growvia to find local businesses, reach them and win clients.",
  alternates: { canonical: "/customers" },
  ...(CASE_STUDIES.length ? {} : { robots: { index: false, follow: true } }),
};

export default function Customers() {
  return (
    <SitePage>
      <section className="pb-20 pt-16 sm:pt-24">
        <div className="container-x max-w-4xl text-center">
          <span className="eyebrow">Customer stories</span>
          <h1 className="h-section mt-5">Real results from real customers</h1>
          <p className="lead mx-auto mt-5 max-w-2xl">Every story here is published with the customer&apos;s permission, with numbers they checked.</p>
        </div>
        <div className="container-x mt-12 max-w-5xl">
          {CASE_STUDIES.length ? (
            <div className="grid gap-4 md:grid-cols-2">
              {CASE_STUDIES.map((c) => (
                <Link key={c.slug} href={`/customers/${c.slug}`} className="card block p-6 transition hover:-translate-y-0.5">
                  <p className="text-[12px] text-stone-500">{c.who}</p>
                  <p className="mt-1 text-[20px] font-semibold tracking-tight">{c.company}</p>
                  <p className="mt-2 text-[14px] text-stone-600">{c.summary}</p>
                  {c.results[0] && <p className="mt-4"><b className="text-[26px]">{c.results[0].value}</b> <span className="text-[13px] text-stone-500">{c.results[0].label}</span></p>}
                </Link>
              ))}
            </div>
          ) : (
            <div className="card mx-auto max-w-2xl p-8 text-center" data-testid="no-stories">
              <p className="text-[18px] font-semibold">Our first stories are being written</p>
              <p className="mt-2 text-[15px] text-stone-600">Won clients with Growvia? Tell us what happened — if you&apos;d like to be featured, we&apos;ll write it up with you and you approve every word.</p>
              <a className="btn-primary mt-5" href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("My Growvia story")}`}>Share your story</a>
            </div>
          )}
        </div>
      </section>
    </SitePage>
  );
}
