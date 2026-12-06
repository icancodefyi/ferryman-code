import * as Effect from "effect/Effect";
import { afterEach, expect, test } from "vitest";
import { configureImportedHistory, importedHistoryFor, priorBlock, PRIOR_MESSAGE_CHARS, type PriorMessage } from "./importedHistory.ts";

afterEach(() => configureImportedHistory(undefined));
const say = (n: number): PriorMessage[] => Array.from({ length: n }, (_, i) => ({ role: i % 2 === 0 ? "user" : "assistant", text: `message ${i}` }));

test("nothing earlier means no block", () => {
  expect(priorBlock([])).toBe("");
  expect(priorBlock([{ role: "user", text: "   " }])).toBe("");
});

test("a short conversation is carried whole, oldest first, with who said each line", () => {
  expect(priorBlock(say(3))).toBe(
    ["Earlier in this chat, before you joined it (oldest first):", "Person: message 0", "Agent: message 1", "Person: message 2"].join("\n"),
  );
});

test("a long one keeps the latest messages that fit and says how many it left out", () => {
  const block = priorBlock(say(40), 120);
  expect(block).toContain("earlier messages are not repeated here");
  expect(block.endsWith("Agent: message 39")).toBe(true);
  expect(block).not.toContain("message 0\n");
});

test("one long message is cut, and whitespace is flattened", () => {
  const block = priorBlock([{ role: "user", text: `a\n\n   b ${"x".repeat(PRIOR_MESSAGE_CHARS * 2)}` }]);
  expect(block).toContain("Person: a b xxx");
  expect(block.split("\n")[1]!.length).toBeLessThanOrEqual(PRIOR_MESSAGE_CHARS + 20);
  expect(block.split("\n")[1]!.endsWith("…")).toBe(true);
});

test("at least the latest message is always carried, however small the budget", () => {
  expect(priorBlock(say(5), 1)).toContain("Person: message 4");
});

test("with nothing registered, or a failing reader, the chat has no earlier history and nothing breaks", async () => {
  expect(await Effect.runPromise(importedHistoryFor("t"))).toEqual([]);
  configureImportedHistory(() => Effect.die("boom"));
  expect(await Effect.runPromise(importedHistoryFor("t"))).toEqual([]);
  configureImportedHistory(() => Effect.succeed(say(2)));
  expect(await Effect.runPromise(importedHistoryFor("t"))).toHaveLength(2);
});
