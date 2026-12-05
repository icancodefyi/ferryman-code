import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { claudeSessionFile, headIsResumable } from "./claudeResumeHead.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "relay-head-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const line = (o: object) => JSON.stringify(o) + "\n";
const write = (...rows: object[]) => {
  const file = join(dir, "s.jsonl");
  writeFileSync(file, rows.map(line).join(""));
  return file;
};

test("a head after the last compaction can be resumed at", async () => {
  const file = write({ type: "user", uuid: "a" }, { type: "system", subtype: "compact_boundary", uuid: "b" }, { type: "assistant", uuid: "c" });
  expect(await headIsResumable(file, "c")).toBe(true);
});

test("a head from before the last compaction cannot", async () => {
  const file = write({ type: "assistant", uuid: "old" }, { type: "system", subtype: "compact_boundary", uuid: "b" }, { type: "assistant", uuid: "c" });
  expect(await headIsResumable(file, "old")).toBe(false);
});

test("a head the file does not contain cannot", async () => {
  expect(await headIsResumable(write({ type: "assistant", uuid: "x" }), "missing")).toBe(false);
});

test("a session never compacted resumes anywhere in it", async () => {
  expect(await headIsResumable(write({ uuid: "a" }, { uuid: "b" }), "a")).toBe(true);
});

test("a missing file never blocks the old behaviour", async () => {
  expect(await headIsResumable(join(dir, "nope.jsonl"), "a")).toBe(true);
});

test("the session file is under the config folder, in the folder named after the working directory", () => {
  const file = claudeSessionFile("/Users/me/dev/app.in", "sid", { CLAUDE_CONFIG_DIR: "/cfg" });
  expect(file).toBe("/cfg/projects/-Users-me-dev-app-in/sid.jsonl");
});
