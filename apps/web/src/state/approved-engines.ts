// Ferryman: agents are found on their own, but added to Ferryman only when the person approves them. What is approved is
// kept on this device. Until a choice has been made (no list stored yet, as for an install from before this), every
// agent counts as added, so nothing disappears from under an existing setup; onboarding starts the list empty.
import { useSyncExternalStore } from "react";

const KEY = "relay.engines.approved";
const EVENT = "relay-approved-engines";

/** The approved agents' ids, or null while no choice was ever made (every agent counts as added). */
export function readApproved(): ReadonlyArray<string> | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : null;
  } catch {
    return null;
  }
}

function write(ids: ReadonlyArray<string>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // Storage off: the choice lasts this session only.
  }
  cachedRaw = undefined;
  window.dispatchEvent(new Event(EVENT));
}

/** Onboarding: from here on, an agent is added only when approved. Keeps a choice already made. */
export function beginApproval(): void {
  if (readApproved() === null) write([]);
}

/** Nothing was found to choose from: no choice was made after all, so an agent that turns up later is not hidden. */
export function noChoiceMade(): void {
  if (readApproved()?.length !== 0) return;
  try {
    localStorage.removeItem(KEY);
  } catch {
    return;
  }
  cachedRaw = undefined;
  window.dispatchEvent(new Event(EVENT));
}

export function setApproved(engine: string, on: boolean): void {
  const now = readApproved();
  if (now === null) return; // No choice made yet: every agent is already added.
  write(on ? [...now, engine] : now.filter((id) => id !== engine));
}

export function isApproved(approved: ReadonlyArray<string> | null, engine: string): boolean {
  return approved === null || approved.includes(engine);
}

/** The agents Ferryman uses: the approved ones (all of them while no choice was made). */
export function filterApproved<E extends { readonly id: string }>(engines: ReadonlyArray<E>, approved: ReadonlyArray<string> | null): ReadonlyArray<E> {
  return approved === null ? engines : engines.filter((e) => approved.includes(e.id));
}

let cachedRaw: string | null | undefined;
let cachedValue: ReadonlyArray<string> | null = null;
function snapshot(): ReadonlyArray<string> | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    raw = null;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedValue = readApproved();
  }
  return cachedValue;
}
function subscribe(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

export function useApprovedEngines(): ReadonlyArray<string> | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}
