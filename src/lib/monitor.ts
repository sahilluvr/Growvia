import { randomUUID } from "node:crypto";
import { track } from "@/lib/events";

/* Error tracking (v087). Every caught server error is counted for the admin health card, and — when SENTRY_DSN is set —
   sent to Sentry (free tier) with a plain HTTP call: no SDK, no background process. Without SENTRY_DSN it only counts. */

const DSN = (process.env.SENTRY_DSN ?? "").trim();
let windowStart = 0, sentInWindow = 0;
const MAX_PER_MIN = 20; // per server instance, so a loop can't flood Sentry or the database

export function parseDsn(dsn: string): { url: string; key: string } | null {
  const m = dsn.match(/^(https?):\/\/([^@:/]+)(?::[^@]*)?@([^/]+)\/(?:(.*)\/)?(\d+)$/);
  if (!m) return null;
  const [, proto, key, host, path, project] = m;
  return { url: `${proto}://${host}/${path ? `${path}/` : ""}api/${project}/envelope/`, key };
}

/** Never throws. `where` is a short label like "action", "webhook:dodo" or "client". */
export async function captureError(e: unknown, where: string, extra?: Record<string, string>) {
  try {
    const now = Date.now();
    if (now - windowStart > 60_000) { windowStart = now; sentInWindow = 0; }
    if (++sentInWindow > MAX_PER_MIN) return;
    const err = e instanceof Error ? e : new Error(typeof e === "string" ? e : "Unknown error");
    await track(null, "error", `${where}: ${err.message}`.slice(0, 300));
    const d = DSN ? parseDsn(DSN) : null;
    if (!d) return;
    const id = randomUUID().replace(/-/g, "");
    const event = {
      event_id: id, timestamp: now / 1000, platform: "node", level: "error", logger: where,
      environment: process.env.NODE_ENV ?? "production", release: process.env.K_REVISION ?? undefined, server_name: undefined,
      tags: { where, ...(extra ?? {}) },
      exception: { values: [{ type: err.name, value: err.message.slice(0, 1000), stacktrace: err.stack ? { frames: err.stack.split("\n").slice(1, 30).reverse().map((l) => ({ function: l.trim().slice(0, 200) })) } : undefined }] },
    };
    const body = `${JSON.stringify({ event_id: id, sent_at: new Date().toISOString() })}\n${JSON.stringify({ type: "event" })}\n${JSON.stringify(event)}`;
    await fetch(d.url, {
      method: "POST", body, cache: "no-store", signal: AbortSignal.timeout(3000),
      headers: { "Content-Type": "application/x-sentry-envelope", "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${d.key}, sentry_client=growvia/1.0` },
    }).catch(() => null);
  } catch { /* ignore */ }
}
