import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { adminClient } from "@/lib/server/admin";
import { verifyId } from "@/lib/server/crypto";
import type { Finding, ProspectAudit } from "@/lib/prospect/audit";
import { LogoMark } from "@/components/Logo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Website audit", robots: { index: false, follow: false } };

const tone = (n: number | null) => (n == null ? "text-stone-400" : n >= 80 ? "text-lime-700" : n >= 60 ? "text-amber-600" : "text-red-600");
const SEV: Record<Finding["severity"], string> = { high: "bg-red-50 text-red-700", medium: "bg-amber-50 text-amber-700", low: "bg-stone-100 text-stone-600" };
const SEV_TEXT: Record<Finding["severity"], string> = { high: "Fix first", medium: "Worth fixing", low: "Polish" };

/** Shareable one-page audit of a business's website (signed link, no login). */
export default async function AuditPage({ params }: { params: { token: string } }) {
  const id = verifyId(params.token, "prospect-audit");
  const db = adminClient();
  if (!id || !db) notFound();
  const { data: row } = await db.from("prospect_audits").select("id, owner_id, business_id, data, views").eq("id", id).maybeSingle();
  if (!row) notFound();
  const a = row.data as ProspectAudit;
  let by: { name: string; website: string | null; email: string | null } | null = null;
  if (row.business_id) {
    const { data: b } = await db.from("businesses").select("name, website").eq("id", row.business_id).maybeSingle();
    const { data: mb } = await db.from("mailboxes").select("from_email").eq("owner_id", row.owner_id).order("created_at").limit(1).maybeSingle();
    if (b) by = { name: b.name as string, website: (b.website as string | null) ?? null, email: (mb?.from_email as string | undefined) ?? null };
  }
  await db.from("prospect_audits").update({ views: (row.views as number) + 1 }).eq("id", id);
  const scores: [string, number | null, string][] = [
    ["Search basics", a.seo, "Titles, descriptions, sitemap, speed and mobile set-up"],
    ["AI search", a.ai, "How ready the site is to be quoted by ChatGPT, Gemini and Google AI answers"],
    ["Security", a.security, a.grade ? `Grade ${a.grade} — certificate, headers, email spoofing protection` : "Certificate, headers, email spoofing protection"],
  ];
  return (
    <div className="min-h-dvh bg-paper print:bg-white">
      <main className="mx-auto grid max-w-[860px] gap-6 px-4 py-8 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-stone-500">{by ? `Prepared by ${by.name}` : "Free website audit"}</p>
          <p className="text-[12px] text-stone-400">{new Date(a.at).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}</p>
        </header>
        <section className="card p-6 sm:p-8">
          <p className="text-[13px] text-stone-500">Website audit</p>
          <h1 className="mt-1 text-[30px] font-semibold leading-tight tracking-tightest">{a.name}</h1>
          <p className="text-[14px] text-stone-500">{a.host}</p>
          <div className="mt-6 flex flex-wrap items-end gap-6">
            <div><p className={`text-[56px] font-semibold leading-none tracking-tightest ${tone(a.score)}`}>{a.score}</p><p className="mt-1 text-[13px] text-stone-500">out of 100</p></div>
            <p className="max-w-md text-[15px] text-stone-700">{a.headline}.</p>
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {scores.map(([l, n, d]) => (
              <div key={l} className="rounded-2xl border border-ink/10 p-4">
                <p className="text-[13px] font-medium">{l}</p>
                <p className={`mt-1 text-[26px] font-semibold ${tone(n)}`}>{n ?? "—"}</p>
                <p className="mt-1 text-[12px] text-stone-500">{d}</p>
              </div>
            ))}
          </div>
          {a.rating != null && <p className="mt-4 text-[14px] text-stone-600">Google: <b>{a.rating}★</b>{a.reviews != null ? ` from ${a.reviews} reviews` : ""}</p>}
        </section>
        <section className="card p-6 sm:p-8">
          <h2 className="text-[20px] font-semibold tracking-tight">What to fix</h2>
          {a.findings.length ? (
            <ol className="mt-4 grid gap-3">
              {a.findings.map((f, i) => (
                <li key={i} className="rounded-2xl border border-ink/10 p-4">
                  <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${SEV[f.severity]}`}>{SEV_TEXT[f.severity]}</span><span className="text-[12px] text-stone-500">{f.area}</span></div>
                  <p className="mt-2 text-[15px] font-medium">{f.title}</p>
                  {f.fix && <p className="mt-1 text-[14px] text-stone-600">{f.fix}</p>}
                </li>
              ))}
            </ol>
          ) : <p className="mt-3 text-[15px] text-stone-600">Nothing important found — nicely done.</p>}
        </section>
        {by ? (
          <section className="card p-6 text-center sm:p-8" data-testid="audit-contact">
            <h2 className="text-[20px] font-semibold tracking-tight">Want help fixing these?</h2>
            <p className="mt-2 text-[15px] text-stone-600">{by.name} put this audit together for you{by.email ? " — just reply to the email it came with." : "."}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {by.email && <a className="btn-primary" href={`mailto:${by.email}?subject=${encodeURIComponent(`Website audit for ${a.name}`)}`}>Email {by.name}</a>}
              {by.website && <a className="btn-ghost" href={by.website} rel="noopener">Visit {by.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a>}
            </div>
          </section>
        ) : (
          <section className="card p-6 text-center sm:p-8">
            <h2 className="text-[20px] font-semibold tracking-tight">Do this for the businesses you want as clients</h2>
            <p className="mt-2 text-[15px] text-stone-600">Growvia finds local businesses with their emails, audits each one and sends a personal email from your own mailbox.</p>
            <Link className="btn-primary mt-4" href="/signup">Start free</Link>
          </section>
        )}
        <p className="flex items-center justify-center gap-2 text-[12px] text-stone-400"><LogoMark className="h-4 w-4" /> Audit made with <Link href="/" className="underline">Growvia</Link></p>
      </main>
    </div>
  );
}
