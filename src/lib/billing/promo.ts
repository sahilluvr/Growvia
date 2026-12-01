/*
 * Black Friday promo (v080): code BLACKFRIDAY10 = 10% off the FIRST payment of a new subscription; renewals are full price.
 * Shown for two weeks. Window and code can be changed with env (PROMO_CODE, PROMO_PERCENT, PROMO_START, PROMO_END).
 * Payment side (set up once):
 *   - Dodo (USD cards): a discount with the same code, 10%, limited to 1 billing cycle → DODO_PROMO=on (default on).
 *   - Razorpay (INR): an Offer that applies to the first payment only → RAZORPAY_PROMO_OFFER_ID=offer_…
 * Safe to import on the client (no secrets).
 */
const env = (k: string) => (typeof process !== "undefined" ? (process.env[k] ?? "").trim() : "");

export const PROMO = {
  code: (env("PROMO_CODE") || "BLACKFRIDAY10").toUpperCase(),
  percent: Number(env("PROMO_PERCENT")) || 10,
  start: env("PROMO_START") || "2026-11-20T00:00:00Z",
  end: env("PROMO_END") || "2026-12-04T00:00:00Z",
  label: "Black Friday",
};

export const promoActive = (now = Date.now(), p = PROMO) => now >= Date.parse(p.start) && now < Date.parse(p.end);
export const isPromoCode = (code: string | null | undefined, p = PROMO) => (code ?? "").trim().toUpperCase() === p.code;
/** First-payment price in minor units after the promo (rounded to the cent / paisa). */
export const discounted = (minor: number, p = PROMO) => Math.round(minor * (1 - p.percent / 100));
