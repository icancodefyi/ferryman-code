// Ferryman: one ACP agent's saved chat, read through the agent's own ACP mode (docs/chat-system.md). Starts the agent with
// its ACP flag, sends `initialize`, then `session/load` for one session it already has, and keeps what the agent replays as
// `session/update` notifications. Read-only: no prompt is sent (so no quota is used), the agent's files are not changed,
// and the process is stopped as soon as the replay is done.
//
// Not every ACP agent replays history: Antigravity's `agy` does not (see agySessions.ts), Cline's `cline --acp` does. An
// agent that does not advertise `loadSession`, or replays nothing, gives an empty transcript rather than an error.
import { spawn } from "node:child_process";
import { dirname } from "node:path";

import { agentEnvironment } from "./acpAgents.ts";
import { hostSpawn, stopChild } from "./hostSpawn.ts";

export interface AcpReplayMessage {
  readonly role: "user" | "assistant";
  readonly text: string;
}

const TIMEOUT_MS = 30_000;
const PROTOCOL_VERSION = 1;

/** Joins the text chunks of each message: an agent streams one message as many chunks, all of one role in a row. */
export function foldReplay(notifications: ReadonlyArray<unknown>): ReadonlyArray<AcpReplayMessage> {
  const out: { role: "user" | "assistant"; text: string }[] = [];
  for (const note of notifications) {
    const update = (note as { params?: { update?: { sessionUpdate?: unknown; content?: unknown } } } | null)?.params?.update;
    if (!update) continue;
    const kind = update.sessionUpdate;
    const role = kind === "user_message_chunk" ? "user" : kind === "agent_message_chunk" ? "assistant" : undefined;
    if (!role) continue;
    const content = update.content as { type?: unknown; text?: unknown } | undefined;
    if (content?.type !== "text" || typeof content.text !== "string" || content.text.length === 0) continue;
    const last = out[out.length - 1];
    if (last && last.role === role) last.text += content.text;
    else out.push({ role, text: content.text });
  }
  return out.map((m) => ({ role: m.role, text: m.text.trim() })).filter((m) => m.text.length > 0);
}

/**
 * Loads one saved session from an ACP agent: `command args` is the agent's ACP mode (for Cline, `cline --acp`), run in the
 * session's own folder. Resolves with the replayed messages; rejects with a message the page can show.
 */
export async function loadAcpSession(
  command: string,
  args: ReadonlyArray<string>,
  cwd: string,
  sessionId: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<ReadonlyArray<AcpReplayMessage>> {
  // The host's variables as a CLI run by hand sees them, never the runtime's own (its tokens); a script an npm install made
  // needs the `node` that sits in its own folder.
  const clean = agentEnvironment(env);
  if (command.startsWith("/")) clean.PATH = [dirname(command), clean.PATH].filter(Boolean).join(":");
  const run = await hostSpawn(command, args, clean).catch(() => {
    throw new Error(`The agent could not start: spawn ${command} ENOENT`);
  });
  return new Promise((resolve, reject) => {
    const child = spawn(run.command, run.args, { cwd, env: clean, shell: run.shell, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    const pending = new Map<number, (msg: Record<string, unknown>) => void>();
    const notes: unknown[] = [];
    let nextId = 1;
    let buffer = "";
    let settled = false;
    let stderr = "";

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopChild(child);
      fn();
    };
    const timer = setTimeout(() => finish(() => reject(new Error("The agent did not answer in time."))), TIMEOUT_MS);

    const request = (method: string, params: unknown) =>
      new Promise<Record<string, unknown>>((ok) => {
        const id = nextId++;
        pending.set(id, ok);
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      });

    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 2000) stderr += d.toString();
    });
    child.on("error", (err) => finish(() => reject(new Error(`The agent could not start: ${err.message}`))));
    child.on("exit", () => {
      if (!settled) finish(() => reject(new Error(`The agent stopped before it replied. ${stderr.slice(0, 300)}`.trim())));
    });
    child.stdout.on("data", (d: Buffer) => {
      buffer += d.toString();
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (typeof msg.id === "number" && pending.has(msg.id)) {
          const ok = pending.get(msg.id)!;
          pending.delete(msg.id);
          ok(msg);
        } else if (msg.method === "session/update") {
          notes.push(msg);
        }
      }
    });

    void (async () => {
      const init = await request("initialize", {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {},
        clientInfo: { name: "ferryman-code", version: "0" },
      });
      if (init.error) return finish(() => reject(new Error("The agent refused to start its ACP session.")));
      const caps = (init.result as { agentCapabilities?: { loadSession?: unknown } } | undefined)?.agentCapabilities;
      if (!caps?.loadSession) return finish(() => resolve([]));
      const loaded = await request("session/load", { sessionId, cwd, mcpServers: [] });
      if (loaded.error) return finish(() => reject(new Error("The agent could not open that session.")));
      // The replay arrives before the load's reply; give any trailing notifications a moment, then fold them.
      setTimeout(() => finish(() => resolve(foldReplay(notes))), 250);
    })();
  });
}
