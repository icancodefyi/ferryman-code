// Relay eval: does a new agent receive the repo map? Starts a scratch chat in a project folder on Claude Haiku, switches it to
// OpenCode iceman and asks for the map's first lines and one file path from it, then archives the chat. Needs a running
// Relay: RT=ws://127.0.0.1:<port>/session/v1 TOK=<token> PROJECT=<folder name, e.g. upscprepnotes.in>. A little quota.
import { connect } from "../../packages/session-protocol/src/client.ts";
const c: any = connect(process.env.RT!, process.env.TOK!);
const rid = () => "t-" + Math.random().toString(36).slice(2);
const projects: any = await c.call("project.list", {});
const project = projects.projects.find((p: any) => (p.path ?? p.repo?.path ?? "").endsWith(process.env.PROJECT!));
if (!project) throw new Error("no such project");
const path = project.path ?? project.repo?.path;
const eng: any = await c.call("engine.list", {});
const models = (id: string) => (eng.engines.find((e: any) => e.id === id)?.models ?? []).map((m: any) => m.id);
const haiku = models("claude-agent").find((m: string) => /haiku-5-5/.test(m));
const iceman = models("opencode").find((m: string) => m === "opencode/iceman-free");
const ws: any = await c.call("workspace.create", { request_id: rid(), repo: { path }, in_folder: true, engine: "claude-agent", title: "TEST repo map (safe to delete)", options: { model: haiku } });
let waiter: ((e: any) => void) | null = null;
await c.attach(ws.session_id, 0, (e: any) => waiter?.(e));
async function ask(label: string, text: string, options: any) {
  const t0 = Date.now();
  let out = "";
  const tools = new Set<string>();
  let status = "";
  const done = new Promise<void>((res) => {
    waiter = (e: any) => {
      if (e.type === "message.done" && e.payload?.role === "assistant" && e.turn_id) out += e.payload.text + " ";
      if (/tool/.test(e.type) && e.payload?.name) tools.add(e.payload.name);
      if (e.type === "turn.done") {
        status = e.payload?.status;
        res();
      }
    };
  });
  await c.call("turn.submit", { request_id: rid(), session_id: ws.session_id, kind: "followup", input: { text }, options });
  await Promise.race([done, new Promise((_, r) => setTimeout(() => r(new Error("timeout")), 240000))]);
  console.log(`${label} ${Date.now() - t0} ms | ${status} | ${out.replace(/\s+/g, " ").slice(0, 700)} ${tools.size ? "| tools: " + [...tools].join(",") : "| no tools"}`);
  await new Promise((r) => setTimeout(r, 2000));
}
await ask("1 haiku    ", "Hello. Reply only: hi.", { engine: "claude-agent", model: haiku });
await ask(
  "2 -> iceman",
  "Do not run any command or read any file. Quote the first heading line you were given about the repository (it starts with 'Repository map'), then name the first two file paths listed under it. If you were given no such map, say exactly: NO MAP.",
  { engine: "opencode", model: iceman },
);
await c.call("workspace.archive", { request_id: rid(), workspace_id: ws.id }).catch(() => {});
process.exit(0);
