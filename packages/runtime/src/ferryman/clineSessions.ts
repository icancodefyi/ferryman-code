// Ferryman: which Cline chats are on this computer. Cline's `--acp` mode cannot list its sessions (`session/list` is not
// implemented, so the list comes from Cline's own store), but it can replay one (acpSessions.ts). This reads only each
// session's small summary file, the one Cline names `<id>.json`, and never its messages file. Read-only.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface ClineSession {
  readonly id: string;
  readonly cwd: string;
  readonly title: string;
  readonly updatedAt: string | undefined;
  readonly status: string | undefined;
}

export const clineSessionsRoot = (env: NodeJS.ProcessEnv = process.env): string =>
  join(env.HOME ?? homedir(), ".cline", "data", "sessions");

/** One session summary, or undefined when the file is not one Cline wrote. */
export function parseClineSummary(raw: unknown): ClineSession | undefined {
  const body = raw as Record<string, unknown> | null | undefined;
  if (!body || typeof body !== "object") return undefined;
  if (typeof body.session_id !== "string" || typeof body.cwd !== "string") return undefined;
  const prompt = typeof body.prompt === "string" ? body.prompt : "";
  // The prompt arrives wrapped in Cline's own tag: `<user_input mode="act">…</user_input>`. Show what the person wrote.
  const text = prompt.replace(/<\/?user_input[^>]*>/g, "").trim().split("\n")[0] ?? "";
  const title = text.length > 80 ? `${text.slice(0, 79)}…` : text || "Cline session";
  const updatedAt = typeof body.ended_at === "string" ? body.ended_at : typeof body.started_at === "string" ? body.started_at : undefined;
  return {
    id: body.session_id,
    cwd: body.cwd,
    title,
    updatedAt,
    status: typeof body.status === "string" ? body.status : undefined,
  };
}

/** Every Cline session on this computer, newest first. An unreadable folder gives an empty list, never an error. */
export function listClineSessions(root: string = clineSessionsRoot()): ReadonlyArray<ClineSession> {
  let dirs: string[];
  try {
    dirs = readdirSync(root);
  } catch {
    return [];
  }
  const out: ClineSession[] = [];
  for (const dir of dirs) {
    const folder = join(root, dir);
    const file = join(folder, `${dir}.json`);
    try {
      if (!statSync(folder).isDirectory()) continue;
      const session = parseClineSummary(JSON.parse(readFileSync(file, "utf8")));
      if (session && session.id === dir) out.push(session);
    } catch {
      // A session with no readable summary is skipped, not reported as a failure of the whole list.
    }
  }
  return out.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
}
