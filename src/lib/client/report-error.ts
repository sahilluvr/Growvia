/** Sends a crash to /api/health/client-error once per page load (message, digest and path only). */
let sent = false;
export function reportClientError(error: Error & { digest?: string }) {
  if (sent || typeof window === "undefined") return;
  sent = true;
  try {
    void fetch("/api/health/client-error", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true, body: JSON.stringify({ message: error?.message ?? "", digest: error?.digest ?? "", path: location.pathname }) }).catch(() => null);
  } catch { /* ignore */ }
}
