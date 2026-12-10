import { describe, it, expect } from "vitest";
// @ts-expect-error plain JS config
import config from "../../next.config.mjs";

type Rule = { source: string; headers: { key: string; value: string }[] };
const match = (src: string, path: string) => {
  // Enough of Next's matcher for these rules: ":path*" suffixes and one regex group.
  const re = src.replace(/\/:path\*$/, "(?:/.*)?").replace(/^\/\((.*)\)$/, "/($1)");
  return new RegExp(`^${re}$`).test(path);
};

describe("security headers", async () => {
  const rules: Rule[] = await config.headers();
  const forPath = (p: string) => Object.fromEntries(rules.filter((r) => match(r.source, p)).flatMap((r) => r.headers.map((h) => [h.key, h.value])));
  const count = (p: string, key: string) => rules.filter((r) => match(r.source, p)).flatMap((r) => r.headers).filter((h) => h.key === key).length;

  it("every page gets HSTS (6+ months), nosniff, a referrer and a permissions policy", () => {
    for (const p of ["/", "/contact", "/app", "/embed/x", "/api/health"]) {
      const h = forPath(p);
      expect(Number(h["Strict-Transport-Security"].match(/max-age=(\d+)/)![1])).toBeGreaterThanOrEqual(15552000);
      expect(h["X-Content-Type-Options"]).toBe("nosniff");
      expect(h["Referrer-Policy"]).toBeTruthy();
      expect(h["Permissions-Policy"]).toMatch(/camera=\(\)/);
    }
  });
  it("public pages can only be framed by Growvia; the app never; form and booking embeds anywhere", () => {
    expect(forPath("/")["Content-Security-Policy"]).toMatch(/frame-ancestors 'self'/);
    expect(forPath("/blog/x")["X-Frame-Options"]).toBe("SAMEORIGIN");
    for (const p of ["/app", "/app/security", "/login", "/admin/users"]) { expect(forPath(p)["Content-Security-Policy"]).toMatch(/frame-ancestors 'none'/); expect(forPath(p)["X-Frame-Options"]).toBe("DENY"); }
    for (const p of ["/embed/abc", "/f/abc", "/book/abc"]) { expect(forPath(p)["Content-Security-Policy"]).not.toMatch(/frame-ancestors/); expect(forPath(p)["X-Frame-Options"]).toBeUndefined(); }
  });
  it("no page gets two conflicting CSP headers", () => {
    for (const p of ["/", "/app", "/app/x", "/login", "/embed/a", "/f/a", "/book/a", "/blog/a", "/approve"]) expect(count(p, "Content-Security-Policy")).toBeLessThanOrEqual(1);
  });
});
