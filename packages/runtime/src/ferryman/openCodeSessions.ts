// Ferryman: the user's past OpenCode sessions in a project, read through OpenCode's own CLI (`opencode session list` and
// `opencode session export`), never its storage. Read-only: nothing in OpenCode changes. Only sessions that ran in
// the project's own folder are offered (Ferryman's own chats run OpenCode in worktrees, which are left out).
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, openSync, closeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { hostSpawn, sameFolder, stopChild } from "./hostSpawn.ts";

export interface OpenCodeSessionSummary {
  readonly id: string;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface OpenCodeSessionMessage {
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly at: string;
}

export interface OpenCodeSessionListing {
  readonly sessions: ReadonlyArray<OpenCodeSessionSummary>;
  /** Why there are no sessions to show (OpenCode missing, too old, ...), when that is why. */
  readonly problem?: string;
}

const iso = (ms: unknown) => (typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).toISOString() : new Date(0).toISOString());

export async function listOpenCodeSessions(root: string, env: NodeJS.ProcessEnv = process.env): Promise<OpenCodeSessionListing> {
  const run = await hostSpawn("opencode", ["session", "list", "--format", "json", "-n", "100"], env).catch(() => undefined);
  if (run === undefined) return { sessions: [], problem: "OpenCode isn't installed here." };
  return new Promise((done) => {
    execFile(run.command, run.args, { cwd: root, env, shell: run.shell, windowsHide: true, encoding: "utf8", timeout: 30_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      if (error) {
        const problem =
          (error as NodeJS.ErrnoException).code === "ENOENT"
            ? "OpenCode isn't installed here."
            : error.killed
              ? "OpenCode took too long to list its sessions."
              : "OpenCode could not list its sessions.";
        return done({ sessions: [], problem });
      }
      // With no sessions at all it prints nothing.
      if (stdout.trim() === "") return done({ sessions: [] });
      try {
        const rows = JSON.parse(stdout) as Array<{ id?: unknown; title?: unknown; created?: unknown; updated?: unknown; directory?: unknown }>;
        const here = resolve(root);
        done({
          sessions: rows
            .filter((r) => typeof r.id === "string" && typeof r.directory === "string" && sameFolder(resolve(r.directory), here))
            .map((r) => ({ id: r.id as string, title: typeof r.title === "string" && r.title.trim() ? r.title : "OpenCode chat", createdAt: iso(r.created), updatedAt: iso(r.updated) })),
        });
      } catch {
        done({ sessions: [], problem: "OpenCode answered with sessions this version cannot read." });
      }
    });
  });
}

/** The session's messages, the person's and the agent's visible text only (no reasoning or tool calls), last `limit`. */
export function parseOpenCodeExport(json: unknown, limit = 200): ReadonlyArray<OpenCodeSessionMessage> {
  const messages = (json as { messages?: unknown })?.messages;
  if (!Array.isArray(messages)) return [];
  const out: OpenCodeSessionMessage[] = [];
  for (const m of messages as Array<{ type?: unknown; text?: unknown; content?: unknown; time?: { created?: unknown } }>) {
    const at = iso(m.time?.created);
    if (m.type === "user" && typeof m.text === "string" && m.text.trim()) out.push({ role: "user", text: m.text, at });
    if (m.type === "assistant" && Array.isArray(m.content)) {
      const text = (m.content as Array<{ type?: unknown; text?: unknown }>)
        .filter((p) => p.type === "text" && typeof p.text === "string")
        .map((p) => p.text as string)
        .join("\n\n")
        .trim();
      if (text) out.push({ role: "assistant", text, at });
    }
  }
  return out.slice(-limit);
}

/** Exports one session to a temp file (large exports are cut short when piped) and reads it. */
export async function exportOpenCodeSession(id: string, root: string, env: NodeJS.ProcessEnv = process.env): Promise<ReadonlyArray<OpenCodeSessionMessage>> {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("Not an OpenCode session id");
  const run = await hostSpawn("opencode", ["session", "export", id], env);
  return new Promise((done, fail) => {
    const dir = mkdtempSync(join(tmpdir(), "relay-opencode-export-"));
    const file = join(dir, "session.json");
    const fd = openSync(file, "w");
    const child = spawn(run.command, run.args, { cwd: root, env, shell: run.shell, windowsHide: true, stdio: ["ignore", fd, "ignore"] });
    const timer = setTimeout(() => stopChild(child), 120_000);
    const finish = (error?: Error) => {
      clearTimeout(timer);
      closeSync(fd);
      try {
        if (error) throw error;
        done(parseOpenCodeExport(JSON.parse(readFileSync(file, "utf8"))));
      } catch (e) {
        fail(e instanceof Error ? e : new Error(String(e)));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    child.on("error", (e) => finish(e));
    child.on("exit", (code) => finish(code === 0 ? undefined : new Error(`opencode session export exited ${code}`)));
  });
}
