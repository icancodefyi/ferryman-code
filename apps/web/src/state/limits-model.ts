// Ferryman: the limits bar's model. Every subscription window the engines already report (EngineDescriptor.usage_limits,
// read by the runtime from Claude's SDK, Codex's account/rateLimits and Antigravity), kept as a short local history so
// each window gets a burn rate and a "runs out at" forecast, and the three notices worth an interruption: 80% used,
// running out within 15 minutes, and out. Pure functions: the sidebar panel (shell/LimitsPanel.tsx) holds the state.
import type { EngineDescriptor } from "@ferryman/session-protocol";

export type Window = NonNullable<EngineDescriptor["usage_limits"]>[number];

/** One window of one subscription, as the panel shows it. */
export interface LimitRow {
  /** Stable across reads: engine, login and window. */
  readonly key: string;
  readonly engineId: string;
  readonly engineLabel: string;
  /** The login's own label when an engine has several, else undefined. */
  readonly account: string | undefined;
  readonly window: Window;
}

export type Level = "ok" | "warn" | "critical" | "out";

export interface Forecast {
  /** Percent per hour over the recent samples; undefined without enough of them. */
  readonly ratePerHour: number | undefined;
  /** When it reaches 100% at that rate, if before the reset. */
  readonly runsOutAt: Date | undefined;
  /** It reaches the reset before 100% at the current rate. */
  readonly onPace: boolean;
}

export interface Sample {
  readonly t: number;
  readonly pct: number;
}
export type History = Record<string, ReadonlyArray<Sample>>;

const WARN = 80;
const CRITICAL = 95;
/** How far back a burn rate looks, and how long history is kept. */
const RATE_WINDOW_MS = 45 * 60_000;
const KEEP_MS = 6 * 60 * 60_000;
/** A rate needs this much time between its first and last sample. */
const MIN_SPAN_MS = 4 * 60_000;
/** "Running out soon": the notice and the composer hint. */
export const SOON_MS = 15 * 60_000;

/** Every window of every engine (and of each login on an engine with several), most-used first. */
/**
 * A window whose reset time has passed has started again: the agent's last report is from the window before it, so it
 * reads 0% until the agent reports the new one. Without this, a limit that reset stays at 100% until the next report.
 */
export function afterReset(window: Window, now: number): Window {
  const resetsAt = window.resets_at ? Date.parse(window.resets_at) : Number.NaN;
  if (!Number.isFinite(resetsAt) || resetsAt > now || window.used_percent === 0) return window;
  const { resets_at: _past, ...fresh } = window;
  return { ...fresh, used_percent: 0 };
}

export function limitRows(engines: ReadonlyArray<EngineDescriptor>, now: number = Date.now()): LimitRow[] {
  const rows: LimitRow[] = [];
  for (const engine of engines) {
    const logins = (engine.auth?.accounts ?? []).filter((a) => (a.usage_limits?.length ?? 0) > 0);
    if (logins.length > 1) {
      for (const login of logins)
        for (const window of login.usage_limits ?? [])
          rows.push({ key: `${engine.id}#${login.id}:${window.id}`, engineId: engine.id, engineLabel: engine.label, account: login.label, window: afterReset(window, now) });
    } else {
      for (const window of engine.usage_limits ?? [])
        rows.push({ key: `${engine.id}:${window.id}`, engineId: engine.id, engineLabel: engine.label, account: undefined, window: afterReset(window, now) });
    }
  }
  return rows.filter((r) => r.window.kind !== "monthly" || r.window.used_percent > 0);
}

export function levelOf(pct: number): Level {
  if (pct >= 100) return "out";
  if (pct >= CRITICAL) return "critical";
  if (pct >= WARN) return "warn";
  return "ok";
}

/**
 * Adds this read to the history: one sample per row when the percent changed or a minute passed, dropping samples
 * older than six hours and any from before a reset (a drop in the percent starts the window again).
 */
export function record(history: History, rows: ReadonlyArray<LimitRow>, now: number): History {
  const next: Record<string, ReadonlyArray<Sample>> = {};
  for (const [key, samples] of Object.entries(history)) {
    const kept = samples.filter((s) => now - s.t <= KEEP_MS);
    if (kept.length > 0) next[key] = kept;
  }
  for (const row of rows) {
    const pct = row.window.used_percent;
    const samples = next[row.key] ?? [];
    const last = samples[samples.length - 1];
    if (last && pct < last.pct - 0.5) {
      next[row.key] = [{ t: now, pct }];
      continue;
    }
    if (last && last.pct === pct && now - last.t < 60_000) continue;
    next[row.key] = [...samples, { t: now, pct }].slice(-240);
  }
  return next;
}

/** Burn rate over the last 45 minutes (least squares) and when the window runs out at that rate. */
export function forecast(samples: ReadonlyArray<Sample> | undefined, window: Window, now: number): Forecast {
  const resetsAt = window.resets_at ? Date.parse(window.resets_at) : undefined;
  const recent = (samples ?? []).filter((s) => now - s.t <= RATE_WINDOW_MS);
  const none: Forecast = { ratePerHour: undefined, runsOutAt: undefined, onPace: false };
  if (window.used_percent >= 100) return none;
  if (recent.length < 2 || recent[recent.length - 1]!.t - recent[0]!.t < MIN_SPAN_MS) return none;
  const n = recent.length;
  const mt = recent.reduce((a, s) => a + s.t, 0) / n;
  const mp = recent.reduce((a, s) => a + s.pct, 0) / n;
  let num = 0;
  let den = 0;
  for (const s of recent) {
    num += (s.t - mt) * (s.pct - mp);
    den += (s.t - mt) ** 2;
  }
  const perMs = den === 0 ? 0 : num / den;
  const ratePerHour = perMs * 3_600_000;
  if (perMs <= 0) return { ratePerHour: Math.max(0, ratePerHour), runsOutAt: undefined, onPace: true };
  const at = now + (100 - window.used_percent) / perMs;
  if (resetsAt !== undefined && at >= resetsAt) return { ratePerHour, runsOutAt: undefined, onPace: true };
  return { ratePerHour, runsOutAt: new Date(at), onPace: false };
}

/** "14:44", "Mon 09:00": a time today in hours and minutes, otherwise with its weekday. */
export function clock(at: Date, now: Date): string {
  const hm = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const sameDay = at.toDateString() === now.toDateString();
  return sameDay ? hm : `${at.toLocaleDateString([], { weekday: "short" })} ${hm}`;
}

/** The row's one line under its meter: when it resets, and when it runs out if that comes first. */
export function rowNote(row: LimitRow, f: Forecast, now: Date): string {
  const resets = row.window.resets_at ? `resets ${clock(new Date(row.window.resets_at), now)}` : "";
  if (row.window.used_percent >= 100) return resets ? `Used up · ${resets}` : "Used up";
  if (f.runsOutAt) return `Runs out ~${clock(f.runsOutAt, now)}${resets ? ` · ${resets}` : ""}`;
  if (f.onPace && f.ratePerHour !== undefined && f.ratePerHour > 0) return `On pace${resets ? ` · ${resets}` : ""}`;
  return resets ? resets[0]!.toUpperCase() + resets.slice(1) : "";
}

export type NoticeKind = "warn" | "soon" | "out";

export interface LimitNotice {
  readonly kind: NoticeKind;
  /** Once per window per reset: a new reset may notify again. */
  readonly tag: string;
  readonly title: string;
  readonly body: string;
}

/** The notices this read earns that were not posted before (`posted` holds their tags). */
export function noticesFor(rows: ReadonlyArray<LimitRow>, history: History, posted: ReadonlySet<string>, now: number, alternative: (row: LimitRow) => string | undefined): LimitNotice[] {
  const out: LimitNotice[] = [];
  for (const row of rows) {
    const pct = row.window.used_percent;
    const name = `${row.engineLabel}${row.account ? ` (${row.account})` : ""} ${row.window.label}`;
    const epoch = row.window.resets_at ?? "none";
    const f = forecast(history[row.key], row.window, now);
    const other = alternative(row);
    const then = other ? ` ${other} has room.` : "";
    const resets = row.window.resets_at ? ` Resets ${clock(new Date(row.window.resets_at), new Date(now))}.` : "";
    let kind: NoticeKind | undefined;
    let title = "";
    let body = "";
    if (pct >= 100) {
      kind = "out";
      title = `${name} limit reached`;
      body = `${resets.trim()}${then}`.trim();
    } else if (f.runsOutAt && f.runsOutAt.getTime() - now <= SOON_MS) {
      kind = "soon";
      title = `${name} runs out in ~${Math.max(1, Math.round((f.runsOutAt.getTime() - now) / 60_000))} min`;
      body = `${Math.round(pct)}% used.${then}`.trim();
    } else if (pct >= WARN) {
      kind = "warn";
      title = `${name} at ${Math.round(pct)}%`;
      body = `${resets.trim()}${then}`.trim();
    }
    if (!kind) continue;
    const tag = `relay-limit:${row.key}:${kind}:${epoch}`;
    if (!posted.has(tag)) out.push({ kind, tag, title, body });
  }
  return out;
}

/** The engine with the most room left in its tightest window, other than `engineId`, among engines that can run. */
export function roomiest(rows: ReadonlyArray<LimitRow>, engineId: string, ready: ReadonlySet<string>): { engineId: string; label: string; usedPct: number } | undefined {
  const worst = new Map<string, { label: string; used: number }>();
  for (const row of rows) {
    if (row.engineId === engineId || !ready.has(row.engineId)) continue;
    const prev = worst.get(row.engineId);
    if (!prev || row.window.used_percent > prev.used) worst.set(row.engineId, { label: row.engineLabel, used: row.window.used_percent });
  }
  let best: { engineId: string; label: string; usedPct: number } | undefined;
  for (const [id, w] of worst) if (w.used < 90 && (!best || w.used < best.usedPct)) best = { engineId: id, label: w.label, usedPct: w.used };
  return best;
}

/** Ferryman: an agent the person left because its limit ran out, kept until that limit resets and they come back. */
export interface LeftBehind {
  readonly engineId: string;
  readonly engineLabel: string;
  /** When its tightest window resets (ISO); undefined when it was not known. */
  readonly resetsAt: string | undefined;
  readonly at: number;
}

/** The agent to offer a return to: left behind, its window reset (or under 50% again), and not the chat's agent now. */
export function backAgain(left: ReadonlyArray<LeftBehind>, rows: ReadonlyArray<LimitRow>, currentEngine: string | undefined, now: number): LeftBehind | undefined {
  return left.find((l) => {
    if (l.engineId === currentEngine) return false;
    const mine = rows.filter((r) => r.engineId === l.engineId);
    const tightest = Math.max(0, ...mine.map((r) => r.window.used_percent));
    const reset = l.resetsAt !== undefined && Date.parse(l.resetsAt) <= now;
    return (reset || (mine.length > 0 && tightest < 50)) && tightest < 80;
  });
}

/** An agent the person can resend a limit-stopped message to. `usedPct` is undefined when the agent reports no limit. */
export interface Choice {
  readonly engineId: string;
  readonly label: string;
  readonly model: string;
  readonly usedPct: number | undefined;
}

/**
 * Where a message stopped by `failed`'s limit can go instead: every other signed-in agent that is not itself used up,
 * the ones with the most room first, the ones that report no limit after them. Never picks for the person.
 */
export function continueChoices(engines: ReadonlyArray<EngineDescriptor>, failed: string, now: number = Date.now()): Choice[] {
  const rows = limitRows(engines, now);
  const choices: Choice[] = [];
  for (const engine of engines) {
    if (engine.id === failed) continue;
    if (engine.auth.state !== "signed_in" && engine.auth.state !== "api_key") continue;
    const model = engine.default_model ?? engine.models[0]?.id;
    if (model === undefined) continue;
    const used = rows.filter((row) => row.engineId === engine.id).map((row) => row.window.used_percent);
    const usedPct = used.length > 0 ? Math.max(...used) : undefined;
    if (usedPct !== undefined && usedPct >= 100) continue;
    choices.push({ engineId: engine.id, label: engine.label, model, usedPct });
  }
  return choices.toSorted((a, b) => (a.usedPct ?? 101) - (b.usedPct ?? 101) || a.label.localeCompare(b.label));
}
