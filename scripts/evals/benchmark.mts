// Relay eval (step 7): does the project map help an agent that takes over a chat on a project it has not seen?
// Each run is a scratch chat: Claude Haiku answers a greeting, then the chat is switched to OpenCode iceman and asked about
// the code. The only difference between conditions is the map the new agent is handed, set by a MODE file in the maps folder
// (relay/repoMap.ts): `no-map` (off), `small` (about 600 tokens) and `full` (about 1,500). Conditions rotate run by run so time
// of day and model load fall on all of them. Measured per run: correctness, tokens, tool calls, time. Scratch chats are
// archived. Needs a running Relay:
//   RT=ws://127.0.0.1:<port>/session/v1 TOK=<token> SUITE=upsc|relay REPEATS=3 NAME=<result name> node scripts/evals/benchmark.mts
// Results go to docs/evals/<name>.json. Spends Claude Haiku and OpenCode iceman quota only.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { connect } from "../../packages/session-protocol/src/client.ts";

const c: any = connect(process.env.RT!, process.env.TOK!);
const rid = () => "t-" + Math.random().toString(36).slice(2);
const REPEATS = Number(process.env.REPEATS ?? 2);
const SUITE = process.env.SUITE ?? "upsc";
const NAME = process.env.NAME ?? `bench-${SUITE}-${new Date().toISOString().slice(0, 10)}`;
const MAPS = process.env.MAPS_DIR ?? join(homedir(), "Library", "Application Support", "Relay (Dev)", "runtime", "userdata", "repo-maps");
const MODE = join(MAPS, "MODE");

type Condition = "no-map" | "small" | "full";
const CONDITIONS: Condition[] = (process.env.CONDITIONS ?? "no-map,small,full").split(",") as Condition[];
const MODE_OF: Record<Condition, string> = { "no-map": "off", small: "small", full: "full" };

interface Task {
  readonly id: string;
  readonly question: string;
  /** What a correct answer contains: the file, and when given the function. */
  readonly path: string;
  readonly fn?: string;
  /** What kind of task, for the summary. */
  readonly group: string;
}

// UPSC site, 405 source files: where a name is defined. Each has one definition (git grep). "listed": its file is in the map.
const UPSC: Task[] = [
  { id: "LeadPack", question: "In this project, which file defines the component or function named `LeadPack`? Answer with the file path only.", path: "app/_home/LeadPack.tsx", group: "listed" },
  { id: "AdminSidebar", question: "In this project, which file defines the component or function named `AdminSidebar`? Answer with the file path only.", path: "app/admin/(protected)/admin-sidebar.tsx", group: "listed" },
  { id: "TrafficPage", question: "In this project, which file defines the component or function named `TrafficPage`? Answer with the file path only.", path: "app/admin/(protected)/tracking/page.tsx", group: "listed" },
  { id: "StoreShelf", question: "In this project, which file defines the component or function named `StoreShelf`? Answer with the file path only.", path: "app/_home/StoreShelf.tsx", group: "unlisted" },
  { id: "Pillars", question: "In this project, which file defines the component or function named `Pillars`? Answer with the file path only.", path: "app/_home/Pillars.tsx", group: "unlisted" },
  { id: "AdminLoginPage", question: "In this project, which file defines the component or function named `AdminLoginPage`? Answer with the file path only.", path: "app/admin/(auth)/login/page.tsx", group: "unlisted" },
];

// Relay repo, 2,571 source files: find the code from what it does, without its name. Each answer is one function (git grep).
// "recent": written or changed in the last few days (the map ranks recent changes up); "older": upstream code.
const ask = (what: string) => `In this repository: ${what} Answer with the file path and the function name only.`;
const RELAY: Task[] = [
  { id: "recentForHandoff", question: ask("which function picks the latest messages that travel with a handoff note when a chat is long?"), path: "relayHandoffHeader.ts", fn: "recentForHandoff", group: "recent" },
  { id: "isLocalCommandEcho", question: ask("which function recognises the Claude CLI's replayed 'Set model to' echo so it is not counted as background work?"), path: "claudeLocalCommandEcho.ts", fn: "isLocalCommandEcho", group: "recent" },
  { id: "continueChoices", question: ask("which function decides which other agents are offered when a usage limit stops a message?"), path: "limits-model.ts", fn: "continueChoices", group: "recent" },
  { id: "parseAgentSessionTranscript", question: ask("which function turns a Claude Code or Codex session transcript into an importable thread?"), path: "AgentSessionScanner.ts", fn: "parseAgentSessionTranscript", group: "older" },
  { id: "selectHistory", question: ask("which function chooses which of a chat's earlier messages fit a handoff's history budget?"), path: "handoffBudget.ts", fn: "selectHistory", group: "older" },
  { id: "decideProviderSessionTransition", question: ask("which function decides what happens to the provider session (restart, resume or reject) when a chat switches to another provider?"), path: "ProviderSessionTransitionPolicy.ts", fn: "decideProviderSessionTransition", group: "older" },
];
const TASKS = SUITE === "relay" ? RELAY : UPSC;
const REPO = resolve(SUITE === "relay" ? "." : "../upscprepnotes.in");

const projects: any = await c.call("project.list", {});
let project = projects.projects.find((p: any) => (p.path ?? p.repo?.path ?? "") === REPO);
if (!project) project = await c.call("project.create", { request_id: rid(), path: REPO });
const path = REPO;
const eng: any = await c.call("engine.list", {});
const models = (id: string) => (eng.engines.find((e: any) => e.id === id)?.models ?? []).map((m: any) => m.id);
const haiku = models("claude-agent").find((m: string) => /haiku-5-5/.test(m));
const iceman = models("opencode").find((m: string) => m === "opencode/iceman-free");

interface Run {
  task: string;
  group: string;
  condition: Condition;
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

async function oneRun(task: Task, condition: Condition, repeat: number) {
  const mode = MODE_OF[condition];
  mkdirSync(MAPS, { recursive: true });
  writeFileSync(MODE, mode);
  const ws: any = await c.call("workspace.create", { request_id: rid(), repo: { path }, in_folder: true, engine: "claude-agent", title: `TEST benchmark ${task.id} ${condition} (safe to delete)`, options: { model: haiku } });
  let waiter: ((e: any) => void) | null = null;
  const sub = await c.attach(ws.session_id, 0, (e: any) => waiter?.(e));
  const turn = async (text: string, options: any) => {
    const started = Date.now();
    let answer = "";
    let status = "";
    let failure = "";
    const tools: string[] = [];
    let input = 0, output = 0, cached = 0;
    const done = new Promise<void>((resolveTurn) => {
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
          resolveTurn();
        }
      };
    });
    await c.call("turn.submit", { request_id: rid(), session_id: ws.session_id, kind: "followup", input: { text }, options });
    await Promise.race([done, new Promise((_, reject) => setTimeout(() => reject(new Error("turn timed out")), 300_000))]);
    await new Promise((r) => setTimeout(r, 1500));
    return { answer: answer.replace(/\s+/g, " ").trim(), status, failure, tools, input, output, cached, seconds: (Date.now() - started) / 1000 };
  };
  try {
    await turn("Hello. Reply only: hi.", { engine: "claude-agent", model: haiku });
    const r = await turn(task.question, { engine: "opencode", model: iceman });
    if (r.status !== "completed" && r.failure === "usage_limit") stopped = "OpenCode's free usage limit was reached";
    const last: Run = {
      task: task.id,
      group: task.group,
      condition,
      repeat,
      correct: r.status === "completed" && r.answer.includes(task.path) && (task.fn === undefined || r.answer.includes(task.fn)),
      status: r.status,
      answer: r.answer.slice(0, 220),
      inputTokens: r.input,
      outputTokens: r.output,
      cachedTokens: r.cached,
      toolCalls: r.tools.length,
      tools: r.tools,
      seconds: Math.round(r.seconds * 10) / 10,
    };
    runs.push(last);
    console.log(`${String(runs.length).padStart(2)} ${task.id.slice(0, 22).padEnd(22)} ${condition.padEnd(6)} ${last.correct ? "ok  " : "MISS"} ${String(last.toolCalls).padStart(2)} tools ${String(last.inputTokens + last.cachedTokens).padStart(7)} in ${String(last.outputTokens).padStart(5)} out ${String(last.seconds).padStart(6)} s ${last.status}`);
  } finally {
    await sub.detach().catch(() => undefined);
    await c.call("workspace.archive", { request_id: rid(), workspace_id: ws.id }).catch(() => undefined);
  }
}

// The map must be built and kept before the first run, or the first run with a map would wait for it. (Off is the default,
// and the memory call builds the map whatever the mode, so the warm-up does not need a mode.)
rmSync(MODE, { force: true });
{
  const warm: any = await c.call("workspace.create", { request_id: rid(), repo: { path }, in_folder: true, engine: "claude-agent", title: "TEST benchmark warm-up (safe to delete)", options: { model: haiku } });
  let m: any = await c.call("workspace.memory", { workspace_id: warm.id });
  for (let i = 0; i < 90 && m.map.state === "building"; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    m = await c.call("workspace.memory", { workspace_id: warm.id });
  }
  console.log(`map: ${m.map.state} ${m.map.shown ?? ""}/${m.map.files ?? ""} (${m.map.text?.length ?? 0} characters)`);
  await c.call("workspace.archive", { request_id: rid(), workspace_id: warm.id }).catch(() => undefined);
  if (m.map.state !== "ready") throw new Error("the project map did not become ready");
}

try {
  for (let repeat = 1; repeat <= REPEATS && stopped === null; repeat++) {
    for (const [index, task] of TASKS.entries()) {
      // Rotate the order so no condition always goes first.
      const shift = (index + repeat) % CONDITIONS.length;
      const order = [...CONDITIONS.slice(shift), ...CONDITIONS.slice(0, shift)];
      for (const condition of order) {
        if (stopped !== null) break;
        try {
          await oneRun(task, condition, repeat);
        } catch (error) {
          console.log(`   run failed (${task.id}, ${condition}): ${(error as Error).message}`);
        }
      }
    }
  }
} finally {
  rmSync(MODE, { force: true });
}

const median = (xs: number[]) => (xs.length === 0 ? 0 : [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)]!);
const mean = (xs: number[]) => (xs.length === 0 ? 0 : Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100);
const summary = (condition: Condition, group?: string) => {
  const set = runs.filter((r) => r.condition === condition && (group === undefined || r.group === group));
  const total = (r: Run) => r.inputTokens + r.cachedTokens;
  return {
    runs: set.length,
    correct: set.filter((r) => r.correct).length,
    medianInputTokens: median(set.map(total)),
    meanInputTokens: Math.round(mean(set.map(total))),
    medianOutputTokens: median(set.map((r) => r.outputTokens)),
    meanToolCalls: mean(set.map((r) => r.toolCalls)),
    medianToolCalls: median(set.map((r) => r.toolCalls)),
    meanSeconds: mean(set.map((r) => r.seconds)),
    medianSeconds: median(set.map((r) => r.seconds)),
  };
};
const groups = [...new Set(TASKS.map((t) => t.group))];
const report = {
  name: NAME,
  suite: SUITE,
  at: new Date().toISOString(),
  stopped,
  models: { first: haiku, second: iceman },
  tasks: TASKS,
  summary: { all: Object.fromEntries(CONDITIONS.map((k) => [k, summary(k)])), byGroup: Object.fromEntries(groups.map((g) => [g, Object.fromEntries(CONDITIONS.map((k) => [k, summary(k, g)]))])) },
  runs,
};
mkdirSync("docs/evals", { recursive: true });
writeFileSync(`docs/evals/${NAME}.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report.summary.all, null, 1));
if (stopped !== null) console.log(`STOPPED EARLY: ${stopped}`);
process.exit(0);
