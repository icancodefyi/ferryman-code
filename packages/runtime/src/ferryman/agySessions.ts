// Ferryman: the user's own Antigravity sessions, read through `agy acp` (docs/chat-system.md). Starts the CLI, asks
// `session/list` and stops it. Read-only: nothing in Antigravity changes, no prompt is sent (so no quota is used), and
// agy answers from the login it keeps itself; Ferryman never reads that login. agy ignores the folder it is asked about and
// lists every session on the computer, so `inFolder` filters here. Session history cannot be read this way (`session/load`
// replays nothing), so an imported Antigravity chat carries on in agy's own session with an empty transcript in Ferryman.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

export interface AgySession {
  readonly id: string;
  readonly cwd: string;
  readonly title: string;
  readonly updatedAt: string | undefined;
}

const TIMEOUT_MS = 20_000;
const MAX_PAGES = 5;

/** The sessions in one `session/list` result, and the cursor for the next page when there is one. */
export function parseAgyList(result: unknown): { readonly sessions: ReadonlyArray<AgySession>; readonly next: string | undefined } {
  const body = result as { sessions?: unknown; nextCursor?: unknown } | null | undefined;
  const raw = Array.isArray(body?.sessions) ? (body.sessions as Array<Record<string, unknown>>) : [];
  const sessions: AgySession[] = [];
  for (const entry of raw) {
    if (typeof entry.sessionId !== "string" || typeof entry.cwd !== "string") continue;
    sessions.push({
      id: entry.sessionId,
      cwd: entry.cwd,
      title: typeof entry.title === "string" && entry.title.trim() ? entry.title.trim() : "Antigravity chat",
      updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : undefined,
    });
  }
  return { sessions, next: typeof body?.nextCursor === "string" && body.nextCursor.length > 0 ? body.nextCursor : undefined };
}

const real = (path: string) => {
  try {
    return realpathSync(resolve(path));
  } catch {
    return resolve(path);
  }
};

/** The sessions that ran in `root` itself (not in a folder inside it), newest first. */
export function inFolder(sessions: ReadonlyArray<AgySession>, root: string): AgySession[] {
  const here = real(root);
  return sessions
    .filter((session) => real(session.cwd) === here)
    .sort((a, b) => ((a.updatedAt ?? "") < (b.updatedAt ?? "") ? 1 : (a.updatedAt ?? "") > (b.updatedAt ?? "") ? -1 : a.id < b.id ? -1 : 1));
}

/** Where agy is installed when it is not on a desktop app's PATH. */
export const usualFolders = (env: NodeJS.ProcessEnv = process.env): string[] => [join(env.HOME ?? homedir(), ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin"];

/** The user's `agy`: on PATH or in the usual install folders (a desktop app's PATH often leaves ~/.local/bin out). */
export function findAgy(env: NodeJS.ProcessEnv = process.env, usual: ReadonlyArray<string> = usualFolders(env)): string | undefined {
  const folders = (env.PATH ?? "").split(delimiter).filter((folder) => folder.length > 0);
  for (const folder of [...folders, ...usual]) {
    const candidate = join(folder, process.platform === "win32" ? "agy.exe" : "agy");
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

/** Every session agy knows, across folders. Rejects when agy cannot be started or does not answer in time. */
export function listAgySessions(agyPath: string, env: NodeJS.ProcessEnv = process.env): Promise<ReadonlyArray<AgySession>> {
  return new Promise((done, fail) => {
    const cwd = mkdtempSync(join(tmpdir(), "relay-agy-list-"));
    const child = spawn(agyPath, ["acp"], { cwd, env, stdio: ["pipe", "pipe", "ignore"] });
    const all: AgySession[] = [];
    let settled = false;
    let pages = 0;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      try {
        rmSync(cwd, { recursive: true, force: true });
      } catch {
        // A temp folder left behind is harmless.
      }
      if (error) fail(error);
      else done(all);
    };
    const timer = setTimeout(() => finish(new Error("Antigravity did not list its sessions in time")), TIMEOUT_MS);
    child.on("error", (error) => finish(error));
    child.on("exit", () => finish(new Error("Antigravity stopped before it listed its sessions")));
    const send = (id: number, method: string, params: unknown) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    let buffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
        if (!line) continue;
        let message: { id?: unknown; result?: unknown; error?: { message?: unknown } };
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (message.error !== undefined && (message.id === 1 || message.id === 2)) {
          finish(new Error(typeof message.error.message === "string" ? message.error.message : "Antigravity refused to list its sessions"));
          return;
        }
        if (message.id === 1) send(2, "session/list", {});
        else if (typeof message.id === "number" && message.id >= 2) {
          const page = parseAgyList(message.result);
          all.push(...page.sessions);
          pages += 1;
          if (page.next !== undefined && pages < MAX_PAGES) send(message.id + 1, "session/list", { cursor: page.next });
          else finish();
        }
      }
    });
    send(1, "initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "relay", version: "0" } });
  });
}
