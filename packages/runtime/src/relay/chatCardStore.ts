// Relay: the chat state card on disk. One JSON file per chat under a base folder (the app's data folder, outside any repo).
// Writes are atomic: the new card goes to a temporary file, is flushed to disk, then renamed over the old one, so a
// crash leaves either the old card or the new one, never half of one. A card that is unreadable, from another version,
// or no longer matches its messages is rebuilt from the messages, which are the record. Nothing else is ever written.
import { mkdirSync, openSync, closeSync, fsyncSync, readFileSync, renameSync, unlinkSync, writeSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { CARD_VERSION, buildChatCard, type CardMessage, type ChatCard } from "./chatCard.ts";

/** The stored file: the card, the digest of the messages it was built from, and its version. */
export interface StoredCard {
  readonly version: typeof CARD_VERSION;
  readonly digest: string;
  readonly card: ChatCard;
}

/** A stable digest of the messages and the changed files: FNV-1a over their roles, texts, times and paths. Changes whenever the record does. */
export function digestOf(messages: ReadonlyArray<CardMessage>, files: ReadonlyArray<string> = []): string {
  let hash = 0x811c9dc5;
  const feed = (text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    hash ^= 0x1f;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  };
  for (const m of messages) {
    feed(m.role);
    feed(m.at);
    feed(m.text);
  }
  hash ^= 0x7f;
  for (const file of files) feed(file);
  return hash.toString(16).padStart(8, "0");
}

/** Only ids that are safe as a file name: the chat's own id, never a path. */
export function fileFor(base: string, chatId: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/u.test(chatId)) throw new Error(`Not a chat id a card can be stored under: ${chatId}`);
  return join(base, `${chatId}.json`);
}

/** Writes bytes so that the file is either the old one or the new one: temp file, fsync, rename, then fsync the folder. */
export function writeAtomic(file: string, text: string): void {
  mkdirSync(join(file, ".."), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const fd = openSync(temp, "w");
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(temp, file);
  const dir = openSync(join(file, ".."), "r");
  try {
    fsyncSync(dir);
  } catch {
    // Some systems refuse to sync a folder; the rename itself is already atomic.
  } finally {
    closeSync(dir);
  }
}

/**
 * The card for a chat, as its messages say it should be. A stored card that matches the messages is reused; any other
 * (missing, unreadable, another version, or built from older messages) is rebuilt, saved, and returned.
 */
export function cardFor(base: string, chatId: string, messages: ReadonlyArray<CardMessage>, files: ReadonlyArray<string> = []): ChatCard {
  const digest = digestOf(messages, files);
  const stored = readStored(base, chatId);
  if (stored !== undefined && stored.digest === digest) return stored.card;
  const card = buildChatCard(messages, files);
  writeAtomic(fileFor(base, chatId), JSON.stringify({ version: CARD_VERSION, digest, card } satisfies StoredCard));
  return card;
}

/** The stored card, or undefined when there is none or it cannot be trusted (never an exception). */
export function readStored(base: string, chatId: string): StoredCard | undefined {
  const file = fileFor(base, chatId);
  if (!existsSync(file)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<StoredCard>;
    if (parsed.version !== CARD_VERSION || typeof parsed.digest !== "string" || parsed.card === undefined) return undefined;
    return parsed as StoredCard;
  } catch {
    return undefined;
  }
}

/** Removes a chat's card (when the chat is deleted). Missing is not an error. */
export function forgetCard(base: string, chatId: string): void {
  try {
    unlinkSync(fileFor(base, chatId));
  } catch {
    // Already gone.
  }
}

/** The chat ids that have a stored card here. */
export function storedChats(base: string): string[] {
  if (!existsSync(base)) return [];
  return readdirSync(base)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -".json".length));
}
