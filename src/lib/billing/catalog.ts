// Plans, prices and what each plan includes. Everything about billing reads from here.

export type PlanId = "free" | "pro" | "growth" | "scale" | "sentinel" | "agency";
export type PaidPlan = Exclude<PlanId, "free">;
export type Interval = "month" | "year";
export type Currency = "USD" | "INR";

/** Paid plans, cheapest first. */
export const PAID_PLANS: PaidPlan[] = ["pro", "growth", "scale", "sentinel", "agency"];
export const PLAN_RANK: Record<PlanId, number> = { free: 0, pro: 1, growth: 2, scale: 3, sentinel: 4, agency: 5 };
export const isPaidPlan = (p: unknown): p is PaidPlan => typeof p === "string" && (PAID_PLANS as string[]).includes(p);
/**
 * Plans new customers can buy (v087). Scale and Agency are no longer sold: anyone already on them keeps
 * their plan, price, limits and renewals (they stay in PAID_PLANS). Agencies talk to us instead.
 */
export const PUBLIC_PLANS: PaidPlan[] = ["pro", "growth", "sentinel"];
export const isPublicPlan = (p: unknown): boolean => typeof p === "string" && (PUBLIC_PLANS as string[]).includes(p);
/** Where agencies and custom needs go. */
export const AGENCY_CONTACT = "/contact?topic=agency";
/** The plan we recommend (badge on pricing cards and the billing page). */
export const BEST_VALUE: PaidPlan = "growth";

/** List prices in US dollars (the only prices shown on the site). Yearly = 10 months (2 months free). */
export const PRICES: Record<PaidPlan, { month: number; year: number }> = {
  pro: { month: 19, year: 190 },
  growth: { month: 45, year: 450 },
  scale: { month: 149, year: 1490 },
  sentinel: { month: 249, year: 2490 },
  agency: { month: 499, year: 4990 },
};
/** Kept for older call sites: the Pro price. */
export const PRICE_USD = PRICES.pro;
export const TRIAL_DAYS = 14;
/** Above the Agency plan's limits we talk (custom pricing). */
export const AGENCY_FROM_USD = PRICES.agency.month;

export const PLAN_INFO: Record<PlanId, { name: string; tagline: string }> = {
  free: { name: "Free", tagline: "For one business trying Growvia" },
  pro: { name: "Pro", tagline: "For a business or freelancer" },
  growth: { name: "Growth", tagline: "For growing businesses and small agencies" },
  scale: { name: "Scale", tagline: "For multi-location brands and busy agencies" },
  sentinel: { name: "Sentinel", tagline: "Scale with always-on website security and uptime monitoring" },
  agency: { name: "Agency", tagline: "For agencies with many clients" },
};

/** What's metered. Everything not listed here (team, audits, AI, reports, support, leads, inbox) is unlimited on every plan. */
export type LimitKey = "projects" | "mailboxes" | "keywords" | "geoPrompts" | "videos" | "emails" | "forms" | "posts";
/** `competitors` is per project; `branding` (forced form badge) is off on every plan — the badge is the owner's choice. */
export type Limits = { projects: number; mailboxes: number; competitors: number; keywords: number; geoPrompts: number; geoEveryDays: number; videos: number; watermark: boolean; branding: boolean; emails: number; forms: number; posts: number;
  /** Lead finder businesses per month · automatic security check interval in days (0 = none) · uptime monitoring every 15 minutes. */
  leadLookups: number; securityEveryDays: number; uptime: boolean;
  /** Advanced security analysis: encryption, email security, a 20-page site scan and subdomain takeover checks. */
  advancedSecurity: boolean };

const INF = Number.POSITIVE_INFINITY;
export const LIMITS: Record<PlanId, Limits> = {
  free: { projects: 1, mailboxes: 1, competitors: 2, keywords: 10, geoPrompts: 5, geoEveryDays: 30, videos: 1, watermark: true, branding: false, emails: 300, forms: 1, posts: 10, leadLookups: 20, securityEveryDays: 30, uptime: false, advancedSecurity: false },
  pro: { projects: 10, mailboxes: 5, competitors: 10, keywords: 100, geoPrompts: 30, geoEveryDays: 7, videos: 20, watermark: false, branding: false, emails: 5000, forms: INF, posts: INF, leadLookups: 200, securityEveryDays: 7, uptime: false, advancedSecurity: false },
  growth: { projects: 25, mailboxes: 15, competitors: 15, keywords: 300, geoPrompts: 100, geoEveryDays: 7, videos: 60, watermark: false, branding: false, emails: 15000, forms: INF, posts: INF, leadLookups: 600, securityEveryDays: 7, uptime: false, advancedSecurity: false },
  scale: { projects: 40, mailboxes: 25, competitors: 20, keywords: 500, geoPrompts: 150, geoEveryDays: 7, videos: 100, watermark: false, branding: false, emails: 25000, forms: INF, posts: INF, leadLookups: 1000, securityEveryDays: 7, uptime: false, advancedSecurity: false },
  sentinel: { projects: 55, mailboxes: 35, competitors: 25, keywords: 750, geoPrompts: 200, geoEveryDays: 3, videos: 150, watermark: false, branding: false, emails: 35000, forms: INF, posts: INF, leadLookups: 1500, securityEveryDays: 1, uptime: true, advancedSecurity: true },
  agency: { projects: 75, mailboxes: 50, competitors: 25, keywords: 1000, geoPrompts: 300, geoEveryDays: 3, videos: 200, watermark: false, branding: false, emails: 50000, forms: INF, posts: INF, leadLookups: 2000, securityEveryDays: 1, uptime: true, advancedSecurity: true },
};
/** The most competitors any plan tracks per project. */
export const MAX_COMPETITORS_ANY = LIMITS.agency.competitors;

export const LIMIT_LABEL: Record<LimitKey, { name: string; unit: string; per: "total" | "month" }> = {
  projects: { name: "Projects (businesses)", unit: "projects", per: "total" },
  mailboxes: { name: "Connected mailboxes", unit: "mailboxes", per: "total" },
  keywords: { name: "Tracked keywords", unit: "keywords", per: "total" },
  geoPrompts: { name: "AI-visibility questions", unit: "questions", per: "total" },
  videos: { name: "Video ads", unit: "videos", per: "month" },
  emails: { name: "Emails from your mailbox", unit: "emails", per: "month" },
  forms: { name: "Website forms", unit: "forms", per: "total" },
  posts: { name: "Scheduled social posts", unit: "posts", per: "month" },
};

const n = (x: number) => (Number.isFinite(x) ? x.toLocaleString("en-US") : "Unlimited");
const every = (d: number) => (d >= 28 ? "monthly" : d >= 7 ? "weekly" : d >= 3 ? "twice a week" : "daily");

/** Rows for pricing tables (site + billing page) — built from LIMITS so they can't drift. */
export const COMPARE: ({ label: string } & Record<PlanId, string>)[] = [
  { label: "Projects (businesses or client sites)", ...per((l) => n(l.projects)) },
  { label: "Team members, SEO audits, AI experts, reports", ...per(() => "Unlimited") },
  { label: "Leads, inbox, WhatsApp & Instagram replies", ...per(() => "Unlimited") },
  { label: "Competitors tracked (per project)", ...per((l) => n(l.competitors)) },
  { label: "Connected mailboxes", ...per((l) => n(l.mailboxes)) },
  { label: "Tracked keywords", ...per((l) => n(l.keywords)) },
  { label: "AI-visibility questions", ...per((l) => `${n(l.geoPrompts)}, checked ${every(l.geoEveryDays)}`) },
  { label: "Emails from your own mailbox / month", ...per((l) => n(l.emails)) },
  { label: "Video ads / month", ...per((l) => (l.watermark ? `${n(l.videos)}, with “Made with Growvia”` : n(l.videos))) },
  { label: "Website forms", ...per((l) => (l.forms === INF ? "Unlimited, your brand" : `${n(l.forms)}, your brand`)) },
  { label: "Scheduled social posts / month", ...per((l) => n(l.posts)) },
  { label: "Lead finder businesses / month", ...per((l) => n(l.leadLookups)) },
  { label: "Security health checks (automatic)", ...per((l) => (l.securityEveryDays <= 1 ? "Daily, every project" : l.securityEveryDays <= 7 ? "Weekly" : "Monthly")) },
  { label: "Advanced security analysis (encryption, email, 20-page scan, subdomains)", ...per((l) => (l.advancedSecurity ? "Included" : "—")) },
  { label: "Uptime monitoring + downtime alerts", ...per((l) => (l.uptime ? "Every 15 minutes" : "—")) },
  { label: "Security alerts (certificate, domain, exposed files)", ...per((l) => (l.uptime ? "Instant, email + in-app" : l.securityEveryDays <= 7 ? "Email + in-app" : "In-app")) },
  { label: "Support", free: "Email", pro: "Priority email & chat", growth: "Priority email & chat", scale: "Priority email & chat", sentinel: "Priority email & chat", agency: "Priority + onboarding call" },
];
function per(f: (l: Limits) => string) { return Object.fromEntries((Object.keys(LIMITS) as PlanId[]).map((k) => [k, f(LIMITS[k])])) as Record<PlanId, string>; }

/** Short highlight lines for plan cards. */
export const HIGHLIGHTS: Record<PlanId, string[]> = {
  free: [`${n(LIMITS.free.projects)} project · ${n(LIMITS.free.competitors)} competitors`, `${n(LIMITS.free.keywords)} keywords · ${LIMITS.free.geoPrompts} AI questions (monthly)`, `1 mailbox · ${n(LIMITS.free.emails)} emails a month`, "1 website form, your brand", "Unlimited audits, AI experts, leads & inbox"],
  pro: [`${LIMITS.pro.projects} projects · ${LIMITS.pro.competitors} competitors each`, `${LIMITS.pro.keywords} keywords · ${LIMITS.pro.geoPrompts} AI questions (weekly)`, `${LIMITS.pro.mailboxes} mailboxes · ${n(LIMITS.pro.emails)} emails a month`, `${LIMITS.pro.videos} video ads · unlimited forms & posts`, "No video watermark · priority support"],
  growth: [`${LIMITS.growth.projects} projects · ${LIMITS.growth.competitors} competitors each`, `${LIMITS.growth.keywords} keywords · ${LIMITS.growth.geoPrompts} AI questions (weekly)`, `${LIMITS.growth.mailboxes} mailboxes · ${n(LIMITS.growth.emails)} emails a month`, `${LIMITS.growth.videos} video ads · unlimited forms & posts`, "Everything in Pro"],
  scale: [`${LIMITS.scale.projects} projects · ${LIMITS.scale.competitors} competitors each`, `${LIMITS.scale.keywords} keywords · ${LIMITS.scale.geoPrompts} AI questions (weekly)`, `${LIMITS.scale.mailboxes} mailboxes · ${n(LIMITS.scale.emails)} emails a month`, `${n(LIMITS.scale.leadLookups)} lead finder businesses a month`, `${LIMITS.scale.videos} video ads · unlimited forms & posts`],
  sentinel: [`Everything in Growth, with more room: ${LIMITS.sentinel.projects} projects`, "Daily security checks + advanced security analysis", "Uptime monitoring every 15 minutes + downtime alerts", "Instant alerts: certificate, domain, exposed files", `${n(LIMITS.sentinel.keywords)} keywords · ${LIMITS.sentinel.geoPrompts} AI questions (twice a week)`],
  agency: [`${LIMITS.agency.projects} projects · ${LIMITS.agency.competitors} competitors each`, `${n(LIMITS.agency.keywords)} keywords · ${LIMITS.agency.geoPrompts} AI questions (twice a week)`, `${LIMITS.agency.mailboxes} mailboxes · ${n(LIMITS.agency.emails)} emails a month`, `${LIMITS.agency.videos} video ads · unlimited forms & posts`, "Sentinel security on every project · onboarding call"],
};

export const fmtUSD = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
export const fmtMoney = (minor: number, currency: string) =>
  new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100);

/** Plain-text price lines used across the site, emails and legal pages so they never drift. */
export const PRICE_TEXT = {
  month: `$${PRICE_USD.month}/month`,
  year: `$${PRICE_USD.year}/year`,
  short: `$${PRICE_USD.month}/mo`,
  saving: `2 months free`,
  pro: `Pro is $${PRICES.pro.month}/month, Growth $${PRICES.growth.month}/month and Sentinel $${PRICES.sentinel.month}/month — or pay yearly and get 2 months free. Agencies: talk to us for custom plans`,
  all: `Free · Pro $${PRICES.pro.month}/mo · Growth $${PRICES.growth.month}/mo · Sentinel $${PRICES.sentinel.month}/mo · Agency: talk to us`,
};
/** The next plan a customer can buy above this one (null at the top: Sentinel and Agency talk to us). */
export const nextPlan = (p: PlanId): PaidPlan | null => PUBLIC_PLANS.find((t) => PLAN_RANK[t] > PLAN_RANK[p]) ?? null;
