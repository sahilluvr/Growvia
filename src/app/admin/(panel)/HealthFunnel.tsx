import { db } from "@/lib/admin/data";
import { Stat, ago } from "./ui";

/* Admin health + funnel (v087): counted only when this page is opened — no background job. Counts only, no money. */
const DAY = 86400_000;
const since = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const head = { count: "exact" as const, head: true };

export async function HealthCard() {
  const d = db();
  const w = since(7);
  type Res = { count?: number | null; data?: unknown };
  const safe = async (p: PromiseLike<unknown>, fb: Res): Promise<Res> => { try { return (await p) as Res; } catch { return fb; } };
  const [errors, hooks, failed, sent, bounces, complaints, paused, recent] = await Promise.all([
    safe(d.from("app_events").select("id", head).eq("name", "error").gte("created_at", w), { count: null }),
    safe(d.from("app_events").select("id", head).eq("name", "error").like("detail", "webhook:%").gte("created_at", w), { count: null }),
    safe(d.from("messages").select("id", head).eq("direction", "out").eq("status", "failed").gte("created_at", w), { count: null }),
    safe(d.from("messages").select("id", head).eq("direction", "out").not("sent_at", "is", null).gte("sent_at", w), { count: null }),
    safe(d.from("email_suppressions").select("email", head).eq("reason", "bounce").gte("created_at", w), { count: null }),
    safe(d.from("email_suppressions").select("email", head).eq("reason", "complaint").gte("created_at", w), { count: null }),
    safe(d.from("mailboxes").select("id", head).eq("health->>paused", "true"), { count: null }),
    safe(d.from("app_events").select("detail, created_at").eq("name", "error").order("created_at", { ascending: false }).limit(5), { data: null }),
  ]);
  const n = (x: Res) => x.count ?? 0;
  const bounceRate = n(sent) ? Math.round((n(bounces) / n(sent)) * 1000) / 10 : 0;
  const rows = ((recent as { data: { detail: string | null; created_at: string }[] | null }).data ?? []);
  return (
    <section className="card p-5" data-testid="admin-health">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-[16px] font-semibold">Health · last 7 days</h2><p className="text-[12px] text-stone-500">Counted now, when you opened this page.{process.env.SENTRY_DSN ? " Errors also go to Sentry." : " Add SENTRY_DSN to also send errors to Sentry."}</p></div>
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Stat label="Server errors" value={n(errors)} tone={n(errors) > 20 ? "bad" : n(errors) ? "warn" : "good"} />
        <Stat label="Failed webhooks" value={n(hooks)} tone={n(hooks) ? "bad" : "good"} sub="Payments retry by themselves" />
        <Stat label="Failed sends" value={n(failed)} tone={n(failed) > 50 ? "warn" : undefined} sub={`${n(sent)} emails sent`} />
        <Stat label="Bounces" value={n(bounces)} sub={`${bounceRate}% of sent`} tone={bounceRate > 3 ? "bad" : bounceRate > 2 ? "warn" : "good"} />
        <Stat label="Spam complaints" value={n(complaints)} tone={n(complaints) ? "bad" : "good"} />
        <Stat label="Paused mailboxes" value={n(paused)} tone={n(paused) ? "warn" : "good"} />
      </div>
      {rows.length > 0 && (
        <ul className="mt-4 grid gap-1 text-[12px] text-stone-600">
          {rows.map((r, i) => <li key={i} className="flex gap-3"><span className="w-20 shrink-0 text-stone-400">{ago(r.created_at)}</span><span className="truncate">{r.detail}</span></li>)}
        </ul>
      )}
    </section>
  );
}

const STEPS: [string, string][] = [["signup", "Signed up"], ["mailbox_connected", "Connected a mailbox"], ["campaign_launched", "Launched a campaign"], ["first_reply", "Got a first reply"]];

export async function FunnelCard() {
  const d = db();
  const from = since(30);
  const counts = await Promise.all(STEPS.map(([name]) => d.from("app_events").select("id", head).eq("name", name).gte("created_at", from).then((r) => r.count ?? 0, () => 0)));
  const subs = await d.from("subscriptions").select("plan, status, created_at, cancelled_at").then((r) => (r.data ?? []) as { plan: string; status: string; created_at: string; cancelled_at: string | null }[], () => []);
  const paidNew = subs.filter((s) => s.status === "active" && s.created_at >= from).length;
  const active: Record<string, number> = {}, cancelled: Record<string, number> = {};
  for (const s of subs) {
    if (s.status === "active") active[s.plan] = (active[s.plan] ?? 0) + 1;
    if (s.cancelled_at && s.cancelled_at >= from) cancelled[s.plan] = (cancelled[s.plan] ?? 0) + 1;
  }
  const steps = [...STEPS.map(([, l], i) => ({ label: l, n: counts[i] })), { label: "Became paying", n: paidNew }];
  const top = Math.max(1, steps[0].n);
  const fmt = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([p, k]) => `${p[0].toUpperCase()}${p.slice(1)} ${k}`).join(" · ") || "none";
  return (
    <section className="card p-5" data-testid="admin-funnel">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-[16px] font-semibold">Funnel · last 30 days</h2><p className="text-[12px] text-stone-500">Accounts reaching each step (recorded from v087 on). Counts only.</p></div>
      <ol className="mt-4 grid gap-2">
        {steps.map((s, i) => (
          <li key={s.label} className="grid grid-cols-[180px_1fr_90px] items-center gap-3 text-[13px]">
            <span>{s.label}</span>
            <span className="h-3 overflow-hidden rounded-full bg-mist"><span className="block h-full rounded-full bg-ink" style={{ width: `${Math.round((s.n / top) * 100)}%` }} /></span>
            <span className="text-right tabular-nums">{s.n}{i > 0 && steps[i - 1].n ? <span className="text-stone-400"> · {Math.round((s.n / steps[i - 1].n) * 100)}%</span> : null}</span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-[13px] text-stone-600">Paying now by plan: {fmt(active)}</p>
      <p className="mt-1 text-[13px] text-stone-600">Cancelled in 30 days: {fmt(cancelled)}</p>
    </section>
  );
}
