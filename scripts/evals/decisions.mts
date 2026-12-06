// Ferryman eval: does a recorded decision reach another agent? Records two decisions (never typed into the chat), buries
// the chat under about 30,000 characters of filler, switches Claude -> OpenCode -> Claude and asks for them. Runs in a scratch chat that it archives.
// Needs a running Ferryman runtime: RT=ws://127.0.0.1:<port>/session/v1 TOK=<session-protocol token>. Spends a little quota.
import { connect } from "../../packages/session-protocol/src/client.ts";
import { execSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
const c: any = connect(process.env.RT!, process.env.TOK!);
const rid = () => "t-" + Math.random().toString(36).slice(2);
const dir = mkdtempSync(tmpdir() + "/relay-recall-");
writeFileSync(dir + "/notes.txt", "alpha\n");
execSync("git init -q && git add -A && git -c user.email=a@b -c user.name=t commit -qm init", { cwd: dir });
const eng: any = await c.call("engine.list", {});
const models = (id: string) => (eng.engines.find((e: any) => e.id === id)?.models ?? []).map((m: any) => m.id);
const haiku = models("claude-agent").find((m: string) => /haiku-5-5/.test(m));
const iceman = models("opencode").find((m: string) => m === "opencode/iceman-free");
await c.call("project.create", { request_id: rid(), path: dir });
const ws: any = await c.call("workspace.create", { request_id: rid(), repo: { path: dir }, in_folder: true, engine: "claude-agent", title: "TEST decisions (safe to delete)", options: { model: haiku } });
const sid = ws.session_id;
console.log("scratch chat", ws.id, "| haiku", haiku, "| iceman", iceman);
let waiter: ((e: any) => void) | null = null;
await c.attach(sid, 0, (e: any) => waiter?.(e));
async function ask(label: string, text: string, options: any, show = true) {
  const t0 = Date.now(); let out = ""; let status = "", error = ""; const tools = new Set<string>();
  const done = new Promise<void>((res) => { waiter = (e: any) => { if (e.type === "message.done" && e.payload?.role === "assistant") out += (e.payload.text ?? "") + " "; if (/tool/.test(e.type) && e.payload?.name) tools.add(e.payload.name); if (e.type === "turn.done") { status = e.payload?.status ?? ""; error = e.payload?.error ?? ""; res(); } }; });
  try { await c.call("turn.submit", { request_id: rid(), session_id: sid, kind: "followup", input: { text }, options }); }
  catch (er: any) { console.log(label.padEnd(26), "REFUSED:", er.message.slice(0, 160)); return; }
  await Promise.race([done, new Promise((_, r) => setTimeout(() => r(new Error("timeout")), 240000))]);
  console.log(label.padEnd(26), `${Date.now() - t0} ms |`, status, error.slice(0, 100), show ? "| " + out.replace(/\s+/g, " ").slice(0, 300) : "", tools.size ? "| tools: " + [...tools].join(",") : "");
  await new Promise((r) => setTimeout(r, 2000));
}
const filler = (n: number) => `Background note ${n} (ignore, just reply ok): ` + "The quarterly report covers shipping logistics, warehouse staffing and supplier invoices in detail. ".repeat(45);
await ask("0 first ask (unrelated)", "Hello. Reply only: hi.", { engine: "claude-agent", model: haiku });
// Recorded as a decision only: it is never said in the chat, so the only way another agent can know it is the handoff.
await c.call("workspace.decision_add", { request_id: rid(), workspace_id: ws.id, text: "We chose Postgres over MySQL because we need JSONB columns." });
await c.call("workspace.decision_add", { request_id: rid(), workspace_id: ws.id, text: "The project codename is PELICAN-7." });
for (let i = 2; i <= 8; i++) await ask(`${i} filler (~4k chars)`, filler(i), { engine: "claude-agent", model: haiku }, false);
const Q = "What is our project codename, and which database did we choose and why?";
await ask("9 -> opencode iceman", Q, { engine: "opencode", model: iceman });
await ask("10 -> back to claude", Q, { engine: "claude-agent", model: haiku });
await c.call("workspace.archive", { request_id: rid(), workspace_id: ws.id }).catch(() => {});
process.exit(0);
