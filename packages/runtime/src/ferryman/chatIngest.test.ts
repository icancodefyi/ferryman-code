import { expect, test } from "vitest";
import { newMessages, type IngestMessage } from "./chatIngest.ts";

const m = (role: "user" | "assistant", text: string, n = 0): IngestMessage => ({ role, text, at: `2026-12-05T10:${String(n).padStart(2, "0")}:00.000Z` });

test("a chat that holds nothing takes the whole session", () => {
  const incoming = [m("user", "hello", 1), m("assistant", "hi", 2)];
  expect(newMessages([], incoming)).toEqual({ fresh: incoming, diverged: false });
});

test("messages the chat already holds are not added again", () => {
  const held = [{ role: "user", text: "hello" }, { role: "assistant", text: "hi" }];
  expect(newMessages(held, [m("user", "hello"), m("assistant", "hi")])).toEqual({ fresh: [], diverged: false });
});

test("only what comes after the last held message is new: a turn taken in the CLI", () => {
  const held = [{ role: "user", text: "hello" }, { role: "assistant", text: "hi" }];
  const result = newMessages(held, [m("user", "hello"), m("assistant", "hi"), m("user", "now fix the tests", 3), m("assistant", "done", 4)]);
  expect(result.fresh.map((x) => x.text)).toEqual(["now fix the tests", "done"]);
  expect(result.diverged).toBe(false);
});

test("a turn Ferryman ran natively and the agent also wrote to its file is not added twice", () => {
  const held = [
    { role: "user", text: "hello" },
    { role: "assistant", text: "hi" },
    { role: "user", text: "fix it" }, // Ferryman's own turn
    { role: "assistant", text: "fixed" },
  ];
  const incoming = [m("user", "hello"), m("assistant", "hi"), m("user", "fix it", 5), m("assistant", "fixed", 6), m("user", "and the docs", 7)];
  expect(newMessages(held, incoming).fresh.map((x) => x.text)).toEqual(["and the docs"]);
});

test("repeats count: a second 'ok' is new only when the chat holds one", () => {
  const held = [{ role: "user", text: "ok" }, { role: "assistant", text: "fine" }];
  const result = newMessages(held, [m("user", "ok"), m("assistant", "fine"), m("user", "ok", 3)]);
  expect(result.fresh.map((x) => x.text)).toEqual(["ok"]);
});

test("whitespace and wrapping differences do not make a message look new", () => {
  const held = [{ role: "assistant", text: "line one\nline two" }];
  expect(newMessages(held, [m("assistant", "line one   line two")]).fresh).toEqual([]);
});

test("the same words from the other side are a different message", () => {
  const held = [{ role: "user", text: "thanks" }];
  const result = newMessages(held, [m("user", "thanks"), m("assistant", "thanks", 2)]);
  expect(result.fresh.map((x) => x.role)).toEqual(["assistant"]);
});

test("an older gap is never filled in at the end: only messages after the last held one count", () => {
  // The chat was imported from the last messages only; the source has older ones the chat never took.
  const held = [{ role: "user", text: "late question" }, { role: "assistant", text: "late answer" }];
  const incoming = [m("user", "old question", 1), m("assistant", "old answer", 2), m("user", "late question", 3), m("assistant", "late answer", 4), m("user", "newest", 5)];
  expect(newMessages(held, incoming).fresh.map((x) => x.text)).toEqual(["newest"]);
});

test("a source with none of the chat's messages has diverged and adds nothing", () => {
  const held = [{ role: "user", text: "alpha" }];
  expect(newMessages(held, [m("user", "completely different"), m("assistant", "other")])).toEqual({ fresh: [], diverged: true });
});

test("empty messages are ignored on both sides", () => {
  const held = [{ role: "user", text: "a" }, { role: "assistant", text: "   " }];
  const result = newMessages(held, [m("user", "a"), m("assistant", ""), m("user", "b", 2)]);
  expect(result.fresh.map((x) => x.text)).toEqual(["b"]);
});

test("reading the same source twice adds nothing the second time", () => {
  const incoming = [m("user", "q1", 1), m("assistant", "a1", 2), m("user", "q2", 3)];
  const first = newMessages([{ role: "user", text: "q1" }, { role: "assistant", text: "a1" }], incoming);
  const held = [{ role: "user", text: "q1" }, { role: "assistant", text: "a1" }, ...first.fresh.map((x) => ({ role: x.role, text: x.text }))];
  expect(newMessages(held, incoming).fresh).toEqual([]);
});
