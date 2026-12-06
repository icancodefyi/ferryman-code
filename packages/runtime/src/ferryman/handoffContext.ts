// Ferryman: what a new agent is told about a chat besides the history, put together in one place (called by
// orchestration-v2/ContextHandoffDelivery.ts). Order: the note, the decisions, the earlier conversation, then the recovery
// pointer. When room is short the earlier conversation goes first; the note and the decisions are never dropped.

export interface HandoffParts {
  /** "Where this chat is": the first and latest ask and the last reply. Empty when there is nothing to say. */
  readonly note: string;
  /** Whether the note leaves room for the rest; a note that does not fit is left out. */
  readonly noteFits: boolean;
  readonly decisions: string;
  readonly prior: string;
  /** What follows them: how to read the rest of the history back. */
  readonly coverage: string;
}

export interface Arranged {
  readonly text: string;
  readonly included: { readonly note: boolean; readonly decisions: boolean; readonly prior: boolean };
}

/** `cost` is the handoff budget's own measure of a text; a handoff keeps these parts within half of `budget`. */
export function arrangeHandoff(parts: HandoffParts, budget: number, cost: (text: string) => number): Arranged {
  const note = parts.noteFits ? parts.note : "";
  const join = (items: ReadonlyArray<string>) => items.filter((item) => item !== "").join("\n\n");
  const roomy = (text: string) => cost(text) <= budget / 2;
  const withPrior = join([note, parts.decisions, parts.prior, parts.coverage]);
  if (roomy(withPrior)) return { text: withPrior, included: { note: note !== "", decisions: parts.decisions !== "", prior: parts.prior !== "" } };
  return { text: join([note, parts.decisions, parts.coverage]), included: { note: note !== "", decisions: parts.decisions !== "", prior: false } };
}
