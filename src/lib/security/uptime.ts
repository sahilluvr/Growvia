import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchPage } from "@/lib/seo/crawl";
import { notify } from "@/lib/notify";
import { planFor } from "@/lib/billing/plan";
import { normalizeSite } from "./scan";

/* Uptime monitoring (v080, Sentinel and Agency): the home page is checked every ~15 minutes (each heavy cron tick).
   Two failures in a row = down → alert. First good check after that = back up → alert with how long it was down. */

export type Uptime = { business_id: string; url: string; status: "up" | "down"; since: string; fails: number; last_checked: string | null; last_ms: number | null; last_code: number | null; month: string | null; checks: number; up_checks: number };
type Probe = (url: string) => Promise<{ ok: boolean; ms: number; code: number }>;

export const probe: Probe = async (url) => {
  const t0 = Date.now();
  const r = await fetchPage(url, 12000).catch(() => null);
  const code = r?.status ?? 0;
  return { ok: code >= 200 && code < 400, ms: Date.now() - t0, code };
};

const dur = (ms: number) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

/** One check for one project; returns what changed. Pure apart from the probe, so it's easy to test. */
export function nextState(prev: Uptime | null, r: { ok: boolean; ms: number; code: number }, url: string, now: number) {
  const month = new Date(now).toISOString().slice(0, 7);
  const base = prev && prev.month === month ? prev : { checks: 0, up_checks: 0 };
  const fails = r.ok ? 0 : (prev?.fails ?? 0) + 1;
  const wasDown = prev?.status === "down";
  const down = !r.ok && fails >= 2;
  const status: "up" | "down" = down ? "down" : r.ok ? "up" : (prev?.status ?? "up");
  const changed = (status === "down" && !wasDown) || (status === "up" && wasDown);
  const row = {
    url, status, fails, since: changed || !prev ? new Date(now).toISOString() : prev.since,
    last_checked: new Date(now).toISOString(), last_ms: r.ms, last_code: r.code, month,
    checks: base.checks + 1, up_checks: base.up_checks + (r.ok ? 1 : 0), updated_at: new Date(now).toISOString(),
  };
  const event = !changed ? null : status === "down" ? { kind: "down" as const } : { kind: "up" as const, downFor: now - Date.parse(prev!.since) };
  return { row, event };
}

export async function getUptime(db: SupabaseClient, businessId: string): Promise<Uptime | null> {
  const { data } = await db.from("site_uptime").select("*").eq("business_id", businessId).maybeSingle();
  return (data as Uptime | null) ?? null;
}

/** Cron: check every project whose plan includes uptime monitoring. */
export async function runUptimeJobs(db: SupabaseClient, deadline: number, p: Probe = probe) {
  const out = { checked: 0, alerts: 0 };
  const { data: biz } = await db.from("businesses").select("id, owner_id, website, name").not("website", "is", null).limit(1000);
  const plans = new Map<string, boolean>();
  for (const b of (biz ?? []) as { id: string; owner_id: string; website: string | null; name: string }[]) {
    if (Date.now() > deadline - 5_000) break;
    if (!plans.has(b.owner_id)) plans.set(b.owner_id, Boolean((await planFor(b.owner_id).catch(() => null))?.limits.uptime));
    if (!plans.get(b.owner_id)) continue;
    const site = normalizeSite(b.website ?? ""); if (!site) continue;
    const prev = await getUptime(db, b.id);
    if (prev?.last_checked && Date.now() - Date.parse(prev.last_checked) < 12 * 60_000) continue;
    const r = await p(site.url);
    const { row, event } = nextState(prev, r, site.url, Date.now());
    await db.from("site_uptime").upsert({ business_id: b.id, owner_id: b.owner_id, ...row }, { onConflict: "business_id" });
    out.checked++;
    if (event) {
      out.alerts++;
      await notify({
        ownerId: b.owner_id, businessId: b.id, type: "security",
        subject: event.kind === "down" ? `Your website is down: ${site.host}` : `Your website is back up: ${site.host}`,
        title: event.kind === "down" ? `${site.host} isn't responding` : `${site.host} is back up`,
        body: event.kind === "down" ? `Two checks in a row failed (last response: ${r.code || "no answer"}). Check your hosting, domain or recent changes.` : `It was down for about ${dur(event.downFor)}.`,
        cta: { label: "Open Security health", url: "/app/security" },
        dedupe: `uptime:${b.id}:${event.kind}:${row.since}`,
      }).catch(() => null);
    }
  }
  return out;
}
