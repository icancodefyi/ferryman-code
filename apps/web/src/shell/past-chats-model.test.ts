import { expect, test } from "vitest";
import type { ChatImportSource } from "@caveman-app/session-protocol";
import { notImported } from "./past-chats-model.ts";

const session = (id: string, updated: string, imported = false) => ({ id, title: `chat ${id}`, created_at: updated, updated_at: updated, imported });

test("only chats Relay does not hold are listed, newest first, across agents", () => {
  const sources: ChatImportSource[] = [
    { source: "claudeAgent", available: true, sessions: [session("a", "2026-12-05T10:00:00Z"), session("b", "2026-12-05T12:00:00Z", true)] },
    { source: "codex", available: true, sessions: [session("c", "2026-12-05T11:00:00Z")] },
    { source: "opencode", available: true, sessions: [session("d", "2026-12-05T13:00:00Z")] },
  ];
  expect(notImported(sources).map((p) => `${p.source}:${p.id}`)).toEqual(["opencode:d", "codex:c", "claudeAgent:a"]);
});

test("an agent that cannot be read contributes nothing, and nothing found gives an empty list", () => {
  const sources: ChatImportSource[] = [
    { source: "antigravity", available: false, problem: "Not connected", sessions: [] },
    { source: "codex", available: true, sessions: [] },
  ];
  expect(notImported(sources)).toEqual([]);
  expect(notImported([])).toEqual([]);
});
