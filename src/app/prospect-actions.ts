"use server";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { repo } from "@/lib/data";
import { supabaseServer } from "@/lib/data/supabase";
import { adminClient } from "@/lib/server/admin";
import { signId } from "@/lib/server/crypto";
import { normalizeSite } from "@/lib/security/scan";
import { ratingFromNotes, runProspectAudit, siteFromLead, type ProspectAudit } from "@/lib/prospect/audit";
import { SITE } from "@/lib/site/features";

type R<T = undefined> = ({ ok: true; message?: string } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };

const DAILY_AUDITS = 40;     // per account
const FREE_PER_DAY = 30;     // free tool, whole site
const dayAgo = () => new Date(Date.now() - 86400000).toISOString();
const link = (id: string) => `${SITE}/audit/${signId(id, "prospect-audit")}`;

async function me() {
  const r = repo();
  const [user, business] = await Promise.all([r.getUser(), r.getBusiness().catch(() => null)]);
  if (!user) redirect("/login");
  return { user, business, owner: (business as { owner_id?: string } | null)?.owner_id ?? user.id };
}

type LeadLite = { id: string; name: string; company: string | null; email: string | null; notes: string | null; meta: Record<string, unknown> | null };

async function auditLead(db: NonNullable<ReturnType<typeof adminClient>>, owner: string, businessId: string, l: LeadLite, site?: string): Promise<{ ok: true; url: string; audit: ProspectAudit } | { ok: false; error: string }> {
  const target = site?.trim() || siteFromLead(l);
  if (!target || !normalizeSite(target)) return { ok: false, error: `No website found for ${l.company || l.name} — add one to check.` };
  const { rating, reviews } = ratingFromNotes(l.notes);
  let audit: ProspectAudit;
  try { audit = await runProspectAudit(target, { name: l.company || l.name, rating, reviews }); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Couldn't check that website." }; }
  const { data, error } = await db.from("prospect_audits").insert({ owner_id: owner, business_id: businessId, lead_id: l.id, host: audit.host, data: audit }).select("id").single();
  if (error || !data) return { ok: false, error: "Couldn't save the audit — run the v087 database update first." };
  const url = link(data.id as string);
  await db.from("leads").update({ meta: { ...(l.meta ?? {}), website: audit.url, audit: { url, headline: audit.headline, score: audit.score, at: audit.at } } }).eq("id", l.id);
  return { ok: true, url, audit };
}

async function quotaLeft(db: NonNullable<ReturnType<typeof adminClient>>, owner: string) {
  const { count } = await db.from("prospect_audits").select("id", { count: "exact", head: true }).eq("owner_id", owner).gte("created_at", dayAgo());
  return DAILY_AUDITS - (count ?? 0);
}

/** One lead → a shareable audit page. */
export async function auditLeadAction(leadId: string, site?: string): Promise<R<{ url: string; headline: string; score: number }>> {
  const { business, owner } = await me();
  const db = adminClient();
  if (!db || !business) return { ok: false, error: "Open a project first." };
  // Read through the signed-in client so only leads this user can see are audited.
  const { data: l } = await supabaseServer().from("leads").select("id, name, company, email, notes, meta").eq("id", leadId).maybeSingle<LeadLite>();
  if (!l) return { ok: false, error: "Lead not found." };
  if ((await quotaLeft(db, owner)) <= 0) return { ok: false, error: `You've made ${DAILY_AUDITS} audits in the last 24 hours — try again tomorrow.` };
  const r = await auditLead(db, owner, business.id, l, site);
  if (!r.ok) return r;
  revalidatePath(`/app/leads/${leadId}`);
  return { ok: true, data: { url: r.url, headline: r.audit.headline, score: r.audit.score } };
}

/** Campaign → audit up to 8 waiting leads (once each) and add the audit link to the first email. */
export async function auditCampaignAction(sequenceId: string): Promise<R> {
  const { business, owner } = await me();
  const db = adminClient();
  if (!db || !business) return { ok: false, error: "Open a project first." };
  const sdb = supabaseServer();
  const { data: rows } = await sdb.from("enrollments").select("lead_id, leads!inner(id, name, company, email, notes, meta)").eq("sequence_id", sequenceId).eq("status", "active").limit(400);
  const all = ((rows ?? []) as unknown as { leads: LeadLite }[]).map((r) => r.leads).filter(Boolean);
  const todo = all.filter((l) => !(l.meta as { audit?: unknown } | null)?.audit).slice(0, 8);
  let made = 0, skipped = 0;
  const left = await quotaLeft(db, owner);
  const batch = todo.slice(0, Math.max(0, left));
  for (let i = 0; i < batch.length; i += 4) {
    const res = await Promise.all(batch.slice(i, i + 4).map((l) => auditLead(db, owner, business.id, l)));
    for (const r of res) r.ok ? made++ : skipped++;
  }
  const { data: first } = await sdb.from("sequence_steps").select("id, body").eq("sequence_id", sequenceId).order("position").limit(1).maybeSingle<{ id: string; body: string }>();
  let added = false;
  if (first && !/\{\{\s*audit_link/i.test(first.body)) {
    const para = "I ran a quick check of your website and noticed: {{audit_finding|a few things worth fixing}}. The full one-page audit is here (free, no sign-up): {{audit_link|}}";
    const parts = first.body.split(/\n{2,}/);
    const body = parts.length > 2 ? [...parts.slice(0, 2), para, ...parts.slice(2)].join("\n\n") : `${first.body}\n\n${para}`;
    await sdb.from("sequence_steps").update({ body }).eq("id", first.id);
    added = true;
  }
  revalidatePath("/app", "layout");
  const more = all.length - all.filter((l) => (l.meta as { audit?: unknown } | null)?.audit).length - made - skipped;
  const parts = [
    made ? `Audited ${made} lead${made === 1 ? "" : "s"}` : "No new audits",
    skipped ? `${skipped} skipped (no website or it didn't load — they get the fallback text)` : "",
    added ? "added the audit link to your first email" : "",
    more > 0 ? `click again for the next ${Math.min(8, more)}` : "",
  ].filter(Boolean);
  if (!made && left <= 0) return { ok: false, error: `You've made ${DAILY_AUDITS} audits in the last 24 hours — try again tomorrow.` };
  return { ok: true, message: `${parts.join(" · ")}.` };
}

/* ── Free audit tool on the website: 1 per visitor a day, 30 a day across the site. ── */
function visitor() {
  const h = headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  return createHash("sha256").update(`${ip}|${process.env.PAYLINK_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "gv"}`).digest("hex").slice(0, 32);
}

export async function freeAuditAction(site: string): Promise<R<{ url: string }>> {
  const db = adminClient();
  if (!db) return { ok: false, error: "The free audit is resting — please try again later." };
  const n = normalizeSite(String(site ?? "").slice(0, 200));
  if (!n) return { ok: false, error: "Type a website address, like yourbusiness.com." };
  const v = visitor();
  const since = dayAgo();
  const [{ count: mine }, { count: all }] = await Promise.all([
    db.from("prospect_audits").select("id", { count: "exact", head: true }).is("owner_id", null).eq("visitor", v).gte("created_at", since),
    db.from("prospect_audits").select("id", { count: "exact", head: true }).is("owner_id", null).gte("created_at", since),
  ]);
  if ((mine ?? 0) >= 1) return { ok: false, error: "You've used today's free audit. Sign up free to audit more websites — and the businesses you want as clients." };
  if ((all ?? 0) >= FREE_PER_DAY) return { ok: false, error: "Today's free audits are all used up. Try again tomorrow, or sign up free to run one now." };
  let audit: ProspectAudit;
  try { audit = await runProspectAudit(n.url, { light: true }); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Couldn't check that website." }; }
  const { data, error } = await db.from("prospect_audits").insert({ owner_id: null, host: audit.host, visitor: v, data: audit }).select("id").single();
  if (error || !data) return { ok: false, error: "Couldn't save the audit — please try again." };
  return { ok: true, data: { url: `/audit/${signId(data.id as string, "prospect-audit")}` } };
}
