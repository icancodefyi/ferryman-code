import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { writeAtomic } from "./atomicFile.ts";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "relay-atomic-"));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

test("writeAtomic replaces a file in one step and leaves no temp file behind", () => {
  const file = join(base, "x.json");
  writeAtomic(file, "first");
  writeAtomic(file, "second");
  expect(readFileSync(file, "utf8")).toBe("second");
  expect(readdirSync(base).filter((name) => name.endsWith(".tmp"))).toEqual([]);
});

test("it creates the folder when it is missing", () => {
  const file = join(base, "deeper", "x.json");
  writeAtomic(file, "hello");
  expect(readFileSync(file, "utf8")).toBe("hello");
});
