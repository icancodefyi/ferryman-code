import { expect, test } from "vitest";
import { CARD_MAX_CHARS, buildChatCard, clip, renderChatCard } from "./chatCard.ts";

const at = (n: number) => `2026-12-05T10:${String(n).padStart(2, "0")}:00.000Z`;

test("the card names the first ask, the latest ask and the last answer, and counts the asks", () => {
  const card = buildChatCard([
    { role: "user", text: "Add retry to the payment webhook", at: at(1) },
    { role: "assistant", text: "Added an idempotency key.", at: at(2) },
    { role: "user", text: "Now fix the failing tests", at: at(3) },
    { role: "assistant", text: "Running the tests.", at: at(4) },
  ]);
  expect(card.goal).toBe("Add retry to the payment webhook");
  expect(card.latestAsk).toBe("Now fix the failing tests");
  expect(card.lastAnswer).toBe("Running the tests.");
  expect(card.asks).toBe(2);
  expect(card.updatedAt).toBe(at(4));
});

test("a single ask has no latest ask; an empty chat has an empty card", () => {
  const one = buildChatCard([{ role: "user", text: "Hello", at: at(1) }]);
  expect(one.latestAsk).toBeNull();
  const none = buildChatCard([]);
  expect(none).toMatchObject({ goal: null, latestAsk: null, lastAnswer: null, asks: 0, updatedAt: null });
});

test("the same messages always give the same card", () => {
  const messages = [
    { role: "user" as const, text: "Plan the migration", at: at(1) },
    { role: "assistant" as const, text: "Step one.", at: at(2) },
  ];
  expect(buildChatCard(messages)).toEqual(buildChatCard(messages));
});

test("long text is cut at a word, with the cut marked", () => {
  const long = "word ".repeat(400);
  const out = clip(long, 100);
  expect(out.length).toBeLessThanOrEqual(100);
  expect(out.endsWith("…")).toBe(true);
  expect(out.includes("  ")).toBe(false);
});

test("the rendered card stays within its size budget however long the chat is", () => {
  const messages = Array.from({ length: 500 }, (_, i) => ({
    role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    text: `message ${i} `.repeat(200),
    at: at(i % 60),
  }));
  const text = renderChatCard(buildChatCard(messages));
  expect(text.length).toBeLessThanOrEqual(CARD_MAX_CHARS);
  expect(text).toContain("Things asked so far: 250");
  expect(text).toContain("Check the repo");
});
