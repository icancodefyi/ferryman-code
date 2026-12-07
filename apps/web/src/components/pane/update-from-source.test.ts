import { describe, expect, it } from "vitest";
import { sourceNote } from "./update-from-source.ts";

describe("the line after Update from an agent", () => {
  it("says what was added, and that nothing was", () => {
    expect(sourceNote({ added: 3, status: "synced" }, "Claude Code")).toBe("Added 3 new messages from Claude Code.");
    expect(sourceNote({ added: 1, status: "synced" }, "Claude Code")).toBe("Added 1 new message from Claude Code.");
    expect(sourceNote({ added: 0, status: "synced" }, "Claude Code")).toBe("Up to date with Claude Code.");
  });
  it("says why a chat cannot be updated", () => {
    expect(sourceNote({ added: 0, status: "not_linked" }, "Codex")).toMatch(/not linked to a Codex session/);
    expect(sourceNote({ added: 0, status: "diverged" }, "Codex")).toMatch(/no longer matches/);
    expect(sourceNote({ added: 0, status: "unavailable", problem: "gone" }, "Codex")).toBe("gone");
  });
});
