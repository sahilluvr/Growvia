import "server-only";
import tls from "node:tls";
import { fetchPage, safeHost } from "@/lib/seo/crawl";
import { lookup, type RType } from "@/lib/health/dns";
import { blocklists } from "@/lib/health/domain";
import { finalize, gradeOf, regDomain, type SecCheck, type Status } from "./scan";

/*
 * Advanced security analysis (v085, Sentinel and Agency). Goes deeper than the basic check, still outside-in and
 * read-only: normal page requests, TLS handshakes, DNS lookups and public certificate logs. No logins, no
 * password guessing, no exploit attempts, no port scanning.
 *   Encryption · Email security · Website deep scan (up to 20 pages) · Domain & DNS (subdomain takeover, CORS)
 */

export type AdvArea = "tls" | "mail" | "site" | "dns";
export const ADV_AREA_LABEL: Record<AdvArea, string> = { tls: "Encryption", mail: "Email security", site: "Website deep scan", dns: "Domain & DNS" };
export type AdvCheck = Omit<SecCheck, "area"> & { area: AdvArea };
export type AdvReport = { checks: AdvCheck[]; score: number; grade: string; counts: Record<Status, number>; pages: number; subdomains: number; at: string; ms: number };

type Fetched = Awaited<ReturnType<typeof fetchPage>>;
export type TlsProbe = { ok: boolean; protocol?: string | null; cipher?: string; authorized?: boolean; authError?: string; bits?: number; keyType?: "RSA" | "EC" | "other"; names?: string[]; unsupported?: boolean };
export type AdvDeps = {
  fetch: (url: string, timeout?: number) => Promise<Fetched>;
  /** One request (no redirects) with an Origin header, for the CORS check. */
  cors: (url: string, origin: string) => Promise<{ status: number; acao: string | null; acac: string | null } | null>;
  tls: (host: string, o?: { min?: tls.SecureVersion; max?: tls.SecureVersion; ciphers?: string }) => Promise<TlsProbe>;
  dns: (name: string, type: RType) => Promise<string[]>;
  /** Hostnames seen in public certificate-transparency logs (crt.sh). null = couldn't check. */
  ct: (domain: string) => Promise<string[] | null>;
  wpLatest: () => Promise<string | null>;
  blocklists: (domain: string, ips: string[]) => Promise<{ on: string[]; checked: number; total: number }>;
  now: () => number;
};

/* ---------- live dependencies ---------- */

export function tlsProbe(host: string, o: { min?: tls.SecureVersion; max?: tls.SecureVersion; ciphers?: string } = {}): Promise<TlsProbe> {
  return new Promise((resolve) => {
    let sock: tls.TLSSocket;
    try {
      sock = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: 8000, minVersion: o.min, maxVersion: o.max, ciphers: o.ciphers }, () => {
        const c = sock.getPeerCertificate(false) as tls.PeerCertificate & { bits?: number; asn1Curve?: string; pubkey?: Buffer };
        const names = String(c?.subjectaltname ?? "").split(",").map((x) => x.trim().replace(/^DNS:/i, "").toLowerCase()).filter(Boolean);
        resolve({ ok: true, protocol: sock.getProtocol(), cipher: sock.getCipher()?.name, authorized: sock.authorized, authError: sock.authorized ? undefined : String(sock.authorizationError ?? ""), bits: c?.bits, keyType: c?.asn1Curve ? "EC" : c?.bits ? "RSA" : "other", names });
        sock.end();
      });
    } catch { return resolve({ ok: false, unsupported: true }); } // this server's TLS library can't even offer that setting
    sock.on("error", () => resolve({ ok: false })); // refused by the server (or unreachable)
    sock.on("timeout", () => { sock.destroy(); resolve({ ok: false }); });
  });
}

async function corsProbe(url: string, origin: string) {
  try {
    if (!(await safeHost(new URL(url).hostname))) return null;
    const r = await fetch(url, { method: "GET", redirect: "manual", headers: { Origin: origin, "User-Agent": "GrowviaSecurityCheck/1.0" }, cache: "no-store", signal: AbortSignal.timeout(8000) });
    r.body?.cancel().catch(() => {});
    return { status: r.status, acao: r.headers.get("access-control-allow-origin"), acac: r.headers.get("access-control-allow-credentials") };
  } catch { return null; }
}

async function crtSh(domain: string): Promise<string[] | null> {
  try {
    const r = await fetch(`https://crt.sh/?q=${encodeURIComponent(`%.${domain}`)}&output=json&exclude=expired`, { cache: "no-store", signal: AbortSignal.timeout(15000), headers: { "User-Agent": "GrowviaSecurityCheck/1.0" } });
    if (!r.ok) return null;
    const rows = (await r.json()) as { name_value?: string }[];
    const names = new Set<string>();
    for (const x of rows.slice(0, 3000)) for (const n of String(x.name_value ?? "").split(/\s+/)) {
      const h = n.toLowerCase().replace(/^\*\./, "").trim();
      if (h && h.endsWith(`.${domain}`) && /^[a-z0-9.-]+$/.test(h)) names.add(h);
    }
    return [...names];
  } catch { return null; }
}

async function wordpressLatest(): Promise<string | null> {
  try {
    const r = await fetch("https://api.wordpress.org/core/version-check/1.7/", { cache: "no-store", signal: AbortSignal.timeout(6000) });
    const d = (await r.json()) as { offers?: { response?: string; current?: string }[] };
    return d.offers?.find((o) => o.response === "upgrade" || o.response === "latest")?.current ?? d.offers?.[0]?.current ?? null;
  } catch { return null; }
}

export const LIVE_ADV: AdvDeps = {
  fetch: fetchPage, cors: corsProbe, tls: tlsProbe,
  dns: (n, t) => lookup(n, t), ct: crtSh, wpLatest: wordpressLatest,
  blocklists: (d, ips) => blocklists(d, ips), now: () => Date.now(),
};

/* ---------- helpers ---------- */

const pool = async <T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> => {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await f(items[k]); } }));
  return out;
};
const cmpVer = (a: string, b: string) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d; } return 0; };
const list = (xs: string[], n = 3) => xs.slice(0, n).join(", ") + (xs.length > n ? ` and ${xs.length - n} more` : "");
const short = (u: string) => { try { const x = new URL(u); return x.pathname === "/" ? "home page" : x.pathname; } catch { return u; } };

/** SPF DNS lookups, following include/redirect (RFC 7208 allows at most 10). */
export async function spfLookups(domain: string, dns: AdvDeps["dns"], depth = 0, seen = new Set<string>()): Promise<number> {
  if (depth > 4 || seen.has(domain) || seen.size > 20) return 0;
  seen.add(domain);
  const rec = (await dns(domain, "TXT").catch(() => [])).find((t) => /^v=spf1\b/i.test(t));
  if (!rec) return 0;
  let n = 0;
  for (const term of rec.split(/\s+/).slice(1)) {
    const t = term.replace(/^[+~?-]/, "").toLowerCase();
    if (/^(a|mx|ptr)(:|\/|$)/.test(t) || t.startsWith("exists:")) n++;
    else if (t.startsWith("include:") || t.startsWith("redirect=")) { n++; n += await spfLookups(t.split(/[:=]/)[1], dns, depth + 1, seen); }
  }
  return n;
}

const DKIM_SELECTORS = ["google", "selector1", "selector2", "default", "resend", "k1", "k2", "s1", "s2", "mail", "dkim", "zoho", "zmail", "mandrill", "mxvault", "smtp", "sendgrid", "s1024", "everlytickey1", "pm"];
/** Approximate RSA key size from the base64 public key in a DKIM record. */
export const dkimBits = (rec: string) => { const p = rec.match(/\bp=([A-Za-z0-9+/=]+)/)?.[1] ?? ""; const bytes = Math.floor((p.length * 3) / 4); return bytes > 400 ? 4096 : bytes > 250 ? 2048 : bytes > 120 ? 1024 : bytes ? 512 : 0; };

/** Services where a forgotten DNS record lets someone else claim your subdomain. */
const TAKEOVER: { re: RegExp; name: string; sig?: RegExp }[] = [
  { re: /\.github\.io$/, name: "GitHub Pages", sig: /There isn't a GitHub Pages site here/i },
  { re: /\.(herokuapp|herokudns)\.com$/, name: "Heroku", sig: /no-such-app|No such app/i },
  { re: /\.s3(-website)?[.-][a-z0-9-]*\.?amazonaws\.com$|\.s3\.amazonaws\.com$/, name: "Amazon S3", sig: /NoSuchBucket/ },
  { re: /\.(azurewebsites\.net|cloudapp\.net|cloudapp\.azure\.com|trafficmanager\.net|blob\.core\.windows\.net|azureedge\.net)$/, name: "Microsoft Azure" },
  { re: /\.myshopify\.com$/, name: "Shopify", sig: /Sorry, this shop is currently unavailable/i },
  { re: /\.ghost\.io$/, name: "Ghost", sig: /Domain error|no longer here/i },
  { re: /\.surge\.sh$/, name: "Surge", sig: /project not found/i },
  { re: /\.bitbucket\.io$/, name: "Bitbucket", sig: /Repository not found/i },
  { re: /\.pantheonsite\.io$/, name: "Pantheon", sig: /The gods are wise/i },
  { re: /\.readthedocs\.io$/, name: "Read the Docs", sig: /unknown to Read the Docs/i },
  { re: /\.(fastly\.net|fastlylb\.net)$/, name: "Fastly", sig: /Fastly error: unknown domain/i },
  { re: /\.wordpress\.com$/, name: "WordPress.com", sig: /Do you want to register/i },
  { re: /\.zendesk\.com$/, name: "Zendesk", sig: /Help Center Closed/i },
  { re: /\.(netlify\.app|netlify\.com)$/, name: "Netlify", sig: /Not Found - Request ID/i },
  { re: /\.helpscoutdocs\.com$/, name: "Help Scout", sig: /No settings were found for this company/i },
];

/* ---------- the analysis ---------- */

export async function advancedScan(site: { host: string; domain: string }, deps: AdvDeps = LIVE_ADV, budgetMs = 38000): Promise<AdvReport> {
  const t0 = deps.now();
  const deadline = Date.now() + budgetMs;
  const { host, domain } = site;
  const home = await deps.fetch(`https://${host}/`, 15000).catch(() => null);
  const html = home && home.status < 400 ? home.body : "", headers = home?.headers ?? new Headers();
  const checks: AdvCheck[] = [];
  const add = (c: AdvCheck) => checks.push(c);
  const [tlsChecks, mailChecks, siteR, dnsR] = await Promise.all([
    encryption(host, headers, deps).catch(() => [] as AdvCheck[]),
    emailSecurity(domain, deps).catch(() => [] as AdvCheck[]),
    websiteDeep(host, html, deps, deadline).catch(() => ({ checks: [] as AdvCheck[], pages: 0 })),
    domainDns(host, domain, deps, deadline).catch(() => ({ checks: [] as AdvCheck[], subdomains: 0 })),
  ]);
  [...tlsChecks, ...mailChecks, ...siteR.checks, ...dnsR.checks].forEach(add);
  const f = finalize({ url: "", host, domain, platform: "other", cloudflare: false, checks: checks as unknown as SecCheck[], at: "" });
  return { checks, score: f.score, grade: gradeOf(f.score), counts: f.counts, pages: siteR.pages, subdomains: dnsR.subdomains, at: new Date(deps.now()).toISOString(), ms: deps.now() - t0 };
}

/* Encryption: protocol versions, weak ciphers, key strength, chain, names, HSTS preload. */
async function encryption(host: string, h: Headers, deps: AdvDeps): Promise<AdvCheck[]> {
  const out: AdvCheck[] = [];
  const [main, old, weak] = await Promise.all([
    deps.tls(host),
    deps.tls(host, { min: "TLSv1", max: "TLSv1.1", ciphers: "DEFAULT@SECLEVEL=0" }),
    deps.tls(host, { max: "TLSv1.2", ciphers: "RC4:3DES:DES:NULL:EXPORT:aNULL:eNULL@SECLEVEL=0" }),
  ]);
  if (!main.ok) return out;
  const v13 = main.protocol === "TLSv1.3";
  out.push(v13
    ? { id: "adv_tls13", area: "tls", title: "Uses TLS 1.3, the newest encryption", status: "pass", weight: 3, detail: `Connected with ${main.protocol} (${main.cipher ?? "modern cipher"}).`, why: "TLS 1.3 is faster and removes old, weak options." }
    : { id: "adv_tls13", area: "tls", title: "TLS 1.3 isn't turned on", status: "warn", weight: 3, detail: `Best version offered: ${main.protocol ?? "unknown"}.`, why: "TLS 1.3 is faster and safer; every modern browser supports it.", fix: "Turn on TLS 1.3 in your host's or CDN's SSL settings (Cloudflare: SSL/TLS → Edge Certificates → TLS 1.3)." });
  if (!old.unsupported) out.push(old.ok
    ? { id: "adv_oldtls", area: "tls", title: "Old TLS 1.0/1.1 is still accepted", status: "warn", weight: 6, detail: `The server agreed to ${old.protocol}.`, why: "TLS 1.0 and 1.1 have known weaknesses, are switched off in all modern browsers and fail PCI card-payment checks.", fix: "Set the minimum TLS version to 1.2.", steps: ["Cloudflare: SSL/TLS → Edge Certificates → Minimum TLS Version → TLS 1.2.", "Other hosts: ask support to disable TLS 1.0 and 1.1."] }
    : { id: "adv_oldtls", area: "tls", title: "Old TLS 1.0/1.1 is switched off", status: "pass", weight: 6, detail: "Only TLS 1.2 and newer are accepted.", why: "Visitors can't be pushed down to outdated encryption." });
  if (!weak.unsupported) out.push(weak.ok
    ? { id: "adv_weakcipher", area: "tls", title: "Weak encryption ciphers are accepted", status: "fail", weight: 8, detail: `The server agreed to ${weak.cipher ?? "a weak cipher"}.`, why: "Ciphers like RC4 and 3DES can be broken, which can expose what visitors send.", fix: "Disable RC4, 3DES, DES, NULL and EXPORT ciphers; keep modern AES-GCM and ChaCha20 suites.", steps: ["Ask your host to use a modern cipher list (Mozilla's “intermediate” configuration)."] }
    : { id: "adv_weakcipher", area: "tls", title: "No weak ciphers accepted", status: "pass", weight: 8, detail: "RC4, 3DES, DES, NULL and EXPORT ciphers are refused.", why: "Only strong encryption is used." });
  if (main.keyType === "RSA" && main.bits) out.push(main.bits < 2048
    ? { id: "adv_key", area: "tls", title: `Certificate key is short (${main.bits}-bit RSA)`, status: "fail", weight: 6, detail: `${main.bits}-bit RSA key.`, why: "Keys under 2048 bits are considered breakable.", fix: "Reissue the certificate with a 2048-bit (or larger) RSA key, or an EC key." }
    : { id: "adv_key", area: "tls", title: `Strong certificate key (${main.bits}-bit RSA)`, status: "pass", weight: 6, detail: `${main.bits}-bit RSA key.`, why: "Long keys can't practically be broken." });
  else if (main.keyType === "EC") out.push({ id: "adv_key", area: "tls", title: "Strong certificate key (elliptic curve)", status: "pass", weight: 6, detail: `EC key${main.bits ? ` (${main.bits}-bit)` : ""}.`, why: "Modern elliptic-curve keys are strong and fast." });
  const chainBad = /UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT/i.test(main.authError ?? "");
  out.push(main.authorized
    ? { id: "adv_chain", area: "tls", title: "Certificate chain is complete", status: "pass", weight: 5, detail: "Browsers can verify the certificate without extra downloads.", why: "An incomplete chain makes some phones, apps and older browsers show errors." }
    : { id: "adv_chain", area: "tls", title: chainBad ? "Certificate chain is incomplete" : "Certificate can't be verified", status: "fail", weight: 5, detail: main.authError || "Verification failed.", why: "Some phones, apps and email systems will refuse to connect or show a security warning.", fix: chainBad ? "Install the intermediate certificate (the “full chain” or “fullchain.pem” file) on your server." : "Replace the certificate with one from a trusted provider that matches your domain." });
  if (main.names?.length) {
    const other = host.startsWith("www.") ? host.slice(4) : `www.${host}`;
    const covers = (n: string) => main.names!.some((x) => x === n || (x.startsWith("*.") && n.endsWith(x.slice(1)) && n.split(".").length === x.split(".").length));
    const otherLive = (await deps.dns(other, "A").catch(() => [])).length > 0;
    out.push(otherLive && !covers(other)
      ? { id: "adv_names", area: "tls", title: `Certificate doesn't cover ${other}`, status: "warn", weight: 4, detail: `Covered names: ${list(main.names, 4)}.`, why: `Visitors who type ${other} get a certificate warning instead of your site.`, fix: `Add ${other} to the certificate, or redirect it at the DNS/CDN level.` }
      : { id: "adv_names", area: "tls", title: "Certificate covers your addresses", status: "pass", weight: 4, detail: `Covered: ${list(main.names, 4)}.`, why: "Every version of your address opens without warnings." });
  }
  const hsts = h.get("strict-transport-security") ?? "";
  const age = Number(hsts.match(/max-age=(\d+)/i)?.[1] ?? 0);
  if (hsts) out.push(age >= 31536000 && /includesubdomains/i.test(hsts) && /preload/i.test(hsts)
    ? { id: "adv_preload", area: "tls", title: "Ready for the browser HTTPS preload list", status: "pass", weight: 0, detail: hsts, why: "Browsers will use HTTPS for your domain even on the very first visit." }
    : { id: "adv_preload", area: "tls", title: "Not on the browser HTTPS preload list (optional)", status: "info", weight: 0, detail: hsts, why: "Preloading makes browsers use HTTPS even on the first visit. Only do this once every subdomain works on HTTPS — it's hard to undo.", fix: "Use max-age=31536000; includeSubDomains; preload, then submit the domain at hstspreload.org." });
  return out;
}

/* Email security: SPF depth and strictness, DKIM keys, DMARC details, MTA-STS, TLS reporting, blocklists. */
async function emailSecurity(domain: string, deps: AdvDeps): Promise<AdvCheck[]> {
  const out: AdvCheck[] = [];
  const [mx, root, dmarcRecs, mtaTxt, tlsrpt, bimi] = await Promise.all([
    deps.dns(domain, "MX").catch(() => null), deps.dns(domain, "TXT").catch(() => null), deps.dns(`_dmarc.${domain}`, "TXT").catch(() => null),
    deps.dns(`_mta-sts.${domain}`, "TXT").catch(() => []), deps.dns(`_smtp._tls.${domain}`, "TXT").catch(() => []), deps.dns(`default._bimi.${domain}`, "TXT").catch(() => []),
  ]);
  const mxHosts = (mx ?? []).map((m) => m.split(/\s+/).pop()!.replace(/\.$/, "")).filter((m) => m && m !== ".");
  const receives = mxHosts.length > 0;
  const spf = (root ?? []).find((t) => /^v=spf1\b/i.test(t));

  if (mx && !receives) out.push({ id: "adv_mx", area: "mail", title: "This domain doesn't receive email", status: "info", weight: 0, detail: "No MX records.", why: "If you never send email from this domain, lock it down so nobody can fake it.", fix: "Publish “v=spf1 -all” and a DMARC record with p=reject." });

  if (spf) {
    const n = await spfLookups(domain, deps.dns);
    const all = spf.match(/([+~?-])?all\b/i)?.[1] ?? "+";
    out.push(n > 10
      ? { id: "adv_spf_lookups", area: "mail", title: `SPF needs too many lookups (${n} of 10)`, status: "fail", weight: 6, detail: spf.slice(0, 160), why: "Above 10 lookups, inboxes treat SPF as broken, so your real email can fail checks and land in spam.", fix: "Remove services you no longer send with, or replace includes with the services' IP ranges (SPF flattening)." }
      : n >= 9
        ? { id: "adv_spf_lookups", area: "mail", title: `SPF is close to its limit (${n} of 10 lookups)`, status: "warn", weight: 6, detail: spf.slice(0, 160), why: "One more email service would break SPF.", fix: "Remove services you no longer use before adding new ones." }
        : { id: "adv_spf_lookups", area: "mail", title: `SPF lookups within the limit (${n} of 10)`, status: "pass", weight: 6, detail: spf.slice(0, 160), why: "Inboxes can evaluate your SPF record fully." });
    out.push(all === "-" || all === "~"
      ? { id: "adv_spf_all", area: "mail", title: `SPF ends with ${all}all`, status: "pass", weight: 3, detail: all === "-" ? "Strict: everything else fails." : "Soft fail: other senders are marked suspicious (fine with DMARC enforcing).", why: "Mail from servers you didn't list is treated as suspicious." }
      : { id: "adv_spf_all", area: "mail", title: `SPF ends with ${all === "+" ? "+all (anyone may send)" : "?all (no opinion)"}`, status: all === "+" ? "fail" : "warn", weight: 3, detail: spf.slice(0, 160), why: "This tells inboxes not to distrust anyone sending as you.", fix: "End your SPF record with ~all (or -all once DMARC is enforcing)." });
  }

  const dkim = (await pool(DKIM_SELECTORS, 6, async (sel) => ({ sel, rec: (await deps.dns(`${sel}._domainkey.${domain}`, "TXT").catch(() => [])).find((t) => /\bp=[A-Za-z0-9+/]/.test(t)) }))).filter((x) => x.rec);
  if (dkim.length) {
    const weakKeys = dkim.filter((d) => dkimBits(d.rec!) > 0 && dkimBits(d.rec!) < 2048);
    out.push(weakKeys.length
      ? { id: "adv_dkim", area: "mail", title: `DKIM key${weakKeys.length === 1 ? " is" : "s are"} only 1024-bit`, status: "warn", weight: 4, detail: `Found: ${dkim.map((d) => `${d.sel} (${dkimBits(d.rec!)}-bit)`).join(", ")}.`, why: "1024-bit DKIM keys are the old minimum; 2048-bit is recommended.", fix: "Generate a 2048-bit DKIM key in your email provider (Google Workspace: Admin → Gmail → Authenticate email), publish it, then switch." }
      : { id: "adv_dkim", area: "mail", title: "DKIM signing keys found", status: "pass", weight: 4, detail: `Found: ${dkim.map((d) => `${d.sel} (${dkimBits(d.rec!) || "?"}-bit)`).join(", ")}.`, why: "DKIM proves your emails weren't forged or changed on the way." });
  } else if (receives || spf) out.push({ id: "adv_dkim", area: "mail", title: "No DKIM key found at the usual names", status: "warn", weight: 4, detail: `Checked ${DKIM_SELECTORS.length} common selectors (google, selector1, resend…). Yours may use a custom name.`, why: "Without DKIM, DMARC can only rely on SPF, which breaks when email is forwarded.", fix: "Turn on DKIM in your email provider and every service that sends as you (newsletter, CRM, app emails)." });

  const dm = (dmarcRecs ?? []).find((t) => /^v=DMARC1/i.test(t));
  if (dm) {
    const issues: string[] = [];
    if (!/\brua=/i.test(dm)) issues.push("no report address (rua), so you never see who sends as you");
    const pct = Number(dm.match(/\bpct=(\d+)/i)?.[1] ?? 100);
    if (pct < 100) issues.push(`pct=${pct}: the policy only applies to ${pct}% of failing mail`);
    if (/\bsp=none\b/i.test(dm) && !/\bp=none\b/i.test(dm)) issues.push("sp=none leaves your subdomains unprotected");
    out.push(issues.length
      ? { id: "adv_dmarc", area: "mail", title: "DMARC settings can be tightened", status: "warn", weight: 3, detail: issues.join(" · "), why: "Gaps in DMARC let some fake email through or hide who's abusing your domain.", fix: "Add rua=mailto:you@yourdomain, remove pct (or set 100) and don't set sp=none." }
      : { id: "adv_dmarc", area: "mail", title: "DMARC reporting and coverage are complete", status: "pass", weight: 3, detail: dm.slice(0, 160), why: "You get reports and the policy covers all mail." });
  }

  if (receives) {
    let mode: string | null = null;
    if (mtaTxt.some((t) => /^v=STSv1/i.test(t))) {
      const pol = await deps.fetch(`https://mta-sts.${domain}/.well-known/mta-sts.txt`, 8000).catch(() => null);
      mode = pol && pol.status === 200 ? (pol.body.match(/^mode:\s*(\w+)/im)?.[1]?.toLowerCase() ?? null) : null;
    }
    out.push(mode === "enforce"
      ? { id: "adv_mtasts", area: "mail", title: "MTA-STS forces encrypted incoming mail", status: "pass", weight: 2, detail: "Policy mode: enforce.", why: "Other mail servers must use encryption when delivering to you." }
      : { id: "adv_mtasts", area: "mail", title: mode ? `MTA-STS is in ${mode} mode` : "MTA-STS isn't set up", status: "warn", weight: 2, detail: mode ? "Switch to enforce once reports look clean." : "No _mta-sts record or policy file.", why: "Without it, an attacker on the network can force mail sent to you to travel unencrypted.", fix: "Publish an MTA-STS policy (mode: testing, then enforce) at mta-sts.yourdomain/.well-known/mta-sts.txt and a _mta-sts TXT record." });
    out.push(tlsrpt.some((t) => /^v=TLSRPTv1/i.test(t))
      ? { id: "adv_tlsrpt", area: "mail", title: "TLS reporting is on", status: "pass", weight: 1, detail: tlsrpt[0].slice(0, 120), why: "You're told when mail to you fails to arrive securely." }
      : { id: "adv_tlsrpt", area: "mail", title: "No TLS reporting (TLS-RPT)", status: "warn", weight: 1, detail: "No _smtp._tls record.", why: "You won't hear about failed secure deliveries.", fix: "Add a TXT record at _smtp._tls with “v=TLSRPTv1; rua=mailto:you@yourdomain”." });
  }

  const ips = receives ? (await deps.dns(mxHosts[0], "A").catch(() => [])).slice(0, 2) : [];
  const bl = await deps.blocklists(domain, ips).catch(() => null);
  if (bl && bl.checked) out.push(bl.on.length
    ? { id: "adv_blocklist", area: "mail", title: "Listed on a spam blocklist", status: "fail", weight: 8, detail: `Listed on: ${bl.on.join(", ")}.`, why: "Many inboxes reject or junk email from listed domains and servers, and some browsers warn about listed sites.", fix: "Find out why (a hacked form, a compromised mailbox), fix it, then request removal on the list's website." }
    : { id: "adv_blocklist", area: "mail", title: "Not on the spam blocklists we checked", status: "pass", weight: 8, detail: `Checked ${bl.checked} of ${bl.total} lists for the domain${ips.length ? " and mail server" : ""}.`, why: "Your email and links aren't being blocked." });

  if (bimi.some((t) => /^v=BIMI1/i.test(t))) out.push({ id: "adv_bimi", area: "mail", title: "BIMI logo is published", status: "pass", weight: 0, detail: bimi[0].slice(0, 120), why: "Supporting inboxes show your logo next to your emails." });
  return out;
}

/* Website deep scan: up to 20 pages, outdated software, exposed logins and files, script integrity, cookies. */
async function websiteDeep(host: string, homeHtml: string, deps: AdvDeps, deadline: number): Promise<{ checks: AdvCheck[]; pages: number }> {
  const out: AdvCheck[] = [];
  const base = `https://${host}`;
  const links = new Set<string>();
  for (const m of homeHtml.matchAll(/<a[^>]+href=["']([^"'#]+)/gi)) {
    try {
      const u = new URL(m[1], base);
      if (u.hostname.replace(/^www\./, "") === host.replace(/^www\./, "") && u.protocol === "https:" && !/\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4|css|js|xml|ico)$/i.test(u.pathname)) { u.hash = ""; links.add(u.toString()); }
    } catch { /* bad link */ }
  }
  const urls = [...links].filter((u) => u !== `${base}/`).slice(0, 19);
  const pages: { url: string; html: string; headers: Headers }[] = [{ url: `${base}/`, html: homeHtml, headers: new Headers() }];
  const got = await pool(urls, 5, async (u) => (Date.now() < deadline - 8000 ? await deps.fetch(u, 9000).catch(() => null) : null));
  got.forEach((r, i) => { if (r && r.status === 200 && /<html|<body/i.test(r.body.slice(0, 3000))) pages.push({ url: urls[i], html: r.body, headers: r.headers }); });

  // Mixed content and insecure forms across pages
  const mixed: string[] = [], forms: string[] = [], pw: string[] = [];
  for (const p of pages) {
    if (/<(?:script|img|iframe|source|video|audio)[^>]+src=["']http:\/\//i.test(p.html) || /<link[^>]+rel=["']stylesheet["'][^>]*href=["']http:\/\//i.test(p.html)) mixed.push(short(p.url));
    if (/<form[^>]+action=["']http:\/\//i.test(p.html)) forms.push(short(p.url));
    if (/<form[^>]+action=["']http:\/\/[^>]*>[\s\S]{0,4000}?type=["']password/i.test(p.html)) pw.push(short(p.url));
  }
  out.push(mixed.length
    ? { id: "adv_mixed", area: "site", title: `Insecure files on ${mixed.length} page${mixed.length === 1 ? "" : "s"}`, status: "warn", weight: 4, detail: `Pages: ${list(mixed)}.`, why: "Images or scripts loaded over http can be swapped by attackers, and browsers may block them or drop the padlock.", fix: "Change those http:// links to https:// (WordPress: a search-and-replace plugin fixes old links in one go)." }
    : { id: "adv_mixed", area: "site", title: `No insecure files across ${pages.length} pages`, status: "pass", weight: 4, detail: `Checked ${pages.length} page${pages.length === 1 ? "" : "s"}.`, why: "Every page loads fully over HTTPS." });
  out.push(forms.length
    ? { id: "adv_forms", area: "site", title: `Forms send data unencrypted on ${forms.length} page${forms.length === 1 ? "" : "s"}`, status: "fail", weight: 8, critical: pw.length > 0, detail: `Pages: ${list(forms)}${pw.length ? " (including a password field)" : ""}.`, why: "What visitors type, including passwords, can be read on the way.", fix: "Point every form's action at an https:// address." }
    : { id: "adv_forms", area: "site", title: "All forms submit securely", status: "pass", weight: 8, detail: `Checked ${pages.length} pages.`, why: "Form data is encrypted." });

  // Script integrity (SRI) for public CDN files, and outdated jQuery
  const CDN = /^(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|code\.jquery\.com|ajax\.googleapis\.com|maxcdn\.bootstrapcdn\.com|stackpath\.bootstrapcdn\.com|cdn\.datatables\.net)$/i;
  const noSri = new Set<string>(); let jq: string | null = null;
  for (const p of pages) for (const m of p.html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    const tag = m[0], src = m[1];
    try { const u = new URL(src, base); if (CDN.test(u.hostname) && !/\bintegrity=/i.test(tag)) noSri.add(`${u.hostname}${u.pathname.length > 40 ? u.pathname.slice(0, 40) + "…" : u.pathname}`); } catch { /* ignore */ }
    const v = src.match(/jquery(?:[.-]|\/)(\d+\.\d+(?:\.\d+)?)(?:[./-]|min|$)/i)?.[1] ?? (/jquery(\.min)?\.js/i.test(src) ? src.match(/[?&]ver=(\d+\.\d+(?:\.\d+)?)/)?.[1] : undefined);
    if (v && (!jq || cmpVer(v, jq) < 0)) jq = v;
  }
  if (noSri.size) out.push({ id: "adv_sri", area: "site", title: `${noSri.size} script${noSri.size === 1 ? "" : "s"} from public CDNs without integrity checks`, status: "warn", weight: 3, detail: list([...noSri]), why: "If the CDN is ever hacked, a changed file would run on your site unnoticed. An integrity hash makes browsers refuse a changed file.", fix: "Add integrity=\"sha384-…\" and crossorigin=\"anonymous\" to these script tags (cdnjs and jsDelivr show the hash next to each file)." });
  if (jq) out.push(cmpVer(jq, "3.5.0") < 0
    ? { id: "adv_jquery", area: "site", title: `Outdated jQuery ${jq}`, status: "warn", weight: 4, detail: `jQuery ${jq} found; versions before 3.5 have published security flaws.`, why: "Known flaws in old jQuery can allow cross-site scripting on your pages.", fix: "Update to the latest jQuery 3.x (WordPress: update WordPress, your theme and plugins)." }
    : { id: "adv_jquery", area: "site", title: `jQuery is up to date (${jq})`, status: "pass", weight: 4, detail: `jQuery ${jq}.`, why: "No known jQuery flaws." });

  // WordPress specifics
  const isWp = /wp-content|wp-includes/i.test(homeHtml);
  const probe = (path: string, t = 8000) => (Date.now() < deadline - 5000 ? deps.fetch(`${base}${path}`, t).catch(() => null) : Promise.resolve(null));
  const [readme, users, xmlrpc, wpLogin, pma, joomla, latest] = await Promise.all([
    isWp ? probe("/readme.html") : null, isWp ? probe("/wp-json/wp/v2/users") : null, isWp ? probe("/xmlrpc.php") : null, isWp ? probe("/wp-login.php") : null,
    probe("/phpmyadmin/"), probe("/administrator/"), isWp ? deps.wpLatest().catch(() => null) : null,
  ]);
  const at = (r: Fetched | null, path: string) => Boolean(r && r.status === 200 && r.url.startsWith(`${base}${path}`));
  if (isWp) {
    const ver = homeHtml.match(/<meta[^>]+generator[^>]+WordPress\s+(\d+\.\d+(?:\.\d+)?)/i)?.[1] ?? homeHtml.match(/wp-(?:includes|emoji)[^"']*[?&]ver=(\d+\.\d+(?:\.\d+)?)/i)?.[1] ?? (at(readme, "/readme.html") ? readme!.body.match(/Version\s+(\d+\.\d+(?:\.\d+)?)/i)?.[1] : undefined);
    if (ver && latest) out.push(cmpVer(ver, latest) < 0
      ? { id: "adv_cms", area: "site", title: `WordPress ${ver} is out of date (latest ${latest})`, status: cmpVer(ver.split(".").slice(0, 2).join("."), latest.split(".").slice(0, 2).join(".")) < 0 ? "fail" : "warn", weight: 8, detail: `Running ${ver}.`, why: "Most hacked WordPress sites were running old versions with published flaws.", fix: "Back up, then update WordPress core, your theme and plugins (Dashboard → Updates). Turn on automatic minor updates." }
      : { id: "adv_cms", area: "site", title: `WordPress is up to date (${ver})`, status: "pass", weight: 8, detail: `Latest is ${latest}.`, why: "Known WordPress flaws are patched." });
    else out.push({ id: "adv_cms", area: "site", title: "WordPress version is hidden", status: "info", weight: 0, detail: "We couldn't read the version from outside, which is good.", why: "Keep core, themes and plugins updated anyway; outdated plugins are the most common way in." });
    if (users && users.status === 200 && /^\s*\[\s*\{[\s\S]*"slug"/.test(users.body)) {
      const names = [...users.body.matchAll(/"slug"\s*:\s*"([^"]+)"/g)].map((m) => m[1]).slice(0, 5);
      out.push({ id: "adv_wpusers", area: "site", title: "WordPress usernames are public", status: "warn", weight: 4, detail: `Visible at /wp-json/wp/v2/users: ${list(names)}.`, why: "Attackers use real usernames to guess passwords.", fix: "Block the users endpoint for visitors who aren't logged in (most security plugins have a switch for this) and use two-factor sign-in." });
    } else out.push({ id: "adv_wpusers", area: "site", title: "WordPress usernames aren't listed publicly", status: "pass", weight: 4, detail: "The users endpoint is closed.", why: "Attackers can't easily learn your login names." });
    out.push(xmlrpc && /XML-RPC server accepts POST requests only/i.test(xmlrpc.body)
      ? { id: "adv_xmlrpc", area: "site", title: "WordPress XML-RPC is open", status: "warn", weight: 3, detail: "/xmlrpc.php answers.", why: "XML-RPC lets attackers try hundreds of passwords in one request and is used for DDoS attacks. Few sites need it.", fix: "Turn off XML-RPC with a security plugin, or block /xmlrpc.php at your host or Cloudflare (unless you use the Jetpack or WordPress mobile app)." }
      : { id: "adv_xmlrpc", area: "site", title: "WordPress XML-RPC is off", status: "pass", weight: 3, detail: "/xmlrpc.php is blocked.", why: "One common password-guessing route is closed." });
    if (at(wpLogin, "/wp-login.php") && /user_login|loginform/i.test(wpLogin!.body)) out.push({ id: "adv_login", area: "site", title: "WordPress login page is at the default address", status: "warn", weight: 2, detail: "/wp-login.php is open to everyone.", why: "Bots try passwords there all day.", fix: "Turn on two-factor sign-in and login attempt limits; optionally move or protect the login page (Cloudflare Access or a security plugin)." });
  }
  if (at(pma, "/phpmyadmin/") && /phpMyAdmin/i.test(pma!.body)) out.push({ id: "adv_pma", area: "site", title: "Database admin (phpMyAdmin) is open to the internet", status: "fail", weight: 10, critical: true, detail: "/phpmyadmin/ shows a login page.", why: "It gives direct access to your database if a password is guessed or a flaw is found.", fix: "Remove it from the public site, or restrict it to your IP address or a VPN." });
  if (at(joomla, "/administrator/") && /mod-login|joomla/i.test(joomla!.body)) out.push({ id: "adv_login", area: "site", title: "Joomla admin login is public", status: "warn", weight: 2, detail: "/administrator/ is open.", why: "Bots try passwords there constantly.", fix: "Use two-factor sign-in and restrict /administrator by IP or a second password." });

  // Extra sensitive files (each confirmed by its content, so a site that answers 200 for everything isn't flagged)
  const FILES: { path: string; label: string; test: (r: Fetched) => boolean; critical?: boolean }[] = [
    { path: "/backup.sql", label: "Database backup", critical: true, test: (r) => /CREATE TABLE|INSERT INTO/i.test(r.body.slice(0, 20000)) },
    { path: "/db.sql", label: "Database dump", critical: true, test: (r) => /CREATE TABLE|INSERT INTO/i.test(r.body.slice(0, 20000)) },
    { path: "/dump.sql", label: "Database dump", critical: true, test: (r) => /CREATE TABLE|INSERT INTO/i.test(r.body.slice(0, 20000)) },
    { path: "/backup.zip", label: "Site backup archive", critical: true, test: (r) => r.body.startsWith("PK") },
    { path: "/.htpasswd", label: "Password file (.htpasswd)", critical: true, test: (r) => /^[\w.-]+:\$?[\w./$]{10,}/m.test(r.body) && !/<html/i.test(r.body) },
    { path: "/.svn/entries", label: "Source history (.svn)", critical: true, test: (r) => /^\d+\s*$/m.test(r.body.slice(0, 10)) || /svn:/.test(r.body.slice(0, 2000)) },
    { path: "/phpinfo.php", label: "PHP info page", test: (r) => /phpinfo\(\)|PHP Version/i.test(r.body) && /<table/i.test(r.body) },
    { path: "/info.php", label: "PHP info page", test: (r) => /phpinfo\(\)|PHP Version/i.test(r.body) && /<table/i.test(r.body) },
    { path: "/server-status", label: "Apache server status", test: (r) => /Apache Server Status/i.test(r.body) },
    { path: "/wp-content/debug.log", label: "WordPress debug log", test: (r) => /PHP (Notice|Warning|Fatal error|Deprecated)/.test(r.body.slice(0, 20000)) },
    { path: "/.env.backup", label: "Settings backup (.env)", critical: true, test: (r) => /^[A-Z][A-Z0-9_]{2,}\s*=/m.test(r.body) && !/<html/i.test(r.body) },
    { path: "/config.json", label: "Config file with secrets", critical: true, test: (r) => /"(password|secret|api[_-]?key|private[_-]?key)"\s*:\s*"[^"]{6,}"/i.test(r.body.slice(0, 20000)) },
  ];
  const hits = (await pool(FILES, 4, async (f) => { const r = await probe(f.path, 7000); return r && at(r, f.path) && f.test(r) ? f : null; })).filter(Boolean) as typeof FILES;
  const crit = hits.filter((f) => f.critical);
  out.push(hits.length
    ? { id: "adv_files", area: "site", title: crit.length ? "Backups or secret files can be downloaded" : "Debug or status pages are public", status: crit.length ? "fail" : "warn", weight: 12, critical: crit.length > 0, detail: hits.map((f) => `${f.label} at ${f.path}`).join(" · "), why: crit.length ? "These can contain customer data, passwords or keys. Treat anything in them as leaked." : "They reveal software versions, paths and errors that help attackers.", fix: crit.length ? "Delete these files from the public folder today, then change any passwords or keys they contained." : "Remove these pages or restrict them to your own IP." }
    : { id: "adv_files", area: "site", title: "No backups, dumps or debug pages exposed", status: "pass", weight: 12, detail: `Checked ${FILES.length} common file names (database dumps, backups, .htpasswd, .svn, phpinfo, server-status, debug logs).`, why: "Forgotten backups are a common source of data leaks." });

  // Session cookies without HttpOnly across pages
  const loose = new Set<string>();
  for (const p of pages) {
    const cs = typeof (p.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie === "function" ? (p.headers as Headers & { getSetCookie: () => string[] }).getSetCookie() : [];
    for (const c of cs) { const name = c.split("=")[0].trim(); if (/sess|sid|auth|token|login|jwt/i.test(name) && !/;\s*httponly/i.test(c)) loose.add(name); }
  }
  if (loose.size) out.push({ id: "adv_sesscookie", area: "site", title: "Login/session cookies readable by scripts", status: "warn", weight: 4, detail: `Cookies without HttpOnly: ${list([...loose])}.`, why: "If any script on the page is compromised, it can steal sessions and log in as your users.", fix: "Set HttpOnly (and Secure, SameSite=Lax) on session and login cookies." });

  return { checks: out, pages: pages.length };
}

/* Domain & DNS: nameservers, subdomain takeover, dangling records, CORS. */
async function domainDns(host: string, domain: string, deps: AdvDeps, deadline: number): Promise<{ checks: AdvCheck[]; subdomains: number }> {
  const out: AdvCheck[] = [];
  const [ns, names, cors, wild] = await Promise.all([
    deps.dns(domain, "NS").catch(() => null),
    deps.ct(domain).catch(() => null),
    deps.cors(`https://${host}/`, "https://growvia-cors-check.example"),
    deps.dns(`growvia-${Math.random().toString(36).slice(2, 8)}.${domain}`, "A").catch(() => []),
  ]);
  if (ns) out.push(ns.length >= 2
    ? { id: "adv_ns", area: "dns", title: `${ns.length} nameservers`, status: "pass", weight: 2, detail: list(ns.map((n) => n.replace(/\.$/, "")), 4), why: "If one DNS server is down, the others still answer." }
    : { id: "adv_ns", area: "dns", title: "Only one nameserver", status: "warn", weight: 2, detail: ns[0] ?? "none", why: "If it goes down, your website and email disappear.", fix: "Use a DNS provider with at least two nameservers." });

  // Subdomain takeover: CNAMEs to services where the target no longer exists.
  let checked = 0;
  if (names) {
    const subs = names.filter((n) => n !== domain).slice(0, 60);
    const risky: string[] = [], dangling: string[] = [];
    await pool(subs, 8, async (n) => {
      if (Date.now() > deadline - 4000) return;
      const cname = (await deps.dns(n, "CNAME").catch(() => [])).map((c) => c.replace(/\.$/, "").toLowerCase())[0];
      checked++;
      if (!cname) return;
      const svc = TAKEOVER.find((t) => t.re.test(cname));
      const targetA = await deps.dns(cname, "A").catch(() => null);
      if (svc) {
        if (targetA !== null && targetA.length === 0 && !/github\.io|fastly|netlify/.test(cname)) { risky.push(`${n} → ${cname} (${svc.name}, target gone)`); return; }
        if (svc.sig) {
          const r = await deps.fetch(`https://${n}/`, 7000).catch(() => null);
          const body = r?.body ?? "";
          const r2 = !body ? await deps.fetch(`http://${n}/`, 7000).catch(() => null) : null;
          if (svc.sig.test(body || r2?.body || "")) risky.push(`${n} → ${cname} (${svc.name} says the site doesn't exist)`);
        }
      } else if (targetA !== null && targetA.length === 0 && regDomain(cname) !== domain) dangling.push(`${n} → ${cname}`);
    });
    out.push(risky.length
      ? { id: "adv_takeover", area: "dns", title: `${risky.length} subdomain${risky.length === 1 ? " can" : "s can"} be taken over`, status: "fail", weight: 15, critical: true, detail: list(risky, 4), why: "Your DNS still points these names at a service account that no longer exists. Anyone can claim it and publish pages, phishing or malware under your domain.", fix: "Delete these DNS records today (or re-create the service they point to)." }
      : { id: "adv_takeover", area: "dns", title: "No subdomain takeover risks found", status: "pass", weight: 15, detail: `Checked ${checked} subdomain${checked === 1 ? "" : "s"} from public certificate logs.`, why: "No forgotten records point at unclaimed services." });
    if (dangling.length) out.push({ id: "adv_dangling", area: "dns", title: `${dangling.length} DNS record${dangling.length === 1 ? " points" : "s point"} nowhere`, status: "warn", weight: 3, detail: list(dangling, 4), why: "Records pointing at names that don't exist are clutter at best, and can become takeover risks.", fix: "Delete DNS records for services you no longer use." });
  }

  if (cors) {
    const reflected = cors.acao === "https://growvia-cors-check.example";
    out.push(reflected && /true/i.test(cors.acac ?? "")
      ? { id: "adv_cors", area: "dns", title: "Any website can read logged-in responses (CORS)", status: "fail", weight: 6, detail: "Access-Control-Allow-Origin echoes any site, with credentials allowed.", why: "A malicious site could read your visitors' account data while they're logged in.", fix: "Only allow your own domains in Access-Control-Allow-Origin, and never combine a reflected origin with Allow-Credentials." }
      : reflected
        ? { id: "adv_cors", area: "dns", title: "CORS allows any website", status: "warn", weight: 2, detail: "Access-Control-Allow-Origin echoes the requesting site.", why: "Fine for public data, risky if any page returns private information.", fix: "List only the domains that need access." }
        : { id: "adv_cors", area: "dns", title: "Other websites can't read your pages (CORS)", status: "pass", weight: 6, detail: cors.acao ? `Access-Control-Allow-Origin: ${cors.acao}` : "No cross-site access granted.", why: "Browsers stop other sites from reading your responses." });
  }
  if (wild.length) out.push({ id: "adv_wildcard", area: "dns", title: "Wildcard DNS is on", status: "info", weight: 0, detail: "Any made-up subdomain resolves.", why: "Usually harmless, but it can make phishing look-alikes (login.yourdomain…) easier and hides typos. Turn it off if you don't need it." });
  return { checks: out, subdomains: checked };
}
