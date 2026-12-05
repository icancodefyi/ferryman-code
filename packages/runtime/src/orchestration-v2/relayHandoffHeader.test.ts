import { expect, test } from "vitest";
import { recentForHandoff, relayHandoffHeader } from "./relayHandoffHeader.ts";

test("names the first ask, the latest ask and the previous agent's last reply, then says to check git first", () => {
  const note = relayHandoffHeader([
    { role: "user", text: "Add retry to the payment webhook" },
    { role: "assistant", text: "Added an idempotency key." },
    { role: "user", text: "Now fix the two failing tests" },
    { role: "assistant", text: "Running   the tests\n now." },
  ]);
  expect(note).toContain("- First ask: Add retry to the payment webhook");
  expect(note).toContain("- Latest ask: Now fix the two failing tests");
  expect(note).toContain("- Previous agent's last reply: Running the tests now.");
  expect(note).toContain("git status");
});

test("one ask has no separate latest ask; long text is clipped; an empty history has no note", () => {
  const note = relayHandoffHeader([{ role: "user", text: "x".repeat(2000) }]);
  expect(note).not.toContain("Latest ask");
  expect(note.split("\n")[1]!.length).toBeLessThan(620);
  expect(relayHandoffHeader([])).toBe("");
});

const say = (n: number) => Array.from({ length: n }, (_, i) => ({ role: i % 2 === 0 ? ("user" as const) : ("assistant" as const), text: `m${i}` }));

test("a short chat travels whole", () => {
  const all = say(5);
  expect(recentForHandoff(all)).toEqual({ recent: all, left: [] });
});

test("a long chat sends only its latest messages and reports the rest as left out", () => {
  const all = say(10);
  const { recent, left } = recentForHandoff(all, 4, 1);
  expect(recent.map((m) => m.text)).toEqual(["m6", "m7", "m8", "m9"]);
  expect(left.map((m) => m.text)).toEqual(["m0", "m1", "m2", "m3", "m4", "m5"]);
});

test("empty messages do not count toward the latest ones", () => {
  const all = [...say(6), { role: "assistant" as const, text: "  " }];
  expect(recentForHandoff(all, 3, 1).recent.filter((m) => m.text.trim()).map((m) => m.text)).toEqual(["m3", "m4", "m5"]);
});

test("the note says how many earlier messages are not repeated", () => {
  const note = relayHandoffHeader(say(10), 6);
  expect(note).toContain("6 earlier messages are not repeated");
  expect(note).toContain("First ask: m0");
  expect(relayHandoffHeader(say(3))).not.toContain("earlier messages");
});

test("short messages reach further back, within the character budget", () => {
  const all = say(40);
  expect(recentForHandoff(all, 6, 1_000).recent).toHaveLength(40);
  expect(recentForHandoff(all, 6, 1).recent).toHaveLength(6);
});

test("long messages stop the window at the budget, but never below the minimum", () => {
  const big = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 === 0 ? ("user" as const) : ("assistant" as const), text: "x".repeat(5_000) }));
  const { recent, left } = recentForHandoff(big, 6, 24_000);
  expect(recent.length).toBe(6);
  expect(left.length).toBe(6);
  expect(recentForHandoff(big, 2, 24_000).recent.length).toBe(4);
});
