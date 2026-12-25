import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agentIdFor, findExecutable, findKnownAcpAgents, KNOWN_ACP_AGENTS, probeAcp, splitCommandLine, type KnownAcpAgent } from "./acpAgents.ts";

// A stand-in for an ACP agent: a script that answers `initialize` the way a real one does.
const FAKE_ACP_AGENT = `#!${process.execPath}
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  for (const line of buf.split("\\n")) {
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.method === "initialize") {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1, agentInfo: { name: "fake-agent", version: "9.9" }, agentCapabilities: { loadSession: true }, authMethods: [{ id: "x", name: "Sign in with Fake" }] } }) + "\\n");
    }
  }
  buf = "";
});
`;
// Something that runs but is not an ACP agent: it prints a banner and exits.
const NOT_AN_AGENT = `#!${process.execPath}
console.log("hello, I am a normal command line tool");
`;
// Starts but never answers.
const SILENT = `#!${process.execPath}
setInterval(() => {}, 1000);
`;
// Answers only when started with `--acp`, like an agent whose flag was renamed.
const FLAG_AGENT = `#!${process.execPath}
if (!process.argv.includes("--acp")) { console.error("unknown option"); process.exit(2); }
${FAKE_ACP_AGENT.split("\n").slice(1).join("\n")}
`;

let dir: string;
const script = (name: string, body: string) => {
  const file = join(dir, name);
  writeFileSync(file, body);
  if (process.platform === "win32") {
    // As npm installs a command: the script for other systems under the bare name, and a .cmd that runs it with Node.
    writeFileSync(`${file}.cjs`, body.replace(/^#!.*\n/, ""));
    writeFileSync(`${file}.cmd`, `@"${process.execPath}" "%~dp0${name}.cjs" %*\r\n`);
    return `${file}.cmd`;
  }
  chmodSync(file, 0o755);
  return file;
};

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "acp-agents-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the list of known agents", () => {
  it("has unique ids and commands, ids safe to use as settings keys, and at least one flag each", () => {
    const ids = KNOWN_ACP_AGENTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(KNOWN_ACP_AGENTS.map((a) => a.command)).size).toBe(KNOWN_ACP_AGENTS.length);
    for (const a of KNOWN_ACP_AGENTS) {
      expect(a.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(a.modes.length).toBeGreaterThan(0);
      expect(a.signIn.length).toBeGreaterThan(0);
    }
  });

  it("does not list agents that have their own driver", () => {
    for (const own of ["claude", "codex", "opencode", "antigravity", "cursor", "grok", "muse", "pi"]) {
      expect(KNOWN_ACP_AGENTS.map((a) => a.id)).not.toContain(own);
    }
  });
});

describe("findExecutable", () => {
  it("finds a command in PATH or in the extra folders, and a path as it stands", () => {
    const file = script("tool-a", "#!/bin/sh\n");
    expect(findExecutable("tool-a", { PATH: dir }, [])).toBe(file);
    expect(findExecutable("tool-a", { PATH: "" }, [dir])).toBe(file);
    expect(findExecutable(file, {}, [])).toBe(file);
    expect(findExecutable("no-such-tool-xyz", { PATH: dir }, [dir])).toBeUndefined();
  });

  it("does not treat a file that is not executable as found", () => {
    writeFileSync(join(dir, "plain.txt"), "x");
    expect(findExecutable("plain.txt", { PATH: dir }, [])).toBeUndefined();
  });
});

describe("probeAcp", () => {
  it("reads what an agent says about itself", async () => {
    const probe = await probeAcp(script("fake-agent", FAKE_ACP_AGENT), []);
    expect(probe).toEqual({ ok: true, name: "fake-agent", version: "9.9", loadSession: true, authMethods: ["Sign in with Fake"] });
  });

  it("says so when the command is not an ACP agent, or never answers", async () => {
    const plain = await probeAcp(script("plain-tool", NOT_AN_AGENT), []);
    expect(plain.ok).toBe(false);
    const missing = await probeAcp(join(dir, "does-not-exist"), []);
    expect(missing).toEqual({ ok: false, reason: expect.stringContaining("could not start") });
  });

  it("stops an agent that does not answer, within its time", async () => {
    // Not waiting the full probe time: the process is killed when this resolves, so a short race proves it is not left running.
    const result = await Promise.race([probeAcp(script("silent", SILENT), []), new Promise((r) => setTimeout(() => r("still waiting"), 500))]);
    expect(result).toBe("still waiting");
  });
});

describe("findKnownAcpAgents", () => {
  const agent = (id: string, command: string, modes: ReadonlyArray<ReadonlyArray<string>>): KnownAcpAgent => ({
    id,
    label: id,
    command,
    modes,
    signIn: "Sign in.",
    verified: false,
  });

  it("offers an agent only once it answers, trying each way to start it in turn", async () => {
    script("flag-agent", FLAG_AGENT);
    script("not-acp", NOT_AN_AGENT);
    const env = { PATH: dir };
    const found = await findKnownAcpAgents(env, [
      agent("flagged", "flag-agent", [["--experimental-acp"], ["--acp"]]),
      agent("banner", "not-acp", [["--acp"]]),
      agent("absent", "no-such-agent-xyz", [["--acp"]]),
    ]);
    expect(found.map((f) => f.agent.id)).toEqual(["flagged"]);
    expect(found[0]!.args).toEqual(["--acp"]);
    expect(found[0]!.probe.name).toBe("fake-agent");
  });
});

describe("agentIdFor and splitCommandLine", () => {
  it("makes a settings key from an executable's name", () => {
    expect(agentIdFor("/usr/local/bin/My Agent")).toBe("my-agent");
    expect(agentIdFor("C:/tools/agent.exe")).toBe("agent");
    expect(agentIdFor("///")).toBe("agent");
  });

  it("splits what a person types, honouring quotes", () => {
    expect(splitCommandLine("cline --acp")).toEqual({ command: "cline", args: ["--acp"] });
    expect(splitCommandLine('"/Applications/My Agent/agent" --mode "fast one"')).toEqual({ command: "/Applications/My Agent/agent", args: ["--mode", "fast one"] });
    expect(splitCommandLine("   ")).toBeUndefined();
  });
});
