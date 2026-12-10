import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitor";

export const dynamic = "force-dynamic";

/** Crash pages in the browser report here (message + page only — no personal data). */
export async function POST(req: Request) {
  try {
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > 4000) return NextResponse.json({ ok: false }, { status: 413 });
    const b = (await req.json().catch(() => ({}))) as { message?: string; digest?: string; path?: string };
    const msg = String(b.message ?? "").slice(0, 300) || "Client error";
    const path = String(b.path ?? "").replace(/[?#].*$/, "").slice(0, 120);
    await captureError(new Error(msg), "client", { path, ...(b.digest ? { digest: String(b.digest).slice(0, 40) } : {}) });
  } catch { /* ignore */ }
  return NextResponse.json({ ok: true });
}
