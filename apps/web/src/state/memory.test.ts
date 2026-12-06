import { expect, test } from "vitest";
import { decisionsLine, includedWords, isMemory, mapLine, memorySummary, type Memory } from "./memory.ts";

const memory = (over: Partial<Memory> = {}): Memory => ({
  decisions: [],
  card: null,
  earlier: { count: 0 },
  map: { state: "none" },
  preview: { text: "", tokens: 0, included: { note: false, decisions: false, prior: false, map: false } },
  ...over,
});
const d = (text: string) => ({ id: text, text, at: "2026-12-06T10:00:00.000Z" });

test("the map in one line, whatever its state", () => {
  expect(mapLine({ state: "building" })).toBe("Building…");
  expect(mapLine({ state: "none" })).toBe("None for this folder");
  expect(mapLine({ state: "ready", files: 407, shown: 100, sent: true })).toBe("100 of 407 files");
  expect(mapLine({ state: "ready", files: 1, shown: 1, sent: false })).toBe("Not sent: only 1 file");
  expect(mapLine({ state: "ready", files: 12, shown: 9, sent: false })).toBe("Not sent: only 12 files");
  expect(mapLine({ state: "ready", files: 407, shown: 100, sent: false, off: true })).toBe("Off");
});

test("the decisions in one line: none, the one, or the count and the latest", () => {
  expect(decisionsLine([])).toBe("None yet");
  expect(decisionsLine([d("Use Postgres")])).toBe("Use Postgres");
  expect(decisionsLine([d("Use Postgres"), d("Codename PELICAN-7")])).toBe("2: Codename PELICAN-7");
});

test("the card's summary says only what the chat has", () => {
  expect(memorySummary(null)).toBe("…");
  expect(memorySummary(memory())).toBe("Nothing kept yet");
  expect(memorySummary(memory({ decisions: [d("a")], earlier: { count: 142 }, map: { state: "ready", files: 407, shown: 100, sent: true } }))).toBe("1 decision · 142 earlier · map");
  expect(memorySummary(memory({ decisions: [d("a"), d("b")], map: { state: "ready", files: 5, shown: 5, sent: false } }))).toBe("2 decisions");
  expect(memorySummary(memory({ decisions: [d("a")], map: { state: "ready", files: 407, shown: 100, sent: false, off: true } }))).toBe("1 decision");
});

test("the preview's parts named in order", () => {
  expect(includedWords({ note: true, decisions: true, prior: false, map: true })).toEqual(["where the chat is", "decisions", "project map"]);
  expect(includedWords({ note: false, decisions: false, prior: false, map: false })).toEqual([]);
});

test("an answer that is not a Memory is not taken for one", () => {
  expect(isMemory(memory())).toBe(true);
  expect(isMemory({})).toBe(false);
  expect(isMemory(undefined)).toBe(false);
  expect(isMemory({ ...memory(), decisions: undefined })).toBe(false);
});
