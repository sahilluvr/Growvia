"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Sparkles, X, Zap } from "lucide-react";

/* Black Friday flash banner (v080): floating, with a live countdown, one-tap copy of the code (with a confetti pop)
   and a dismiss that lasts for the browser session. Only shows while /api/promo says the promo is running. */

type P = { active: boolean; code?: string; percent?: number; end?: string; label?: string };
const pad = (n: number) => String(Math.max(0, n)).padStart(2, "0");

export function PromoBanner({ where = "site" }: { where?: "site" | "app" }) {
  const [p, setP] = useState<P | null>(null);
  const [left, setLeft] = useState(0);
  const [copied, setCopied] = useState(false);
  const [hidden, setHidden] = useState(true);
  const [burst, setBurst] = useState(0);

  useEffect(() => {
    try { if (sessionStorage.getItem("gv-promo-hide") === "1") return; } catch { /* storage blocked */ }
    fetch("/api/promo").then((r) => r.json()).then((d: P) => { if (d.active) { setP(d); setHidden(false); } }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!p?.end) return;
    const tick = () => setLeft(Math.max(0, Date.parse(p.end!) - Date.now()));
    tick(); const id = setInterval(tick, 1000); return () => clearInterval(id);
  }, [p?.end]);
  if (!p || hidden || !left) return null;

  const d = Math.floor(left / 86_400_000), h = Math.floor(left / 3_600_000) % 24, m = Math.floor(left / 60_000) % 60, s = Math.floor(left / 1000) % 60;
  const copy = async () => { try { await navigator.clipboard.writeText(p.code!); } catch { /* old browser */ } setCopied(true); setBurst((b) => b + 1); setTimeout(() => setCopied(false), 2200); };
  const close = () => { setHidden(true); try { sessionStorage.setItem("gv-promo-hide", "1"); } catch { /* ignore */ } };
  const cta = where === "app" ? "/app/billing#upgrade" : "/pricing";

  return (
    <div role="region" aria-label={`${p.label} offer`} style={{ ["--tx" as string]: where === "app" ? "0" : "-50%" }} className={`gv-promo fixed z-[60] ${where === "app" ? "bottom-4 right-4 max-w-[380px]" : "bottom-4 left-1/2 w-[min(94vw,760px)] -translate-x-1/2"}`} data-testid="promo-banner">
      <div className="relative overflow-hidden rounded-2xl bg-ink p-3 pr-10 text-white shadow-[0_20px_50px_-15px_rgba(11,13,12,.6)] ring-1 ring-white/10 sm:p-3.5 sm:pr-12">
        <span className="gv-promo-shine pointer-events-none absolute inset-0" aria-hidden />
        <div className={`relative flex flex-wrap items-center gap-x-4 gap-y-2 ${where === "app" ? "" : "sm:flex-nowrap"}`}>
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-lime text-ink"><Zap className="h-5 w-5" /></span>
            <div className="leading-tight"><p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-lime">{p.label} sale</p><p className="text-[15px] font-semibold">{p.percent}% off your first payment</p></div>
          </div>
          <button onClick={copy} className="group relative flex items-center gap-2 rounded-xl border border-dashed border-lime/70 bg-white/5 px-3 py-1.5 font-mono text-[14px] tracking-wider transition hover:bg-white/10" aria-label={`Copy code ${p.code}`}>
            {p.code}{copied ? <Check className="h-4 w-4 text-lime" /> : <Copy className="h-4 w-4 text-white/60 group-hover:text-white" />}
            {burst > 0 && <span key={burst} className="pointer-events-none absolute inset-0" aria-hidden>{Array.from({ length: 10 }, (_, i) => <span key={i} className="gv-confetti" style={{ ["--a" as string]: `${i * 36}deg`, background: i % 2 ? "#C5F23A" : "#8FD3FF" }} />)}</span>}
          </button>
          <div className="flex items-center gap-1 font-mono text-[13px] tabular-nums text-white/85" aria-label="Time left">
            {[[d, "d"], [h, "h"], [m, "m"], [s, "s"]].map(([v, u]) => <span key={u as string} className="rounded-md bg-white/10 px-1.5 py-0.5">{pad(v as number)}<span className="text-white/50">{u}</span></span>)}
          </div>
          <a href={cta} className="ml-auto inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl bg-lime px-3.5 text-[13px] font-semibold text-ink transition hover:brightness-95"><Sparkles className="h-4 w-4" /> {where === "app" ? "Upgrade" : "Claim offer"}</a>
        </div>
        <p className="relative mt-1.5 text-[11px] text-white/50">{copied ? "Copied! Paste it at checkout." : "New subscriptions only · applies to the first payment · renews at the regular price."}</p>
        <button onClick={close} className="absolute right-2.5 top-2.5 grid h-7 w-7 place-items-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white" aria-label="Dismiss offer"><X className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
