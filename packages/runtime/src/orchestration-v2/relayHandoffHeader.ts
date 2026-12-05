// Relay: a short "where we are" note at the top of every context handoff, so an agent that takes a chat over (when
// another one's limit runs out, or any switch) is oriented before it reads the history: what the person asked for
// first, what they asked last, and what the previous agent said last. Built from the history alone: no model call,
// so it works even when the previous agent has no quota left. The full history still follows within the budget.
import type { OrchestrationV2HistoricalMessage } from "@caveman-app/protocol";

const GOAL_CHARS = 600;
const LAST_CHARS = 700;

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

export function relayHandoffHeader(messages: ReadonlyArray<Pick<OrchestrationV2HistoricalMessage, "role" | "text">>): string {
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
  lines.push(
    "- Before changing anything, run `git status` and `git diff --stat` in this folder to see what was already done. Don't redo finished work; continue from the latest ask.",
  );
  return lines.join("\n");
}
