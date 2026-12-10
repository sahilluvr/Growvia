import { adminClient } from "@/lib/server/admin";

/** Funnel milestones for the admin funnel card. Milestones are recorded once per account (a unique index ignores repeats). */
export type EventName = "signup" | "mailbox_connected" | "campaign_launched" | "first_reply" | "paid" | "cancelled" | "error";

/** Best effort: never throws, never slows the user down for long. */
export async function track(ownerId: string | null | undefined, name: EventName, detail?: string) {
  try {
    const db = adminClient();
    if (!db) return;
    await db.from("app_events").insert({ owner_id: ownerId ?? null, name, detail: detail ? String(detail).slice(0, 300) : null });
  } catch { /* ignore */ }
}
