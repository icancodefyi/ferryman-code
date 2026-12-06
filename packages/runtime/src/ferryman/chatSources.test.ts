import { expect, test } from "vitest";
import { CHAT_SOURCES, newestFirst, uniqueById, unavailable } from "./chatSources.ts";

test("every agent Ferryman can read is listed once, in the page's order", () => {
  expect(CHAT_SOURCES).toEqual(["claudeAgent", "codex", "opencode", "antigravity", "cline"]);
});

test("sessions are newest first, then by id, so a page never reorders between reads", () => {
  const sessions = [
    { id: "b", updatedAt: "2026-12-05T10:00:00Z" },
    { id: "a", updatedAt: "2026-12-05T10:00:00Z" },
    { id: "c", updatedAt: "2026-12-06T10:00:00Z" },
  ];
  expect(newestFirst(sessions).map((s) => s.id)).toEqual(["c", "a", "b"]);
  expect(newestFirst([...sessions].reverse()).map((s) => s.id)).toEqual(["c", "a", "b"]);
});

test("sorting copies: the input is left as it was", () => {
  const sessions = [{ id: "x", updatedAt: "1" }, { id: "y", updatedAt: "2" }];
  newestFirst(sessions);
  expect(sessions.map((s) => s.id)).toEqual(["x", "y"]);
});

test("a session met twice is listed once, the first one winning", () => {
  const list = uniqueById([{ id: "a", t: 1 }, { id: "b", t: 2 }, { id: "a", t: 3 }]);
  expect(list).toEqual([{ id: "a", t: 1 }, { id: "b", t: 2 }]);
});

test("a source that cannot be read answers with its reason and no sessions", () => {
  expect(unavailable("Not installed")).toEqual({ available: false, problem: "Not installed", sessions: [] });
});
