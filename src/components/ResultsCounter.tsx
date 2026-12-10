import { unstable_cache } from "next/cache";
import { adminClient } from "@/lib/server/admin";

/** Real totals across Growvia, worked out at most once a day (no background job). Hidden until the numbers are meaningful. */
const totals = unstable_cache(async () => {
  const db = adminClient();
  if (!db) return null;
  try {
    const [finds, sent, replies] = await Promise.all([
      db.from("lead_finds").select("found").limit(100000),
      db.from("messages").select("id", { count: "exact", head: true }).eq("direction", "out").not("sent_at", "is", null),
      db.from("messages").select("id", { count: "exact", head: true }).eq("direction", "in"),
    ]);
    const leads = ((finds.data ?? []) as { found: number }[]).reduce((s, r) => s + (r.found || 0), 0);
    return { leads, sent: sent.count ?? 0, replies: replies.count ?? 0 };
  } catch { return null; }
}, ["results-counter"], { revalidate: 86400 });

const round = (n: number) => (n >= 10000 ? `${Math.floor(n / 1000).toLocaleString("en-US")}k+` : n >= 1000 ? `${(Math.floor(n / 100) / 10).toLocaleString("en-US")}k+` : `${n.toLocaleString("en-US")}+`);

export async function ResultsCounter() {
  const t = await totals();
  if (!t || (t.leads < 200 && t.sent < 500)) return null;
  const items: [string, string][] = [[round(t.leads), "businesses found with the lead finder"], [round(t.sent), "emails sent from customers' own mailboxes"], ...(t.replies >= 100 ? [[round(t.replies), "replies landed in Growvia inboxes"] as [string, string]] : [])];
  return (
    <section className="py-10" aria-label="Growvia in numbers" data-testid="results-counter">
      <div className="container-x">
        <div className="card grid gap-6 p-6 text-center sm:grid-cols-3 sm:p-8">
          {items.map(([n, l]) => <div key={l}><p className="text-[34px] font-semibold tracking-tightest">{n}</p><p className="mt-1 text-[14px] text-stone-500">{l}</p></div>)}
        </div>
      </div>
    </section>
  );
}
