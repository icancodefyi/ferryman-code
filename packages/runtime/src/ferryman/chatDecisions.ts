// Ferryman: decisions a person records on a chat, kept by Ferryman and carried in every handoff (docs/chat-system.md, section
// 7). Only ever added by an explicit action: nothing here is guessed from the conversation. One small file per chat,
// written atomically, keyed by the chat's thread id (the orchestrator knows threads, not workspaces).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeAtomic } from "./atomicFile.ts";

export interface Decision {
  readonly id: string;
  readonly text: string;
  readonly at: string;
}

export const MAX_DECISIONS = 40;
export const MAX_DECISION_CHARS = 400;
/** The most text of decisions a handoff carries; the rest is named, never silently dropped. */
export const HANDOFF_DECISION_CHARS = 3_000;

const VERSION = 1;

const collapse = (text: string) => text.replace(/\s+/gu, " ").trim();
const same = (a: string, b: string) => collapse(a).toLowerCase() === collapse(b).toLowerCase();

/** A file name for any thread id: ids hold characters (a colon, a slash) a file name should not. */
export function decisionFile(base: string, threadId: string): string {
  const key = Buffer.from(threadId, "utf8").toString("base64url");
  return join(base, `${key.length <= 120 ? key : createHash("sha256").update(threadId).digest("hex")}.json`);
}

/** The chat's decisions, oldest first. A missing, unreadable or foreign file is no decisions: it never breaks a handoff. */
export function readDecisions(base: string, threadId: string): Decision[] {
  const file = decisionFile(base, threadId);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { version?: unknown; decisions?: unknown };
    if (parsed.version !== VERSION || !Array.isArray(parsed.decisions)) return [];
    return (parsed.decisions as Array<Record<string, unknown>>).flatMap((entry) =>
      typeof entry.id === "string" && typeof entry.text === "string" && typeof entry.at === "string" ? [{ id: entry.id, text: entry.text, at: entry.at }] : [],
    );
  } catch {
    return [];
  }
}

function save(base: string, threadId: string, decisions: ReadonlyArray<Decision>): void {
  writeAtomic(decisionFile(base, threadId), `${JSON.stringify({ version: VERSION, decisions }, null, 2)}\n`);
}

export type AddResult =
  | { readonly ok: true; readonly decisions: Decision[]; readonly added: boolean }
  | { readonly ok: false; readonly problem: string; readonly decisions: Decision[] };

/** Records a decision. The same words again add nothing; nothing is ever shortened to fit. */
export function addDecision(base: string, threadId: string, text: string, at: string, id: string): AddResult {
  const held = readDecisions(base, threadId);
  const words = collapse(text);
  if (words.length === 0) return { ok: false, problem: "A decision needs some words.", decisions: held };
  if (words.length > MAX_DECISION_CHARS) return { ok: false, problem: `Keep a decision to ${MAX_DECISION_CHARS} characters; this one is ${words.length}.`, decisions: held };
  if (held.some((d) => same(d.text, words))) return { ok: true, decisions: held, added: false };
  if (held.length >= MAX_DECISIONS) return { ok: false, problem: `A chat holds ${MAX_DECISIONS} decisions. Remove one first.`, decisions: held };
  const next = [...held, { id, text: words, at }];
  save(base, threadId, next);
  return { ok: true, decisions: next, added: true };
}

export function removeDecision(base: string, threadId: string, id: string): Decision[] {
  const held = readDecisions(base, threadId);
  const next = held.filter((d) => d.id !== id);
  if (next.length !== held.length) save(base, threadId, next);
  return next;
}

/** The lines a handoff carries, newest kept first when they must be cut, with what was left out counted. */
export function handoffLines(decisions: ReadonlyArray<Decision>, maxChars: number = HANDOFF_DECISION_CHARS): string[] {
  const lines: string[] = [];
  let used = 0;
  let kept = 0;
  for (const decision of decisions.toReversed()) {
    if (used + decision.text.length > maxChars && kept > 0) break;
    used += decision.text.length;
    kept += 1;
    lines.unshift(decision.text);
  }
  const left = decisions.length - kept;
  return left > 0 ? [`(${left} older decisions are not repeated here)`, ...lines] : lines;
}

/** The decisions as a block for an agent taking the chat over; empty when there are none. */
export function decisionsBlock(lines: ReadonlyArray<string>): string {
  if (lines.length === 0) return "";
  return `Decisions already made in this chat (keep to them unless the person says otherwise):\n${lines.map((line) => (line.startsWith("(") ? line : `- ${line}`)).join("\n")}`;
}

// The store the runtime reads for handoffs, set once at start-up. Absent (tests, a runtime that never set it): none.
let configured: string | undefined;
export const configureDecisionStore = (base: string | undefined) => {
  configured = base;
};
export const decisionStoreDir = () => configured;

/** The handoff lines for one thread; none when no store is set or the chat has no decisions. */
export function decisionLinesForThread(threadId: string): string[] {
  return configured === undefined ? [] : handoffLines(readDecisions(configured, threadId));
}
