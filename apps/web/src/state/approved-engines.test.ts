import { beforeEach, expect, test } from "vitest";
import { beginApproval, filterApproved, isApproved, noChoiceMade, readApproved, setApproved } from "./approved-engines.ts";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    window: { dispatchEvent: () => true },
  });
});

const engines = [{ id: "claude-agent" }, { id: "codex" }, { id: "antigravity" }];

test("before any choice every agent is added, so an existing setup keeps all of them", () => {
  expect(readApproved()).toBeNull();
  expect(filterApproved(engines, null).map((e) => e.id)).toEqual(["claude-agent", "codex", "antigravity"]);
  setApproved("codex", false);
  expect(readApproved()).toBeNull();
});

test("onboarding starts with none added; each is added or removed only when switched", () => {
  beginApproval();
  expect(filterApproved(engines, readApproved())).toEqual([]);
  setApproved("codex", true);
  setApproved("antigravity", true);
  setApproved("codex", false);
  const approved = readApproved();
  expect(filterApproved(engines, approved).map((e) => e.id)).toEqual(["antigravity"]);
  expect(isApproved(approved, "claude-agent")).toBe(false);
  beginApproval();
  expect(readApproved()).toEqual(["antigravity"]);
});

test("set up later with nothing found hides no agent that turns up afterwards, and never undoes a choice", () => {
  beginApproval();
  noChoiceMade();
  expect(readApproved()).toBeNull();
  beginApproval();
  setApproved("codex", true);
  noChoiceMade();
  expect(readApproved()).toEqual(["codex"]);
});
