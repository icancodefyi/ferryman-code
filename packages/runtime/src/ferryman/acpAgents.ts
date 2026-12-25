// Ferryman: finding the coding agents on this computer that speak the Agent Client Protocol (ACP), docs/adding-agents.md.
//
// One list of agents to look for (KNOWN_ACP_AGENTS), one way to find each on disk, and one question to ask it: does it
// answer ACP's `initialize`? An agent is offered only after it answers, so a wrong flag in the list means "not found",
// never a broken row. Nothing here sends a prompt (no quota is used), reads a login, or changes anything of the agent's.
import { spawn } from "node:child_process";
import { accessSync, constants, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { hostSpawn, stopChild } from "./hostSpawn.ts";

export interface KnownAcpAgent {
  /** The agent's id here: its settings key and its engine id (`acp:<id>`). Lower case letters, digits and dashes. */
  readonly id: string;
  readonly label: string;
  /** The executable to look for, by name. */
  readonly command: string;
  /** The ways to start its ACP mode, tried in order: agents have renamed this flag between releases. */
  readonly modes: ReadonlyArray<ReadonlyArray<string>>;
  /** What to say when it is on this computer but not signed in, in the agent's own words. One line. */
  readonly signIn: string;
  /** Tested against a real install (`true`), or only listed from its documentation: either way it is offered only once it answers. */
  readonly verified: boolean;
}

/**
 * Add an agent here and "Find agents" looks for it; nothing else changes. `id` and `command` need to be unique.
 * Agents Ferryman Code runs through their own driver (Claude Code, Codex, OpenCode, Antigravity and the others in
 * session-protocol/harnesses.ts) are not listed: they have richer support than ACP gives.
 */
export const KNOWN_ACP_AGENTS: ReadonlyArray<KnownAcpAgent> = [
  { id: "cline", label: "Cline", command: "cline", modes: [["--acp"]], signIn: "Run `cline auth` in a terminal and sign in there.", verified: true },
  { id: "gemini", label: "Gemini CLI", command: "gemini", modes: [["--experimental-acp"], ["--acp"]], signIn: "Run `gemini` in a terminal and sign in there.", verified: false },
  { id: "goose", label: "Goose", command: "goose", modes: [["acp"]], signIn: "Run `goose configure` in a terminal and pick a provider there.", verified: false },
  { id: "qwen", label: "Qwen Code", command: "qwen", modes: [["--experimental-acp"], ["--acp"]], signIn: "Run `qwen` in a terminal and sign in there.", verified: false },
  { id: "kimi", label: "Kimi CLI", command: "kimi", modes: [["acp"]], signIn: "Run `kimi` in a terminal and sign in there with /login.", verified: false },
  { id: "auggie", label: "Auggie", command: "auggie", modes: [["--acp"]], signIn: "Run `auggie login` in a terminal.", verified: false },
  { id: "copilot", label: "GitHub Copilot", command: "copilot", modes: [["--acp"]], signIn: "Run `copilot` in a terminal and sign in there with /login.", verified: false },
  { id: "vibe", label: "Mistral Vibe", command: "vibe-acp", modes: [[]], signIn: "Run `vibe` in a terminal and sign in there.", verified: false },
];

/** An executable's folders to look in beyond PATH: an app opened from the Dock has a short PATH, one from a terminal a long one. */
export function usualAgentFolders(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = env.HOME ?? homedir();
  const folders = [
    join(home, ".local", "bin"),
    join(home, ".bun", "bin"),
    join(home, ".volta", "bin"),
    join(home, ".cargo", "bin"),
    join(home, ".npm-global", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ];
  // Node's own version folders (nvm, fnm): a global npm install lands in the bin of the version that ran it.
  for (const root of [join(home, ".nvm", "versions", "node"), join(home, ".local", "share", "fnm", "node-versions")]) {
    try {
      for (const version of readdirSync(root)) folders.push(join(root, version, root.includes("fnm") ? "installation/bin" : "bin"));
    } catch {
      // No such version manager.
    }
  }
  return folders;
}

const isExecutableFile = (file: string): boolean => {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/**
 * What a command's file may be called. Windows runs a file by its extension; npm puts a script for other systems beside
 * its `.cmd` under the bare name, and that one is never it.
 */
const fileNames = (command: string): ReadonlyArray<string> =>
  process.platform !== "win32" || /\.(?:exe|cmd|bat)$/i.test(command) ? [command] : [`${command}.exe`, `${command}.cmd`, `${command}.bat`];

/** The full path of `command` in PATH or the usual folders, or undefined. A path with a slash is checked as it stands. */
export function findExecutable(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  usual: ReadonlyArray<string> = usualAgentFolders(env),
): string | undefined {
  if (command.includes("/") || (process.platform === "win32" && command.includes("\\"))) return fileNames(command).find(isExecutableFile);
  const folders = [...(env.PATH ?? "").split(delimiter).filter(Boolean), ...usual];
  for (const folder of folders) {
    const candidate = fileNames(join(folder, command)).find(isExecutableFile);
    if (candidate !== undefined) return candidate;
  }
  return undefined;
}

/** What an agent said to `initialize`. */
export type AcpProbe =
  | {
      readonly ok: true;
      readonly name: string;
      readonly version: string | undefined;
      /** It can replay a saved session (`session/load`): the one thing a chat import needs from it. */
      readonly loadSession: boolean;
      readonly authMethods: ReadonlyArray<string>;
    }
  | { readonly ok: false; readonly reason: string };

const PROBE_TIMEOUT_MS = 10_000;

/** The host's variables, without the runtime's own (its tokens and launch plumbing): a CLI run by hand. */
export function agentEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (/^(?:FERRYMAN_CODE_|FERRYMAN_RUNTIME_|FERRYMAN_CLOUD_LINK_DIR$|FERRYMAN_WORKSPACE_ROOT$|VITE_DEV_SERVER_URL$|ELECTRON_RUN_AS_NODE$)/.test(name)) continue;
    out[name] = value;
  }
  return out;
}

/**
 * Starts `command args` and asks ACP's `initialize`. Resolves with what it answered, or why it did not: it never
 * rejects and always stops the process. The agent starts in the person's home folder, with no session and no prompt.
 */
export async function probeAcp(command: string, args: ReadonlyArray<string>, env: NodeJS.ProcessEnv = process.env): Promise<AcpProbe> {
  const clean = agentEnvironment(env);
  if (command.startsWith("/")) clean.PATH = [dirname(command), clean.PATH].filter(Boolean).join(delimiter);
  const run = await hostSpawn(command, args, clean).catch(() => undefined);
  if (run === undefined) return { ok: false, reason: `It could not start: spawn ${command} ENOENT` };
  return new Promise((resolve) => {
    let settled = false;
    let buffer = "";
    let stderr = "";
    const child = spawn(run.command, run.args, { cwd: homedir(), env: clean, shell: run.shell, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    const finish = (result: AcpProbe) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopChild(child);
      resolve(result);
    };
    const timer = setTimeout(() => finish({ ok: false, reason: "It did not answer in time." }), PROBE_TIMEOUT_MS);
    child.on("error", (err) => finish({ ok: false, reason: `It could not start: ${err.message}` }));
    child.on("exit", () => finish({ ok: false, reason: `It stopped without answering.${stderr.trim() ? ` ${stderr.trim().slice(0, 200)}` : ""}` }));
    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 400) stderr += d.toString();
    });
    child.stdout.on("data", (d: Buffer) => {
      buffer += d.toString();
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("{")) continue;
        let msg: { id?: unknown; result?: unknown; error?: unknown };
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id !== 1) continue;
        const result = msg.result as
          | { agentInfo?: { name?: unknown; version?: unknown }; agentCapabilities?: { loadSession?: unknown }; authMethods?: unknown }
          | undefined;
        if (result === undefined || typeof result !== "object" || msg.error !== undefined) return finish({ ok: false, reason: "It did not answer as an ACP agent." });
        const methods = Array.isArray(result.authMethods) ? (result.authMethods as Array<{ name?: unknown }>).flatMap((m) => (typeof m.name === "string" ? [m.name] : [])) : [];
        return finish({
          ok: true,
          name: typeof result.agentInfo?.name === "string" ? result.agentInfo.name : basename(command),
          version: typeof result.agentInfo?.version === "string" ? result.agentInfo.version : undefined,
          loadSession: result.agentCapabilities?.loadSession === true,
          authMethods: methods,
        });
      }
    });
    child.stdin.on("error", () => undefined);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "ferryman-code", version: "0" } } }) + "\n");
  });
}

/** One agent of the list found on this computer and answering ACP: where it is and how to start it. */
export interface FoundAcpAgent {
  readonly agent: KnownAcpAgent;
  readonly executable: string;
  readonly args: ReadonlyArray<string>;
  readonly probe: Extract<AcpProbe, { ok: true }>;
}

/** The list, looked for on disk and asked: only agents that answer come back. Looks at all of them at once. */
export async function findKnownAcpAgents(
  env: NodeJS.ProcessEnv = process.env,
  agents: ReadonlyArray<KnownAcpAgent> = KNOWN_ACP_AGENTS,
): Promise<ReadonlyArray<FoundAcpAgent>> {
  const found = await Promise.all(
    agents.map(async (agent): Promise<FoundAcpAgent | undefined> => {
      const executable = findExecutable(agent.command, env);
      if (executable === undefined) return undefined;
      for (const args of agent.modes) {
        const probe = await probeAcp(executable, args, env);
        if (probe.ok) return { agent, executable, args, probe };
      }
      return undefined;
    }),
  );
  return found.flatMap((f) => (f === undefined ? [] : [f]));
}

/** An id for an agent added by command: its executable's name, lower case, safe to use as a settings key. */
export function agentIdFor(command: string): string {
  const slug = basename(command).toLowerCase().replace(/\.(?:exe|cmd|bat)$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "agent";
}

/** `my-agent --acp --flag` as an executable and its arguments, quotes honoured; what a person types into Add by command. */
export function splitCommandLine(line: string): { readonly command: string; readonly args: ReadonlyArray<string> } | undefined {
  const parts: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line.trim())) !== null) parts.push(m[1] ?? m[2] ?? m[3]!);
  const [command, ...args] = parts;
  return command === undefined ? undefined : { command, args };
}
