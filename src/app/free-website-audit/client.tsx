"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Globe2, Loader2 } from "lucide-react";
import { freeAuditAction } from "@/app/prospect-actions";

export function FreeAuditForm() {
  const router = useRouter();
  const [site, setSite] = useState("");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    start(async () => {
      const r = await freeAuditAction(site);
      if (r.ok) router.push(r.data.url); else setErr(r.error);
    });
  };
  return (
    <div>
      <form onSubmit={go} className="gv-glass flex flex-col gap-2 rounded-2xl p-2 sm:flex-row sm:items-center" data-testid="free-audit">
        <label className="flex flex-1 items-center gap-2 px-3">
          <Globe2 className="h-5 w-5 shrink-0 text-stone-400" />
          <span className="sr-only">Website</span>
          <input value={site} onChange={(e) => setSite(e.target.value)} required inputMode="url" autoComplete="url" placeholder="yourbusiness.com" className="h-12 w-full bg-transparent text-[16px] outline-none placeholder:text-stone-400" />
        </label>
        <button type="submit" disabled={pending} className="btn-primary h-12 shrink-0 px-6 text-[15px]">
          {pending ? <><Loader2 className="h-4 w-4 animate-spin" /> Checking… about 30s</> : <>Audit this website <ArrowRight className="h-4 w-4" /></>}
        </button>
      </form>
      {err && <p className="mt-3 text-[14px] text-red-600" role="alert">{err} {/sign up/i.test(err) && <Link href="/signup" className="font-medium underline">Sign up free</Link>}</p>}
    </div>
  );
}
