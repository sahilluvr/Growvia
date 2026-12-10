import "server-only";
import { randomUUID, timingSafeEqual, createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendSystemEmail, layout, esc } from "@/lib/mail/system";
import { p as para, rows } from "@/lib/notify";
import { ADMIN_EMAIL } from "@/lib/admin/auth";

/*
 * Private one-time payment links (v087).
 *   https://usegrowvia.com/pay/<PAYLINK_SECRET>/400-usd       → $400 by card (Dodo, one-time)
 *   https://usegrowvia.com/pay/<PAYLINK_SECRET>/25000-inr     → ₹25,000 (Razorpay: UPI, cards, netbanking)
 *   optional ?for=Website-audit&name=Rahul
 * The secret is a long random string in the Cloud Run env (PAYLINK_SECRET). Wrong secret → 404. Change the secret
 * and every old link stops working. Never a subscription. The amount is typed by the owner, so a customer could
 * edit it; the payments list shows what was actually paid.
 *   PAYLINK_DODO_PRODUCT  Dodo one-time "Custom payment" product with Pay What You Want on (needed for USD links).
 */

export const PAYLINK_SECRET = (process.env.PAYLINK_SECRET ?? "").trim();
export const PAYLINK_DODO_PRODUCT = (process.env.PAYLINK_DODO_PRODUCT ?? "").trim();
export const paylinksOn = () => PAYLINK_SECRET.length >= 24;

export type PayCurrency = "USD" | "INR";
export const PAY_LIMITS: Record<PayCurrency, { min: number; max: number }> = { USD: { min: 1, max: 10_000 }, INR: { min: 100, max: 1_000_000 } };

/** Constant-time check of the secret part of the URL. */
export function secretOk(given: string) {
  if (!paylinksOn() || !given) return false;
  const a = createHash("sha256").update(given).digest(), b = createHash("sha256").update(PAYLINK_SECRET).digest();
  return timingSafeEqual(a, b);
}

/** "400-usd" / "400.50-USD" / "25000-inr" / "25,000-inr" → { amount in minor units, currency }, or an error. */
export function parseAmount(slug: string): { ok: true; minor: number; major: number; currency: PayCurrency } | { ok: false; error: string } {
  const m = decodeURIComponent(slug).trim().match(/^([0-9][0-9,]*(?:\.[0-9]{1,2})?)[-_ ]?(usd|inr)$/i);
  if (!m) return { ok: false, error: "This payment link isn't complete. Please ask for a new one." };
  const major = Number(m[1].replace(/,/g, ""));
  const currency = m[2].toUpperCase() as PayCurrency;
  const lim = PAY_LIMITS[currency];
  if (!Number.isFinite(major) || major < lim.min || major > lim.max) return { ok: false, error: `This link's amount is outside what we can take online (${fmt(lim.min * 100, currency)}–${fmt(lim.max * 100, currency)}). Please ask for a new link.` };
  return { ok: true, minor: Math.round(major * 100), major, currency };
}

export const fmt = (minor: number, currency: string) =>
  new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100);

/** "Website-audit" → "Website audit" (short, plain text). */
export const cleanNote = (s: string | undefined | null, n = 120) => String(s ?? "").replace(/[-_+]+/g, " ").replace(/[<>{}]/g, "").replace(/\s+/g, " ").trim().slice(0, n);

export type PayRow = {
  id: string; provider: "razorpay" | "dodo"; currency: PayCurrency; amount: number; status: "pending" | "paid" | "failed";
  name: string | null; email: string | null; phone: string | null; note: string | null;
  provider_ref: string | null; provider_payment_id: string | null; paid_at: string | null; created_at?: string;
};

export async function createPending(db: SupabaseClient, r: Omit<PayRow, "id" | "status" | "provider_ref" | "provider_payment_id" | "paid_at">) {
  const id = `pl_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const { error } = await db.from("paylink_payments").insert({ id, ...r, status: "pending" });
  if (error) throw new Error(error.message);
  return id;
}

/**
 * Marks a link payment paid (once — repeats from the browser and the webhook do nothing) and emails a receipt
 * to the customer and a note to the owner. `amount` is what the provider says was paid.
 */
export async function markPaid(db: SupabaseClient, id: string, o: { paymentId: string; amount?: number; currency?: string; method?: string | null }) {
  const { data: row } = await db.from("paylink_payments").select("*").eq("id", id).maybeSingle();
  if (!row) return { ok: false as const, reason: "unknown link payment" };
  if (row.status === "paid") return { ok: true as const, already: true, row: row as PayRow };
  const patch = { status: "paid", provider_payment_id: o.paymentId, paid_at: new Date().toISOString(), ...(o.amount ? { amount: o.amount } : {}), ...(o.method ? { method: o.method } : {}) };
  // Only the first writer flips pending → paid, so emails go out once.
  const { data: upd } = await db.from("paylink_payments").update(patch).eq("id", id).neq("status", "paid").select("*");
  const paid = (upd?.[0] ?? null) as PayRow | null;
  if (!paid) return { ok: true as const, already: true, row: row as PayRow };
  await receipts(paid).catch((e) => console.error("[paylink] receipts", e));
  return { ok: true as const, already: false, row: paid };
}

export async function markFailed(db: SupabaseClient, id: string, paymentId?: string) {
  await db.from("paylink_payments").update({ status: "failed", ...(paymentId ? { provider_payment_id: paymentId } : {}) }).eq("id", id).eq("status", "pending");
}

async function receipts(r: PayRow) {
  const amount = fmt(r.amount, r.currency);
  const when = new Date(r.paid_at ?? Date.now()).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
  const table = rows([["Amount", amount], ["For", r.note || "Payment to Growvia"], ["Paid", when], ["Reference", r.provider_payment_id ?? r.id]]);
  if (r.email) {
    await sendSystemEmail({
      to: r.email, subject: `Receipt: ${amount} paid to Growvia`,
      html: layout({ title: "Payment received — thank you", preheader: `${amount} paid to Growvia`, body: para(`Hi ${esc((r.name ?? "").split(" ")[0] || "there")}, we've received your payment. Keep this email as your receipt.`) + table + para(`Paid by ${r.provider === "dodo" ? "card via Dodo Payments" : "Razorpay"}. Questions? Just reply to this email.`) }),
    });
  }
  await sendSystemEmail({
    to: ADMIN_EMAIL, subject: `Payment received: ${amount} from ${r.name || r.email || "a customer"}`,
    html: layout({ title: `${amount} received`, preheader: `${r.name ?? ""} paid ${amount}`, body: rows([["Customer", r.name || "—"], ["Email", r.email || "—"], ["Phone", r.phone || "—"]]) + table }),
  });
}

/* Tiny in-memory throttle per visitor (no background jobs, no extra services). */
const hits = new Map<string, number[]>();
export function throttled(key: string, max = 8, windowMs = 10 * 60_000) {
  const now = Date.now(), list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now); hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}
