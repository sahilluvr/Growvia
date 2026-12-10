import Link from "next/link";
import { ArrowRight, CheckCircle2, CircleDashed } from "lucide-react";

export type FirstClientsState = { mailbox: boolean; leads: number; campaign: boolean; launched: boolean; campaignId: string | null };

/** Home, first run: the four steps to a first client. Hidden once a campaign has been launched. */
export function FirstClients({ s }: { s: FirstClientsState }) {
  if (s.launched) return null;
  const steps = [
    { done: s.mailbox, title: "Connect your mailbox", why: "Emails go from your own address, with warm-up on so they land in the inbox.", href: "/app/integrations#email", cta: "Connect" },
    { done: s.leads >= 20, title: "Find 20 businesses to reach", why: s.leads ? `${s.leads} so far — pick who and where, Growvia finds their emails.` : "Pick who and where — Growvia finds them on Google Maps with their emails.", href: "/app/leads/find", cta: "Find leads" },
    { done: s.campaign, title: "Let AI write the campaign", why: "Saving leads from the finder writes it for you. Add prospect audits for a real reason to write.", href: s.campaignId ? `/app/email/${s.campaignId}` : "/app/email", cta: s.campaignId ? "Review" : "Create" },
    { done: false, title: "Launch to your first 10", why: "Start small, read the replies, then send to the rest.", href: s.campaignId ? `/app/email/${s.campaignId}` : "/app/email", cta: "Launch" },
  ];
  const next = steps.findIndex((x) => !x.done);
  return (
    <section className="card mt-4 p-5 sm:p-6" data-testid="first-clients">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[18px] font-semibold tracking-tight">Your first clients in four steps</h2>
        <span className="text-[13px] tabular-nums text-stone-500">{steps.filter((x) => x.done).length} of 4</span>
      </div>
      <ol className="mt-4 grid gap-2 md:grid-cols-4">
        {steps.map((x, i) => (
          <li key={x.title} className={`flex flex-col rounded-2xl border p-4 ${i === next ? "border-ink bg-white shadow-card" : "border-line bg-paper/60"}`}>
            <p className="flex items-center gap-2 text-[14px] font-medium">{x.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-lime-700" /> : <CircleDashed className="h-4 w-4 shrink-0 text-stone-400" />} {i + 1}. {x.title}</p>
            <p className="mt-1 flex-1 text-[13px] text-stone-500">{x.why}</p>
            {!x.done && <Link href={x.href} className={`mt-3 inline-flex items-center gap-1 self-start text-[13px] font-medium ${i === next ? "btn-primary h-9 px-3" : "text-stone-600 underline"}`}>{x.cta} {i === next && <ArrowRight className="h-3.5 w-3.5" />}</Link>}
          </li>
        ))}
      </ol>
    </section>
  );
}
