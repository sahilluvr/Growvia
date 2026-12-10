/* A/B subject lines (v087) — pure helpers, shared by the engine and tests. */
export const AB_MIN = 25;

/** Picks the winning subject once each side has gone to AB_MIN people (opens + 2 × clicks). Saved on the step. */
export function pickWinner(a: { sent: number; opened: number; clicked: number }, b: { sent: number; opened: number; clicked: number }): "a" | "b" | null {
  if (a.sent < AB_MIN || b.sent < AB_MIN) return null;
  const score = (x: typeof a) => (x.opened + 2 * x.clicked) / x.sent;
  return score(b) > score(a) ? "b" : "a";
}
