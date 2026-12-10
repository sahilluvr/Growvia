"use server";
import { headers } from "next/headers";
import { adminClient } from "@/lib/server/admin";
import { RZP, billingReady } from "@/lib/billing/config";
import { rzp, orderSignatureOk } from "@/lib/billing/razorpay";
import { DODO } from "@/lib/billing/dodo";
import { siteOrigin } from "@/lib/data";
import { PAYLINK_DODO_PRODUCT, cleanNote, createPending, markPaid, parseAmount, secretOk, throttled } from "@/lib/paylink";

type Start =
  | { ok: true; kind: "razorpay"; id: string; keyId: string; script: string; orderId: string; amount: number; currency: "INR"; description: string; prefill: { name: string; email: string; contact: string } }
  | { ok: true; kind: "dodo"; id: string; redirect: string }
  | { ok: false; error: string };

const ip = () => headers().get("x-forwarded-for")?.split(",")[0]?.trim() || "?";

/** Customer pressed "Pay now" on a payment link: record it as pending and open Razorpay (INR) or Dodo (USD). */
export async function startPayLinkAction(secret: string, slug: string, f: { name: string; email: string; phone: string; note: string }): Promise<Start> {
  try {
    if (!secretOk(secret)) return { ok: false, error: "This payment link isn't valid." };
    if (throttled(`start:${ip()}`)) return { ok: false, error: "Too many attempts. Please wait a few minutes and try again." };
    const a = parseAmount(slug);
    if (!a.ok) return a;
    const name = String(f.name ?? "").trim().slice(0, 80), email = String(f.email ?? "").trim().toLowerCase().slice(0, 254), phone = String(f.phone ?? "").replace(/[^\d+ -]/g, "").trim().slice(0, 20);
    if (name.length < 2) return { ok: false, error: "Please add your name." };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { ok: false, error: "Please enter a valid email for your receipt." };
    const note = cleanNote(f.note);
    const db = adminClient();
    if (!db) return { ok: false, error: "Payments aren't available right now. Please try again later." };

    if (a.currency === "INR") {
      if (!billingReady()) return { ok: false, error: "Rupee payments aren't switched on yet. Please ask for another way to pay." };
      const id = await createPending(db, { provider: "razorpay", currency: "INR", amount: a.minor, name, email, phone: phone || null, note: note || null });
      const order = await rzp.createOrder({ amount: a.minor, currency: "INR", receipt: id, notes: { kind: "paylink", link: id, name, email } });
      await db.from("paylink_payments").update({ provider_ref: order.id }).eq("id", id);
      return { ok: true, kind: "razorpay", id, keyId: RZP.keyId, script: RZP.checkoutJs, orderId: order.id, amount: a.minor, currency: "INR", description: note || "Payment to Growvia", prefill: { name, email, contact: phone } };
    }

    if (!DODO.apiKey || !PAYLINK_DODO_PRODUCT) return { ok: false, error: "Card payments in US dollars aren't switched on yet. Please ask for another way to pay." };
    const id = await createPending(db, { provider: "dodo", currency: "USD", amount: a.minor, name, email, phone: phone || null, note: note || null });
    const back = `${siteOrigin()}/pay/${encodeURIComponent(secret)}/${encodeURIComponent(slug)}?ref=${id}`;
    const r = await fetch(`${DODO.api}/checkouts`, {
      method: "POST", headers: { Authorization: `Bearer ${DODO.apiKey}`, "Content-Type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        // Pay What You Want product: `amount` (cents) fixes the price for this one checkout.
        product_cart: [{ product_id: PAYLINK_DODO_PRODUCT, quantity: 1, amount: a.minor }],
        customer: { email, name },
        billing_currency: "USD", feature_flags: { allow_currency_selection: false },
        return_url: back, metadata: { kind: "paylink", link: id, ...(note ? { note } : {}) },
      }),
    });
    const j = (await r.json().catch(() => ({}))) as { session_id?: string; checkout_url?: string | null; message?: string };
    if (!r.ok || !j.checkout_url) {
      console.error("[paylink] dodo checkout", r.status, j.message);
      return { ok: false, error: "We couldn't open the card payment page just now. Please try again in a minute — nothing was charged." };
    }
    await db.from("paylink_payments").update({ provider_ref: j.session_id ?? null }).eq("id", id);
    return { ok: true, kind: "dodo", id, redirect: j.checkout_url };
  } catch (e) {
    console.error("[paylink] start", e);
    return { ok: false, error: "Something went wrong starting the payment. Nothing was charged — please try again." };
  }
}

/** Razorpay's success callback: check the signature, then mark the payment as paid (the webhook does the same as a backup). */
export async function confirmPayLinkAction(id: string, r: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const db = adminClient();
    if (!db) return { ok: false, error: "We'll confirm your payment by email shortly." };
    const { data: row } = await db.from("paylink_payments").select("id, provider_ref").eq("id", id).maybeSingle();
    if (!row || row.provider_ref !== r.razorpay_order_id || !orderSignatureOk(r.razorpay_order_id, r.razorpay_payment_id, r.razorpay_signature)) return { ok: false, error: "We couldn't confirm this payment yet. If you were charged, you'll get a receipt by email shortly." };
    const pay = await rzp.getPayment(r.razorpay_payment_id).catch(() => null);
    if (pay && pay.status !== "captured" && pay.status !== "authorized") return { ok: false, error: "The payment didn't go through. Nothing was charged." };
    await markPaid(db, id, { paymentId: r.razorpay_payment_id, amount: pay?.amount, method: pay?.method ?? null });
    return { ok: true };
  } catch (e) {
    console.error("[paylink] confirm", e);
    return { ok: false, error: "We'll confirm your payment by email shortly." };
  }
}
