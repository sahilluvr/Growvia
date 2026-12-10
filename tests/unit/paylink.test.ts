import { describe, it, expect, beforeEach, vi } from "vitest";
import { createHmac } from "crypto";
import { fakeDb } from "../integration/fakedb";

/* v087 — private one-time payment links: /pay/<secret>/<amount>-<usd|inr>. */
const SECRET = "k7Qx9mR2vT8wLp4NzJ6bY3cH";
process.env.PAYLINK_SECRET = SECRET;
process.env.PAYLINK_DODO_PRODUCT = "pdt_custom";
process.env.RAZORPAY_KEY_ID = "rzp_test_x";
process.env.RAZORPAY_KEY_SECRET = "rzp_secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "rzp_wh";
process.env.DODO_API_KEY = "dodo_key";
process.env.DODO_MODE = "test";
process.env.SITE_URL = "https://usegrowvia.com";

let db = fakeDb();
const mails: { to: string | string[]; subject: string }[] = [];
vi.mock("@/lib/server/admin", () => ({ adminClient: () => db }));
vi.mock("next/headers", () => ({ headers: () => new Headers({ "x-forwarded-for": "1.2.3.4" }) }));
vi.mock("@/lib/mail/system", () => ({ layout: () => "", esc: (s: string) => s, sendSystemEmail: async (m: { to: string; subject: string }) => { mails.push(m); return { ok: true, id: "m" }; } }));
vi.mock("@/lib/data", () => ({ siteOrigin: () => "https://usegrowvia.com" }));

let calls: { url: string; body: Record<string, unknown> | null }[] = [];
beforeEach(() => {
  db = fakeDb(); mails.length = 0; calls = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, body });
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
    if (url.endsWith("/v1/orders")) return json({ id: "order_1", amount: body.amount, currency: body.currency, status: "created", notes: body.notes });
    if (url.includes("/v1/payments/pay_1")) return json({ id: "pay_1", amount: 2500000, currency: "INR", status: "captured", method: "upi" });
    if (url.endsWith("/checkouts")) return json({ session_id: "cks_9", checkout_url: "https://test.checkout.dodopayments.com/session/cks_9" });
    return json({}, 404);
  });
});

describe("payment links", () => {
  it("parses hand-typed amounts and enforces limits", async () => {
    const P = await import("@/lib/paylink");
    expect(P.parseAmount("400-usd")).toMatchObject({ ok: true, minor: 40000, currency: "USD" });
    expect(P.parseAmount("25,000-INR")).toMatchObject({ ok: true, minor: 2500000, currency: "INR" });
    expect(P.parseAmount("99.5-usd")).toMatchObject({ ok: true, minor: 9950 });
    for (const bad of ["0.5-usd", "20000-usd", "50-inr", "abc-usd", "400", "400-eur"]) expect(P.parseAmount(bad).ok).toBe(false);
    expect(P.secretOk(SECRET)).toBe(true);
    expect(P.secretOk(SECRET.slice(0, -1))).toBe(false);
    expect(P.secretOk("")).toBe(false);
    expect(P.cleanNote("Website-audit<script>")).toBe("Website auditscript");
  });

  it("rupees: opens Razorpay, confirms the signature once, emails receipts once", async () => {
    const A = await import("@/app/pay-actions");
    expect(await A.startPayLinkAction("wrong-secret-xxxxxxxxxxxxx", "25000-inr", { name: "Rahul", email: "r@x.in", phone: "", note: "" })).toMatchObject({ ok: false });
    const r = await A.startPayLinkAction(SECRET, "25000-inr", { name: "Rahul Sharma", email: "R@X.in", phone: "+91 98765", note: "Website audit" });
    expect(r).toMatchObject({ ok: true, kind: "razorpay", orderId: "order_1", amount: 2500000, currency: "INR" });
    expect(calls[0].body).toMatchObject({ amount: 2500000, currency: "INR", notes: { kind: "paylink" } });
    const row = db.tables.paylink_payments[0];
    expect(row).toMatchObject({ status: "pending", email: "r@x.in", note: "Website audit", provider_ref: "order_1" });
    const id = (r as { id: string }).id;
    expect(await A.confirmPayLinkAction(id, { razorpay_order_id: "order_1", razorpay_payment_id: "pay_1", razorpay_signature: "bad" })).toMatchObject({ ok: false });
    const sig = createHmac("sha256", "rzp_secret").update("order_1|pay_1").digest("hex");
    expect(await A.confirmPayLinkAction(id, { razorpay_order_id: "order_1", razorpay_payment_id: "pay_1", razorpay_signature: sig })).toEqual({ ok: true });
    expect(db.tables.paylink_payments[0]).toMatchObject({ status: "paid", provider_payment_id: "pay_1", method: "upi" });
    expect(mails.map((m) => m.subject)).toEqual(["Receipt: ₹25,000 paid to Growvia", "Payment received: ₹25,000 from Rahul Sharma"]);
    // The webhook arriving later changes nothing and sends nothing.
    const P = await import("@/lib/paylink");
    await P.markPaid(db as never, id, { paymentId: "pay_1" });
    expect(mails).toHaveLength(2);
  });

  it("dollars: Dodo one-time checkout with the exact amount, paid by webhook", async () => {
    const A = await import("@/app/pay-actions");
    const r = await A.startPayLinkAction(SECRET, "400-usd", { name: "Jane Doe", email: "jane@example.com", phone: "", note: "Strategy call" });
    expect(r).toMatchObject({ ok: true, kind: "dodo", redirect: "https://test.checkout.dodopayments.com/session/cks_9" });
    const c = calls.find((x) => x.url.endsWith("/checkouts"))!;
    expect(c.body).toMatchObject({ product_cart: [{ product_id: "pdt_custom", quantity: 1, amount: 40000 }], billing_currency: "USD", metadata: { kind: "paylink" } });
    expect(c.body!.subscription_data).toBeUndefined();
    expect(String(c.body!.return_url)).toMatch(new RegExp(`/pay/${SECRET}/400-usd\\?ref=pl_`));
    const id = (r as { id: string }).id;
    const P = await import("@/lib/paylink");
    await P.markPaid(db as never, id, { paymentId: "pay_d1", amount: 40000, method: "VISA •••• 4242" });
    await P.markPaid(db as never, id, { paymentId: "pay_d1" });
    expect(db.tables.paylink_payments[0]).toMatchObject({ status: "paid", amount: 40000 });
    expect(mails).toHaveLength(2);
  });

  it("slows down repeated attempts from one visitor", async () => {
    const A = await import("@/app/pay-actions");
    let last: { ok: boolean; error?: string } = { ok: true };
    for (let i = 0; i < 12; i++) last = await A.startPayLinkAction(SECRET, "10-usd", { name: "Spam", email: "s@x.io", phone: "", note: "" }) as typeof last;
    expect(last).toMatchObject({ ok: false, error: expect.stringMatching(/Too many attempts/) });
  });
});
