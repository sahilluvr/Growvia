import Link from "next/link";
import { MapPin } from "lucide-react";
import type { Business } from "@/lib/data/types";

/**
 * Campaign emails must carry the sender's postal address (US CAN-SPAM). Until the project has one, this asks for it;
 * campaigns keep sending for 14 days from the first send without it, then new sends wait.
 */
export function AddressBanner({ b, campaigns }: { b: Pick<Business, "mailing_address" | "address_asked_at" | "name">; campaigns: number }) {
  if (b.mailing_address?.trim() || !campaigns) return null;
  const until = b.address_asked_at ? new Date(Date.parse(b.address_asked_at) + 14 * 86_400_000) : null;
  const late = until ? until.getTime() < Date.now() : false;
  return (
    <div role="status" data-testid="address-banner" className={`mb-4 flex flex-col gap-3 rounded-2xl border p-5 sm:flex-row sm:items-center sm:justify-between ${late ? "border-red-200 bg-red-50 text-red-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
      <p className="flex items-start gap-2 text-[14px]"><MapPin className="mt-0.5 h-4 w-4 shrink-0" /><span><b>Add {b.name}&apos;s postal address.</b> US law requires it in marketing emails; we print it in small print above the unsubscribe link. {late ? "New campaign emails are waiting until you add it." : until ? `Campaigns keep sending until ${until.toLocaleDateString("en-US", { month: "short", day: "numeric" })} — after that, new sends wait for it.` : "Campaigns keep sending for 14 days, then wait for it."}</span></p>
      <Link href="/app/settings#address" className="btn-primary h-10 shrink-0 px-4 text-[14px]">Add address</Link>
    </div>
  );
}
