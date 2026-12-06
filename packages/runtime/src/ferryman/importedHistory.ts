// Ferryman: a chat imported from (or synced with) another agent holds that agent's earlier conversation in its record, but
// not in the thread a handoff is built from. Without this, an agent that takes such a chat over (a limit ran out, a model
// was picked from another provider) is told only about the turns Ferryman itself ran, and says "nothing has been worked on
// here". The runtime registers how to read that earlier conversation; the handoff puts the latest part of it in.
import * as Effect from "effect/Effect";

export interface PriorMessage {
  readonly role: "user" | "assistant";
  readonly text: string;
}

/** The most characters of earlier conversation a handoff carries (about 4,000 tokens), and the longest one message may take. */
export const PRIOR_CHARS = 16_000;
export const PRIOR_MESSAGE_CHARS = 2_000;

type Provider = (threadId: string) => Effect.Effect<ReadonlyArray<PriorMessage>>;
let provider: Provider | undefined;
export const configureImportedHistory = (next: Provider | undefined) => {
  provider = next;
};
/** The earlier conversation a thread's chat holds outside the thread; none when nothing is registered or it has none. */
export const importedHistoryFor = (threadId: string): Effect.Effect<ReadonlyArray<PriorMessage>> =>
  provider === undefined ? Effect.succeed([]) : provider(threadId).pipe(Effect.catchCause(() => Effect.succeed([] as ReadonlyArray<PriorMessage>)));

const flat = (text: string) => text.replace(/\s+/gu, " ").trim();
const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

/**
 * The earlier conversation as a block for a handoff: the latest messages that fit `maxChars`, oldest first, each cut to
 * PRIOR_MESSAGE_CHARS, with how many older ones were left out. Empty when there is nothing to say.
 */
export function priorBlock(messages: ReadonlyArray<PriorMessage>, maxChars: number = PRIOR_CHARS): string {
  const said = messages.map((m) => ({ role: m.role, text: flat(m.text) })).filter((m) => m.text.length > 0);
  if (said.length === 0) return "";
  const kept: string[] = [];
  let used = 0;
  for (let index = said.length - 1; index >= 0; index -= 1) {
    const line = `${said[index]!.role === "user" ? "Person" : "Agent"}: ${clip(said[index]!.text, PRIOR_MESSAGE_CHARS)}`;
    if (kept.length > 0 && used + line.length > maxChars) break;
    used += line.length;
    kept.unshift(line);
  }
  const left = said.length - kept.length;
  const heading = "Earlier in this chat, before you joined it (oldest first):";
  return [heading, ...(left > 0 ? [`(${left} earlier messages are not repeated here)`] : []), ...kept].join("\n");
}
