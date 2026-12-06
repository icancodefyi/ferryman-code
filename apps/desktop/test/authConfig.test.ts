import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { readAuthUrl } from "../src/authConfig.ts";

const dir = mkdtempSync(join(tmpdir(), "auth-config-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const write = (name: string, text: string) => {
  const file = join(dir, name);
  writeFileSync(file, text);
  return file;
};

describe("the sign-in server's address", () => {
  it("is the url in auth.json, trimmed", () => {
    expect(readAuthUrl(write("a.json", '{ "url": "  https://auth.example.com " }'))).toBe("https://auth.example.com");
  });

  it("is none when it is empty, missing, not a string, or not JSON: then no sign-in is asked for", () => {
    expect(readAuthUrl(write("b.json", '{ "url": "" }'))).toBeUndefined();
    expect(readAuthUrl(write("c.json", "{}"))).toBeUndefined();
    expect(readAuthUrl(write("d.json", '{ "url": 5 }'))).toBeUndefined();
    expect(readAuthUrl(write("e.json", "not json"))).toBeUndefined();
    expect(readAuthUrl(join(dir, "missing.json"))).toBeUndefined();
  });

  it("ships with an empty address in the repo", () => {
    expect(readAuthUrl(join(__dirname, "../auth.json"))).toBeUndefined();
  });
});
