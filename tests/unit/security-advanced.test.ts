import { describe, it, expect, beforeAll, vi } from "vitest";

/* v085 — Advanced security analysis (Sentinel & Agency), against fake network answers. */
vi.mock("@/lib/seo/crawl", () => ({ fetchPage: async () => ({}), safeHost: async () => true }));
vi.mock("@/lib/health/dns", () => ({ lookup: async () => [] }));
vi.mock("@/lib/health/domain", () => ({ blocklists: async () => ({ on: [], checked: 0, total: 0 }) }));
vi.mock("@/lib/notify", () => ({ notify: async () => ({ ok: true }) }));
vi.mock("@/lib/billing/plan", () => ({ planFor: async () => ({ pro: true }) }));

type A = typeof import("@/lib/security/advanced");
let A: A;
beforeAll(async () => { A = await import("@/lib/security/advanced"); });

type Page = { status: number; body?: string; headers?: Record<string, string>; url?: string };
type Tls = Awaited<ReturnType<A["tlsProbe"]>>;
function deps(o: { pages?: Record<string, Page>; tls?: { main: Tls; old: Tls; weak: Tls }; dns?: Record<string, string[]>; ct?: string[] | null; wp?: string | null; cors?: { status: number; acao: string | null; acac: string | null } | null; bl?: { on: string[]; checked: number; total: number } }) {
  const pages = o.pages ?? {};
  return {
    fetch: async (url: string) => { const p = pages[url] ?? { status: 404, body: "not found" }; return { url: p.url ?? url, status: p.status, chain: [], headers: new Headers(p.headers ?? {}), body: p.body ?? "", ms: 1, bytes: 1 }; },
    cors: async () => (o.cors === undefined ? { status: 200, acao: null, acac: null } : o.cors),
    tls: async (_h: string, opt?: { min?: string; ciphers?: string }) => { const t = o.tls ?? GOOD_TLS; return opt?.min ? t.old : opt?.ciphers?.startsWith("RC4") ? t.weak : t.main; },
    dns: async (name: string, type: string) => o.dns?.[`${type}:${name}`] ?? [],
    ct: async () => (o.ct === undefined ? [] : o.ct),
    wpLatest: async () => o.wp ?? null,
    blocklists: async () => o.bl ?? { on: [], checked: 3, total: 3 },
    now: () => Date.parse("2026-12-09T00:00:00Z"),
  };
}
const GOOD_TLS = { main: { ok: true, protocol: "TLSv1.3", cipher: "TLS_AES_256_GCM_SHA384", authorized: true, bits: 256, keyType: "EC" as const, names: ["example.com", "www.example.com"] }, old: { ok: false }, weak: { ok: false } };
const HOME = "https://example.com/";
const site = { host: "example.com", domain: "example.com" };
const by = (r: Awaited<ReturnType<A["advancedScan"]>>, id: string) => r.checks.find((c) => c.id === id);

describe("advanced security analysis", () => {
  it("a well-run site passes the deep checks", async () => {
    const r = await A.advancedScan(site, deps({
      pages: { [HOME]: { status: 200, body: `<html><body><a href="/about">About</a><script src="https://cdn.jsdelivr.net/npm/x@1/x.js" integrity="sha384-abc" crossorigin="anonymous"></script></body></html>`, headers: { "strict-transport-security": "max-age=31536000" } },
        "https://example.com/about": { status: 200, body: "<html><body>About</body></html>" }, "https://mta-sts.example.com/.well-known/mta-sts.txt": { status: 200, body: "version: STSv1\nmode: enforce\nmx: mx.example.com\nmax_age: 86400" } },
      dns: { "MX:example.com": ["10 mx.example.com."], "TXT:example.com": ["v=spf1 include:_spf.google.com ~all"], "TXT:_spf.google.com": ["v=spf1 include:_netblocks.google.com ~all"],
        "TXT:_dmarc.example.com": ["v=DMARC1; p=reject; rua=mailto:d@example.com"], "TXT:google._domainkey.example.com": [`v=DKIM1; k=rsa; p=${"A".repeat(392)}`],
        "TXT:_mta-sts.example.com": ["v=STSv1; id=1"], "TXT:_smtp._tls.example.com": ["v=TLSRPTv1; rua=mailto:t@example.com"], "NS:example.com": ["a.ns.net", "b.ns.net"], "A:www.example.com": ["1.2.3.4"] },
      ct: ["blog.example.com"],
    }));
    expect(r.counts.fail).toBe(0);
    for (const id of ["adv_tls13", "adv_oldtls", "adv_weakcipher", "adv_key", "adv_chain", "adv_names", "adv_spf_lookups", "adv_spf_all", "adv_dkim", "adv_dmarc", "adv_mtasts", "adv_tlsrpt", "adv_blocklist", "adv_mixed", "adv_forms", "adv_files", "adv_takeover", "adv_cors", "adv_ns"]) expect(by(r, id)?.status, id).toBe("pass");
    expect(r.pages).toBe(2);
    expect(r.score).toBeGreaterThanOrEqual(90);
  });

  it("finds the serious problems and caps the score", async () => {
    const spfChain: Record<string, string[]> = { "TXT:example.com": [`v=spf1 ${Array.from({ length: 11 }, (_, i) => `include:s${i}.net`).join(" ")} ?all`] };
    const r = await A.advancedScan(site, deps({
      tls: { main: { ok: true, protocol: "TLSv1.2", cipher: "ECDHE-RSA-AES128-SHA", authorized: false, authError: "UNABLE_TO_VERIFY_LEAF_SIGNATURE", bits: 1024, keyType: "RSA", names: ["example.com"] }, old: { ok: true, protocol: "TLSv1" }, weak: { ok: true, cipher: "DES-CBC3-SHA" } },
      pages: {
        [HOME]: { status: 200, body: `<html><body><meta name="generator" content="WordPress 6.1.1"><a href="/login">L</a><script src="https://code.jquery.com/jquery-1.12.4.min.js"></script><link href="/wp-content/x.css"></body></html>` },
        "https://example.com/login": { status: 200, body: `<html><body><form action="http://example.com/do"><input type="password"></form></body></html>` },
        "https://example.com/backup.sql": { status: 200, body: "-- dump\nCREATE TABLE users (id int);" },
        "https://example.com/wp-json/wp/v2/users": { status: 200, body: `[{"id":1,"slug":"admin"}]` },
        "https://example.com/xmlrpc.php": { status: 405, body: "XML-RPC server accepts POST requests only." },
        "https://old.example.com/": { status: 404, body: "<h1>There isn't a GitHub Pages site here.</h1>" },
      },
      dns: { ...spfChain, "MX:example.com": ["10 mx.example.com."], "A:www.example.com": ["1.2.3.4"], "CNAME:old.example.com": ["someone.github.io."], "A:someone.github.io": ["185.199.108.153"], "NS:example.com": ["only.ns.net"] },
      ct: ["old.example.com"], wp: "6.7.1",
      cors: { status: 200, acao: "https://growvia-cors-check.example", acac: "true" },
      bl: { on: ["dbl.spamhaus.org"], checked: 3, total: 3 },
    }));
    const st = (id: string) => by(r, id)?.status;
    expect(st("adv_oldtls")).toBe("warn");
    expect(st("adv_weakcipher")).toBe("fail");
    expect(st("adv_key")).toBe("fail");
    expect(st("adv_chain")).toBe("fail");
    expect(st("adv_names")).toBe("warn");
    expect(st("adv_spf_lookups")).toBe("fail");
    expect(st("adv_spf_all")).toBe("warn");
    expect(st("adv_blocklist")).toBe("fail");
    expect(st("adv_forms")).toBe("fail");
    expect(by(r, "adv_forms")?.critical).toBe(true); // password field posts over http
    expect(st("adv_jquery")).toBe("warn");
    expect(st("adv_cms")).toBe("fail"); // a minor release behind
    expect(st("adv_wpusers")).toBe("warn");
    expect(st("adv_xmlrpc")).toBe("warn");
    expect(st("adv_files")).toBe("fail");
    expect(by(r, "adv_files")?.detail).toMatch(/backup\.sql/);
    expect(st("adv_takeover")).toBe("fail");
    expect(by(r, "adv_takeover")?.detail).toMatch(/old\.example\.com/);
    expect(st("adv_cors")).toBe("fail");
    expect(st("adv_ns")).toBe("warn");
    expect(r.score).toBeLessThanOrEqual(49);
  });

  it("doesn't flag a site that answers 200 for every address", async () => {
    const r = await A.advancedScan(site, { ...deps({}), fetch: async (url: string) => ({ url, status: 200, chain: [], headers: new Headers(), body: "<html><body>Welcome</body></html>", ms: 1, bytes: 1 }) });
    expect(by(r, "adv_files")?.status).toBe("pass");
    expect(by(r, "adv_pma")).toBeUndefined();
  });

  it("counts SPF lookups through nested includes and reads DKIM key sizes", async () => {
    const d = deps({ dns: { "TXT:a.com": ["v=spf1 include:b.com mx a ~all"], "TXT:b.com": ["v=spf1 include:c.com ip4:1.1.1.1 ~all"], "TXT:c.com": ["v=spf1 exists:%{i}.x.com -all"] } });
    expect(await A.spfLookups("a.com", d.dns)).toBe(5);
    expect(A.dkimBits(`p=${"A".repeat(216)}`)).toBe(1024);
    expect(A.dkimBits(`p=${"A".repeat(392)}`)).toBe(2048);
  });

  it("alerts on new critical advanced findings only", async () => {
    const St = await import("@/lib/security/store");
    const base = { url: HOME, host: "example.com", domain: "example.com", platform: "other" as const, cloudflare: false, score: 90, grade: "A", checks: [], at: "", counts: { pass: 0, warn: 0, fail: 0, info: 0 } };
    const adv = (status: "pass" | "fail") => ({ checks: [{ id: "adv_takeover", area: "dns" as const, title: "1 subdomain can be taken over", status, weight: 15, detail: "", why: "" }], score: 0, grade: "F", counts: { pass: 0, warn: 0, fail: 0, info: 0 }, pages: 1, subdomains: 1, at: "", ms: 1 });
    expect(St.alertsFor({ ...base, advanced: adv("fail") }, { ...base, advanced: adv("pass") })).toContain("1 subdomain can be taken over");
    expect(St.alertsFor({ ...base, advanced: adv("fail") }, { ...base, advanced: adv("fail") })).toEqual([]);
  });
});
