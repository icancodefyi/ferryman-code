// Relay: a short map of a project for an agent that has not seen it: the files that matter most and what each offers,
// built locally with no model call. A new agent that is handed this does not have to read the repository to find its
// way around. Ranked by how many other files import a file and how often it changed lately, cut to a character budget,
// and cached per commit (docs/chat-system.md, section 7).
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { promisify } from "node:util";
import { languageOf, symbolsOf, type FileSymbols } from "./repoSymbols.ts";

const run = promisify(execFile);

export const MAP_CHARS = 6_000;
const MAX_FILE_BYTES = 150_000;
const MAX_FILES = 4_000;
const RECENT_COMMITS = 60;
const MAX_NAMES_SHOWN = 8;
const SKIP = /(^|\/)(node_modules|dist|build|out|vendor|\.next|coverage|__pycache__|\.venv|venv|fixtures?|testkit|__tests__|__mocks__)(\/|$)|\.(test|spec|d|min|stories)\.|\.generated\./u;
const SCRIPT_EXT = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"];

export interface RepoMap {
  readonly head: string;
  /** Source files read, and how many the map lists. */
  readonly files: number;
  readonly shown: number;
  readonly text: string;
  /** The time budget ran out before every file was read: the map is from the files read so far. */
  readonly partial: boolean;
  readonly builtMs: number;
}

async function git(root: string, ...args: string[]): Promise<string | undefined> {
  try {
    return (await run("git", args, { cwd: root, maxBuffer: 64 * 1024 * 1024 })).stdout;
  } catch {
    return undefined;
  }
}

/** The file an import names, when it names one of the project's own: relative specifiers and Python modules. */
export function resolveImport(from: string, spec: string, known: ReadonlySet<string>): string | undefined {
  const language = languageOf(from);
  if (language === "python") {
    const dots = /^\.*/u.exec(spec)![0].length;
    const rest = spec.slice(dots).replaceAll(".", "/");
    const base = dots > 0 ? posix.join(posix.dirname(from), ...Array<string>(Math.max(0, dots - 1)).fill(".."), rest) : rest;
    if (base === "") return undefined;
    for (const candidate of [`${base}.py`, `${base}/__init__.py`]) if (known.has(candidate)) return candidate;
    return undefined;
  }
  if (!spec.startsWith(".")) return undefined;
  const joined = posix.normalize(posix.join(posix.dirname(from), spec));
  // "./a.js" in TypeScript names a.ts.
  const stem = joined.replace(/\.(m|c)?jsx?$/u, "");
  for (const candidate of [joined, ...SCRIPT_EXT.map((ext) => `${stem}${ext}`), ...SCRIPT_EXT.map((ext) => `${joined}/index${ext}`)]) {
    if (known.has(candidate)) return candidate;
  }
  return undefined;
}

export interface FileEntry {
  readonly path: string;
  readonly symbols: FileSymbols;
}

/** Ranks the files and lays the map out within `maxChars`. Pure: what buildRepoMap does after it has read the files. */
export function renderMap(
  entries: ReadonlyArray<FileEntry>,
  recent: ReadonlyMap<string, number>,
  info: { readonly head: string; readonly maxChars?: number },
): { readonly text: string; readonly shown: number } {
  const known = new Set(entries.map((entry) => entry.path));
  const importedBy = new Map<string, number>();
  for (const entry of entries) {
    const seen = new Set<string>();
    for (const spec of entry.symbols.imports) {
      const target = resolveImport(entry.path, spec, known);
      if (target !== undefined && target !== entry.path && !seen.has(target)) {
        seen.add(target);
        importedBy.set(target, (importedBy.get(target) ?? 0) + 1);
      }
    }
  }
  const score = (entry: FileEntry) => (importedBy.get(entry.path) ?? 0) * 2 + Math.min(recent.get(entry.path) ?? 0, 10) * 3 + (entry.symbols.names.length > 0 ? 1 : 0);
  const ranked = entries.filter((entry) => entry.symbols.names.length > 0).toSorted((a, b) => score(b) - score(a) || a.path.localeCompare(b.path));
  const maxChars = info.maxChars ?? MAP_CHARS;
  const lines: string[] = [];
  let used = 0;
  for (const entry of ranked) {
    const shown = entry.symbols.names.slice(0, MAX_NAMES_SHOWN);
    const more = entry.symbols.names.length - shown.length;
    const line = `${entry.path}: ${shown.join(", ")}${more > 0 ? ` (+${more})` : ""}`;
    if (lines.length > 0 && used + line.length + 1 > maxChars) break;
    used += line.length + 1;
    lines.push(line);
  }
  const heading = `Repository map (commit ${info.head.slice(0, 8)}; ${lines.length} of ${entries.length} source files, those other files import most or that changed lately; read a file before editing it):`;
  return { text: lines.length === 0 ? "" : [heading, ...lines].join("\n"), shown: lines.length };
}

/** Reads the project and builds its map. Undefined when it is not a git repository or has no readable source. */
export async function buildRepoMap(root: string, options: { readonly maxChars?: number; readonly timeoutMs?: number } = {}): Promise<RepoMap | undefined> {
  const started = Date.now();
  const head = (await git(root, "rev-parse", "HEAD"))?.trim();
  if (!head) return undefined;
  const listed = [...new Set((await git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"))?.split("\0").filter((path) => path !== "") ?? [])];
  const candidates = listed.filter((path) => languageOf(path) !== undefined && !SKIP.test(path));
  const log = (await git(root, "log", `-n`, String(RECENT_COMMITS), "--name-only", "--pretty=format:")) ?? "";
  const recent = new Map<string, number>();
  for (const path of log.split("\n")) if (path !== "") recent.set(path, (recent.get(path) ?? 0) + 1);
  // Too many files to read: the ones that changed lately and the shallow ones go first.
  const ordered = candidates.length <= MAX_FILES ? candidates : candidates.toSorted((a, b) => (recent.get(b) ?? 0) - (recent.get(a) ?? 0) || a.split("/").length - b.split("/").length).slice(0, MAX_FILES);
  const deadline = started + (options.timeoutMs ?? 20_000);
  const entries: FileEntry[] = [];
  let partial = false;
  for (const path of ordered) {
    if (Date.now() > deadline) {
      partial = true;
      break;
    }
    const language = languageOf(path)!;
    try {
      const file = join(root, path);
      if (statSync(file).size > MAX_FILE_BYTES) continue;
      entries.push({ path, symbols: await symbolsOf(language, await readFile(file, "utf8")) });
    } catch {
      // A file that vanished or cannot be read is left out.
    }
  }
  if (entries.length === 0) return undefined;
  const { text, shown } = renderMap(entries, recent, { head, ...(options.maxChars === undefined ? {} : { maxChars: options.maxChars }) });
  if (text === "") return undefined;
  return { head, files: entries.length, shown, text, partial, builtMs: Date.now() - started };
}

// ── cache: one file per project and commit ──────────────────────────────────────────────────────────────────────────

/** A digest of the working tree's changes, so a map is not reused across edits that change which files exist. */
async function dirtyDigest(root: string): Promise<string> {
  const status = (await git(root, "status", "--porcelain", "-uall")) ?? "";
  return createHash("sha256").update(status).digest("hex").slice(0, 12);
}

export function cacheFile(base: string, root: string, head: string, dirty: string): string {
  return join(base, `${createHash("sha256").update(root).digest("hex").slice(0, 16)}-${head.slice(0, 12)}-${dirty}.json`);
}

function readCached(file: string): RepoMap | undefined {
  try {
    if (!existsSync(file)) return undefined;
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<RepoMap> & { version?: number };
    if (parsed.version !== 1 || typeof parsed.text !== "string" || typeof parsed.head !== "string") return undefined;
    return { head: parsed.head, files: parsed.files ?? 0, shown: parsed.shown ?? 0, text: parsed.text, partial: false, builtMs: parsed.builtMs ?? 0 };
  } catch {
    return undefined;
  }
}

const building = new Map<string, Promise<RepoMap | undefined>>();

/**
 * The project's map from the cache, or built now (once at a time per project and commit). A complete map is kept for the
 * commit; a partial one is returned for this use only.
 */
export async function repoMapFor(root: string, cacheDir: string, options: { readonly maxChars?: number; readonly timeoutMs?: number } = {}): Promise<RepoMap | undefined> {
  const head = (await git(root, "rev-parse", "HEAD"))?.trim();
  if (!head) return undefined;
  const file = cacheFile(cacheDir, root, head, await dirtyDigest(root));
  const kept = readCached(file);
  if (kept) return kept;
  let pending = building.get(file);
  if (!pending) {
    pending = buildRepoMap(root, options)
      .then((map) => {
        if (map && !map.partial) {
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, `${JSON.stringify({ version: 1, ...map })}\n`);
        }
        return map;
      })
      .finally(() => building.delete(file));
    building.set(file, pending);
  }
  return pending;
}

/** The cached map only: never reads the project. For a handoff that must not wait. */
export async function cachedRepoMap(root: string, cacheDir: string): Promise<RepoMap | undefined> {
  const head = (await git(root, "rev-parse", "HEAD"))?.trim();
  return head ? readCached(cacheFile(cacheDir, root, head, await dirtyDigest(root))) : undefined;
}

// ── for a handoff ───────────────────────────────────────────────────────────────────────────────────────────────────

/** A project smaller than this is not worth a map: an agent lists it in one command. */
export const MIN_FILES = 60;
/** The longest a handoff waits for a map that is not cached yet; the build carries on in the background for next time. */
export const HANDOFF_WAIT_MS = 3_500;

let cacheDirectory: string | undefined;
export const configureRepoMaps = (dir: string | undefined) => {
  cacheDirectory = dir;
};

/**
 * A file named MODE in the cache folder, holding `off`, `small` or `full`, sets what a handoff carries. Off is the default: the
 * benchmark (docs/metrics-and-status.md, December 2026) found that a project map did not save tokens and, on a project of
 * 2,577 files, made agents slower and less accurate. The switch stays so it can be measured again (scripts/evals/benchmark.mts).
 */
export const MAP_MODE_FILE = "MODE";
/** The small map: the heading and the top of the list, about 600 tokens. */
export const SMALL_MAP_CHARS = 2_400;

/** The map cut to `maxChars`, whole lines only, the heading kept. */
export function trimMap(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const [heading = "", ...lines] = text.split("\n");
  const kept: string[] = [];
  let used = heading.length;
  for (const line of lines) {
    if (kept.length > 0 && used + line.length + 1 > maxChars) break;
    used += line.length + 1;
    kept.push(line);
  }
  return [heading.replace(/\d+ of (\d+) source files/u, `${kept.length} of $1 source files`), ...kept].join("\n");
}

export type MapMode = "off" | "small" | "full";
/** What handoffs carry now. No file, an unreadable one, or any other content is off. */
export function mapMode(): MapMode {
  if (cacheDirectory === undefined) return "off";
  try {
    const mode = readFileSync(join(cacheDirectory, MAP_MODE_FILE), "utf8").trim();
    return mode === "small" || mode === "full" ? mode : "off";
  } catch {
    return "off";
  }
}

/**
 * The map text a handoff carries for the project at `root`: the cached one, else one built within HANDOFF_WAIT_MS, else
 * nothing (and the build finishes for the next handoff). Nothing for a small project, a folder that is not a git
 * repository, or when no cache folder is set. Never throws.
 */
export async function repoMapForHandoff(root: string | null | undefined, waitMs: number = HANDOFF_WAIT_MS): Promise<string> {
  if (root == null || cacheDirectory === undefined) return "";
  const mode = mapMode();
  if (mode === "off") return "";
  try {
    const kept = await cachedRepoMap(root, cacheDirectory);
    const map =
      kept ??
      (await Promise.race([repoMapFor(root, cacheDirectory), new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), waitMs).unref())]));
    if (map === undefined || map.files < MIN_FILES) return "";
    return mode === "small" ? trimMap(map.text, SMALL_MAP_CHARS) : map.text;
  } catch {
    return "";
  }
}

// ── for the memory view ─────────────────────────────────────────────────────────────────────────────────────────────

export type MapStatus =
  | { readonly state: "ready"; readonly map: RepoMap }
  | { readonly state: "building" }
  | { readonly state: "none" };

/** Maps that finished with nothing to show (not a git repository, no source), so the view does not ask again for ever. */
const empty = new Set<string>();

function start(root: string, cacheDir: string, file: string): void {
  void repoMapFor(root, cacheDir).then(
    (map) => {
      if (map === undefined) empty.add(file);
    },
    () => empty.add(file),
  );
}

/** The map's state for the commit and working tree now: ready, building (started if it was not), or nothing to map. Never waits. */
export async function repoMapStatus(root: string, cacheDir: string): Promise<MapStatus> {
  const head = (await git(root, "rev-parse", "HEAD"))?.trim();
  if (!head) return { state: "none" };
  const file = cacheFile(cacheDir, root, head, await dirtyDigest(root));
  const kept = readCached(file);
  if (kept) return { state: "ready", map: kept };
  if (empty.has(file)) return { state: "none" };
  if (!building.has(file)) start(root, cacheDir, file);
  return { state: "building" };
}

/** Throws the kept map away and builds it again, in the background. */
export async function rebuildRepoMap(root: string, cacheDir: string): Promise<MapStatus> {
  const head = (await git(root, "rev-parse", "HEAD"))?.trim();
  if (!head) return { state: "none" };
  const file = cacheFile(cacheDir, root, head, await dirtyDigest(root));
  empty.delete(file);
  try {
    rmSync(file, { force: true });
  } catch {
    // Nothing to remove.
  }
  if (!building.has(file)) start(root, cacheDir, file);
  return { state: "building" };
}
