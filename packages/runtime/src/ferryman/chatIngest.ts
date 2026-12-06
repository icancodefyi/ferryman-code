// Ferryman: which messages of an agent's session are new to a Ferryman chat (docs/chat-system.md, section 4 and 6). Pure.
//
// A chat that Ferryman continues natively in the agent's own session writes its own turns into the agent's file too, so
// comparing message ids would add those turns a second time. Instead the source's messages are compared with what the
// chat's journal already holds, by role and text, counting repeats. The new messages are the unmatched ones that come
// AFTER the last message the chat already holds: an older gap (an earlier import that was cut to the last 200 messages)
// is never filled in at the end, where it would sit out of order.

export interface IngestMessage {
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly at: string;
}

export interface IngestResult {
  /** The messages to append, in the source's order. */
  readonly fresh: ReadonlyArray<IngestMessage>;
  /** The chat holds messages but none of them is in the source: the session has diverged, so nothing is appended. */
  readonly diverged: boolean;
}

/** Whitespace-insensitive, so a source that re-wraps a message does not make it look new. */
const normalize = (text: string) => text.replace(/\s+/gu, " ").trim();
const keyOf = (m: { readonly role: string; readonly text: string }) => `${m.role}\u0000${normalize(m.text)}`;

/**
 * `held`: the chat's messages (role and text) in journal order. `incoming`: the source session's messages in order.
 * Messages with no text are ignored on both sides.
 */
export function newMessages(held: ReadonlyArray<{ readonly role: string; readonly text: string }>, incoming: ReadonlyArray<IngestMessage>): IngestResult {
  const heldMessages = held.filter((m) => normalize(m.text).length > 0);
  const source = incoming.filter((m) => normalize(m.text).length > 0);
  if (heldMessages.length === 0) return { fresh: source, diverged: false };
  const budget = new Map<string, number>();
  for (const m of heldMessages) budget.set(keyOf(m), (budget.get(keyOf(m)) ?? 0) + 1);
  let lastMatched = -1;
  const matched: boolean[] = [];
  source.forEach((m, index) => {
    const left = budget.get(keyOf(m)) ?? 0;
    if (left > 0) {
      budget.set(keyOf(m), left - 1);
      lastMatched = index;
      matched.push(true);
    } else matched.push(false);
  });
  if (lastMatched === -1) return { fresh: [], diverged: true };
  return { fresh: source.filter((_, index) => index > lastMatched && !matched[index]), diverged: false };
}
