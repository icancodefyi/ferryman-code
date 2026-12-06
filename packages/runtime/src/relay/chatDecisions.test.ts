import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { addDecision, decisionFile, handoffLines, MAX_DECISIONS, MAX_DECISION_CHARS, readDecisions, removeDecision } from "./chatDecisions.ts";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "relay-decisions-"));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

const T = "caveman:6378c930-5b3c/odd id";
const at = "2026-12-06T10:00:00.000Z";

test("a decision is recorded, kept across reads, and listed oldest first", () => {
  addDecision(base, T, "We use Postgres, not MySQL: we need JSONB.", at, "d1");
  addDecision(base, T, "The codename is PELICAN-7.", at, "d2");
  expect(readDecisions(base, T).map((d) => d.id)).toEqual(["d1", "d2"]);
});

test("the same words again add nothing, whatever the spacing or case", () => {
  addDecision(base, T, "Use Postgres", at, "d1");
  const again = addDecision(base, T, "  use   POSTGRES ", at, "d2");
  expect(again).toMatchObject({ ok: true, added: false });
  expect(readDecisions(base, T)).toHaveLength(1);
});

test("an empty, over-long or surplus decision is refused with a reason and changes nothing", () => {
  expect(addDecision(base, T, "   ", at, "x")).toMatchObject({ ok: false });
  expect(addDecision(base, T, "x".repeat(MAX_DECISION_CHARS + 1), at, "x")).toMatchObject({ ok: false });
  for (let i = 0; i < MAX_DECISIONS; i++) addDecision(base, T, `decision ${i}`, at, `d${i}`);
  const over = addDecision(base, T, "one too many", at, "z");
  expect(over).toMatchObject({ ok: false });
  expect(readDecisions(base, T)).toHaveLength(MAX_DECISIONS);
});

test("removing one leaves the rest, and an unknown id changes nothing", () => {
  addDecision(base, T, "a", at, "d1");
  addDecision(base, T, "b", at, "d2");
  expect(removeDecision(base, T, "d1").map((d) => d.id)).toEqual(["d2"]);
  expect(removeDecision(base, T, "nope").map((d) => d.id)).toEqual(["d2"]);
});

test("chats are kept apart, and any thread id gets a safe file name", () => {
  addDecision(base, "thread:a", "for a", at, "1");
  addDecision(base, "thread:b", "for b", at, "2");
  expect(readDecisions(base, "thread:a").map((d) => d.text)).toEqual(["for a"]);
  expect(decisionFile(base, "x".repeat(500))).toMatch(/[0-9a-f]{64}\.json$/u);
  expect(readdirSync(base).every((name) => /^[A-Za-z0-9_-]+\.json$/u.test(name))).toBe(true);
});

test("a damaged or foreign file is no decisions, never an error", () => {
  writeFileSync(decisionFile(base, T), "{ not json");
  expect(readDecisions(base, T)).toEqual([]);
  writeFileSync(decisionFile(base, T), JSON.stringify({ version: 99, decisions: [] }));
  expect(readDecisions(base, T)).toEqual([]);
});

test("a handoff carries every decision when they fit, and says how many it left out when they do not", () => {
  const all = Array.from({ length: 5 }, (_, i) => ({ id: `d${i}`, text: `decision number ${i}`, at }));
  expect(handoffLines(all)).toEqual(all.map((d) => d.text));
  const cut = handoffLines(all, 40);
  expect(cut[0]).toMatch(/older decisions are not repeated/u);
  expect(cut.at(-1)).toBe("decision number 4");
});
