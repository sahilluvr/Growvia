import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock, Lock } from "lucide-react";
import { Logo } from "@/components/Logo";
import { adminClient } from "@/lib/server/admin";
import { cleanNote, fmt, parseAmount, secretOk, type PayRow } from "@/lib/paylink";
import { CONTACT_EMAIL } from "@/lib/site/features";
import { PayForm } from "./client";

// Private: never listed, never indexed, never cached.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Payment", robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } }, referrer: "no-referrer" };

export default async function PayPage({ params, searchParams }: { params: { secret: string; amount: string }; searchParams: { for?: string; name?: string; ref?: string } }) {
  if (!secretOk(decodeURIComponent(params.secret))) notFound();
  const a = parseAmount(params.amount);
  const note = cleanNote(searchParams.for);
  const who = cleanNote(searchParams.name, 60);

  // Back from the card page (Dodo): show the result for this payment.
  let done: PayRow | null = null;
  if (searchParams.ref && /^pl_[a-f0-9]{20}$/.test(searchParams.ref)) {
    const { data } = (await adminClient()?.from("paylink_payments").select("*").eq("id", searchParams.ref).maybeSingle()) ?? { data: null };
    done = (data as PayRow | null) ?? null;
  }

  return (
    <main className="min-h-dvh bg-paper px-4 py-10 sm:py-16">
      <div className="mx-auto grid max-w-md gap-6">
        <div className="flex justify-center"><Logo /></div>
        <section className="card grid gap-5 p-6 sm:p-8" data-testid="pay-card">
          {done ? <Result row={done} /> : !a.ok ? (
            <p role="alert" className="text-[15px] text-stone-700" data-testid="pay-bad">{a.error}</p>
          ) : (
            <>
              <div className="text-center">
                {who && <p className="text-[14px] text-stone-500">Hi {who},</p>}
                <p className="mt-1 text-[14px] text-stone-500">{note || "Payment to Growvia"}</p>
                <p className="mt-2 text-[44px] font-semibold leading-none tracking-tightest" data-testid="pay-amount">{fmt(a.minor, a.currency)}</p>
                <p className="mt-2 text-[12px] text-stone-500">One-time payment · {a.currency === "INR" ? "UPI, cards, netbanking or wallets" : "Visa, Mastercard, Amex and more"}</p>
              </div>
              <PayForm secret={params.secret} slug={params.amount} currency={a.currency} note={note} name={who} label={`Pay ${fmt(a.minor, a.currency)}`} />
            </>
          )}
        </section>
        <p className="flex items-center justify-center gap-1.5 text-center text-[12px] text-stone-500"><Lock className="h-3.5 w-3.5" /> Card and UPI details are entered on {a.ok && a.currency === "INR" ? "Razorpay's" : "Dodo Payments'"} secure page, never on ours. Questions? {CONTACT_EMAIL}</p>
      </div>
    </main>
  );
}

function Result({ row }: { row: PayRow }) {
  if (row.status === "paid") return (
    <div className="grid justify-items-center gap-2 text-center" data-testid="pay-done">
      <CheckCircle2 className="h-10 w-10 text-lime-700" />
      <p className="text-[20px] font-semibold">Payment received — thank you</p>
      <p className="text-[14px] text-stone-600">{fmt(row.amount, row.currency)} paid{row.note ? ` for ${row.note}` : ""}. A receipt is on its way to {row.email}.</p>
    </div>
  );
  return (
    <div className="grid justify-items-center gap-2 text-center" data-testid="pay-pending">
      <Clock className="h-10 w-10 text-amber-600" />
      <p className="text-[20px] font-semibold">{row.status === "failed" ? "The payment didn't go through" : "Confirming your payment…"}</p>
      <p className="text-[14px] text-stone-600">{row.status === "failed" ? "Nothing was charged. You can go back and try again with another card." : "This can take a minute. You'll get a receipt by email as soon as it's confirmed — no need to pay again."}</p>
    </div>
  );
}
