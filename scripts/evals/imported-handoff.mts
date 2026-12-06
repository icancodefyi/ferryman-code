// Ferryman eval: does an agent that takes over an imported chat know what the chat was about? Imports one not-yet-imported
// OpenCode session of a project into a new chat, prints its first messages (the truth), switches the chat to Antigravity
// and asks. The test chat is archived at the end. Needs a running Ferryman: RT=ws://127.0.0.1:<port>/session/v1 TOK=<token>
// and PROJECT=<folder name, e.g. upscprepnotes.in>. Spends a little Antigravity quota.
import { connect } from "../../packages/session-protocol/src/client.ts";
const c: any = connect(process.env.RT!, process.env.TOK!);
const rid = () => "t-" + Math.random().toString(36).slice(2);
const projects: any = await c.call("project.list", {});
const project = projects.projects.find((p: any) => (p.path ?? p.repo?.path ?? "").endsWith(process.env.PROJECT!));
if (!project) throw new Error("no such project");
const scan: any = await c.call("project.chat_import_scan", { project_id: project.id });
const oc = scan.sources.find((s: any) => s.source === "opencode");
const pick = oc.sessions.find((s: any) => !s.imported);
if (!pick) throw new Error("no OpenCode session left to import");
console.log("importing OpenCode session:", pick.title);
const made: any = await c.call("project.chat_import", { request_id: rid(), project_id: project.id, source: "opencode", session_id: pick.id });
const ws: any = await c.call("workspace.get", { workspace_id: made.workspace_id });
const sid = ws.session_id;
const eng: any = await c.call("engine.list", {});
const agy = eng.engines.find((e: any) => e.id === "antigravity");
const model = agy?.default_model ?? agy?.models?.[0]?.id;
let waiter: ((e: any) => void) | null = null; const held: any[] = [];
await c.attach(sid, 0, (e: any) => { if (e.type === "message.done" && e.item_id?.startsWith("import:")) held.push(e); waiter?.(e); });
await new Promise((r) => setTimeout(r, 2000));
const flat = (t: string) => t.replace(/\s+/g, " ").slice(0, 260);
console.log("imported messages:", held.length);
held.slice(0, 2).forEach((e, i) => console.log(`  [${i}] ${e.payload.role}: ${flat(e.payload.text)}`));
const Q = "In two sentences: what was this chat about before you joined it? Answer from what you were given first; use tools only if that is not enough.";
const t0 = Date.now(); let out = ""; const tools = new Set<string>(); let status = "", error = "";
const done = new Promise<void>((res) => { waiter = (e: any) => { if (e.type === "message.done" && e.payload?.role === "assistant" && e.turn_id) out += e.payload.text + " "; if (/tool/.test(e.type) && e.payload?.name) tools.add(e.payload.name); if (e.type === "turn.done") { status = e.payload?.status; error = e.payload?.error ?? ""; res(); } }; });
await c.call("turn.submit", { request_id: rid(), session_id: sid, kind: "followup", input: { text: Q }, options: { engine: "antigravity", model } });
await Promise.race([done, new Promise((_, r) => setTimeout(() => r(new Error("timeout")), 240000))]);
console.log(`antigravity (${model}) ${Date.now() - t0} ms | ${status} ${error.slice(0, 120)}`);
console.log("answer:", flat(out), tools.size ? "| tools: " + [...tools].join(",") : "| no tools");
await c.call("workspace.archive", { request_id: rid(), workspace_id: made.workspace_id }).catch(() => {});
process.exit(0);
