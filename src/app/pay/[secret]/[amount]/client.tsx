"use client";
import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { confirmPayLinkAction, startPayLinkAction } from "@/app/pay-actions";

type RzpCtor = new (o: Record<string, unknown>) => { open: () => void; on: (e: string, f: (r: { error?: { description?: string } }) => void) => void };
const loadRzp = (src: string) => new Promise<void>((res, rej) => {
  const w = window as unknown as { Razorpay?: RzpCtor };
  if (w.Razorpay) return res();
  const s = document.createElement("script");
  s.src = src; s.async = true; s.onload = () => res();
  s.onerror = () => rej(new Error("Couldn't load the payment window — check your connection or turn off ad blockers for this page."));
  document.head.appendChild(s);
});

/** Name, email, phone → Pay now. Rupees open Razorpay on this page; dollars go to Dodo's card page. */
export function PayForm({ secret, slug, currency, note, name: name0, label }: { secret: string; slug: string; currency: "USD" | "INR"; note: string; name: string; label: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [paid, setPaid] = useState(false);
  const cls = "h-11 w-full rounded-xl border border-line bg-white px-3 text-[15px] outline-none focus:border-ink";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setMsg(null);
    try {
      const r = await startPayLinkAction(secret, slug, { name: String(f.get("name") ?? ""), email: String(f.get("email") ?? ""), phone: String(f.get("phone") ?? ""), note });
      if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
      if (r.kind === "dodo") { window.location.href = r.redirect; return; }
      await loadRzp(r.script);
      const Rz = (window as unknown as { Razorpay: RzpCtor }).Razorpay;
      await new Promise<void>((done) => {
        const rz = new Rz({
          key: r.keyId, name: "Growvia", image: `${window.location.origin}/logo.png`, description: r.description,
          order_id: r.orderId, amount: r.amount, currency: r.currency, prefill: r.prefill, theme: { color: "#0B0D0C" },
          handler: async (x: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
            setMsg({ ok: true, text: "Confirming your payment…" });
            const v = await confirmPayLinkAction(r.id, x).catch(() => ({ ok: false as const, error: "Connection lost while confirming. If you were charged, you'll get a receipt by email shortly." }));
            if (v.ok) setPaid(true); else setMsg({ ok: false, text: v.error });
            done();
          },
          modal: { ondismiss: () => { setMsg((m) => m ?? { ok: false, text: "Payment window closed — nothing was charged." }); done(); }, confirm_close: true },
        });
        rz.on("payment.failed", (x) => setMsg({ ok: false, text: `Payment failed: ${x.error?.description ?? "please try another method"}. Nothing was charged.` }));
        rz.open();
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Something went wrong. Nothing was charged — please try again." });
    } finally { setBusy(false); }
  }

  if (paid) return (
    <div className="grid justify-items-center gap-2 text-center" data-testid="pay-done">
      <CheckCircle2 className="h-10 w-10 text-lime-700" />
      <p className="text-[20px] font-semibold">Payment received — thank you</p>
      <p className="text-[14px] text-stone-600">A receipt is on its way to your email.</p>
    </div>
  );
  return (
    <form onSubmit={submit} className="grid gap-3" data-testid="pay-form">
      <label className="grid gap-1 text-[13px] font-medium text-stone-600">Your name<input name="name" required minLength={2} defaultValue={name0} autoComplete="name" className={cls} /></label>
      <label className="grid gap-1 text-[13px] font-medium text-stone-600">Email (for your receipt)<input name="email" type="email" required autoComplete="email" className={cls} /></label>
      <label className="grid gap-1 text-[13px] font-medium text-stone-600">Phone <span className="font-normal text-stone-400">(optional)</span><input name="phone" type="tel" autoComplete="tel" className={cls} /></label>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded-xl border px-3 py-2 text-[14px] ${msg.ok ? "border-lime-500/40 bg-lime/15 text-lime-900" : "border-red-200 bg-red-50 text-red-700"}`}>{msg.text}</p>}
      <button disabled={busy} className="btn-primary h-12 w-full text-[16px]" data-testid="pay-submit">{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Opening secure payment…</> : label}</button>
      <p className="text-center text-[12px] text-stone-500">{currency === "INR" ? "You'll pay on Razorpay's secure window." : "You'll go to Dodo Payments' secure card page and come back here."}</p>
    </form>
  );
}
