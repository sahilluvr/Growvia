/*
 * Sorts an email reply into: interested · not_now · unsubscribe · (null = just a reply).
 * Plain rules, no AI call (free and instant). Opt-outs are matched conservatively: only clear requests to stop.
 */
export type ReplyLabel = "interested" | "not_now" | "unsubscribe";

const UNSUB = /\b(unsubscribe|remove me|take me off|stop (e-?mailing|contacting|sending)|do not (e-?mail|contact)|don'?t (e-?mail|contact) (me|us)|opt(-| )?out|no more emails|this is spam|reported (as|for) spam)\b/i;
const NOT_NOW = /\b(not (right )?now|not interested( at the moment| right now)?|maybe later|no budget|next (month|quarter|year)|check back|circle back|reach out (again )?(later|in)|busy (right now|at the moment)|already (have|use|working with)|not a (good )?fit|no,? thanks?|no thank you)\b/i;
const INTERESTED = /\b(interested|sounds (good|great|interesting)|tell me more|more (info|information|details)|let'?s (talk|chat|connect|meet)|book(ed)? a (call|time|meeting)|schedule (a )?(call|meeting)|send (me )?(the )?(details|pricing|price|proposal|quote)|how much|what('?s| is) the (price|cost)|call me|give me a call|available (on|this|next|tomorrow)|free (on|this|next|tomorrow)|yes,? please|happy to (chat|talk))\b/i;

export function classifyReply(text: string): ReplyLabel | null {
  const t = (text ?? "").slice(0, 2000);
  if (!t.trim()) return null;
  if (UNSUB.test(t)) return "unsubscribe";
  // "Not interested" beats a stray "interested".
  if (NOT_NOW.test(t)) return "not_now";
  if (INTERESTED.test(t)) return "interested";
  return null;
}

export const REPLY_LABEL_TEXT: Record<ReplyLabel, string> = { interested: "Interested", not_now: "Not now", unsubscribe: "Unsubscribe" };
