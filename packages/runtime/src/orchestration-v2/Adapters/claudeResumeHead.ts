// Ferryman: a chat remembers the Claude message it last ran at (its "head") and resumes the session there. When the
// session was compacted afterwards (in the Claude CLI or Desktop), messages from before the compaction can no longer be
// resumed at, and the CLI fails the turn with "No message found with message.uuid of ...". Taking the session's latest
// state instead is always possible, so a head that is gone or older than the last compaction is ignored.
import { createReadStream, existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

/** Where Claude Code keeps a session: its config folder, then the project folder named after the working directory. */
export function claudeSessionFile(cwd: string, sessionId: string, env: NodeJS.ProcessEnv = process.env): string {
  let real = cwd;
  try {
    real = realpathSync(cwd);
  } catch {
    // A folder that cannot be resolved is named as given.
  }
  const config = env.CLAUDE_CONFIG_DIR ?? join(env.HOME ?? homedir(), ".claude");
  return join(config, "projects", real.replace(/[^a-zA-Z0-9]/g, "-"), `${sessionId}.jsonl`);
}

/**
 * Whether the CLI can resume `session` at `uuid`: the message is in the file and comes after the last compaction.
 * An unreadable or missing file answers true, so a check that cannot run never changes what Ferryman did before.
 */
export async function headIsResumable(file: string, uuid: string): Promise<boolean> {
  if (!existsSync(file)) return true;
  try {
    const needle = `"uuid":"${uuid}"`;
    let line = 0;
    let lastBoundary = -1;
    let at = -1;
    const lines = createInterface({ input: createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
    for await (const text of lines) {
      line += 1;
      if (text.includes("compact_boundary")) lastBoundary = line;
      if (text.includes(needle)) at = line;
    }
    return at > 0 && at > lastBoundary;
  } catch {
    return true;
  }
}
