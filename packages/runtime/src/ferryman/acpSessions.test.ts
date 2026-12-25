import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { foldReplay, loadAcpSession } from "./acpSessions.ts";
import { listClineSessions, parseClineSummary } from "./clineSessions.ts";

const note = (sessionUpdate: string, text: string) => ({
  jsonrpc: "2.0",
  method: "session/update",
  params: { sessionId: "s", update: { sessionUpdate, content: { type: "text", text } } },
});

describe("foldReplay", () => {
  it("joins streamed chunks of one role and keeps the order of turns", () => {
    const out = foldReplay([
      note("user_message_chunk", "hi "),
      note("user_message_chunk", "there"),
      note("agent_message_chunk", "Hello"),
      note("agent_message_chunk", ", how can I help?"),
      note("user_message_chunk", "fix the bug"),
    ]);
    expect(out).toEqual([
      { role: "user", text: "hi there" },
      { role: "assistant", text: "Hello, how can I help?" },
      { role: "user", text: "fix the bug" },
    ]);
  });

  it("ignores tool calls, plans, empty text and anything else the agent streams", () => {
    const out = foldReplay([
      { method: "session/update", params: { update: { sessionUpdate: "tool_call", title: "read" } } },
      note("agent_thought_chunk", "thinking"),
      note("user_message_chunk", "   "),
      note("user_message_chunk", "real question"),
      { method: "session/update", params: { update: { sessionUpdate: "agent_message_chunk", content: { type: "image" } } } },
    ]);
    expect(out).toEqual([{ role: "user", text: "real question" }]);
  });
});

describe("parseClineSummary", () => {
  it("reads the id, folder, the first line of the prompt without Cline's tag, and the end time", () => {
    const s = parseClineSummary({
      session_id: "1796_abc",
      cwd: "/work/app",
      prompt: '<user_input mode="act">fix the login bug\nmore detail</user_input>',
      started_at: "2026-12-05T13:35:02.698Z",
      ended_at: "2026-12-05T14:16:13.280Z",
      status: "failed",
    });
    expect(s).toEqual({
      id: "1796_abc",
      cwd: "/work/app",
      title: "fix the login bug",
      updatedAt: "2026-12-05T14:16:13.280Z",
      status: "failed",
    });
  });

  it("rejects files that are not a Cline session summary", () => {
    expect(parseClineSummary({ hello: "world" })).toBeUndefined();
    expect(parseClineSummary(null)).toBeUndefined();
  });
});

describe("listClineSessions", () => {
  it("lists each session folder newest first and skips anything unreadable", () => {
    const root = mkdtempSync(join(tmpdir(), "cline-sessions-"));
    try {
      const write = (id: string, body: unknown) => {
        mkdirSync(join(root, id), { recursive: true });
        writeFileSync(join(root, id, `${id}.json`), typeof body === "string" ? body : JSON.stringify(body));
      };
      write("old", { session_id: "old", cwd: "/a", prompt: "old one", ended_at: "2026-01-01T00:00:00Z" });
      write("new", { session_id: "new", cwd: "/a", prompt: "new one", ended_at: "2026-02-01T00:00:00Z" });
      write("broken", "{not json");
      mkdirSync(join(root, "empty"));
      const list = listClineSessions(root);
      expect(list.map((s) => s.id)).toEqual(["new", "old"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("answers an empty list when Cline has never been run", () => {
    expect(listClineSessions(join(tmpdir(), "no-such-cline-folder-xyz"))).toEqual([]);
  });
});

// Against the real Cline on this computer. The test setup points HOME at a scratch folder, so the real home is taken from
// CLINE_ACP_TEST_HOME (for example `CLINE_ACP_TEST_HOME=$HOME pnpm test`). Skipped when it is not set or Cline is absent.
const realHome = process.env.CLINE_ACP_TEST_HOME;
const realSession = realHome ? join(realHome, ".cline", "data", "sessions", "1796477702697_m92nr") : "";
const haveCline = Boolean(realHome) && existsSync(realSession);
describe.skipIf(!haveCline)("loadAcpSession against the installed Cline", () => {
  it("replays a saved session over ACP without sending a prompt", async () => {
    const env = { ...process.env, HOME: realHome };
    const messages = await loadAcpSession("cline", ["--acp"], realHome!, "1796477702697_m92nr", env);
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]).toEqual({ role: "user", text: "yoo wassup" });
  }, 60_000);
});

// A stand-in for an ACP agent that supports `session/load`: it replays a short chat, and its second reply says whether
// it can see a variable only the runtime has.
const REPLAYING_AGENT = `#!${process.execPath}
let buf = "";
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
const chunk = (sessionUpdate, text) => out({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s1", update: { sessionUpdate, content: { type: "text", text } } } });
process.stdin.on("data", (d) => {
  buf += d;
  const lines = buf.split("\\n");
  buf = lines.pop();
  for (const line of lines) {
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.method === "initialize") out({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1, agentInfo: { name: "replayer" }, agentCapabilities: { loadSession: process.env.NO_LOAD ? false : true } } });
    if (msg.method === "session/load") {
      chunk("user_message_chunk", "fix the ");
      chunk("user_message_chunk", "login bug");
      chunk("agent_message_chunk", "Done. token seen: " + (process.env.FERRYMAN_CODE_AUTH_TOKEN ?? "none") + ", cwd " + process.cwd());
      out({ jsonrpc: "2.0", id: msg.id, result: {} });
    }
  }
});
`;
describe("loadAcpSession with an agent that replays", () => {
  const dir = mkdtempSync(join(tmpdir(), "acp-replay-"));
  let agent = join(dir, "replayer");
  if (process.platform === "win32") {
    writeFileSync(`${agent}.cjs`, REPLAYING_AGENT.replace(/^#!.*\n/, ""));
    writeFileSync(`${agent}.cmd`, `@"${process.execPath}" "%~dp0${basename(agent)}.cjs" %*\r\n`);
    agent = `${agent}.cmd`;
  } else {
    writeFileSync(agent, REPLAYING_AGENT);
    chmodSync(agent, 0o755);
  }

  it("folds the replay into the chat, runs the agent in the session's folder, and hides the runtime's own variables from it", async () => {
    const env = { ...process.env, FERRYMAN_CODE_AUTH_TOKEN: "runtime-secret" };
    const messages = await loadAcpSession(agent, [], dir, "s1", env);
    expect(messages).toEqual([
      { role: "user", text: "fix the login bug" },
      { role: "assistant", text: expect.stringMatching(/^Done\. token seen: none, cwd /) },
    ]);
    expect(messages[1]!.text).not.toContain("runtime-secret");
  });

  it("gives an empty transcript, not an error, for an agent that cannot replay a session", async () => {
    expect(await loadAcpSession(agent, [], dir, "s1", { ...process.env, NO_LOAD: "1" })).toEqual([]);
  });

  it("says so when the command cannot start", async () => {
    await expect(loadAcpSession(join(dir, "missing"), [], dir, "s1")).rejects.toThrow(/could not start/);
  });
});
