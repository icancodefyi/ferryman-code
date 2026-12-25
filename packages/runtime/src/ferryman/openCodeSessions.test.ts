import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sameFolder } from "./hostSpawn.ts";
import { exportOpenCodeSession, listOpenCodeSessions } from "./openCodeSessions.ts";

const win = process.platform === "win32";

/** An `opencode` on PATH as npm installs one: a `.cmd` launcher on Windows, a script elsewhere. */
function fakeOpenCode(source: string) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ferryman opencode ")));
  const bin = join(root, "bin");
  mkdirSync(bin);
  writeFileSync(join(root, "cli.cjs"), source.replaceAll("ROOT", JSON.stringify(root)));
  if (win) writeFileSync(join(bin, "opencode.cmd"), `@"${process.execPath}" "%~dp0..\\cli.cjs" %*\r\n`);
  else {
    writeFileSync(join(bin, "opencode"), `#!/bin/sh\nexec "${process.execPath}" "${join(root, "cli.cjs")}" "$@"\n`);
    chmodSync(join(bin, "opencode"), 0o755);
  }
  const { Path: _, ...rest } = process.env;
  return { root, env: { ...rest, PATH: bin + (win ? `;${process.env.SystemRoot}\\System32` : ":/usr/bin:/bin") } };
}

describe("OpenCode's sessions, through its own command", () => {
  it("lists the folder's sessions and reads one", async () => {
    const { root, env } = fakeOpenCode(`
      const [, verb, id] = process.argv.slice(2);
      if (verb === "list") console.log(JSON.stringify([{ id: "ses_1", title: "Fix it", created: 1, updated: 2, directory: ROOT }, { id: "ses_2", title: "Elsewhere", directory: "/somewhere/else" }]));
      else console.log(JSON.stringify({ messages: [{ type: "user", text: "Hello " + id, time: { created: 1 } }] }));`);
    expect(await listOpenCodeSessions(root, env)).toEqual({ sessions: [{ id: "ses_1", title: "Fix it", createdAt: new Date(1).toISOString(), updatedAt: new Date(2).toISOString() }] });
    expect((await exportOpenCodeSession("ses_1", root, env)).map((m) => m.text)).toEqual(["Hello ses_1"]);
  });

  it("says nothing is wrong when OpenCode has no sessions", async () => {
    const { root, env } = fakeOpenCode("");
    expect(await listOpenCodeSessions(root, env)).toEqual({ sessions: [] });
  });

  it("says when OpenCode is not installed", async () => {
    const { root } = fakeOpenCode("");
    expect((await listOpenCodeSessions(root, { PATH: join(root, "empty") })).problem).toBe("OpenCode isn't installed here.");
  });
});

it("compares folders as each system does", () => {
  expect(sameFolder("C:/Users/Me/app", "c:\\users\\me\\app", "win32")).toBe(true);
  expect(sameFolder("/a/App", "/a/app", "darwin")).toBe(false);
});
