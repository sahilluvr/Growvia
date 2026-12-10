import { crawlSite } from "@/lib/seo/crawl";
import { buildIssues, scoreAudit } from "@/lib/seo/audit";
import { scanSite } from "@/lib/security/scan";
import type { Severity } from "@/lib/seo/types";

/* Prospect audit (v087): a quick, free check of a lead's website — search basics, AI-search readiness, security and
   their Google rating — saved as a shareable page you can put in your first email. No AI calls, no background job:
   it runs once, when you click. */

export type Finding = { area: "Search" | "AI search" | "Security" | "Google"; severity: "high" | "medium" | "low"; title: string; fix: string };
export type ProspectAudit = {
  v: 1; url: string; host: string; name: string; at: string;
  score: number; seo: number | null; ai: number | null; security: number | null; grade: string | null;
  rating: number | null; reviews: number | null; findings: Finding[]; headline: string;
};

const FREEMAIL = /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|aol|icloud|me|mac|proton|protonmail|gmx|mail|zoho|yandex|rediffmail)\./i;

/** The lead's website: the first web address in its notes, else the domain of a business email address. */
export function siteFromLead(l: { notes?: string | null; email?: string | null; meta?: Record<string, unknown> | null }): string | null {
  const m = (l.notes ?? "").match(/https?:\/\/[^\s·,;]+/i);
  if (m) return m[0].replace(/[).]+$/, "");
  const w = l.meta && typeof l.meta.website === "string" ? (l.meta.website as string) : "";
  if (w) return w;
  const d = (l.email ?? "").split("@")[1]?.toLowerCase();
  return d && !FREEMAIL.test(d) && /\.[a-z]{2,}$/.test(d) ? `https://${d}` : null;
}

/** "4.6★ (128 reviews)" in the lead's notes (written by the Lead finder). */
export function ratingFromNotes(notes?: string | null): { rating: number | null; reviews: number | null } {
  const m = (notes ?? "").match(/(\d(?:\.\d)?)★\s*\((\d[\d,]*)\s*reviews?\)/);
  return m ? { rating: Number(m[1]), reviews: Number(m[2].replace(/,/g, "")) } : { rating: null, reviews: null };
}

const SEV: Record<Severity, Finding["severity"]> = { critical: "high", warning: "medium", notice: "low" };
const RANK = { high: 0, medium: 1, low: 2 } as const;

export function summarize(input: {
  url: string; host: string; name: string; at: string;
  issues?: { category: string; severity: Severity; title: string; fix: string }[] | null;
  scores?: { overall?: number; ai?: number } | null;
  sec?: { score: number; grade: string; checks: { status: string; title: string; fix?: string; critical?: boolean }[] } | null;
  rating?: number | null; reviews?: number | null;
}): ProspectAudit {
  const f: Finding[] = [];
  for (const i of input.issues ?? []) f.push({ area: i.category === "ai" ? "AI search" : "Search", severity: SEV[i.severity], title: i.title, fix: i.fix });
  for (const c of input.sec?.checks ?? []) if (c.status === "fail" || (c.status === "warn" && c.critical)) f.push({ area: "Security", severity: c.status === "fail" && c.critical ? "high" : c.status === "fail" ? "medium" : "low", title: c.title, fix: c.fix ?? "" });
  const { rating = null, reviews = null } = input;
  if (rating != null && rating < 4.2) f.push({ area: "Google", severity: rating < 3.8 ? "high" : "medium", title: `Google rating is ${rating}★`, fix: "Ask happy customers for a review after every job and reply to every review — most people only call businesses rated 4.2★ or higher." });
  if (reviews != null && reviews < 25) f.push({ area: "Google", severity: "medium", title: `Only ${reviews} Google review${reviews === 1 ? "" : "s"}`, fix: "Send a review link with every invoice or receipt; businesses with 50+ reviews win most map clicks." });
  f.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  const seo = input.scores?.overall ?? null, ai = input.scores?.ai ?? null, security = input.sec?.score ?? null;
  const parts = [seo, ai, security].filter((n): n is number => n != null);
  const score = parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) : 0;
  const top = f[0];
  const headline = top ? `${top.title.replace(/\.$/, "")}${f.length > 1 ? ` — and ${f.length - 1} more thing${f.length === 2 ? "" : "s"} worth fixing` : ""}` : "The website is in good shape — only small things to polish";
  return { v: 1, url: input.url, host: input.host, name: input.name, at: input.at, score, seo, ai, security, grade: input.sec?.grade ?? null, rating, reviews, findings: f.slice(0, 12), headline };
}

/** Runs the checks (about 20–30 seconds). `light` crawls fewer pages, for the free tool on the website. */
export async function runProspectAudit(site: string, opts: { name?: string; rating?: number | null; reviews?: number | null; light?: boolean } = {}): Promise<ProspectAudit> {
  const [crawl, sec] = await Promise.all([
    crawlSite(site, { maxPages: opts.light ? 2 : 4, budgetMs: 22000 }).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "Couldn't open the website." })),
    scanSite(site).catch(() => null),
  ]);
  if ("error" in crawl && !sec) throw new Error(crawl.error || "Couldn't open that website.");
  const issues = "error" in crawl ? null : buildIssues(crawl.site, crawl.pages);
  const scores = issues ? scoreAudit(issues) : null;
  const url = "error" in crawl ? (sec?.url ?? site) : crawl.site.finalUrl ?? site;
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return site; } })();
  return summarize({ url, host, name: opts.name || host, at: new Date().toISOString(), issues, scores, sec, rating: opts.rating ?? null, reviews: opts.reviews ?? null });
}
