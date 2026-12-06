// Ferryman: whether the user's own Antigravity CLI is signed in, asked the way Google documents for ACP clients.
// Starts `agy acp`, sends `initialize` and opens an empty `session/new` in a temp folder: no prompt is sent, so no
// quota is used. agy answers from the login it keeps itself; Ferryman never reads that login or its tokens.
// "Authentication required" (-32000) means signed out. Kept for 15 minutes per binary, since the health check runs
// every minute; a signed-out answer is asked again after 1 minute so a fresh `agy` login shows up quickly.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type AgyLogin = "signed_in" | "signed_out" | "unknown";

const KEEP_MS = 15 * 60_000;
const KEEP_SIGNED_OUT_MS = 60_000;
const TIMEOUT_MS = 20_000;
const cache = new Map<string, { at: number; login: AgyLogin }>();
const inFlight = new Map<string, Promise<AgyLogin>>();

/** The answer for one reply line: undefined while it is not the reply to `id`. */
export function loginFromReply(line: string, id: number): AgyLogin | undefined {
  let message: { id?: unknown; result?: { sessionId?: unknown }; error?: { code?: unknown; message?: unknown } };
  try {
    message = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (message.id !== id) return undefined;
  if (message.result && typeof message.result.sessionId === "string") return "signed_in";
  const text = typeof message.error?.message === "string" ? message.error.message.toLowerCase() : "";
  if (message.error?.code === -32000 || text.includes("auth")) return "signed_out";
  return "unknown";
}

export function checkAgyLogin(agyPath: string, env: NodeJS.ProcessEnv, now = Date.now()): Promise<AgyLogin> {
  const kept = cache.get(agyPath);
  if (kept && now - kept.at < (kept.login === "signed_out" ? KEEP_SIGNED_OUT_MS : KEEP_MS)) return Promise.resolve(kept.login);
  const running = inFlight.get(agyPath);
  if (running) return running;
  const asked = ask(agyPath, env).then((login) => {
    cache.set(agyPath, { at: Date.now(), login });
    inFlight.delete(agyPath);
    return login;
  });
  inFlight.set(agyPath, asked);
  return asked;
}

function ask(agyPath: string, env: NodeJS.ProcessEnv): Promise<AgyLogin> {
  return new Promise((resolve) => {
    const cwd = mkdtempSync(join(tmpdir(), "relay-agy-check-"));
    let settled = false;
    const child = spawn(agyPath, ["acp"], { cwd, env, stdio: ["pipe", "pipe", "ignore"] });
    const finish = (login: AgyLogin) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      try {
        rmSync(cwd, { recursive: true, force: true });
      } catch {
        // A temp folder left behind is harmless.
      }
      resolve(login);
    };
    const timer = setTimeout(() => finish("unknown"), TIMEOUT_MS);
    child.on("error", () => finish("unknown"));
    child.on("exit", () => finish("unknown"));
    let buffer = "";
    let initialized = false;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
        if (!line) continue;
        if (!initialized) {
          try {
            if (JSON.parse(line).id === 1) {
              initialized = true;
              send(2, "session/new", { cwd, mcpServers: [] });
            }
          } catch {
            // Not JSON: agy's own output, ignored.
          }
          continue;
        }
        const login = loginFromReply(line, 2);
        if (login) finish(login);
      }
    });
    const send = (id: number, method: string, params: unknown) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    send(1, "initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: "relay", version: "0" },
    });
  });
}
