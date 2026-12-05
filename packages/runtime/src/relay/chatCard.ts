// Relay: a chat's state card. A short, fixed-size summary of where a chat stands, derived only from its messages, so it
// can be rebuilt at any time and can never drift from the record. Any agent can read it, whichever model the chat
// runs on, so a switch sends the card rather than the whole conversation. Pure: no I/O here (chatCardStore.ts writes it).

export const CARD_VERSION = 1;
/** The card's whole size budget, in characters (about 1.5k tokens). Sections are cut to fit, never the whole card. */
export const CARD_MAX_CHARS = 6_000;

export interface CardMessage {
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly at: string;
}

export interface ChatCard {
  readonly version: typeof CARD_VERSION;
  /** The first thing asked: what the chat is about. */
  readonly goal: string | null;
  /** The latest thing asked: what to do next. */
  readonly latestAsk: string | null;
  /** The last thing the agent said, cut short. */
  readonly lastAnswer: string | null;
  /** How many things were asked in the chat. */
  readonly asks: number;
  /** When the chat last said something. */
  readonly updatedAt: string | null;
}

const ITEM_CHARS = 700;

/** Collapses whitespace and cuts at a word boundary, marking the cut. */
export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** The card for a chat's messages, oldest first. Deterministic: the same messages always give the same card. */
export function buildChatCard(messages: ReadonlyArray<CardMessage>): ChatCard {
  const said = messages.filter((m) => m.text.trim().length > 0);
  const asks = said.filter((m) => m.role === "user");
  const lastAnswer = [...said].reverse().find((m) => m.role === "assistant");
  const last = said[said.length - 1];
  return {
    version: CARD_VERSION,
    goal: asks[0] ? clip(asks[0].text, ITEM_CHARS) : null,
    latestAsk: asks.length > 1 ? clip(asks[asks.length - 1]!.text, ITEM_CHARS) : null,
    lastAnswer: lastAnswer ? clip(lastAnswer.text, ITEM_CHARS) : null,
    asks: asks.length,
    updatedAt: last?.at ?? null,
  };
}

/** The card as the text an agent reads first. Within CARD_MAX_CHARS, whatever the chat length. */
export function renderChatCard(card: ChatCard): string {
  const lines = ["Chat state (Relay card):"];
  if (card.goal) lines.push(`- Started with: ${card.goal}`);
  lines.push(`- Things asked so far: ${card.asks}`);
  if (card.latestAsk) lines.push(`- Latest ask: ${card.latestAsk}`);
  if (card.lastAnswer) lines.push(`- Last answer: ${card.lastAnswer}`);
  if (card.updatedAt) lines.push(`- Last activity: ${card.updatedAt}`);
  lines.push("- Check the repo (git status, git diff --stat) before changing anything: this card is a summary, not the truth.");
  const text = lines.join("\n");
  return text.length <= CARD_MAX_CHARS ? text : `${text.slice(0, CARD_MAX_CHARS - 1)}…`;
}
