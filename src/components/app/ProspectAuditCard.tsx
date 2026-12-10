"use client";
import { useState, useTransition } from "react";
import { Check, Copy, ExternalLink, Loader2, ScanSearch } from "lucide-react";
import { auditLeadAction } from "@/app/prospect-actions";

type Saved = { url: string; headline: string; score: number; at?: string };

/** Lead page: one click → a shareable one-page audit of the lead's website, plus a ready first email. */
export function ProspectAuditCard({ leadId, name, site, saved, sender }: { leadId: string; name: string; site: string | null; saved: Saved | null; sender: string }) {
  const [a, setA] = useState<Saved | null>(saved);
  const [url, setUrl] = useState(site ?? "");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState("");
  const [pending, start] = useTransition();
  const run = () => { setErr(""); start(async () => { const r = await auditLeadAction(leadId, url); if (r.ok) setA(r.data); else setErr(r.error); }); };
  const first = name.split(/\s+/)[0] || "there";
  const finding = a ? a.headline.split(" — ")[0] : "";
  const email = a ? `Hi ${first},\n\nI ran a quick check of your website and noticed: ${finding.charAt(0).toLowerCase() + finding.slice(1)}.\n\nI put the full one-page audit here (free, no sign-up): ${a.url}\n\nHappy to walk you through the fixes on a short call if useful.\n\n${sender}` : "";
  const copy = async (t: string, k: string) => { try { await navigator.clipboard.writeText(t); setCopied(k); setTimeout(() => setCopied(""), 1600); } catch { /* ignore */ } };
  return (
    <section className="card p-5" data-testid="prospect-audit">
      <h2 className="flex items-center gap-2 text-[14px] font-semibold"><ScanSearch className="h-4 w-4 text-stone-500" /> Prospect audit</h2>
      {a ? (
        <div className="mt-3 grid gap-3 text-[13px]">
          <p><b className="text-[18px]">{a.score}</b><span className="text-stone-500">/100</span> · {a.headline}</p>
          <div className="flex flex-wrap gap-2">
            <a href={a.url} target="_blank" rel="noopener" className="btn-ghost h-9 px-3 text-[13px]"><ExternalLink className="h-3.5 w-3.5" /> Open audit</a>
            <button type="button" onClick={() => copy(a.url, "link")} className="btn-ghost h-9 px-3 text-[13px]">{copied === "link" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} Copy link</button>
            <button type="button" onClick={() => copy(email, "email")} className="btn-primary h-9 px-3 text-[13px]">{copied === "email" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} Copy first email</button>
          </div>
          <p className="text-[12px] text-stone-500">In campaigns, <code>{"{{audit_link}}"}</code> and <code>{"{{audit_finding}}"}</code> fill in each lead&apos;s own audit.</p>
          <button type="button" onClick={run} disabled={pending} className="justify-self-start text-[12px] text-stone-500 underline">{pending ? "Re-checking…" : "Run again"}</button>
        </div>
      ) : (
        <div className="mt-3 grid gap-2">
          <p className="text-[13px] text-stone-600">Check {name}&apos;s website for search, AI-search and security problems, and get a page you can send them — a real reason to reach out.</p>
          <div className="flex gap-2">
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="their-website.com" className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-white px-3 text-[13px]" aria-label="Website to audit" />
            <button type="button" onClick={run} disabled={pending || !url.trim()} className="btn-primary h-9 shrink-0 px-3 text-[13px]">{pending ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> ~30s</> : "Run audit"}</button>
          </div>
        </div>
      )}
      {err && <p className="mt-2 text-[13px] text-red-600" role="alert">{err}</p>}
    </section>
  );
}
