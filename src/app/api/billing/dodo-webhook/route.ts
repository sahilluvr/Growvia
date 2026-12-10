import { captureError } from "@/lib/monitor";
import { NextResponse } from "next/server";
import { adminClient } from "@/lib/server/admin";
import { dodoWebhookOk, type DodoPayment, type DodoSubscription } from "@/lib/billing/dodo";
import { applyDodoSubscription, recordDodoPayment } from "@/lib/billing/dodo-sync";
import { markFailed, markPaid } from "@/lib/paylink";

export const dynamic = "force-dynamic";

/**
 * Dodo Payments → Growvia. Add this URL in Dodo → Developer → Webhooks and tick the subscription.* and
 * payment.* events; put the endpoint's signing secret in DODO_WEBHOOK_SECRET.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  const h = { id: req.headers.get("webhook-id"), timestamp: req.headers.get("webhook-timestamp"), signature: req.headers.get("webhook-signature") };
  if (!dodoWebhookOk(raw, h)) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  const db = adminClient();
  if (!db) return NextResponse.json({ error: "server key missing" }, { status: 500 });
  let ev: { type: string; data: Record<string, unknown> & { payload_type?: string } };
  try { ev = JSON.parse(raw); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
  // Each delivery once (Dodo retries until it gets a 2xx).
  const id = `dodo:${h.id}`;
  const { error: dup } = await db.from("billing_events").insert({ id, type: ev.type });
  if (dup) return NextResponse.json({ ok: true, duplicate: true });
  try {
    // Private payment links (/pay/…): one-time card payments, matched by checkout metadata.
    const meta = (ev.data?.metadata ?? {}) as Record<string, string>;
    if (ev.type.startsWith("payment.") && meta.kind === "paylink" && meta.link) {
      const d = ev.data as unknown as DodoPayment;
      if (ev.type === "payment.succeeded") await markPaid(db, meta.link, { paymentId: String(d.payment_id), amount: d.total_amount, method: d.card_network ? `${d.card_network} •••• ${d.card_last_four ?? ""}`.trim() : null });
      else if (ev.type === "payment.failed") await markFailed(db, meta.link, String(d.payment_id));
      return NextResponse.json({ ok: true });
    }
    if (ev.type.startsWith("subscription.") && ev.data?.subscription_id) {
      await applyDodoSubscription(db, ev.data as unknown as DodoSubscription);
    } else if ((ev.type === "payment.succeeded" || ev.type === "payment.failed") && ev.data?.payment_id) {
      await recordDodoPayment(db, ev.data as unknown as DodoPayment);
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    await db.from("billing_events").delete().eq("id", id);
    console.error("[dodo webhook]", ev.type, e);
    await captureError(e, "webhook:dodo", { event: String(ev.type) });
    return NextResponse.json({ error: "retry" }, { status: 500 });
  }
}
