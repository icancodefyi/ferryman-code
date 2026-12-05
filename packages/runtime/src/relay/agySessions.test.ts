import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { findAgy, inFolder, parseAgyList, type AgySession } from "./agySessions.ts";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "relay-agy-"));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

test("a session/list result becomes sessions, with a default title and the next page's cursor", () => {
  const page = parseAgyList({
    sessions: [
      { sessionId: "a", cwd: "/x/one", title: "  Landing page  ", updatedAt: "2026-09-18T10:00:00Z" },
      { sessionId: "b", cwd: "/x/two", title: "", updatedAt: "2026-09-19T10:00:00Z" },
      { sessionId: "c" },
      { cwd: "/x/three" },
    ],
    nextCursor: "page-2",
  });
  expect(page.sessions).toEqual([
    { id: "a", cwd: "/x/one", title: "Landing page", updatedAt: "2026-09-18T10:00:00Z" },
    { id: "b", cwd: "/x/two", title: "Antigravity chat", updatedAt: "2026-09-19T10:00:00Z" },
  ]);
  expect(page.next).toBe("page-2");
});

test("junk results give no sessions and no next page", () => {
  expect(parseAgyList(undefined)).toEqual({ sessions: [], next: undefined });
  expect(parseAgyList({ sessions: "nope" })).toEqual({ sessions: [], next: undefined });
  expect(parseAgyList({ sessions: [], nextCursor: "" }).next).toBeUndefined();
});

test("only sessions that ran in the folder itself are kept, newest first", () => {
  const sessions: AgySession[] = [
    { id: "old", cwd: join(base, "app"), title: "old", updatedAt: "2026-09-01T00:00:00Z" },
    { id: "new", cwd: join(base, "app"), title: "new", updatedAt: "2026-09-20T00:00:00Z" },
    { id: "inner", cwd: join(base, "app", "sub"), title: "a folder inside", updatedAt: "2026-09-21T00:00:00Z" },
    { id: "other", cwd: join(base, "elsewhere"), title: "elsewhere", updatedAt: "2026-09-22T00:00:00Z" },
  ];
  mkdirSync(join(base, "app", "sub"), { recursive: true });
  expect(inFolder(sessions, join(base, "app")).map((s) => s.id)).toEqual(["new", "old"]);
});

test("a folder reached through a link matches the sessions recorded under its real path", () => {
  mkdirSync(join(base, "real"));
  symlinkSync(join(base, "real"), join(base, "link"));
  const sessions: AgySession[] = [{ id: "s", cwd: join(base, "real"), title: "s", updatedAt: undefined }];
  expect(inFolder(sessions, join(base, "link")).map((s) => s.id)).toEqual(["s"]);
});

test("agy is found on PATH or in a usual folder, and nowhere else", () => {
  mkdirSync(join(base, "bin"));
  mkdirSync(join(base, "usual"));
  expect(findAgy({ PATH: join(base, "bin") }, [join(base, "usual")])).toBeUndefined();
  writeFileSync(join(base, "usual", "agy"), "");
  expect(findAgy({ PATH: join(base, "bin") }, [join(base, "usual")])).toBe(join(base, "usual", "agy"));
  writeFileSync(join(base, "bin", "agy"), "");
  // PATH comes first.
  expect(findAgy({ PATH: join(base, "bin") }, [join(base, "usual")])).toBe(join(base, "bin", "agy"));
});
