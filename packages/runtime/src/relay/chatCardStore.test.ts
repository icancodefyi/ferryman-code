import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { buildChatCard, type CardMessage } from "./chatCard.ts";
import { cardFor, digestOf, fileFor, forgetCard, readStored, storedChats, writeAtomic } from "./chatCardStore.ts";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "relay-cards-"));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

const at = (n: number) => `2026-12-05T10:${String(n).padStart(2, "0")}:00.000Z`;
const chat: CardMessage[] = [
  { role: "user", text: "Add retry to the payment webhook", at: at(1) },
  { role: "assistant", text: "Added an idempotency key.", at: at(2) },
  { role: "user", text: "Now fix the failing tests", at: at(3) },
];

test("a card is saved on first use and is the same card as a rebuild from the messages", () => {
  const card = cardFor(base, "chat-1", chat);
  expect(card).toEqual(buildChatCard(chat));
  expect(readStored(base, "chat-1")?.card).toEqual(card);
});

test("a stored card is reused while the messages are unchanged", () => {
  cardFor(base, "chat-1", chat);
  const before = readFileSync(fileFor(base, "chat-1"), "utf8");
  cardFor(base, "chat-1", chat);
  expect(readFileSync(fileFor(base, "chat-1"), "utf8")).toBe(before);
});

test("a new message makes the card follow the record, not the old copy", () => {
  cardFor(base, "chat-1", chat);
  const more = [...chat, { role: "assistant" as const, text: "Tests pass now.", at: at(4) }];
  const card = cardFor(base, "chat-1", more);
  expect(card.lastAnswer).toBe("Tests pass now.");
  expect(readStored(base, "chat-1")?.digest).toBe(digestOf(more));
});

test("an unreadable card is rebuilt from the messages, never trusted", () => {
  writeFileSync(fileFor(base, "chat-1"), "{ not json");
  expect(readStored(base, "chat-1")).toBeUndefined();
  expect(cardFor(base, "chat-1", chat)).toEqual(buildChatCard(chat));
  expect(readStored(base, "chat-1")?.card.goal).toBe("Add retry to the payment webhook");
});

test("a card from another version is rebuilt", () => {
  writeFileSync(fileFor(base, "chat-1"), JSON.stringify({ version: 99, digest: digestOf(chat), card: { goal: "stale" } }));
  expect(readStored(base, "chat-1")).toBeUndefined();
  expect(cardFor(base, "chat-1", chat).goal).toBe("Add retry to the payment webhook");
});

test("a card whose digest does not match the messages is rebuilt", () => {
  writeFileSync(fileFor(base, "chat-1"), JSON.stringify({ version: 1, digest: "00000000", card: { goal: "wrong" } }));
  expect(cardFor(base, "chat-1", chat).goal).toBe("Add retry to the payment webhook");
});

test("the digest changes with any change to the record, and not with the same messages", () => {
  const same = chat.map((m) => ({ ...m }));
  expect(digestOf(same)).toBe(digestOf(chat));
  expect(digestOf([{ ...chat[0]!, text: "Add retry to the webhook" }, ...chat.slice(1)])).not.toBe(digestOf(chat));
  expect(digestOf([{ ...chat[0]!, at: at(9) }, ...chat.slice(1)])).not.toBe(digestOf(chat));
  expect(digestOf([])).not.toBe(digestOf(chat));
});

test("a write that fails before the rename leaves the old card in place", () => {
  cardFor(base, "chat-1", chat);
  const old = readFileSync(fileFor(base, "chat-1"), "utf8");
  // A temp file that is never renamed: the card file must still be the old one, whole.
  writeFileSync(`${fileFor(base, "chat-1")}.crashed.tmp`, "partial");
  expect(readFileSync(fileFor(base, "chat-1"), "utf8")).toBe(old);
  expect(readStored(base, "chat-1")?.card).toEqual(buildChatCard(chat));
});

test("writeAtomic replaces a file in one step and leaves no temp file behind", () => {
  const file = join(base, "x.json");
  writeAtomic(file, "first");
  writeAtomic(file, "second");
  expect(readFileSync(file, "utf8")).toBe("second");
  expect(readdirSync(base).filter((name) => name.endsWith(".tmp"))).toEqual([]);
});

test("only safe chat ids become file names", () => {
  expect(() => fileFor(base, "../etc/passwd")).toThrow();
  expect(() => fileFor(base, "a/b")).toThrow();
  expect(() => fileFor(base, "")).toThrow();
  expect(fileFor(base, "chat_1-2")).toBe(join(base, "chat_1-2.json"));
});

test("forgetting a card removes it, and forgetting twice is fine", () => {
  cardFor(base, "chat-1", chat);
  forgetCard(base, "chat-1");
  expect(existsSync(fileFor(base, "chat-1"))).toBe(false);
  expect(() => forgetCard(base, "chat-1")).not.toThrow();
});

test("the stored chats are the cards on disk, and nothing else", () => {
  expect(storedChats(join(base, "missing"))).toEqual([]);
  cardFor(base, "chat-a", chat);
  cardFor(base, "chat-b", chat);
  writeFileSync(join(base, "notes.txt"), "not a card");
  expect(storedChats(base).sort()).toEqual(["chat-a", "chat-b"]);
});

test("the card follows the changed files too: the same messages with other files rebuild it", () => {
  const first = cardFor(base, "chat-1", chat, ["a.ts"]);
  expect(first.changedFiles).toEqual(["a.ts"]);
  const second = cardFor(base, "chat-1", chat, ["a.ts", "b.ts"]);
  expect(second.changedFiles).toEqual(["a.ts", "b.ts"]);
  expect(readStored(base, "chat-1")?.digest).toBe(digestOf(chat, ["a.ts", "b.ts"]));
  expect(digestOf(chat, ["a.ts"])).not.toBe(digestOf(chat));
});

test("a version 1 card is rebuilt as the current version", () => {
  writeFileSync(fileFor(base, "chat-1"), JSON.stringify({ version: 1, digest: digestOf(chat), card: { goal: "old", latestAsk: "old" } }));
  expect(readStored(base, "chat-1")).toBeUndefined();
  expect(cardFor(base, "chat-1", chat).version).toBe(2);
});

test("a card for a chat with no messages is empty and still saved", () => {
  const card = cardFor(base, "empty", []);
  expect(card).toMatchObject({ goal: null, asks: 0 });
  expect(readStored(base, "empty")).toBeDefined();
});
