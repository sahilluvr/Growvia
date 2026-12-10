"use client";
import { auditCampaignAction } from "@/app/prospect-actions";
import { safe } from "@/lib/client/safe-action";
import { useCallback, useEffect, useState, useTransition } from "react";
import { useFormState } from "react-dom";
import { ArrowDown, ArrowUp, Clock, Pause, Play, Plus, Rocket, Trash2, UserPlus, Loader2, StopCircle, CheckCircle2, Sparkles, ScanSearch } from "lucide-react";
import { markUnsaved, useUnsavedCount } from "@/lib/client/unsaved";
import {
  addPersonToCampaignAction, deleteSequenceAction, deleteStepAction, enrollAction, launchSequenceAction, moveStepAction, personalizeCampaignAction, saveStepAction,
  setSequenceStatusAction, stopEnrollmentAction, updateSequenceAction,
} from "@/app/email-actions";
import { Field, Notice, Submit, inputCls } from "@/components/ui/Form";
import { EmailEditor } from "@/components/app/EmailEditor";
import { TIMEZONES } from "@/lib/booking";
import { fmtDate } from "@/lib/format";
import type { Sequence, Step } from "@/lib/email/types";

const STATUS: Record<string, string> = { draft: "bg-mist text-stone-600", active: "bg-ink text-lime", paused: "bg-amber-50 text-amber-700", completed: "bg-lime/25 text-lime-800" };

export function SequenceHeader({ seq, stats, hasMailbox }: { seq: Sequence; stats: [string, string][]; hasMailbox: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ error?: string; message?: string } | null>(null);
  const unsaved = useUnsavedCount();
  // Leaving the page with an edited-but-unsaved email would lose the edit: ask first.
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [unsaved]);
  const [terms, setTerms] = useState(false);
  const [agree, setAgree] = useState(false);
  const blocked = () => {
    if (!unsaved) return false;
    setMsg({ error: `You have ${unsaved === 1 ? "an email" : `${unsaved} emails`} with unsaved changes. Click “Save email” first, otherwise the old version would be sent.` });
    return true;
  };
  return (
    <div className="mb-6 mt-3">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[28px] font-semibold leading-tight tracking-tightest sm:text-[34px]">{seq.name}</h1>
            <span className={`rounded-full px-2.5 py-1 text-[12px] font-medium capitalize ${STATUS[seq.status]}`}>{seq.status}</span>
          </div>
          <p className="mt-1 text-[14px] text-stone-500">{seq.stop_on_reply ? "Stops for anyone who replies" : "Keeps sending after replies"} · sends {seq.send_start}:00–{seq.send_end}:00 {seq.timezone}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(seq.status === "draft" || seq.status === "completed") && (
            <button disabled={pending} onClick={() => { if (!blocked()) start(async () => { const r = await launchSequenceAction(seq.id); if (r?.data?.needsTerms) { setTerms(true); setMsg(null); } else setMsg(r ?? null); }); }} className="btn-primary h-10 px-5 text-[14px]">
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4 text-lime" />} {seq.status === "completed" ? "Relaunch" : "Launch campaign"}
            </button>
          )}
          <button disabled={pending} title="Writes one personal opening sentence per lead from their Google rating, website and notes" onClick={() => start(async () => { const r = await personalizeCampaignAction(seq.id); setMsg(r.ok ? { message: r.message } : { error: r.error }); })} className="btn-ghost h-10 px-4 text-[14px]" data-testid="personalize"><Sparkles className="h-4 w-4" /> Personalize first lines</button>
          <button disabled={pending} title="Audits each waiting lead's website (up to 8 a click) and adds the audit link to your first email" onClick={() => start(async () => { const r = await auditCampaignAction(seq.id); setMsg(r.ok ? { message: r.message ?? "Done." } : { error: r.error }); })} className="btn-ghost h-10 px-4 text-[14px]" data-testid="audit-campaign"><ScanSearch className="h-4 w-4" /> Add prospect audits</button>
          {seq.status === "active" && <button disabled={pending} onClick={() => start(() => setSequenceStatusAction(seq.id, "paused"))} className="btn-ghost h-10 px-4 text-[14px]"><Pause className="h-4 w-4" /> Pause</button>}
          {seq.status === "paused" && <button disabled={pending} onClick={() => { if (!blocked()) start(() => setSequenceStatusAction(seq.id, "active")); }} className="btn-primary h-10 px-4 text-[14px]"><Play className="h-4 w-4 text-lime" /> Resume</button>}
          <button onClick={() => { if (confirm(`Delete “${seq.name}”? Sent emails stay in your Inbox.`)) start(() => deleteSequenceAction(seq.id)); }} className="grid h-10 w-10 place-items-center rounded-full border border-line text-stone-400 hover:border-red-300 hover:text-red-600" aria-label="Delete campaign"><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>
      {!hasMailbox && <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[14px] text-amber-900">Choose a sending mailbox in <b>Settings</b> below (or connect one in Growvia Settings) before launching.</p>}
      {unsaved > 0 && <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[14px] text-amber-900" data-testid="unsaved-banner"><b>Unsaved changes.</b> Click “Save email” on the email you edited. Campaigns always send the last saved version.</p>}
      {terms && (
        <div role="dialog" aria-label="Before your first campaign" data-testid="outreach-terms" className="mt-3 grid gap-3 rounded-2xl border border-line bg-white p-5 text-[14px] text-stone-700 shadow-sm">
          <p className="font-semibold text-ink">Before your first campaign</p>
          <ul className="grid list-disc gap-1 pl-5">
            <li>I&apos;m emailing businesses about something relevant to them — not buying lists of personal emails or contacting consumers who didn&apos;t ask.</li>
            <li>I&apos;ll honour every opt-out. Growvia adds an unsubscribe link and my postal address to campaign emails and never emails people who opted out, bounced or complained.</li>
            <li>I&apos;ll follow the <a href="/acceptable-use" target="_blank" className="underline">acceptable use rules</a> and the anti-spam laws where I send (CAN-SPAM in the US, the UAE&apos;s data law, GDPR in Europe).</li>
          </ul>
          <label className="flex items-center gap-2"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="h-4 w-4 accent-ink" data-testid="terms-check" /> I agree</label>
          <div className="flex gap-2">
            <button disabled={!agree || pending} onClick={() => start(async () => { const r = await launchSequenceAction(seq.id, true); setTerms(false); setMsg(r ?? null); })} className="btn-primary h-10 px-5 text-[14px]" data-testid="terms-launch">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4 text-lime" />} Agree and launch</button>
            <button onClick={() => setTerms(false)} className="btn-ghost h-10 px-4 text-[14px]">Not now</button>
          </div>
        </div>
      )}
      {msg && <div className="mt-3"><Notice state={msg} /></div>}
      <div className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-6">
        {stats.map(([k, v]) => (
          <div key={k} className="card px-4 py-3"><div className="text-[12px] text-stone-500">{k}</div><div className="text-[22px] font-semibold tabular-nums">{v}</div></div>
        ))}
      </div>
    </div>
  );
}

export function StepsEditor({ sequenceId, steps, stats, businessName, live = false }: { sequenceId: string; steps: Step[]; stats: Record<string, { sent: number; opened: number; clicked: number }>; businessName: string; live?: boolean }) {
  const [adding, setAdding] = useState(false);
  const closeAdd = useCallback(() => setAdding(false), []);
  return (
    <div className="grid gap-3">
      {steps.map((s, i) => (
        <div key={s.id}>
          {i > 0 && (
            <div className="flex items-center gap-2 py-2 pl-6 text-[13px] text-stone-500"><Clock className="h-3.5 w-3.5" /> Wait {Number(s.wait_days)} day{Number(s.wait_days) === 1 ? "" : "s"} · only if they haven&apos;t replied</div>
          )}
          <StepCard step={s} index={i} total={steps.length} sequenceId={sequenceId} stat={stats[s.id]} businessName={businessName} live={live} />
        </div>
      ))}
      {adding ? (
        <StepCard step={null} index={steps.length} total={steps.length + 1} sequenceId={sequenceId} businessName={businessName} live={live} onDone={closeAdd} />
      ) : (
        <button onClick={() => setAdding(true)} className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-stone-400/60 p-5 text-[14px] text-stone-600 hover:border-ink hover:text-ink"><Plus className="h-4 w-4" /> Add follow-up email</button>
      )}
    </div>
  );
}

function StepCard({ step, index, total, sequenceId, stat, businessName, live, onDone }: { step: Step | null; index: number; total: number; sequenceId: string; stat?: { sent: number; opened: number; clicked: number }; businessName: string; live?: boolean; onDone?: () => void }) {
  const [open, setOpen] = useState(!step);
  const [state, action] = useFormState(safe(saveStepAction), undefined);
  const [pending, start] = useTransition();
  const [textDirty, setTextDirty] = useState(false);
  const [waitDirty, setWaitDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const key = step?.id ?? `new:${sequenceId}`;
  const dirty = open && (textDirty || waitDirty);
  useEffect(() => { markUnsaved(key, dirty); }, [key, dirty]);
  useEffect(() => () => markUnsaved(key, false), [key]);
  useEffect(() => {
    if (!state?.ok) return;
    setOpen(false); setTextDirty(false); setWaitDirty(false); setSavedAt(Date.now()); onDone?.();
  }, [state, onDone]);
  const close = () => {
    if (dirty && !confirm("Discard your changes to this email?")) return;
    setOpen(false); setTextDirty(false); setWaitDirty(false); onDone?.();
  };
  return (
    <article className="card p-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink text-[13px] font-semibold text-lime">{index + 1}</span>
          <div className="min-w-0">
            <div className="truncate text-[15px] font-medium">{step ? step.subject || "Reply in the same thread" : "New follow-up"}</div>
            {stat && <div className="text-[12px] text-stone-500">{stat.sent} sent · {stat.sent ? Math.round((stat.opened / stat.sent) * 100) : 0}% opened · {stat.clicked} clicks</div>}
          </div>
        </div>
        {step && (
          <div className="flex shrink-0 gap-1">
            <button disabled={index === 0 || pending} onClick={() => start(() => moveStepAction(step.id, sequenceId, -1))} className="grid h-8 w-8 place-items-center rounded-lg text-stone-500 hover:bg-mist disabled:opacity-30" aria-label="Move up"><ArrowUp className="h-4 w-4" /></button>
            <button disabled={index === total - 1 || pending} onClick={() => start(() => moveStepAction(step.id, sequenceId, 1))} className="grid h-8 w-8 place-items-center rounded-lg text-stone-500 hover:bg-mist disabled:opacity-30" aria-label="Move down"><ArrowDown className="h-4 w-4" /></button>
            <button onClick={() => (open ? close() : (setOpen(true), setSavedAt(null)))} className="btn-ghost h-8 px-3 text-[13px]">{open ? "Close" : "Edit"}</button>
            <button onClick={() => { if (confirm("Delete this email?")) start(() => deleteStepAction(step.id, sequenceId)); }} className="grid h-8 w-8 place-items-center rounded-lg text-stone-400 hover:bg-red-50 hover:text-red-600" aria-label="Delete email"><Trash2 className="h-4 w-4" /></button>
          </div>
        )}
      </header>
      {!open && step && <p className="mt-3 line-clamp-3 whitespace-pre-line pl-11 text-[14px] leading-relaxed text-stone-500">{step.body}</p>}
      {!open && savedAt && <p role="status" className="mt-2 flex items-center gap-1.5 pl-11 text-[13px] text-lime-800" data-testid="step-saved"><CheckCircle2 className="h-4 w-4" /> Saved.{live ? " Anyone who hasn't received this email yet will get this version." : " This is the version that will be sent."}</p>}
      {open && (
        <form action={action} className="mt-4 grid gap-3">
          {step && <input type="hidden" name="id" value={step.id} />}
          <input type="hidden" name="sequence_id" value={sequenceId} />
          {index > 0 && (
            <label className="flex items-center gap-2 text-[14px]">Send
              <input name="wait_days" type="number" min={0} max={90} step={0.5} defaultValue={step ? Number(step.wait_days) : 3} onChange={() => setWaitDirty(true)} className={`${inputCls} h-9 w-20`} />
              days after the previous email, if there&apos;s no reply
            </label>
          )}
          <EmailEditor subject={step?.subject ?? ""} body={step?.body ?? "Hi {{first_name}},\n\n\n\n{{sender_name}}"} businessName={businessName} allowEmptySubject={index > 0} ai={{ purpose: `email ${index + 1} of an automated campaign`, isFollowUp: index > 0 }}
            subjectPlaceholder={index > 0 ? "Leave blank to reply in the same thread (recommended)" : "Subject line"} onDirty={setTextDirty} />
          {index === 0 && (
            <label className="grid gap-1 text-[13px] text-stone-600" data-testid="subject-b">
              <span><b className="text-ink">A/B test (optional):</b> a second subject line. Half your leads get each; once each has gone to 25 people, the one with more opens and clicks is used for everyone else.</span>
              <input name="subject_b" defaultValue={step?.subject_b ?? ""} maxLength={200} placeholder="Subject line B" onChange={() => setWaitDirty(true)} className={`${inputCls} h-10`} />
              {step?.ab_winner && <span className="text-lime-800">Subject {step.ab_winner.toUpperCase()} won and is now sent to everyone.</span>}
            </label>
          )}
          {live && step && stat && stat.sent > 0 && <p className="text-[12px] text-stone-500">{stat.sent} {stat.sent === 1 ? "person has" : "people have"} already received this email; sent emails can&apos;t be changed. Your edit applies to everyone who hasn&apos;t got it yet.</p>}
          <Notice state={state?.error ? state : undefined} />
          <div className="flex gap-2"><Submit className="btn-primary h-9 px-4 text-[13px]" pendingText="Saving…">Save email</Submit>
            <button type="button" onClick={close} className="btn-ghost h-9 px-4 text-[13px]">Cancel</button></div>
        </form>
      )}
    </article>
  );
}

type Pick = { id: string; name: string; email: string; stage: string; tags: string[] };

export function EnrollPanel({ sequenceId, tags, reachable, pickable }: { sequenceId: string; tags: string[]; reachable: number; pickable: Pick[] }) {
  const [state, action] = useFormState(safe(enrollAction), undefined);
  const [addState, addAction] = useFormState(safe(addPersonToCampaignAction), undefined);
  const [mode, setMode] = useState<"pick" | "all" | "tag" | "stage" | "new">(pickable.length ? "pick" : "new");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const shown = pickable.filter((p) => !q.trim() || `${p.name} ${p.email} ${p.tags.join(" ")}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 300);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allShown = shown.length > 0 && shown.every((p) => sel.has(p.id));
  useEffect(() => { if (state?.ok) setSel(new Set()); }, [state]);
  const modes = [["pick", `Choose people${pickable.length ? ` (${pickable.length})` : ""}`], ["all", `All leads with email (${reachable})`], ["tag", "By tag"], ["stage", "By stage"], ["new", "Add by email"]] as const;
  return (
    <div className="card grid gap-4 p-5" data-testid="enroll-panel">
      <div className="flex items-center gap-2 text-[15px] font-medium"><UserPlus className="h-4 w-4 text-lime-700" /> Add leads to this campaign</div>
      <div className="flex flex-wrap gap-1.5">
        {modes.map(([k, l]) => (
          <button type="button" key={k} onClick={() => setMode(k)} aria-pressed={mode === k} className={`rounded-full border px-3 py-1.5 text-[13px] ${mode === k ? "border-ink bg-ink text-white" : "border-line bg-white text-stone-600"}`}>{l}</button>
        ))}
      </div>

      {mode === "new" ? (
        <form action={addAction} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <input type="hidden" name="sequence_id" value={sequenceId} />
          <Field label="Name"><input name="name" className={inputCls} placeholder="Anita Verma" autoComplete="off" /></Field>
          <Field label="Email"><input name="email" type="email" required className={inputCls} placeholder="anita@example.com" autoComplete="off" /></Field>
          <Submit className="btn-primary h-11 px-5 text-[14px]" pendingText="Adding…">Add to campaign</Submit>
          <div className="sm:col-span-3"><Notice state={addState} /></div>
          <p className="text-[12px] text-stone-400 sm:col-span-3">They&apos;re saved to Leads too. Have a list? <a href="/app/leads" className="underline">Import a CSV in Leads</a>, then come back and choose them.</p>
        </form>
      ) : (
        <form action={action} className="grid gap-4">
          <input type="hidden" name="sequence_id" value={sequenceId} />
          <input type="hidden" name="mode" value={mode === "pick" ? "ids" : mode} />
          {mode === "pick" && <input type="hidden" name="ids" value={[...sel].join(",")} />}
          {mode === "pick" && (pickable.length ? (
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or tag" aria-label="Search leads" className={`${inputCls} max-w-sm`} />
                <label className="flex items-center gap-1.5 text-[13px] text-stone-600"><input type="checkbox" checked={allShown} onChange={() => setSel((s) => { const n = new Set(s); shown.forEach((p) => (allShown ? n.delete(p.id) : n.add(p.id))); return n; })} /> Select all{q ? " shown" : ""}</label>
                <span className="text-[12px] text-stone-500">{sel.size} selected</span>
              </div>
              <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line">
                {shown.map((p) => (
                  <li key={p.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-[14px] hover:bg-mist/60">
                      <input type="checkbox" checked={sel.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Select ${p.name}`} />
                      <span className="min-w-0 flex-1 truncate"><b className="font-medium">{p.name}</b> <span className="text-stone-500">· {p.email}</span></span>
                      <span className="hidden shrink-0 rounded-full bg-mist px-2 py-0.5 text-[11px] capitalize text-stone-600 sm:inline">{p.stage}</span>
                    </label>
                  </li>
                ))}
                {!shown.length && <li className="px-3 py-4 text-center text-[13px] text-stone-500">No one matches “{q}”.</li>}
              </ul>
            </div>
          ) : <p className="text-[13px] text-stone-500">Everyone with an email in this project is already in this campaign — or there are no leads yet. Use <b>Add by email</b>, or add leads in <a href="/app/leads" className="underline">Leads</a> (one by one or CSV import).</p>)}
          {mode === "tag" && (tags.length ? (
            <select name="tag" className={`${inputCls} max-w-xs`}>{tags.map((t) => <option key={t}>{t}</option>)}</select>
          ) : <p className="text-[13px] text-stone-500">No tags yet — add tags to leads (or tag them when importing a CSV).</p>)}
          {mode === "stage" && (
            <div className="flex flex-wrap gap-3 text-[14px]">{["new", "contacted", "qualified", "won", "lost"].map((st) => <label key={st} className="flex items-center gap-1.5 capitalize"><input type="checkbox" name="stages" value={st} defaultChecked={st === "new"} /> {st}</label>)}</div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Submit className="btn-primary h-10 px-5 text-[14px] disabled:opacity-50" pendingText="Adding…">{mode === "pick" ? `Add ${sel.size || ""} selected`.replace("  ", " ") : "Add leads"}</Submit>
            <span className="text-[12px] text-stone-400">Unsubscribed and bounced addresses are skipped. If the campaign is live, the first email goes out right away (within your sending hours).</span>
          </div>
          <Notice state={mode === "pick" && !sel.size && state?.error ? { error: "Tick at least one person." } : state} />
        </form>
      )}
    </div>
  );
}

const PSTATUS: Record<string, string> = { active: "bg-sky-50 text-sky-700", replied: "bg-lime/25 text-lime-800", completed: "bg-mist text-stone-600", unsubscribed: "bg-stone-100 text-stone-500", bounced: "bg-red-50 text-red-700", failed: "bg-red-50 text-red-700", stopped: "bg-stone-100 text-stone-500" };

export function PeopleTable({ people }: { people: { id: string; status: string; step_index: number; next_run_at: string; last_error: string | null; leads: { name: string; email: string | null } | null }[] }) {
  const [pending, start] = useTransition();
  if (!people.length) return <p className="rounded-xl border border-dashed border-line p-6 text-center text-[14px] text-stone-500">No leads in this campaign yet.</p>;
  return (
    <div className="card overflow-hidden">
      <ul className="divide-y divide-line">
        {people.map((p) => (
          <li key={p.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-medium">{p.leads?.name} <span className="font-normal text-stone-500">· {p.leads?.email}</span></div>
              <div className="text-[12px] text-stone-500">
                {p.status === "active" ? `Next: email ${p.step_index + 1} · ${fmtDate(p.next_run_at)}` : `Emails sent: ${p.step_index}`}
                {p.last_error && <span className="text-amber-700"> · {p.last_error}</span>}
              </div>
            </div>
            <span className={`w-fit rounded-full px-2.5 py-0.5 text-[12px] font-medium capitalize ${PSTATUS[p.status] ?? ""}`}>{p.status}</span>
            {p.status === "active" && <button disabled={pending} onClick={() => start(() => stopEnrollmentAction(p.id))} className="inline-flex items-center gap-1 text-[12px] text-stone-500 hover:text-red-600"><StopCircle className="h-3.5 w-3.5" /> Stop</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function SettingsForm({ seq, mailboxes }: { seq: Sequence; mailboxes: { id: string; from_name: string; from_email: string }[] }) {
  const [state, action] = useFormState(safe(updateSequenceAction), undefined);
  return (
    <form action={action} className="card grid max-w-3xl gap-5 p-5 sm:p-6">
      <input type="hidden" name="id" value={seq.id} />
      <Field label="Campaign name"><input name="name" defaultValue={seq.name} className={inputCls} maxLength={100} /></Field>
      <Field label="Send from">
        <select name="mailbox_id" defaultValue={seq.mailbox_id ?? ""} className={inputCls}>
          <option value="">— Choose a mailbox —</option>
          {mailboxes.map((m) => <option key={m.id} value={m.id}>{m.from_name} &lt;{m.from_email}&gt;</option>)}
        </select>
      </Field>
      <fieldset>
        <legend className="text-[13px] font-medium">Sending days</legend>
        <div className="mt-2 flex flex-wrap gap-3 text-[14px]">{DAYS.map((d, i) => <label key={d} className="flex items-center gap-1.5"><input type="checkbox" name="send_days" value={i} defaultChecked={seq.send_days.includes(i)} /> {d}</label>)}</div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="From hour"><input name="send_start" type="number" min={0} max={23} defaultValue={seq.send_start} className={inputCls} /></Field>
        <Field label="Until hour"><input name="send_end" type="number" min={1} max={24} defaultValue={seq.send_end} className={inputCls} /></Field>
        <Field label="Time zone"><select name="timezone" defaultValue={seq.timezone} className={inputCls}>{TIMEZONES.map((t) => <option key={t}>{t}</option>)}</select></Field>
      </div>
      <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" name="stop_on_reply" defaultChecked={seq.stop_on_reply} /> Stop emailing someone as soon as they reply (recommended)</label>
      <Notice state={state} />
      <div><Submit className="btn-primary h-10 px-5 text-[14px]" pendingText="Saving…">Save settings</Submit></div>
    </form>
  );
}
