import { describe, it, expect, vi } from "vitest";
import { PAID_PLANS, PUBLIC_PLANS, PLAN_RANK, PRICES, LIMITS, COMPARE, BEST_VALUE, nextPlan, isPaidPlan, isPublicPlan, HIGHLIGHTS, PRICE_TEXT } from "@/lib/billing/catalog";
import { PROMO, promoActive, isPromoCode, discounted } from "@/lib/billing/promo";

vi.mock("@/lib/seo/crawl", () => ({ fetchPage: async () => ({ status: 200, url: "", body: "" }) }));
vi.mock("@/lib/notify", () => ({ notify: async () => ({}) }));
vi.mock("@/lib/billing/plan", () => ({ planFor: async () => null }));

describe("v080 plans", () => {
  it("has Scale and Sentinel between Growth and Agency, with the new prices", () => {
    expect(PAID_PLANS).toEqual(["pro", "growth", "scale", "sentinel", "agency"]);
    expect([PRICES.scale.month, PRICES.sentinel.month, PRICES.agency.month]).toEqual([149, 249, 499]);
    expect(PRICES.pro.month).toBe(19); expect(PRICES.growth.month).toBe(45);
    for (const p of PAID_PLANS) expect(PRICES[p].year).toBe(PRICES[p].month * 10);
    expect(PLAN_RANK.growth < PLAN_RANK.scale && PLAN_RANK.scale < PLAN_RANK.sentinel && PLAN_RANK.sentinel < PLAN_RANK.agency).toBe(true);
    // v087: only Pro, Growth and Sentinel are sold; Scale/Agency subscribers keep their plans.
    expect(PUBLIC_PLANS).toEqual(["pro", "growth", "sentinel"]);
    expect(isPublicPlan("agency")).toBe(false); expect(isPublicPlan("scale")).toBe(false); expect(isPublicPlan("sentinel")).toBe(true);
    expect(nextPlan("free")).toBe("pro"); expect(nextPlan("growth")).toBe("sentinel"); expect(nextPlan("scale")).toBe("sentinel");
    expect(nextPlan("sentinel")).toBeNull(); expect(nextPlan("agency")).toBeNull();
    expect(PRICE_TEXT.all).not.toMatch(/Scale|\$499|\$149/);
    expect(isPaidPlan("sentinel")).toBe(true); expect(isPaidPlan("free")).toBe(false);
    expect(BEST_VALUE).toBe("growth");
  });
  it("limits grow with the plan and only Sentinel and Agency get uptime + daily security", () => {
    const keys = ["projects", "mailboxes", "keywords", "emails", "videos", "leadLookups"] as const;
    for (const k of keys) for (let i = 1; i < PAID_PLANS.length; i++) expect(LIMITS[PAID_PLANS[i]][k]).toBeGreaterThanOrEqual(LIMITS[PAID_PLANS[i - 1]][k]);
    expect(PAID_PLANS.filter((p) => LIMITS[p].uptime)).toEqual(["sentinel", "agency"]);
    expect(LIMITS.sentinel.securityEveryDays).toBe(1); expect(LIMITS.scale.securityEveryDays).toBe(7);
    for (const r of COMPARE) for (const p of ["free", ...PAID_PLANS] as const) expect(typeof r[p]).toBe("string");
    expect(COMPARE.find((r) => r.label.startsWith("Uptime"))!.sentinel).toMatch(/15 minutes/);
    for (const p of PAID_PLANS) expect(HIGHLIGHTS[p].length).toBeGreaterThan(3);
  });
});

describe("v080 promo", () => {
  it("runs for two weeks, accepts the code in any case and discounts only by the percent", () => {
    expect(PROMO.code).toBe("BLACKFRIDAY10");
    expect(Date.parse(PROMO.end) - Date.parse(PROMO.start)).toBe(14 * 86_400_000);
    expect(promoActive(Date.parse(PROMO.start) - 1)).toBe(false);
    expect(promoActive(Date.parse(PROMO.start) + 1000)).toBe(true);
    expect(promoActive(Date.parse(PROMO.end))).toBe(false);
    expect(isPromoCode(" blackfriday10 ")).toBe(true); expect(isPromoCode("BLACKFRIDAY20")).toBe(false);
    expect(discounted(14900)).toBe(13410); expect(discounted(1900)).toBe(1710);
  });
});

describe("v080 uptime", () => {
  it("marks down after two failures, alerts once, and reports recovery with downtime", async () => {
    const { nextState } = await import("@/lib/security/uptime");
    const t0 = Date.parse("2026-11-21T10:00:00Z");
    const a = nextState(null, { ok: true, ms: 300, code: 200 }, "https://x.com/", t0);
    expect(a.row.status).toBe("up"); expect(a.event).toBeNull();
    const b = nextState({ ...a.row, business_id: "b" } as never, { ok: false, ms: 12000, code: 0 }, "https://x.com/", t0 + 900_000);
    expect(b.row.status).toBe("up"); expect(b.event).toBeNull();
    const c = nextState({ ...b.row, business_id: "b" } as never, { ok: false, ms: 12000, code: 503 }, "https://x.com/", t0 + 1_800_000);
    expect(c.row.status).toBe("down"); expect(c.event).toEqual({ kind: "down" });
    const d = nextState({ ...c.row, business_id: "b" } as never, { ok: false, ms: 12000, code: 503 }, "https://x.com/", t0 + 2_700_000);
    expect(d.event).toBeNull();
    const e = nextState({ ...d.row, business_id: "b" } as never, { ok: true, ms: 400, code: 200 }, "https://x.com/", t0 + 3_600_000);
    expect(e.row.status).toBe("up"); expect(e.event).toEqual({ kind: "up", downFor: 1_800_000 });
    expect(e.row.checks).toBe(5); expect(e.row.up_checks).toBe(2);
  });
});
