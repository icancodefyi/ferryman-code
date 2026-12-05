import { expect, test } from "vitest";
import { CARD_MAX_CHARS, MAX_FILES, RECENT_ASKS, buildChatCard, clip, filesFromStatus, renderChatCard } from "./chatCard.ts";

const at = (n: number) => `2026-12-05T10:${String(n % 60).padStart(2, "0")}:00.000Z`;
const ask = (text: string, n: number) => ({ role: "user" as const, text, at: at(n) });
const say = (text: string, n: number) => ({ role: "assistant" as const, text, at: at(n) });

test("the card names what the chat opened with, its latest asks and the last answer, and counts the asks", () => {
  const card = buildChatCard([
    ask("Add retry to the payment webhook", 1),
    say("Added an idempotency key.", 2),
    ask("Now fix the failing tests", 3),
    say("Running the tests.", 4),
  ]);
  expect(card.goal).toBe("Add retry to the payment webhook");
  expect(card.recentAsks).toEqual(["Add retry to the payment webhook", "Now fix the failing tests"]);
  expect(card.lastAnswer).toBe("Running the tests.");
  expect(card.asks).toBe(2);
  expect(card.updatedAt).toBe(at(4));
});

test("a long chat carries its latest asks, not only its first: the goal may have moved on", () => {
  const messages = Array.from({ length: 10 }, (_, i) => ask(`ask ${i + 1}`, i));
  const card = buildChatCard(messages);
  expect(card.goal).toBe("ask 1");
  expect(card.recentAsks).toEqual(["ask 8", "ask 9", "ask 10"]);
  expect(card.recentAsks).toHaveLength(RECENT_ASKS);
  const text = renderChatCard(card);
  expect(text).toContain("Opened with: ask 1");
  expect(text).toContain("The latest 3, oldest first");
  expect(text).toContain("- ask 10");
});

test("a short chat shows all its asks and does not repeat the first as 'opened with'", () => {
  const text = renderChatCard(buildChatCard([ask("one", 1), ask("two", 2)]));
  expect(text).not.toContain("Opened with");
  expect(text).toContain("All of them, oldest first");
});

test("an empty chat has an empty card", () => {
  expect(buildChatCard([])).toMatchObject({ goal: null, recentAsks: [], lastAnswer: null, asks: 0, changedFiles: [], updatedAt: null });
});

test("the same input always gives the same card", () => {
  const messages = [ask("Plan the migration", 1), say("Step one.", 2)];
  expect(buildChatCard(messages, ["a.ts"])).toEqual(buildChatCard(messages, ["a.ts"]));
});

test("changed files are listed once each, capped, with the rest counted", () => {
  const files = Array.from({ length: MAX_FILES + 7 }, (_, i) => `src/file${i}.ts`);
  const card = buildChatCard([ask("go", 1)], [...files, "src/file0.ts"]);
  expect(card.changedFiles).toHaveLength(MAX_FILES);
  expect(card.moreFiles).toBe(7);
  const text = renderChatCard(card);
  expect(text).toContain("src/file0.ts");
  expect(text).toContain("and 7 more");
  expect(renderChatCard(buildChatCard([ask("go", 1)]))).toContain("No files changed");
});

test("git status output becomes paths: renames to their new name, quotes removed, junk skipped", () => {
  const status = [" M src/a.ts", "?? new file.ts", "R  old.ts -> src/renamed.ts", 'A  "weird \\"name\\".ts"', "", "xx", "!"].join("\n");
  expect(filesFromStatus(status)).toEqual(["src/a.ts", "new file.ts", "src/renamed.ts", 'weird "name".ts']);
  expect(filesFromStatus("")).toEqual([]);
});

test("long text is cut at a word, with the cut marked", () => {
  const out = clip("word ".repeat(400), 100);
  expect(out.length).toBeLessThanOrEqual(100);
  expect(out.endsWith("…")).toBe(true);
  expect(out.includes("  ")).toBe(false);
});

test("the rendered card stays within its size budget however long the chat or the file list is", () => {
  const messages = Array.from({ length: 500 }, (_, i) => (i % 2 === 0 ? ask(`message ${i} `.repeat(200), i) : say(`message ${i} `.repeat(200), i)));
  const files = Array.from({ length: 200 }, (_, i) => `a/very/long/path/to/some/deeply/nested/file-number-${i}.tsx`);
  const text = renderChatCard(buildChatCard(messages, files));
  expect(text.length).toBeLessThanOrEqual(CARD_MAX_CHARS);
  expect(text).toContain("Asked so far: 250");
  expect(text.endsWith("…") || text.includes("check the repo")).toBe(true);
});
