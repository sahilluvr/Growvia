"use client";
/*
  Tracks editors with changes that haven't been saved yet (campaign emails), so the page can stop
  "Launch" / "Resume" from sending the old version and warn before leaving the page.
*/
import { useSyncExternalStore } from "react";

const dirty = new Set<string>();
const subs = new Set<() => void>();
let snap = 0;
const emit = () => { snap = dirty.size; subs.forEach((f) => f()); };

export function markUnsaved(id: string, on: boolean) {
  const had = dirty.has(id);
  if (on && !had) dirty.add(id); else if (!on && had) dirty.delete(id); else return;
  emit();
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** Number of editors on the page with unsaved changes. */
export function useUnsavedCount() {
  return useSyncExternalStore(subscribe, () => snap, () => 0);
}
