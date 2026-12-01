import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PAID_PLANS } from "@/lib/billing/catalog";

/* v081: the database must accept every plan the code can sell (the v080 Sentinel webhook failed because it didn't). */
describe("database plan rule matches the catalog", () => {
  const dir = path.resolve(__dirname, "../../supabase");
  const latest = () => {
    // The newest migration that sets subscriptions_plan_check wins.
    const files = readdirSync(dir).filter((f) => /^schema(-v\d+)?\.sql$/.test(f))
      .sort((a, b) => (Number(a.match(/v(\d+)/)?.[1] ?? 0) - Number(b.match(/v(\d+)/)?.[1] ?? 0)));
    let rule = "";
    for (const f of files) {
      const m = [...readFileSync(path.join(dir, f), "utf8").matchAll(/subscriptions_plan_check\s+check\s*\(plan in \(([^)]*)\)\)/gi)].pop();
      if (m) rule = m[1];
    }
    return rule.split(",").map((s) => s.trim().replace(/'/g, ""));
  };
  it("allows free and every paid plan", () => {
    const allowed = latest();
    for (const p of ["free", ...PAID_PLANS]) expect(allowed).toContain(p);
  });
});
