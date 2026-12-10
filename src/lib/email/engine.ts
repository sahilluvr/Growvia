import { emailAllowance, nextMonthStart, takeEmail } from "@/lib/billing/plan";
import { track } from "@/lib/events";
import { AB_MIN, pickWinner } from "./ab";
export { AB_MIN, pickWinner };
import "server-only";
import { randomUUID } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { simpleParser, type ParsedMail } from "mailparser";
import { buildEmail, leadVars, personalize } from "./render";
import { credsOf, friendlyMailError, imapClient, sendMail } from "./transport";
import type { Enrollment, Mailbox, Message, Sequence, Step } from "./types";
import { effectiveLimit, type MailboxH } from "../health/email";
import { guardMailbox } from "../health/jobs";
import { notifyReply } from "../notify";
import { mailboxForProject } from "./pick";
import { SUPPRESS_TEXT, suppress, suppressedWhy } from "./suppress";
import { classifyReply } from "./classify";
import { pauseMailbox } from "../health/jobs";

/**
 * The email engine. Every function takes a Supabase client:
 *  - the signed-in user's client (RLS-scoped) when triggered from the app, or
 *  - the service-role client when run by the scheduler for all accounts.
 * All inserts set owner_id explicitly so both work.
 */

type Db = SupabaseClient;
/** {{audit_link}} and {{audit_finding}} from the lead's prospect audit, if one was made. */
function auditVars(meta?: Record<string, unknown> | null): { audit_link: string; audit_finding: string } {
  const a = (meta?.audit ?? null) as { url?: string; headline?: string } | null;
  const finding = (a?.headline ?? "").split(" — ")[0].trim();
  return { audit_link: a?.url ?? "", audit_finding: finding ? finding.charAt(0).toLowerCase() + finding.slice(1) : "" };
}
type LeadRow = { id: string; owner_id: string; business_id?: string | null; name: string; email: string | null; company: string | null; stage: string; unsubscribed: boolean; email_status: string; timezone?: string | null; icebreaker?: string | null; meta?: Record<string, unknown> | null };

const nowIso = () => new Date().toISOString();
const DAY = 86_400_000;

export type SendContext = { siteUrl: string; businessName: string; city?: string | null; bookingLink?: string | null };

async function ctxFor(db: Db, ownerId: string, siteUrl: string): Promise<SendContext> {
  const [{ data: b }, { data: bp }] = await Promise.all([
    db.from("businesses").select("name, city").eq("owner_id", ownerId).order("created_at").limit(1).maybeSingle(),
    db.from("booking_pages").select("slug, active").eq("owner_id", ownerId).maybeSingle(),
  ]);
  return { siteUrl, businessName: b?.name ?? "", city: b?.city ?? null, bookingLink: bp?.active ? `${siteUrl}/book/${bp.slug}` : null };
}

async function activity(db: Db, ownerId: string, agent: string, text: string, tag: string) {
  await db.from("activity").insert({ owner_id: ownerId, agent, text, tag });
}

function domainOf(email: string) {
  return email.split("@")[1]?.toLowerCase() || "growvia.local";
}

/* ───────────────────────── Sending ───────────────────────── */

export type SendInput = {
  ownerId: string;
  mailbox: Mailbox;
  lead: LeadRow;
  subject: string;
  body: string;
  threadId?: string | null;
  sequenceId?: string | null;
  stepId?: string | null;
  scheduledAt?: string | null; // future → queue instead of sending
  ctx: SendContext;
  /** A reply in the inbox — never blocked by the monthly allowance. */
  isReply?: boolean;
  senderName?: string;
  /** A/B test variant of the subject line ("a" or "b"). */
  variant?: "a" | "b" | null;
};

export type SendResult = { ok: true; messageId: string; threadId: string; scheduled?: boolean } | { ok: false; error: string; bounced?: boolean; threadId?: string; limit?: boolean; suppressed?: boolean };

export async function sendToLead(db: Db, input: SendInput): Promise<SendResult> {
  // Single gate for every outgoing email (campaigns, broadcasts, compose, inbox replies, scheduled sends):
  // the lead's project decides the mailbox, so one project can never send from another project's address.
  const pick = await mailboxForProject(db as never, (input.lead as { business_id?: string | null }).business_id, input.mailbox);
  if (!pick.ok) return { ok: false, error: pick.error };
  const i: SendInput = pick.mailbox.id === input.mailbox?.id ? input : { ...input, mailbox: pick.mailbox, senderName: undefined };
  const { lead, mailbox } = i;
  if (!lead.email) return { ok: false, error: "This lead has no email address." };
  if (lead.unsubscribed) return { ok: false, error: `${lead.name} unsubscribed from your emails.` };
  if (lead.email_status === "bounced") return { ok: false, error: `${lead.email} bounced before — fix the address first.`, bounced: true };
  if (lead.email_status === "invalid") return { ok: false, error: `${lead.email} can't receive email (the address or its domain doesn't exist) — fix it on the lead first.`, bounced: true };
  if (!i.isReply) {
    // Account-wide do-not-email list (unsubscribed, bounced, complained) — checked before anything else goes out.
    const why = await suppressedWhy(db, i.ownerId, lead.email).catch(() => null);
    if (why) return { ok: false, error: `${lead.email} ${SUPPRESS_TEXT[why]} — not sent.`, suppressed: true, bounced: why === "bounce" };
    const over = await takeEmail(i.ownerId, db);
    if (over) return { ok: false, error: over, limit: true };
  }

  const vars = leadVars(lead, {
    business_name: i.ctx.businessName,
    sender_name: i.senderName || mailbox.from_name,
    booking_link: i.ctx.bookingLink ?? "",
    city: i.ctx.city ?? "",
    first_line: lead.icebreaker ?? "",
    ...auditVars(lead.meta),
  });
  const subject = personalize(i.subject, vars).trim() || "(no subject)";
  const body = personalize(i.body, vars);

  // Thread: continue an existing conversation or start a new one.
  let threadId: string;
  if (i.threadId) threadId = i.threadId;
  else {
    const { data: t, error } = await db.from("threads").insert({ owner_id: i.ownerId, lead_id: lead.id, subject: subject.replace(/^re:\s*/i, "") }).select("id").single();
    if (error || !t) return { ok: false, error: error?.message ?? "Couldn't start a conversation" };
    threadId = t.id as string;
  }

  const id = randomUUID();
  const headerId = `<${id}@${domainOf(mailbox.from_email)}>`;
  const scheduled = i.scheduledAt && new Date(i.scheduledAt).getTime() > Date.now() + 30_000;
  const { error: insErr } = await db.from("messages").insert({
    id, owner_id: i.ownerId, thread_id: threadId, lead_id: lead.id, direction: "out",
    from_email: mailbox.from_email, to_email: lead.email, subject, body_text: body, message_id: headerId,
    status: scheduled ? "scheduled" : "sending", scheduled_at: scheduled ? i.scheduledAt : null,
    sequence_id: i.sequenceId ?? null, step_id: i.stepId ?? null, mailbox_id: mailbox.id, ...(i.variant ? { variant: i.variant } : {}),
  });
  if (insErr) return { ok: false, error: insErr.message, threadId };
  if (scheduled) return { ok: true, messageId: id, threadId, scheduled: true };

  const r = await deliver(db, id, mailbox, lead, i.ctx.siteUrl);
  return r.ok ? { ok: true, messageId: id, threadId } : { ok: false, error: r.error, bounced: r.bounced, threadId };
}

/** Sends a stored message row (status sending). */
async function deliver(db: Db, id: string, mailbox: Mailbox, lead: LeadRow, siteUrl: string): Promise<{ ok: true } | { ok: false; error: string; bounced?: boolean }> {
  const { data: m } = await db.from("messages").select("*").eq("id", id).single<Message>();
  if (!m) return { ok: false, error: "Message not found" };
  // References for proper threading in the recipient's mail app.
  const { data: prior } = await db.from("messages").select("message_id").eq("thread_id", m.thread_id).neq("id", id).order("created_at", { ascending: true }).limit(20);
  const refs = (prior ?? []).map((p) => p.message_id).filter(Boolean) as string[];
  // Campaign emails carry the sender's business name and postal address above the unsubscribe link.
  let address: string | null = null;
  if (m.sequence_id && lead.business_id) {
    const { data: b } = await db.from("businesses").select("name, mailing_address").eq("id", lead.business_id).maybeSingle<{ name: string | null; mailing_address: string | null }>();
    address = b?.mailing_address?.trim() ? `${b.name ? `${b.name} · ` : ""}${b.mailing_address.trim()}` : null;
  }
  const { text, html, oneClickUrl } = buildEmail({ body: m.body_text ?? "", signature: mailbox.signature, messageId: id, siteUrl, track: true, unsubscribe: Boolean(m.sequence_id), address });
  try {
    await sendMail(credsOf(mailbox), {
      from: { name: mailbox.from_name, address: mailbox.from_email },
      to: lead.email!,
      subject: m.subject ?? "",
      text,
      html,
      messageId: m.message_id!,
      inReplyTo: refs.at(-1) ?? null,
      references: refs,
      listUnsubscribe: m.sequence_id ? oneClickUrl : undefined,
    });
  } catch (e) {
    const msg = friendlyMailError(e);
    const bounced = /\b55[0-4]\b|user unknown|no such user|does not exist|recipient.*rejected/i.test(e instanceof Error ? e.message : "");
    await db.from("messages").update({ status: "failed", error: msg, ...(bounced ? { bounced_at: nowIso() } : {}) }).eq("id", id);
    if (bounced) await db.from("leads").update({ email_status: "bounced" }).eq("id", lead.id);
    if (bounced) await suppress(db, lead.owner_id, lead.email, "bounce").catch(() => null);
    return { ok: false, error: msg, bounced };
  }
  const t = nowIso();
  await Promise.all([
    db.from("messages").update({ status: "sent", sent_at: t, body_html: html }).eq("id", id),
    db.from("threads").update({ last_message_at: t }).eq("id", m.thread_id),
    db.from("leads").update({ last_contacted_at: t, ...(lead.stage === "new" ? { stage: "contacted" } : {}) }).eq("id", lead.id),
  ]);
  return { ok: true };
}

/* ───────────────────────── Send windows ───────────────────────── */

function localParts(d: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", hour12: false });
  const parts = Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value]));
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { dow, hour: Number(parts.hour) % 24 };
}

export function inWindow(d: Date, s: Pick<Sequence, "send_days" | "send_start" | "send_end" | "timezone">) {
  const { dow, hour } = localParts(d, s.timezone || "UTC");
  return s.send_days.includes(dow) && hour >= s.send_start && hour < s.send_end;
}

export function nextWindow(from: Date, s: Pick<Sequence, "send_days" | "send_start" | "send_end" | "timezone">): Date {
  if (!s.send_days.length) return new Date(from.getTime() + DAY);
  const t = new Date(from);
  t.setUTCMinutes(Math.ceil(t.getUTCMinutes() / 15) * 15, 0, 0);
  for (let i = 0; i < 8 * 96; i++) {
    if (inWindow(t, s)) return t;
    t.setTime(t.getTime() + 15 * 60_000);
  }
  return new Date(from.getTime() + DAY);
}

/* ───────────────────────── Scheduler ───────────────────────── */

async function sentToday(db: Db, mailboxId: string) {
  const { count } = await db.from("messages").select("id", { count: "exact", head: true }).eq("mailbox_id", mailboxId).eq("direction", "out").eq("status", "sent").gte("sent_at", new Date(Date.now() - DAY).toISOString());
  return count ?? 0;
}

export type TickResult = { sent: number; scheduledSent: number; deferred: number; failed: number; completed: number; errors: string[] };

/** Sends everything that is due. Safe to run concurrently: each item is claimed before sending. */
export async function processDue(db: Db, opts: { siteUrl: string; ownerId?: string; sequenceId?: string; limit?: number; deadline?: number }): Promise<TickResult> {
  const res: TickResult = { sent: 0, scheduledSent: 0, deferred: 0, failed: 0, completed: 0, errors: [] };
  const limit = opts.limit ?? 40;
  const deadline = opts.deadline ?? Date.now() + 45_000;
  const mailboxes = new Map<string, Mailbox | null>();
  const counts = new Map<string, number>();
  const ctxs = new Map<string, SendContext>();
  const getMailbox = async (id: string | null) => {
    if (!id) return null;
    if (!mailboxes.has(id)) {
      const { data } = await db.from("mailboxes").select("*").eq("id", id).maybeSingle<Mailbox>();
      mailboxes.set(id, data ?? null);
    }
    return mailboxes.get(id)!;
  };
  const getCtx = async (owner: string) => {
    if (!ctxs.has(owner)) ctxs.set(owner, await ctxFor(db, owner, opts.siteUrl));
    return ctxs.get(owner)!;
  };
  // Daily cap = warm-up schedule (or the mailbox limit), 0 while paused for sender-health reasons.
  const capWhy = new Map<string, string>();
  const underCap = async (m: Mailbox) => {
    if (!counts.has(m.id)) counts.set(m.id, await sentToday(db, m.id));
    const cap = effectiveLimit(m as MailboxH);
    capWhy.set(m.id, cap.why);
    return counts.get(m.id)! < cap.limit;
  };
  const touched = new Set<string>();
  const bump = (m: Mailbox) => counts.set(m.id, (counts.get(m.id) ?? 0) + 1);

  // 1) One-off scheduled emails
  let q = db.from("messages").select("*").eq("status", "scheduled").lte("scheduled_at", nowIso()).limit(limit);
  if (opts.ownerId) q = q.eq("owner_id", opts.ownerId);
  const { data: due } = await q;
  for (const m of (due ?? []) as Message[]) {
    if (Date.now() > deadline) break;
    const { data: claimed } = await db.from("messages").update({ status: "sending" }).eq("id", m.id).eq("status", "scheduled").select("id");
    if (!claimed?.length) continue;
    const { data: lead } = await db.from("leads").select("*").eq("id", m.lead_id!).maybeSingle<LeadRow>();
    // Same project rule as sendToLead — also covers emails queued before v056.
    const picked = lead ? await mailboxForProject(db as never, lead.business_id, await getMailbox(m.mailbox_id)) : null;
    if (picked && !picked.ok) {
      await db.from("messages").update({ status: "failed", error: picked.error }).eq("id", m.id);
      res.failed++;
      continue;
    }
    const mb = picked?.ok ? picked.mailbox : null;
    if (mb && mb.id !== m.mailbox_id) await db.from("messages").update({ mailbox_id: mb.id }).eq("id", m.id);
    if (!mb || !lead) {
      await db.from("messages").update({ status: "failed", error: "Mailbox or lead no longer exists" }).eq("id", m.id);
      res.failed++;
      continue;
    }
    if (!(await underCap(mb))) {
      await db.from("messages").update({ status: "scheduled", scheduled_at: new Date(Date.now() + 3600_000).toISOString() }).eq("id", m.id);
      res.deferred++;
      continue;
    }
    const r = await deliver(db, m.id, mb, lead, opts.siteUrl);
    touched.add(mb.id);
    if (r.ok) { res.scheduledSent++; bump(mb); } else { res.failed++; res.errors.push(r.error); }
  }

  // 2) Sequence steps
  let eq = db.from("enrollments").select("*, sequences!inner(*), leads!inner(*)").eq("status", "active").eq("sequences.status", "active").lte("next_run_at", nowIso()).order("next_run_at").limit(limit);
  if (opts.ownerId) eq = eq.eq("owner_id", opts.ownerId);
  if (opts.sequenceId) eq = eq.eq("sequence_id", opts.sequenceId);
  const { data: rows, error } = await eq;
  if (error) res.errors.push(error.message);
  const stepsBySeq = new Map<string, Step[]>();
  const addrCache = new Map<string, "ok" | "grace" | "wait">();
  const abCache = new Map<string, "a" | "b" | null>();

  for (const row of (rows ?? []) as (Enrollment & { sequences: Sequence; leads: LeadRow })[]) {
    if (Date.now() > deadline) break;
    const e = row, seq = row.sequences, lead = row.leads;
    // Claim with a 10-minute lease so a parallel run can't double-send.
    const lease = new Date(Date.now() + 10 * 60_000).toISOString();
    const { data: claimed } = await db.from("enrollments").update({ next_run_at: lease }).eq("id", e.id).eq("next_run_at", e.next_run_at).eq("status", "active").select("id");
    if (!claimed?.length) continue;
    const set = (patch: Partial<Enrollment>) => db.from("enrollments").update(patch).eq("id", e.id);

    if (!stepsBySeq.has(seq.id)) {
      const { data } = await db.from("sequence_steps").select("*").eq("sequence_id", seq.id).order("position");
      stepsBySeq.set(seq.id, (data ?? []) as Step[]);
    }
    const steps = stepsBySeq.get(seq.id)!;
    const step = steps[e.step_index];
    if (!step) { await set({ status: "completed" }); res.completed++; continue; }
    if (lead.unsubscribed) { await set({ status: "unsubscribed" }); continue; }
    if (lead.email_status === "bounced" || lead.email_status === "invalid") { await set({ status: "bounced", last_error: lead.email_status === "invalid" ? "Address can't receive email" : null }); continue; }
    if (!lead.email) { await set({ status: "failed", last_error: "No email address" }); res.failed++; continue; }

    // US law (CAN-SPAM): campaign emails need the sender's postal address. Existing campaigns keep sending for
    // 14 days after we first ask; after that, new sends wait until the address is added in Settings.
    if (lead.business_id) {
      const gate = await addressGate(db, lead.business_id, addrCache);
      if (gate === "wait") { await set({ next_run_at: new Date(Date.now() + 6 * 3600_000).toISOString(), last_error: "Add your business postal address (Settings → Project) to keep sending — US law requires it in campaign emails." }); res.deferred++; continue; }
    }

    const now = new Date();
    // Send in the lead's own business hours when we know their time zone (e.g. leads from the lead finder).
    const win = lead.timezone && validTz(lead.timezone) ? { ...seq, timezone: lead.timezone } : seq;
    if (!inWindow(now, win)) { await set({ next_run_at: nextWindow(now, win).toISOString() }); res.deferred++; continue; }
    const mb = await getMailbox(seq.mailbox_id);
    if (!mb) { await set({ next_run_at: new Date(Date.now() + 3600_000).toISOString(), last_error: "Connect a mailbox to send this campaign" }); res.deferred++; continue; }
    if (!(await underCap(mb))) { await set({ next_run_at: new Date(Date.now() + 3600_000).toISOString(), last_error: capWhy.get(mb.id) ?? "Daily sending limit reached — continuing later" }); res.deferred++; continue; }
    touched.add(mb.id);
    // Plan's monthly allowance used up: wait for next month (or an upgrade) instead of failing.
    const allow = await emailAllowance(e.owner_id, db);
    if (allow.left <= 0) { await set({ next_run_at: allow.plan.pro ? nextMonthStart() : new Date(Date.now() + 6 * 3600_000).toISOString(), last_error: `Monthly email allowance used up (${allow.limit.toLocaleString()} on ${allow.plan.label}) — continues next month, or upgrade to Pro.` }); res.deferred++; continue; }

    let subject = step.subject;
    let variant: "a" | "b" | null = null;
    if (step.subject_b?.trim() && subject.trim()) {
      variant = step.ab_winner ?? (await abWinner(db, step, abCache)) ?? (hashOf(e.id) % 2 ? "b" : "a");
      if (variant === "b") subject = step.subject_b.trim();
    }
    if (!subject.trim() && e.thread_id) {
      const { data: t } = await db.from("threads").select("subject").eq("id", e.thread_id).maybeSingle();
      subject = `Re: ${t?.subject ?? ""}`;
    }
    const r = await sendToLead(db, {
      ownerId: e.owner_id, mailbox: mb, lead, subject: subject || "(no subject)", body: step.body, threadId: e.thread_id,
      sequenceId: seq.id, stepId: step.id, ctx: await getCtx(e.owner_id), variant,
    });
    if (r.ok) {
      bump(mb);
      res.sent++;
      const next = steps[e.step_index + 1];
      if (next) await set({ step_index: e.step_index + 1, thread_id: r.threadId, last_error: null, next_run_at: new Date(Date.now() + Number(next.wait_days) * DAY).toISOString() });
      else { await set({ step_index: e.step_index + 1, thread_id: r.threadId, last_error: null, status: "completed" }); res.completed++; }
    } else {
      res.failed++;
      res.errors.push(r.error);
      if (r.suppressed && !r.bounced) await set({ status: "unsubscribed", last_error: r.error });
      else if (r.bounced) await set({ status: "bounced", last_error: r.error, thread_id: r.threadId ?? e.thread_id });
      else await set({ last_error: r.error, next_run_at: new Date(Date.now() + 3600_000).toISOString(), thread_id: r.threadId ?? e.thread_id });
    }
  }

  // Sender protection: if bounces spiked on a mailbox during this run, pause its campaigns right away.
  for (const id of touched) await guardMailbox(db, id).catch(() => null);

  // Sequences with nobody left to email are finished.
  if (opts.sequenceId) {
    const { count } = await db.from("enrollments").select("id", { count: "exact", head: true }).eq("sequence_id", opts.sequenceId).eq("status", "active");
    if (count === 0) {
      const { count: total } = await db.from("enrollments").select("id", { count: "exact", head: true }).eq("sequence_id", opts.sequenceId);
      if ((total ?? 0) > 0) await db.from("sequences").update({ status: "completed" }).eq("id", opts.sequenceId).eq("status", "active");
    }
  }
  return res;
}

/* ───────────────────────── Replies (IMAP) ───────────────────────── */

const BOUNCE_FROM = /mailer-daemon|postmaster|mail delivery (subsystem|system)/i;

/** Strips the quoted history from a reply so the inbox shows just what they wrote. */
export function stripQuoted(text: string) {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  for (const l of lines) {
    if (/^On .{5,200}wrote:\s*$/.test(l.trim()) || /^-{2,}\s*Original Message\s*-{2,}/i.test(l) || /^From:\s.+/.test(l) && out.length > 0) break;
    if (l.startsWith(">")) continue;
    out.push(l);
  }
  return out.join("\n").trim() || text.trim();
}

export type SyncResult = { fetched: number; replies: number; bounces: number; error?: string };

export async function syncMailbox(db: Db, mailbox: Mailbox): Promise<SyncResult> {
  const out: SyncResult = { fetched: 0, replies: 0, bounces: 0 };
  if (!mailbox.imap_host) return out;
  const client = imapClient(credsOf(mailbox));
  let maxUid = Number(mailbox.imap_last_uid) || 0;
  let uidValidity: number | null = mailbox.imap_uidvalidity ? Number(mailbox.imap_uidvalidity) : null;
  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");
    try {
      const box = client.mailbox;
      const uv = box && typeof box === "object" ? Number(box.uidValidity) : null;
      const fresh = !uidValidity || uv !== uidValidity || !maxUid;
      uidValidity = uv;
      if (fresh) maxUid = 0;
      const prevMax = maxUid;
      const range = fresh ? await client.search({ since: new Date(Date.now() - 7 * DAY) }, { uid: true }) : `${maxUid + 1}:*`;
      if (Array.isArray(range) && !range.length) {
        // nothing new; remember the newest uid so next time we only fetch new mail
        const status = await client.status("INBOX", { uidNext: true });
        maxUid = Math.max(maxUid, Number(status.uidNext ?? 1) - 1);
      } else {
        const parsed: { uid: number; mail: ParsedMail }[] = [];
        for await (const msg of client.fetch(range as string | number[], { uid: true, source: true }, { uid: true })) {
          if (msg.uid <= prevMax) continue; // "n:*" always returns the newest message, even if already seen
          if (!msg.source) continue;
          parsed.push({ uid: msg.uid, mail: await simpleParser(msg.source) });
          if (parsed.length >= 200) break;
        }
        for (const { uid, mail } of parsed) {
          maxUid = Math.max(maxUid, uid);
          out.fetched++;
          const kind = await ingest(db, mailbox, mail);
          if (kind === "reply") out.replies++;
          if (kind === "bounce") out.bounces++;
        }
      }
    } finally {
      lock.release();
    }
    await client.logout();
    await db.from("mailboxes").update({ imap_last_uid: maxUid, imap_uidvalidity: uidValidity, last_sync_at: nowIso(), status: "connected", last_error: null }).eq("id", mailbox.id);
  } catch (e) {
    out.error = friendlyMailError(e);
    try { await client.logout(); } catch {}
    await db.from("mailboxes").update({ last_sync_at: nowIso(), status: "error", last_error: `Reading replies failed: ${out.error}` }).eq("id", mailbox.id);
  }
  return out;
}

async function ingest(db: Db, mailbox: Mailbox, mail: ParsedMail): Promise<"reply" | "bounce" | "skip"> {
  const owner = mailbox.owner_id;
  const from = mail.from?.value?.[0]?.address?.toLowerCase() ?? "";
  const fromName = mail.from?.value?.[0]?.name ?? "";
  if (!from || from === mailbox.from_email.toLowerCase()) return "skip";
  const msgId = mail.messageId ?? null;
  if (msgId) {
    const { data: dup } = await db.from("messages").select("id").eq("owner_id", owner).eq("message_id", msgId).maybeSingle();
    if (dup) return "skip";
  }
  const refs = [mail.inReplyTo, ...(Array.isArray(mail.references) ? mail.references : mail.references ? [mail.references] : [])].filter(Boolean) as string[];

  // Spam complaint reports (ARF feedback loops): suppress the person and pause the mailbox's campaigns.
  const ctype = String((mail.headers?.get("content-type") as { value?: string; params?: Record<string, string> } | undefined)?.params?.["report-type"] ?? "");
  if (ctype.toLowerCase() === "feedback-report" || /feedback-type:\s*abuse/i.test(mail.text ?? "")) {
    const hay = `${mail.text ?? ""}\n${refs.join(" ")}`;
    const ids = Array.from(hay.matchAll(/<([0-9a-f-]{36})@[^>]+>/gi)).map((m) => m[1]);
    const { data: hit } = ids.length ? await db.from("messages").select("id, lead_id, to_email").eq("owner_id", owner).in("id", ids).limit(1).maybeSingle() : { data: null };
    if (hit?.to_email) await suppress(db, owner, hit.to_email, "complaint").catch(() => null);
    await pauseMailbox(db, mailbox.id, "Someone marked a campaign email as spam").catch(() => null);
    return "skip";
  }

  // Bounce notifications: find which of our messages failed.
  if (BOUNCE_FROM.test(from) || BOUNCE_FROM.test(fromName)) {
    const hay = `${mail.text ?? ""}\n${refs.join(" ")}`;
    const ids = Array.from(hay.matchAll(/<([0-9a-f-]{36})@[^>]+>/gi)).map((m) => m[1]);
    if (!ids.length) return "skip";
    const { data: hit } = await db.from("messages").select("id, lead_id").eq("owner_id", owner).in("id", ids).limit(1).maybeSingle();
    if (!hit?.lead_id) return "skip";
    await Promise.all([
      db.from("messages").update({ status: "failed", error: "Bounced — address rejected by the recipient's server", bounced_at: nowIso() }).eq("id", hit.id),
      db.from("leads").update({ email_status: "bounced" }).eq("id", hit.lead_id),
      db.from("enrollments").update({ status: "bounced" }).eq("lead_id", hit.lead_id).eq("status", "active"),
    ]);
    const { data: bl } = await db.from("leads").select("email").eq("id", hit.lead_id).maybeSingle();
    await suppress(db, owner, bl?.email, "bounce").catch(() => null);
    return "bounce";
  }

  // Match to one of our conversations by headers, then by sender.
  let threadId: string | null = null;
  let leadId: string | null = null;
  if (refs.length) {
    const { data: hit } = await db.from("messages").select("thread_id, lead_id").eq("owner_id", owner).in("message_id", refs).limit(1).maybeSingle();
    if (hit) { threadId = hit.thread_id; leadId = hit.lead_id; }
  }
  if (!leadId) {
    const { data: lead } = await db.from("leads").select("id").eq("owner_id", owner).ilike("email", from.replace(/[%_\\]/g, "\\$&")).limit(1).maybeSingle();
    if (!lead) return "skip"; // not someone in your CRM — leave it in your mailbox
    leadId = lead.id;
  }
  const subject = (mail.subject ?? "").trim() || "(no subject)";
  if (!threadId) {
    const { data: t } = await db.from("threads").select("id").eq("owner_id", owner).eq("lead_id", leadId).order("last_message_at", { ascending: false }).limit(1).maybeSingle();
    threadId = t?.id ?? null;
  }
  if (!threadId) {
    const { data: t } = await db.from("threads").insert({ owner_id: owner, lead_id: leadId, subject: subject.replace(/^re:\s*/i, "") }).select("id").single();
    threadId = t!.id;
  }
  const at = (mail.date ?? new Date()).toISOString();
  const text = stripQuoted(mail.text ?? "");
  await db.from("messages").insert({
    owner_id: owner, thread_id: threadId, lead_id: leadId, direction: "in", from_email: from, to_email: mailbox.from_email,
    subject, body_text: text, message_id: msgId, in_reply_to: mail.inReplyTo ?? null, status: "received", sent_at: at, mailbox_id: mailbox.id,
  });
  await track(owner, "first_reply");
  // Sort the reply (interested / not now / unsubscribe). "Please remove me" honours the opt-out everywhere.
  const label = classifyReply(text || subject);
  if (label === "unsubscribe") await suppress(db, owner, from, "unsubscribe").catch(() => null);
  const { data: lead } = await db.from("leads").select("name, stage").eq("id", leadId).single();
  const { data: stopSeqs } = await db.from("sequences").select("id").eq("owner_id", owner).eq("stop_on_reply", true);
  await Promise.all([
    db.from("threads").update({ unread: true, last_message_at: at, status: "open", ...(label ? { reply_label: label } : {}) }).eq("id", threadId),
    db.from("leads").update({ last_replied_at: at, ...(lead?.stage === "new" ? { stage: "contacted" } : {}) }).eq("id", leadId),
    stopSeqs?.length ? db.from("enrollments").update({ status: "replied" }).eq("lead_id", leadId).eq("status", "active").in("sequence_id", stopSeqs.map((s) => s.id)) : null,
    activity(db, owner, "Closer", `${lead?.name ?? from} replied: “${subject.slice(0, 80)}”`, "Reply"),
  ]);
  await notifyReply(owner, threadId!, lead?.name ?? from, "email", text || subject);
  return "reply";
}

/**
 * Postal-address check for campaign sends: "ok" when the project has an address, "grace" for 14 days after we
 * first notice it's missing (the app shows a banner), then "wait" (new campaign sends hold until it's added).
 */
async function addressGate(db: Db, businessId: string, cache: Map<string, "ok" | "grace" | "wait">) {
  if (cache.has(businessId)) return cache.get(businessId)!;
  const { data: b } = await db.from("businesses").select("mailing_address, address_asked_at").eq("id", businessId).maybeSingle<{ mailing_address: string | null; address_asked_at: string | null }>();
  let v: "ok" | "grace" | "wait" = "ok";
  if (b && !b.mailing_address?.trim()) {
    if (!b.address_asked_at) { await db.from("businesses").update({ address_asked_at: nowIso() }).eq("id", businessId); v = "grace"; }
    else v = Date.now() - Date.parse(b.address_asked_at) > 14 * DAY ? "wait" : "grace";
  }
  cache.set(businessId, v);
  return v;
}

/* ───────────────────────── A/B subject lines ───────────────────────── */

const hashOf = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
const validTz = (tz: string) => { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; } };


async function abWinner(db: Db, step: Step, cache: Map<string, "a" | "b" | null>) {
  if (cache.has(step.id)) return cache.get(step.id)!;
  const { data } = await db.from("messages").select("variant, opened_at, clicked_at").eq("step_id", step.id).eq("direction", "out").not("sent_at", "is", null).limit(2000);
  const t = { a: { sent: 0, opened: 0, clicked: 0 }, b: { sent: 0, opened: 0, clicked: 0 } };
  for (const m of (data ?? []) as { variant: string | null; opened_at: string | null; clicked_at: string | null }[]) {
    const k = m.variant === "b" ? "b" : m.variant === "a" ? "a" : null;
    if (!k) continue;
    t[k].sent++; if (m.opened_at) t[k].opened++; if (m.clicked_at) t[k].clicked++;
  }
  const w = pickWinner(t.a, t.b);
  if (w) await db.from("sequence_steps").update({ ab_winner: w }).eq("id", step.id);
  cache.set(step.id, w);
  return w;
}
