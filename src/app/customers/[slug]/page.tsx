import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SitePage } from "@/components/site/SitePage";
import { CASE_STUDIES } from "@/lib/site/case-studies";

export const dynamicParams = false;
export function generateStaticParams() { return CASE_STUDIES.map((c) => ({ slug: c.slug })); }
export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const c = CASE_STUDIES.find((x) => x.slug === params.slug);
  return c ? { title: `${c.company}: customer story`, description: c.summary, alternates: { canonical: `/customers/${c.slug}` } } : {};
}

export default function Story({ params }: { params: { slug: string } }) {
  const c = CASE_STUDIES.find((x) => x.slug === params.slug);
  if (!c) notFound();
  return (
    <SitePage>
      <article className="container-x max-w-3xl pb-20 pt-16 sm:pt-24">
        <Link href="/customers" className="text-[13px] text-stone-500 hover:underline">← Customer stories</Link>
        <p className="mt-6 text-[13px] text-stone-500">{c.who}</p>
        <h1 className="h-section mt-2">{c.company}</h1>
        <p className="lead mt-4">{c.summary}</p>
        {c.results.length > 0 && (
          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            {c.results.map((r) => <div key={r.label} className="card p-5"><p className="text-[30px] font-semibold tracking-tightest">{r.value}</p><p className="text-[13px] text-stone-500">{r.label}</p></div>)}
          </div>
        )}
        <div className="prose-gv mt-10 grid gap-8 text-[16px] leading-relaxed text-stone-700">
          <section><h2 className="text-[22px] font-semibold text-ink">The challenge</h2><p className="mt-2">{c.challenge}</p></section>
          <section><h2 className="text-[22px] font-semibold text-ink">What they did</h2><ol className="mt-2 list-decimal space-y-1 pl-5">{c.approach.map((s) => <li key={s}>{s}</li>)}</ol></section>
          <section><h2 className="text-[22px] font-semibold text-ink">The result</h2><p className="mt-2">{c.outcome}</p></section>
          {c.quote && <blockquote className="card p-6 text-[18px] italic">“{c.quote}”{c.person && <footer className="mt-3 text-[14px] not-italic text-stone-500">— {c.person}</footer>}</blockquote>}
        </div>
        <div className="mt-12 text-center"><Link href="/signup" className="btn-primary">Start free</Link></div>
      </article>
    </SitePage>
  );
}
