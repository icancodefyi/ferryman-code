// Relay eval (step 7): does the project map help an agent that takes over a chat on a project it has not seen?
// Each run is a scratch chat: Claude Haiku answers a greeting, then the chat is switched to OpenCode iceman and asked where
// something is defined. The only difference between the two conditions is the repo map (a file named OFF in the maps folder
// turns it off, relay/repoMap.ts). Measured per run: correctness, tokens, tool calls, time. The conditions alternate run
// by run so time of day and model load fall on both. Scratch chats are archived. Needs a running Relay:
//   RT=ws://127.0.0.1:<port>/session/v1 TOK=<token> PROJECT=upscprepnotes.in REPEATS=2 node scripts/evals/benchmark.mts
// Results go to docs/evals/<name>.json. Spends Claude Haiku and OpenCode iceman quota only.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { connect } from "../../packages/session-protocol/src/client.ts";

const c: any = connect(process.env.RT!, process.env.TOK!);
const rid = () => "t-" + Math.random().toString(36).slice(2);
const REPEATS = Number(process.env.REPEATS ?? 2);
const NAME = process.env.NAME ?? `pilot-${new Date().toISOString().slice(0, 10)}`;
const MAPS = process.env.MAPS_DIR ?? join(homedir(), "Library", "Application Support", "Relay (Dev)", "runtime", "userdata", "repo-maps");
const OFF = join(MAPS, "OFF");

// Where a name is defined in the UPSC site. Each has exactly one definition (checked with git grep). The first three files are in
// the map's list, the last three are not, so the map can only help the first three by naming the file.
const TASKS = [
  { name: "LeadPack", path: "app/_home/LeadPack.tsx", inMap: true },
  { name: "AdminSidebar", path: "app/admin/(protected)/admin-sidebar.tsx", inMap: true },
  { name: "TrafficPage", path: "app/admin/(protected)/tracking/page.tsx", inMap: true },
  { name: "StoreShelf", path: "app/_home/StoreShelf.tsx", inMap: false },
  { name: "Pillars", path: "app/_home/Pillars.tsx", inMap: false },
  { name: "AdminLoginPage", path: "app/admin/(auth)/login/page.tsx", inMap: false },
];
const ask = (name: string) => `In this project, which file defines the component or function named \`${name}\`? Answer with the file path only.`;

const projects: any = await c.call("project.list", {});
const project = projects.projects.find((p: any) => (p.path ?? p.repo?.path ?? "").endsWith(process.env.PROJECT!));
if (!project) throw new Error("no such project");
const path = project.path ?? project.repo?.path;
const eng: any = await c.call("engine.list", {});
const models = (id: string) => (eng.engines.find((e: any) => e.id === id)?.models ?? []).map((m: any) => m.id);
const haiku = models("claude-agent").find((m: string) => /haiku-5-5/.test(m));
const iceman = models("opencode").find((m: string) => m === "opencode/iceman-free");

interface Run {
  task: string;
  inMap: boolean;
  condition: "map" | "no-map";
  repeat: number;
  correct: boolean;
  status: string;
  answer: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  toolCalls: number;
  tools: string[];
  seconds: number;
}
const runs: Run[] = [];
let stopped: string | null = null;

async function oneRun(task: (typeof TASKS)[number], condition: "map" | "no-map", repeat: number) {
  if (condition === "no-map") mkdirSync(MAPS, { recursive: true }), writeFileSync(OFF, "");
  else rmSync(OFF, { force: true });
  const ws: any = await c.call("workspace.create", { request_id: rid(), repo: { path }, in_folder: true, engine: "claude-agent", title: `TEST benchmark ${task.name} ${condition} (safe to delete)`, options: { model: haiku } });
  let waiter: ((e: any) => void) | null = null;
  const sub = await c.attach(ws.session_id, 0, (e: any) => waiter?.(e));
  const turn = async (text: string, options: any) => {
    const started = Date.now();
    let answer = "";
    let status = "";
    let failure = "";
    const tools: string[] = [];
    let input = 0, output = 0, cached = 0;
    const done = new Promise<void>((resolve) => {
      waiter = (e: any) => {
        if (e.type === "message.done" && e.payload?.role === "assistant" && e.turn_id) answer += `${e.payload.text} `;
        if (e.type === "tool.started") tools.push(String(e.payload?.name ?? e.payload?.title ?? "tool"));
        if (e.type === "usage") {
          input += e.payload.input_tokens ?? 0;
          output += e.payload.output_tokens ?? 0;
          cached += (e.payload.cache_read_tokens ?? 0) + (e.payload.cache_write_tokens ?? 0);
        }
        if (e.type === "turn.done") {
          status = e.payload?.status ?? "";
          failure = e.payload?.failure?.class ?? "";
          resolve();
        }
      };
    });
    await c.call("turn.submit", { request_id: rid(), session_id: ws.session_id, kind: "followup", input: { text }, options });
    await Promise.race([done, new Promise((_, reject) => setTimeout(() => reject(new Error("turn timed out")), 240_000))]);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return { answer: answer.replace(/\s+/g, " ").trim(), status, failure, tools, input, output, cached, seconds: (Date.now() - started) / 1000 };
  };
  try {
    await turn("Hello. Reply only: hi.", { engine: "claude-agent", model: haiku });
    const r = await turn(ask(task.name), { engine: "opencode", model: iceman });
    if (r.status !== "completed" && r.failure === "usage_limit") stopped = "OpenCode's free usage limit was reached";
    runs.push({
      task: task.name,
      inMap: task.inMap,
      condition,
      repeat,
      correct: r.status === "completed" && r.answer.includes(task.path),
      status: r.status,
      answer: r.answer.slice(0, 200),
      inputTokens: r.input,
      outputTokens: r.output,
      cachedTokens: r.cached,
      toolCalls: r.tools.length,
      tools: r.tools,
      seconds: Math.round(r.seconds * 10) / 10,
    });
    const last = runs.at(-1)!;
    console.log(`${String(runs.length).padStart(2)} ${task.name.padEnd(15)} ${condition.padEnd(6)} ${last.correct ? "ok  " : "MISS"} ${String(last.toolCalls).padStart(2)} tools ${String(last.inputTokens + last.cachedTokens).padStart(7)} in ${String(last.outputTokens).padStart(5)} out ${String(last.seconds).padStart(6)} s ${last.status}`);
  } finally {
    await sub.detach().catch(() => undefined);
    await c.call("workspace.archive", { request_id: rid(), workspace_id: ws.id }).catch(() => undefined);
  }
}

// The map must be built and kept before the first run, or the first map run would wait for it.
{
  rmSync(OFF, { force: true });
  const warm: any = await c.call("workspace.create", { request_id: rid(), repo: { path }, in_folder: true, engine: "claude-agent", title: "TEST benchmark warm-up (safe to delete)", options: { model: haiku } });
  let m: any = await c.call("workspace.memory", { workspace_id: warm.id });
  for (let i = 0; i < 60 && m.map.state === "building"; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    m = await c.call("workspace.memory", { workspace_id: warm.id });
  }
  console.log(`map: ${m.map.state} ${m.map.shown ?? ""}/${m.map.files ?? ""}`);
  await c.call("workspace.archive", { request_id: rid(), workspace_id: warm.id }).catch(() => undefined);
  if (m.map.state !== "ready") throw new Error("the project map did not become ready");
}

try {
  for (let repeat = 1; repeat <= REPEATS && stopped === null; repeat++) {
    for (const [index, task] of TASKS.entries()) {
      const order: Array<"map" | "no-map"> = (index + repeat) % 2 === 0 ? ["map", "no-map"] : ["no-map", "map"];
      for (const condition of order) {
        if (stopped !== null) break;
        try {
          await oneRun(task, condition, repeat);
        } catch (error) {
          console.log(`   run failed (${task.name}, ${condition}): ${(error as Error).message}`);
        }
      }
    }
  }
} finally {
  rmSync(OFF, { force: true });
}

const median = (xs: number[]) => (xs.length === 0 ? 0 : [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)]!);
const summary = (condition: "map" | "no-map", where?: boolean) => {
  const set = runs.filter((r) => r.condition === condition && (where === undefined || r.inMap === where));
  return {
    runs: set.length,
    correct: set.filter((r) => r.correct).length,
    medianInputTokens: median(set.map((r) => r.inputTokens + r.cachedTokens)),
    medianOutputTokens: median(set.map((r) => r.outputTokens)),
    medianToolCalls: median(set.map((r) => r.toolCalls)),
    medianSeconds: median(set.map((r) => r.seconds)),
  };
};
const report = {
  name: NAME,
  at: new Date().toISOString(),
  stopped,
  models: { first: haiku, second: iceman },
  tasks: TASKS,
  summary: { map: summary("map"), noMap: summary("no-map"), mapInList: { map: summary("map", true), noMap: summary("no-map", true) }, mapNotInList: { map: summary("map", false), noMap: summary("no-map", false) } },
  runs,
};
mkdirSync("docs/evals", { recursive: true });
writeFileSync(`docs/evals/${NAME}.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report.summary, null, 1));
if (stopped !== null) console.log(`STOPPED EARLY: ${stopped}`);
process.exit(0);
