import type { Metadata } from "next";
import { adminClient } from "@/lib/server/admin";
import { requireAdmin } from "@/lib/admin/auth";
import { PAYLINK_DODO_PRODUCT, PAYLINK_SECRET, PAY_LIMITS, fmt, paylinksOn, type PayRow } from "@/lib/paylink";
import { siteOrigin } from "@/lib/data";
import { LinkMaker } from "./client";

export const metadata: Metadata = { title: "Payments" };
export const dynamic = "force-dynamic";

const when = (s: string | null | undefined) => (s ? new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "—");
const tone: Record<PayRow["status"], string> = { paid: "bg-lime/30 text-lime-900", pending: "bg-amber-50 text-amber-800", failed: "bg-red-50 text-red-700" };
const dash = (r: PayRow) => r.provider === "razorpay"
  ? (r.provider_payment_id ? `https://dashboard.razorpay.com/app/payments/${r.provider_payment_id}` : null)
  : (r.provider_payment_id ? `https://app.dodopayments.com/transactions/payments/${r.provider_payment_id}` : null);

/** Private one-time payment links: how to make one, and every payment made through them. Only the admin sees this. */
export default async function Payments({ searchParams }: { searchParams: { q?: string } }) {
  requireAdmin();
  const db = adminClient();
  const q = (searchParams.q ?? "").trim().toLowerCase().slice(0, 80);
  const { data } = db ? await db.from("paylink_payments").select("*").order("created_at", { ascending: false }).limit(300) : { data: [] };
  const all = (data ?? []) as (PayRow & { method?: string | null })[];
  const list = q ? all.filter((r) => [r.name, r.email, r.phone, r.note, r.provider_payment_id].some((x) => (x ?? "").toLowerCase().includes(q))) : all;
  const base = paylinksOn() ? `${siteOrigin()}/pay/${PAYLINK_SECRET}/` : "";
  return (
    <div className="grid gap-6">
      <header><h1 className="text-[24px] font-semibold tracking-tight">Payment links</h1>
        <p className="mt-1 text-[14px] text-stone-500">One-time payments from a private link. Type the amount at the end of the link: <code className="rounded bg-mist px-1">400-usd</code> or <code className="rounded bg-mist px-1">25000-inr</code>. Add <code className="rounded bg-mist px-1">?for=Website-audit&amp;name=Rahul</code> to show a note and a name.</p></header>

      {!paylinksOn() ? (
        <section className="card p-5 text-[14px] text-stone-600" data-testid="paylinks-off">Payment links are off. Add <b>PAYLINK_SECRET</b> (24+ random characters) to the Cloud Run environment to switch them on. {PAYLINK_DODO_PRODUCT ? "" : "For US-dollar links, also add PAYLINK_DODO_PRODUCT (your Dodo “Custom payment” product id)."}</section>
      ) : (
        <LinkMaker base={base} usdOn={Boolean(PAYLINK_DODO_PRODUCT)} limits={PAY_LIMITS} />
      )}

      <section className="card overflow-x-auto p-5">
        <form className="mb-3 flex gap-2"><input name="q" defaultValue={q} placeholder="Search name, email, note or payment id" className="h-10 w-full max-w-sm rounded-xl border border-line px-3 text-[14px]" /><button className="btn-ghost h-10 px-4 text-[13px]">Search</button></form>
        {list.length === 0 ? <p className="text-[14px] text-stone-500">No link payments yet.</p> : (
          <table className="w-full min-w-[760px] text-left text-[13px]" data-testid="paylink-list">
            <thead><tr className="border-b border-line text-[11px] uppercase tracking-wide text-stone-400"><th className="py-2">Status</th><th>Amount</th><th>Customer</th><th>For</th><th>Paid / created</th><th>Payment</th></tr></thead>
            <tbody>{list.map((r) => { const u = dash(r); return (
              <tr key={r.id} className="border-b border-line/70 align-top last:border-0">
                <td className="py-2.5"><span className={`rounded-full px-2 py-0.5 text-[12px] ${tone[r.status]}`}>{r.status}</span></td>
                <td className="py-2.5 font-medium">{fmt(r.amount, r.currency)}</td>
                <td className="py-2.5">{r.name}<span className="block text-stone-500">{r.email}{r.phone ? ` · ${r.phone}` : ""}</span></td>
                <td className="py-2.5 text-stone-600">{r.note ?? "—"}</td>
                <td className="py-2.5 text-stone-600">{when(r.paid_at ?? r.created_at)}</td>
                <td className="py-2.5">{u ? <a className="underline" href={u} target="_blank" rel="noreferrer">{r.provider === "razorpay" ? "Razorpay" : "Dodo"} ↗</a> : <span className="text-stone-400">{r.provider}</span>}{r.method ? <span className="block text-stone-500">{r.method}</span> : null}</td>
              </tr>); })}</tbody>
          </table>
        )}
        <p className="mt-3 text-[12px] text-stone-500">Refunds: open the payment in Razorpay or Dodo. To switch off every old link at once, change PAYLINK_SECRET in Cloud Run.</p>
      </section>
    </div>
  );
}
