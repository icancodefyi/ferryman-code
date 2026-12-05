// Relay: a chat's state card. A short, fixed-size summary of where a chat stands, derived only from its messages and the
// files git says changed, so it can be rebuilt at any time and can never drift from the record. Any agent can read it,
// whichever model the chat runs on, so a switch sends the card rather than the whole conversation. Pure: no I/O here
// (chatCardStore.ts writes it).

export const CARD_VERSION = 2;
/** The card's whole size budget, in characters (about 1.5k tokens). Sections are cut to fit, never the whole card. */
export const CARD_MAX_CHARS = 6_000;
/** How many of the latest asks the card carries, and how many changed files it names. */
export const RECENT_ASKS = 3;
export const MAX_FILES = 30;

export interface CardMessage {
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly at: string;
}

export interface ChatCard {
  readonly version: typeof CARD_VERSION;
  /** The first thing asked: what the chat was opened with (a long chat's goal may have moved on: see recentAsks). */
  readonly goal: string | null;
  /** The latest asks, oldest first: what the chat is doing now. */
  readonly recentAsks: ReadonlyArray<string>;
  /** The last thing the agent said, cut short. */
  readonly lastAnswer: string | null;
  /** How many things were asked in the chat. */
  readonly asks: number;
  /** Files git reports changed in the chat's folder (at most MAX_FILES), and how many more there are. */
  readonly changedFiles: ReadonlyArray<string>;
  readonly moreFiles: number;
  /** When the chat last said something. */
  readonly updatedAt: string | null;
}

const GOAL_CHARS = 300;
const ASK_CHARS = 400;
const ANSWER_CHARS = 700;

/** Collapses whitespace and cuts at a word boundary, marking the cut. */
export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * The paths in `git status --porcelain` output, in the order git gave them: "XY path", a rename as its new path, and
 * quoted paths unquoted. Blank and malformed lines are skipped.
 */
export function filesFromStatus(porcelain: string): string[] {
  const files: string[] = [];
  for (const line of porcelain.split("\n")) {
    if (line.length < 4 || line[2] !== " ") continue;
    let file = line.slice(3);
    const arrow = file.indexOf(" -> ");
    if (arrow >= 0) file = file.slice(arrow + 4);
    if (file.startsWith('"') && file.endsWith('"') && file.length >= 2) file = file.slice(1, -1).replace(/\\"/gu, '"').replace(/\\\\/gu, "\\");
    if (file.length > 0) files.push(file);
  }
  return files;
}

/** The card for a chat's messages, oldest first, and the files git reports changed. Deterministic. */
export function buildChatCard(messages: ReadonlyArray<CardMessage>, files: ReadonlyArray<string> = []): ChatCard {
  const said = messages.filter((m) => m.text.trim().length > 0);
  const asks = said.filter((m) => m.role === "user");
  const lastAnswer = [...said].reverse().find((m) => m.role === "assistant");
  const last = said[said.length - 1];
  const unique = [...new Set(files)];
  return {
    version: CARD_VERSION,
    goal: asks[0] ? clip(asks[0].text, GOAL_CHARS) : null,
    recentAsks: asks.slice(-RECENT_ASKS).map((m) => clip(m.text, ASK_CHARS)),
    lastAnswer: lastAnswer ? clip(lastAnswer.text, ANSWER_CHARS) : null,
    asks: asks.length,
    changedFiles: unique.slice(0, MAX_FILES),
    moreFiles: Math.max(0, unique.length - MAX_FILES),
    updatedAt: last?.at ?? null,
  };
}

/** The card as the text an agent reads first. Within CARD_MAX_CHARS, whatever the chat length. */
export function renderChatCard(card: ChatCard): string {
  const lines = ["Chat state (Relay card):"];
  // A short chat's recent asks are all its asks, so its first ask is not repeated.
  if (card.goal && card.asks > RECENT_ASKS) lines.push(`- Opened with: ${card.goal}`);
  if (card.recentAsks.length > 0) {
    lines.push(`- Asked so far: ${card.asks}. ${card.asks > RECENT_ASKS ? `The latest ${card.recentAsks.length}` : "All of them"}, oldest first:`);
    for (const ask of card.recentAsks) lines.push(`  - ${ask}`);
  }
  if (card.lastAnswer) lines.push(`- Last answer: ${card.lastAnswer}`);
  if (card.changedFiles.length > 0) {
    lines.push(`- Files changed in the folder (git status): ${card.changedFiles.join(", ")}${card.moreFiles > 0 ? ` and ${card.moreFiles} more` : ""}`);
  } else {
    lines.push("- No files changed in the folder (git status).");
  }
  if (card.updatedAt) lines.push(`- Last activity: ${card.updatedAt}`);
  lines.push("- This card is a summary, not the truth: check the repo (git status, git diff --stat) before changing anything.");
  const text = lines.join("\n");
  return text.length <= CARD_MAX_CHARS ? text : `${text.slice(0, CARD_MAX_CHARS - 1)}…`;
}
