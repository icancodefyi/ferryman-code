// Ferryman: what an agent that speaks the Agent Client Protocol (ACP) supports, in one command (docs/adding-agents.md).
//
//   node scripts/acp-check.mts cline --acp
//   node scripts/acp-check.mts /full/path/to/agent --some-flag
//
// Starts the agent, asks `initialize`, opens a session and asks for the session list, then stops it. It sends no prompt, so
// it uses no quota, and it changes nothing of the agent's. Run it before adding an agent to KNOWN_ACP_AGENTS
// (packages/runtime/src/ferryman/acpAgents.ts), and say in the pull request what it printed.
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { agentEnvironment, findExecutable } from "../packages/runtime/src/ferryman/acpAgents.ts";

const [command, ...args] = process.argv.slice(2);
if (command === undefined) {
  console.error("Usage: node scripts/acp-check.mts <command> [flags that start its ACP mode]");
  process.exit(2);
}
const executable = findExecutable(command);
if (executable === undefined) {
  console.error(`${command} is not on this computer (looked in PATH and the usual folders).`);
  process.exit(1);
}
console.log(`found: ${executable} ${args.join(" ")}`);

const child = spawn(executable, args, { cwd: homedir(), env: agentEnvironment(process.env), stdio: ["pipe", "pipe", "ignore"] });
const pending = new Map<number, (m: any) => void>();
let buffer = "";
child.stdout.on("data", (d: Buffer) => {
  buffer += d.toString();
  let nl: number;
  while ((nl = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line.startsWith("{")) continue;
    try {
      const msg = JSON.parse(line);
      if (typeof msg.id === "number") pending.get(msg.id)?.(msg);
    } catch {
      // Not JSON: the agent's own chatter on stdout.
    }
  }
});
// An agent that exits ends every question at once, instead of leaving them to time out.
child.on("exit", () => {
  for (const answer of pending.values()) answer({ timeout: true });
});
let nextId = 1;
const call = (method: string, params: unknown, ms = 15_000) =>
  new Promise<any>((resolve) => {
    const id = nextId++;
    const timer = setTimeout(() => resolve({ timeout: true }), ms);
    pending.set(id, (m) => {
      clearTimeout(timer);
      resolve(m);
    });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
const mark = (ok: boolean) => (ok ? "yes" : "no ");

const init = await call("initialize", { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "ferryman-acp-check", version: "0" } });
if (init.timeout || init.error || !init.result) {
  console.log(`initialize:        FAILED ${init.timeout ? "(no answer: it stopped, or did not speak ACP)" : JSON.stringify(init.error ?? init).slice(0, 200)}`);
  console.log("This command does not speak ACP, or needs another flag to start its ACP mode.");
  child.kill();
  process.exit(1);
}
const info = init.result;
const caps = info.agentCapabilities ?? {};
console.log(`initialize:        ok: ${info.agentInfo?.name ?? "?"} ${info.agentInfo?.version ?? ""}`);
console.log(`auth methods:      ${(info.authMethods ?? []).map((m: any) => m.name).join(", ") || "none advertised"}`);

const session = await call("session/new", { cwd: homedir(), mcpServers: [] });
const opened = !session.timeout && !session.error && session.result;
console.log(`session/new:       ${opened ? "ok" : `FAILED ${session.timeout ? "(no answer)" : JSON.stringify(session.error).slice(0, 160)}`}`);
const options: any[] = opened ? (session.result.configOptions ?? []) : [];
const models = options.find((o) => o.category === "model")?.options ?? session.result?.models?.availableModels ?? [];
if (opened) console.log(`models:            ${models.length}${models.length > 0 ? ` (default ${session.result.models?.currentModelId ?? options.find((o) => o.category === "model")?.currentValue ?? "?"})` : ""}`);

const list = await call("session/list", { cwd: homedir() });
const canList = !list.timeout && !list.error && Array.isArray(list.result?.sessions);
console.log(`session/list:      ${mark(canList)}${canList ? ` (${list.result.sessions.length} sessions)` : ""}`);
console.log(`session/load:      ${mark(caps.loadSession === true)} (replays a saved session)`);

console.log("\nWhat Ferryman Code can do with it:");
console.log("  chat, models, approvals ......... yes (the generic ACP driver)");
console.log(`  show its past chats ............. ${canList ? "yes, through ACP session/list" : "needs a lister of its own (see clineSessions.ts)"}`);
console.log(`  bring a past chat in ............ ${caps.loadSession === true ? "yes, through ACP session/load" : "no: it cannot replay a session, so a chat starts empty (like Antigravity)"}`);
console.log("  sign-in and plan limits ......... its own: Ferryman shows ready or signed out, and never reads a login");
child.kill();
process.exit(0);
