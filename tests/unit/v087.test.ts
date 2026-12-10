import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { classifyReply } from "@/lib/email/classify";
import { guessTimezone } from "@/lib/geo-tz";
import { suppress, suppressedWhy } from "@/lib/email/suppress";
import { buildEmail, personalize } from "@/lib/email/render";
import { shouldPause } from "@/lib/health/email";
import { PUBLIC_PLANS, PAID_PLANS, isPublicPlan, nextPlan, PRICES } from "@/lib/billing/catalog";
import { ratingFromNotes, siteFromLead, summarize } from "@/lib/prospect/audit";
import { parseDsn } from "@/lib/monitor";
import { AB_MIN, pickWinner } from "@/lib/email/ab";

process.env.APP_SECRET ||= "test-secret-test-secret-test-secret-123";

/* A tiny in-memory stand-in for the Supabase calls suppress() makes. */
function fakeDb() {
  const t: Record<string, Record<string, unknown>[]> = { email_suppressions: [], leads: [{ id: "l1", owner_id: "o1", email: "Jo@Acme.com" }, { id: "l2", owner_id: "o2", email: "jo@acme.com" }], enrollments: [{ lead_id: "l1", status: "active" }] };
  const q = (name: string) => {
    let rows = () => t[name];
    const filters: ((r: Record<string, unknown>) => boolean)[] = [];
    const api = {
      select: () => api,
      eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return api; },
      ilike: (k: string, v: string) => { filters.push((r) => String(r[k]).toLowerCase() === v.replace(/\\/g, "").toLowerCase()); return api; },
      in: (k: string, v: unknown[]) => { filters.push((r) => v.includes(r[k])); return api; },
      maybeSingle: async () => ({ data: rows().filter((r) => filters.every((f) => f(r)))[0] ?? null }),
      upsert: async (row: Record<string, unknown>) => { if (!t[name].some((r) => r.owner_id === row.owner_id && r.email === row.email)) t[name].push(row); return { error: null }; },
      update: (patch: Record<string, unknown>) => { const u = { ...api, then: (res: (v: unknown) => void) => { rows().filter((r) => filters.every((f) => f(r))).forEach((r) => Object.assign(r, patch)); res({ error: null }); } }; Object.assign(api, u); return api; },
      then: (res: (v: unknown) => void) => res({ data: rows().filter((r) => filters.every((f) => f(r))) }),
    };
    return api;
  };
  return { t, db: { from: q } as never };
}

describe("suppression list", () => {
  it("blocks the address for the whole account, marks leads and stops campaigns — not other accounts", async () => {
    const { t, db } = fakeDb();
    await suppress(db, "o1", " JO@acme.com ", "unsubscribe");
    expect(await suppressedWhy(db, "o1", "jo@ACME.com")).toBe("unsubscribe");
    expect(await suppressedWhy(db, "o2", "jo@acme.com")).toBeNull();
    expect(t.leads.find((l) => l.id === "l1")?.unsubscribed).toBe(true);
    expect(t.leads.find((l) => l.id === "l2")?.unsubscribed).toBeUndefined();
    expect(t.enrollments[0].status).toBe("unsubscribed");
  });
  it("keeps the first reason (a later bounce doesn't overwrite an unsubscribe)", async () => {
    const { db } = fakeDb();
    await suppress(db, "o1", "jo@acme.com", "unsubscribe");
    await suppress(db, "o1", "jo@acme.com", "bounce");
    expect(await suppressedWhy(db, "o1", "jo@acme.com")).toBe("unsubscribe");
  });
});

describe("reply sorting", () => {
  it.each([
    ["Please remove me from your list", "unsubscribe"],
    ["Stop emailing me", "unsubscribe"],
    ["Not interested right now, thanks", "not_now"],
    ["Maybe next quarter", "not_now"],
    ["Sounds good — how much does it cost?", "interested"],
    ["Yes please, can we book a call Thursday?", "interested"],
    ["Who is this?", null],
  ])("%s → %s", (text, want) => { expect(classifyReply(text)).toBe(want); });
});

describe("lead time zones", () => {
  it("reads US states, Canada, UK and UAE from Google Maps addresses", () => {
    expect(guessTimezone("123 Main St, Austin, TX 78701, United States")).toBe("America/Chicago");
    expect(guessTimezone("1 Market St, San Francisco, CA 94105, USA")).toBe("America/Los_Angeles");
    expect(guessTimezone("Sheikh Zayed Rd, Dubai - United Arab Emirates")).toBe("Asia/Dubai");
    expect(guessTimezone("")).toBeNull();
  });
});

describe("campaign email footer", () => {
  it("prints the postal address above the unsubscribe link on campaign emails only", () => {
    const camp = buildEmail({ body: "Hi", messageId: "m1", siteUrl: "https://x.com", track: false, unsubscribe: true, address: "Acme LLC\n1 Main St\nAustin TX" } as never);
    expect(camp.text).toContain("Acme LLC, 1 Main St, Austin TX");
    expect(camp.html).toContain("Unsubscribe");
    const reply = buildEmail({ body: "Hi", messageId: "m2", siteUrl: "https://x.com", track: false, unsubscribe: false, address: "Acme LLC" } as never);
    expect(reply.text).not.toContain("Acme LLC");
  });
  it("fills audit and first-line variables, with fallbacks when missing", () => {
    expect(personalize("{{audit_finding|a few things}} — {{audit_link|}}", { audit_finding: "", audit_link: "" })).toBe("a few things — ");
    expect(personalize("{{first_line|}}Hello", { first_line: "Loved your reviews. " })).toBe("Loved your reviews. Hello");
  });
});

describe("mailbox auto-pause", () => {
  const h = (tried7: number, bounced7: number) => ({ stats: { tried7, bounced7, tried24: 0, bounced24: 0 }, spamRate: null }) as never;
  it("pauses above 3% weekly bounces once 30+ were tried", () => {
    expect(shouldPause({ health: {} } as never, h(100, 4))).toMatch(/bounced this week/);
    expect(shouldPause({ health: {} } as never, h(100, 3))).toBeNull();
    expect(shouldPause({ health: {} } as never, h(20, 5))).toBeNull();
  });
});

describe("plans for new customers", () => {
  it("offers Pro, Growth and Sentinel; Scale and Agency stay for existing subscribers only", () => {
    expect(PUBLIC_PLANS).toEqual(["pro", "growth", "sentinel"]);
    expect(PAID_PLANS).toEqual(expect.arrayContaining(["scale", "agency"]));
    expect(isPublicPlan("agency")).toBe(false);
    expect(isPublicPlan("scale")).toBe(false);
    expect(nextPlan("growth")).toBe("sentinel");
    expect(nextPlan("sentinel")).toBeNull();
  });
  it("live prices are unchanged", () => {
    expect([PRICES.pro.month, PRICES.growth.month, PRICES.sentinel.month]).toEqual([19, 45, 249]);
  });
});

describe("prospect audit", () => {
  it("finds the lead's website from finder notes or a business email", () => {
    expect(siteFromLead({ notes: "Found with Lead finder (Google Maps) · 1 Main St · https://acmedental.com/ · 4.1★ (12 reviews)" })).toBe("https://acmedental.com/");
    expect(siteFromLead({ email: "jo@acmeplumbing.co" })).toBe("https://acmeplumbing.co");
    expect(siteFromLead({ email: "jo@gmail.com" })).toBeNull();
    expect(ratingFromNotes("· 4.1★ (1,204 reviews)")).toEqual({ rating: 4.1, reviews: 1204 });
  });
  it("ranks findings, mixes in the Google rating and writes a headline", () => {
    const a = summarize({
      url: "https://acme.com", host: "acme.com", name: "Acme", at: "2026-12-12T00:00:00Z",
      issues: [{ category: "onpage", severity: "notice", title: "Short titles", fix: "x" }, { category: "technical", severity: "critical", title: "Site isn't on HTTPS", fix: "y" }],
      scores: { overall: 60, ai: 50 },
      sec: { score: 70, grade: "C", checks: [{ status: "fail", title: "No DMARC record", fix: "z", critical: true }, { status: "pass", title: "ok" }] },
      rating: 3.6, reviews: 8,
    });
    expect(a.findings[0].severity).toBe("high");
    expect(a.findings.map((f) => f.area)).toEqual(expect.arrayContaining(["Google", "Security", "Search"]));
    expect(a.score).toBe(60);
    expect(a.headline).toMatch(/and \d+ more things worth fixing/);
  });
});

describe("error tracking", () => {
  it("turns a Sentry DSN into its envelope address", () => {
    expect(parseDsn("https://abc123@o45.ingest.us.sentry.io/678")).toEqual({ url: "https://o45.ingest.us.sentry.io/api/678/envelope/", key: "abc123" });
    expect(parseDsn("nonsense")).toBeNull();
  });
});

describe("A/B subject lines", () => {
  const s = (sent: number, opened: number, clicked = 0) => ({ sent, opened, clicked });
  it("waits until both sides reach the minimum, then picks the better one", () => {
    expect(pickWinner(s(AB_MIN - 1, 20), s(AB_MIN, 1))).toBeNull();
    expect(pickWinner(s(30, 6), s(30, 12))).toBe("b");
    expect(pickWinner(s(30, 12), s(30, 6, 1))).toBe("a");
  });
});
