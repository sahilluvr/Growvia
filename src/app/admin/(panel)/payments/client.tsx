"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** Builds a link from amount + currency + optional note/name and copies it. Nothing is saved until the customer pays. */
export function LinkMaker({ base, usdOn, limits }: { base: string; usdOn: boolean; limits: Record<"USD" | "INR", { min: number; max: number }> }) {
  const [amount, setAmount] = useState("");
  const [cur, setCur] = useState<"usd" | "inr">(usdOn ? "usd" : "inr");
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [copied, setCopied] = useState(false);
  const n = Number(amount.replace(/,/g, ""));
  const lim = limits[cur === "usd" ? "USD" : "INR"];
  const valid = Number.isFinite(n) && n >= lim.min && n <= lim.max;
  const qs = [note && `for=${encodeURIComponent(note.trim().replace(/\s+/g, "-"))}`, name && `name=${encodeURIComponent(name.trim())}`].filter(Boolean).join("&");
  const url = valid ? `${base}${n}-${cur}${qs ? `?${qs}` : ""}` : "";
  const cls = "h-10 rounded-xl border border-line px-3 text-[14px]";
  return (
    <section className="card grid gap-3 p-5" data-testid="link-maker">
      <h2 className="text-[16px] font-semibold">Make a link</h2>
      <div className="flex flex-wrap gap-2">
        <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="Amount, e.g. 400" aria-label="Amount" className={`${cls} w-40`} />
        <select value={cur} onChange={(e) => setCur(e.target.value as "usd" | "inr")} aria-label="Currency" className={cls}>
          <option value="usd" disabled={!usdOn}>USD (card){usdOn ? "" : " — needs PAYLINK_DODO_PRODUCT"}</option>
          <option value="inr">INR (UPI, cards)</option>
        </select>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="For (optional)" aria-label="What it's for" className={`${cls} w-52`} />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Client name (optional)" aria-label="Client name" className={`${cls} w-48`} />
      </div>
      {amount && !valid && <p className="text-[13px] text-red-700">Between {lim.min.toLocaleString()} and {lim.max.toLocaleString()} {cur.toUpperCase()}.</p>}
      {url && <div className="flex flex-wrap items-center gap-2"><code className="break-all rounded-lg bg-mist px-2 py-1.5 text-[12px]" data-testid="made-link">{url}</code>
        <button type="button" onClick={async () => { await navigator.clipboard.writeText(url).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className="btn-primary h-9 px-3 text-[13px]">{copied ? <><Check className="h-4 w-4" /> Copied</> : <><Copy className="h-4 w-4" /> Copy link</>}</button>
        <a href={url} target="_blank" rel="noreferrer" className="btn-ghost h-9 px-3 text-[13px]">Open</a></div>}
      <p className="text-[12px] text-stone-500">Or type it by hand: <code className="break-all">{base}AMOUNT-usd</code> / <code>…-inr</code>.</p>
    </section>
  );
}
