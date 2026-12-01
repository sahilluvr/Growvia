import { NextResponse } from "next/server";
import { PROMO, promoActive } from "@/lib/billing/promo";

/* The flash banner asks here whether a promo is running (so env changes apply without a redeploy of the client). */
export const dynamic = "force-dynamic";
export function GET() {
  const active = promoActive();
  return NextResponse.json(active ? { active, code: PROMO.code, percent: PROMO.percent, end: PROMO.end, label: PROMO.label } : { active }, { headers: { "Cache-Control": "public, max-age=300" } });
}
