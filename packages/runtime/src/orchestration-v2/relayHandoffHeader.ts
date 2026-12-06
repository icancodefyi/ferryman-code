// Ferryman: a short "where we are" note at the top of every context handoff, so an agent that takes a chat over (when
// another one's limit runs out, or any switch) is oriented before it reads the history: what the person asked for
// first, what they asked last, and what the previous agent said last. Built from the history alone: no model call,
// so it works even when the previous agent has no quota left. The full history still follows within the budget.
import type { OrchestrationV2HistoricalMessage } from "@ferryman/protocol";

/** The fewest of the latest messages that always travel with the note. */
export const HANDOFF_RECENT = 6;
/** More of the latest messages travel while their text stays within this many characters (about 6,000 tokens). */
export const HANDOFF_RECENT_CHARS = 24_000;
const GOAL_CHARS = 600;
const LAST_CHARS = 700;

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

/**
 * The messages that travel with the note: the latest ones that fit `maxChars` of text, never fewer than `keep`, and the
 * older ones that were left out. Short messages add up to a longer stretch of the chat; long ones to a shorter.
 */
export function recentForHandoff<T extends Pick<OrchestrationV2HistoricalMessage, "role" | "text">>(
  messages: ReadonlyArray<T>,
  keep: number = HANDOFF_RECENT,
  maxChars: number = HANDOFF_RECENT_CHARS,
): { readonly recent: ReadonlyArray<T>; readonly left: ReadonlyArray<T> } {
  let taken = 0;
  let chars = 0;
  let cut = messages.length;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const length = messages[index]!.text.trim().length;
    if (length === 0) {
      cut = index;
      continue;
    }
    if (taken >= keep && chars + length > maxChars) break;
    chars += length;
    taken += 1;
    cut = index;
  }
  return { recent: messages.slice(cut), left: messages.slice(0, cut) };
}

/** `earlier`: how many older messages are not included below (they stay in the chat's record). */
export function relayHandoffHeader(messages: ReadonlyArray<Pick<OrchestrationV2HistoricalMessage, "role" | "text">>, earlier = 0): string {
  const said = messages.filter((m) => m.text.trim().length > 0);
  if (said.length === 0) return "";
  const users = said.filter((m) => m.role === "user");
  const goal = users[0];
  const lastAsk = users.length > 1 ? users[users.length - 1] : undefined;
  const lastAnswer = [...said].reverse().find((m) => m.role === "assistant");
  const lines = ["Where this chat is (handoff note):"];
  if (goal) lines.push(`- First ask: ${clip(goal.text, GOAL_CHARS)}`);
  if (lastAsk) lines.push(`- Latest ask: ${clip(lastAsk.text, GOAL_CHARS)}`);
  if (lastAnswer) lines.push(`- Previous agent's last reply: ${clip(lastAnswer.text, LAST_CHARS)}`);
  if (earlier > 0) lines.push(`- ${earlier} earlier messages are not repeated here. The asks above are the ones that matter; the full history can be read back if needed.`);
  lines.push(
    "- Before changing anything, run `git status` and `git diff --stat` in this folder to see what was already done. Don't redo finished work; continue from the latest ask.",
  );
  return lines.join("\n");
}
