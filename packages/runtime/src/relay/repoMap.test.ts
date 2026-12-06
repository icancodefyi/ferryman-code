import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { buildRepoMap, cachedRepoMap, configureRepoMaps, MAP_MODE_FILE, mapMode, renderMap, repoMapForHandoff, repoMapFor, resolveImport, trimMap } from "./repoMap.ts";

let dir: string;
let cache: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "relay-map-"));
  cache = mkdtempSync(join(tmpdir(), "relay-map-cache-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(cache, { recursive: true, force: true });
});

const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=a@b", "-c", "user.name=t", ...args], { cwd: dir, stdio: "pipe" });
const put = (path: string, text: string) => {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const commit = (message = "c") => {
  git("add", "-A");
  git("commit", "-q", "-m", message);
};
function project() {
  git("init", "-q");
  put("src/core.ts", "export function authorize(user: string) {}\nexport class Session { open() {} close() {} }\n");
  put("src/api.ts", 'import { authorize } from "./core.js";\nexport function handle() { authorize("x"); }\n');
  put("src/web.tsx", 'import { authorize } from "./core";\nexport function Page() { return <div /> }\n');
  put("src/util.ts", "export const noop = () => {};\n");
  put("src/core.test.ts", 'import { authorize } from "./core";\nexport const t = 1;\n');
  put("tools/job.py", "from .helper import go\ndef run(): pass\nclass Job:\n    def start(self): pass\n");
  put("tools/helper.py", "def go(): pass\n");
  put("README.md", "# hi\n");
  commit();
}

test("imports resolve to the project's own files, TypeScript's .js spelling and Python's relative modules included", () => {
  const known = new Set(["src/core.ts", "src/lib/index.ts", "tools/helper.py", "tools/pkg/__init__.py"]);
  expect(resolveImport("src/api.ts", "./core.js", known)).toBe("src/core.ts");
  expect(resolveImport("src/api.ts", "./core", known)).toBe("src/core.ts");
  expect(resolveImport("src/api.ts", "./lib", known)).toBe("src/lib/index.ts");
  expect(resolveImport("src/api.ts", "react", known)).toBeUndefined();
  expect(resolveImport("tools/job.py", ".helper", known)).toBe("tools/helper.py");
  expect(resolveImport("tools/job.py", ".pkg", known)).toBe("tools/pkg/__init__.py");
});

test("the file most others import ranks first, and tests, docs and files with nothing public are left out", async () => {
  project();
  const map = await buildRepoMap(dir);
  expect(map).toBeDefined();
  const lines = map!.text.split("\n");
  expect(lines[0]).toMatch(/^Repository map \(commit [0-9a-f]{8}; /u);
  expect(lines[1]).toBe("src/core.ts: authorize, Session(open,close)");
  expect(map!.text).toContain("tools/job.py: run, Job(start)");
  expect(map!.text).not.toContain("core.test");
  expect(map!.text).not.toContain("README");
  expect(map!.partial).toBe(false);
});

test("a small budget keeps the most important files and says how many it shows", async () => {
  project();
  const map = await buildRepoMap(dir, { maxChars: 60 });
  expect(map!.shown).toBe(1);
  expect(map!.text).toContain("src/core.ts");
  expect(map!.text).toMatch(/1 of \d+ source files/u);
});

test("recent changes lift a file that nothing imports", () => {
  const entries = [
    { path: "a.ts", symbols: { names: ["a"], imports: [] } },
    { path: "b.ts", symbols: { names: ["b"], imports: [] } },
  ];
  expect(renderMap(entries, new Map([["b.ts", 4]]), { head: "abcdef123456" }).text.split("\n")[1]).toMatch(/^b\.ts/u);
});

test("a map is kept for its commit and rebuilt when the commit or the files change", async () => {
  project();
  const first = await repoMapFor(dir, cache);
  expect(readdirSync(cache)).toHaveLength(1);
  const again = await repoMapFor(dir, cache);
  expect(again!.text).toBe(first!.text);
  expect(readdirSync(cache)).toHaveLength(1);
  expect((await cachedRepoMap(dir, cache))?.text).toBe(first!.text);
  put("src/extra.ts", "export function extra() {}\n");
  expect(await cachedRepoMap(dir, cache)).toBeUndefined();
  const changed = await repoMapFor(dir, cache);
  expect(changed!.text).toContain("src/extra.ts");
  commit("more");
  expect(readdirSync(cache).length).toBe(1 + 1);
  await repoMapFor(dir, cache);
  expect(readdirSync(cache).length).toBe(3);
});

test("a folder that is not a git repository, or has no source, has no map", async () => {
  expect(await buildRepoMap(dir)).toBeUndefined();
  expect(await repoMapFor(dir, cache)).toBeUndefined();
  git("init", "-q");
  put("notes.md", "x");
  commit();
  expect(await buildRepoMap(dir)).toBeUndefined();
});

test("a short time budget gives a partial map that is not kept", async () => {
  project();
  const map = await buildRepoMap(dir, { timeoutMs: -1 });
  expect(map).toBeUndefined();
});

test("a handoff carries no map unless the MODE file in the cache folder says small or full", async () => {
  git("init", "-q");
  for (let i = 0; i < 70; i++) put(`src/module${i}.ts`, `export function feature${i}Handler() {}\nexport function feature${i}Parser() {}\n`);
  commit();
  configureRepoMaps(cache);
  try {
    expect(mapMode()).toBe("off");
    expect(await repoMapForHandoff(dir, 20_000)).toBe("");
    writeFileSync(join(cache, MAP_MODE_FILE), "full\n");
    expect(mapMode()).toBe("full");
    const full = await repoMapForHandoff(dir, 20_000);
    expect(full).toContain("Repository map");
    writeFileSync(join(cache, MAP_MODE_FILE), "small");
    const small = await repoMapForHandoff(dir, 20_000);
    expect(small.length).toBeLessThan(full.length);
    expect(small).toContain("Repository map");
    writeFileSync(join(cache, MAP_MODE_FILE), "anything else");
    expect(await repoMapForHandoff(dir, 20_000)).toBe("");
    expect(await repoMapForHandoff(null)).toBe("");
  } finally {
    configureRepoMaps(undefined);
  }
});

test("a map is cut to whole lines within the budget, its heading kept and its count corrected", () => {
  const text = ["Repository map (commit abc; 5 of 90 source files, ranked):", "a.ts: one", "b.ts: two", "c.ts: three", "d.ts: four"].join("\n");
  expect(trimMap(text, 10_000)).toBe(text);
  const cut = trimMap(text, 85);
  expect(cut.split("\n")).toEqual(["Repository map (commit abc; 2 of 90 source files, ranked):", "a.ts: one", "b.ts: two"]);
  expect(trimMap(text, 1).split("\n")).toHaveLength(2);
});

test("a small project is not worth a map, even with the map on", async () => {
  project();
  configureRepoMaps(cache);
  writeFileSync(join(cache, MAP_MODE_FILE), "full");
  try {
    expect(await repoMapForHandoff(dir, 20_000)).toBe("");
  } finally {
    configureRepoMaps(undefined);
  }
});
