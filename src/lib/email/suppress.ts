import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * Suppression list (v087): addresses this account must never email again from a campaign or broadcast —
 * unsubscribed, bounced or complained. It covers every project, list and campaign of the account, so the same
 * person added again under a new lead is still protected. Replies in the inbox are not blocked.
 */
export type SuppressReason = "unsubscribe" | "bounce" | "complaint" | "manual";
const norm = (e: string) => e.trim().toLowerCase();

export async function suppress(db: SupabaseClient, ownerId: string, email: string | null | undefined, reason: SuppressReason) {
  if (!email || !ownerId) return;
  const e = norm(email);
  await db.from("email_suppressions").upsert({ owner_id: ownerId, email: e, reason }, { onConflict: "owner_id,email", ignoreDuplicates: true });
  // Every lead with this address in the account: mark it and stop their running campaigns.
  const { data: leads } = await db.from("leads").select("id").eq("owner_id", ownerId).ilike("email", e.replace(/[%_\\]/g, "\\$&"));
  const ids = (leads ?? []).map((l) => l.id as string);
  if (!ids.length) return;
  const patch = reason === "bounce" ? { email_status: "bounced" } : { unsubscribed: true };
  await Promise.all([
    db.from("leads").update(patch).in("id", ids),
    db.from("enrollments").update({ status: reason === "bounce" ? "bounced" : "unsubscribed" }).in("lead_id", ids).eq("status", "active"),
  ]);
}

/** The reason this address is suppressed for this account, or null. */
export async function suppressedWhy(db: SupabaseClient, ownerId: string, email: string | null | undefined): Promise<SuppressReason | null> {
  if (!email) return null;
  const { data } = await db.from("email_suppressions").select("reason").eq("owner_id", ownerId).eq("email", norm(email)).maybeSingle();
  return (data?.reason as SuppressReason | undefined) ?? null;
}

export const SUPPRESS_TEXT: Record<SuppressReason, string> = {
  unsubscribe: "unsubscribed from your emails",
  bounce: "bounced before",
  complaint: "marked your email as spam",
  manual: "is on your do-not-email list",
};
