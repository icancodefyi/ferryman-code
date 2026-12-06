// Ferryman eval: how long a model switch takes. Runs tiny turns in a scratch chat: same model, Claude Sonnet <-> Haiku, and
// Claude <-> OpenCode. Needs a running Ferryman runtime: RT=ws://127.0.0.1:<port>/session/v1 TOK=<session-protocol token>.
// Spends a little quota. Prints time to first word and time to finish per turn. See docs/metrics-and-status.md.
import { connect } from "../../packages/session-protocol/src/client.ts";
import { execSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
const c: any = connect(process.env.RT!, process.env.TOK!);
const rid = () => "t-" + Math.random().toString(36).slice(2);
const dir = mkdtempSync(tmpdir() + "/relay-switch-");
writeFileSync(dir + "/notes.txt", "alpha\n");
execSync("git init -q && git add -A && git -c user.email=a@b -c user.name=t commit -qm init", { cwd: dir });
const eng: any = await c.call("engine.list", {});
const models = (id: string) => (eng.engines.find((e: any) => e.id === id)?.models ?? []).map((m: any) => m.id);
console.log("claude models:", models("claude-agent").join(", "));
const pick = (id: string, re: RegExp) => models(id).find((m: string) => re.test(m));
const haiku = pick("claude-agent", /haiku/i), sonnet = pick("claude-agent", /sonnet/i), codex = models("opencode").find((m: string) => m === "opencode/iceman-free");
console.log("using:", { haiku, sonnet, codex });
const project: any = await c.call("project.create", { request_id: rid(), path: dir });
const ws: any = await c.call("workspace.create", { request_id: rid(), repo: { path: dir }, in_folder: true, engine: "claude-agent", options: { model: haiku } });
console.log("workspace", ws.id, "session", ws.session_id);
const events: any[] = [];
let waiter: ((e: any) => void) | null = null;
await c.attach(ws.session_id, 0, (e: any) => { events.push(e); waiter?.(e); });
async function turn(label: string, text: string, options: any) {
  const t0 = Date.now(); let first = 0, done = 0, kinds = new Set<string>(); let status = "";
  const finished = new Promise<void>((res) => { waiter = (e: any) => { const k = e.type ?? e.kind ?? Object.keys(e)[0]; kinds.add(k); if (k === "message.delta" && !first) first = Date.now() - t0; if (k === "turn.done") { done = Date.now() - t0; status = e.status ?? e.data?.status ?? ""; res(); } }; });
  try {
    await c.call("turn.submit", { request_id: rid(), session_id: ws.session_id, kind: "followup", input: { text }, options });
  } catch (error: any) { console.log(`${label.padEnd(34)} REFUSED after ${Date.now() - t0} ms: ${error.message}`); return; }
  await Promise.race([finished, new Promise((_, r) => setTimeout(() => r(new Error("turn timed out")), 180000))]);
  await new Promise((r) => setTimeout(r, 2500));
  console.log(`${label.padEnd(34)} first word ${String(first).padStart(6)} ms | finished ${String(done).padStart(6)} ms | ${status}`);
}
const ask = (n: number) => `Reply with only the word: ok${n}`;
await turn("1 haiku (cold start)", ask(1), { engine: "claude-agent", model: haiku });



await turn("3 haiku -> sonnet (same provider)", ask(3), { engine: "claude-agent", model: sonnet });
await turn("4 sonnet -> haiku (same provider)", ask(4), { engine: "claude-agent", model: haiku });
await turn("5 claude -> opencode iceman (cross)", ask(5), { engine: "opencode", model: codex });


await turn("6 iceman again (warm)", ask(6), { engine: "opencode", model: codex });
await turn("7 iceman -> claude haiku (cross)", ask(7), { engine: "claude-agent", model: haiku });
console.log("event kinds seen:", [...new Set(events.map((e) => e.type ?? e.kind ?? Object.keys(e)[0]))].join(", "));
process.exit(0);
