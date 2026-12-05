import { expect, test } from "vitest";
import type { EngineDescriptor } from "@caveman-app/session-protocol";
import { backAgain, continueChoices, forecast, levelOf, limitRows, noticesFor, record, roomiest, rowNote, type History, type LimitRow, type Window } from "./limits-model.ts";

const MIN = 60_000;
const T0 = Date.parse("2026-12-05T12:00:00Z");
const win = (used: number, resetsInMin = 120, kind: Window["kind"] = "session"): Window => ({
  id: kind === "weekly" ? "seven_day" : "five_hour",
  label: kind === "weekly" ? "weekly" : "5h",
  kind,
  used_percent: used,
  resets_at: new Date(T0 + resetsInMin * MIN).toISOString(),
});
const engine = (id: string, label: string, windows: Window[], accounts: Array<{ id: string; label: string; usage_limits?: Window[] }> = []) =>
  ({ id, label, usage_limits: windows, auth: { state: "signed_in", accounts: accounts.map((a) => ({ kind: "login", active: true, ...a })) } }) as unknown as EngineDescriptor;
const row = (w: Window, engineId = "claude-agent", engineLabel = "Claude Agent"): LimitRow => ({ key: `${engineId}:${w.id}`, engineId, engineLabel, account: undefined, window: w });

test("rows: one per window, per login when an engine has several, unused monthly windows left out", () => {
  const rows = limitRows([
    engine("claude-agent", "Claude Agent", [win(40), { ...win(0, 600, "monthly"), id: "monthly_spend" }]),
    engine("codex", "Codex", [], [
      { id: "a", label: "work", usage_limits: [win(10)] },
      { id: "b", label: "personal", usage_limits: [win(70)] },
    ]),
  ]);
  expect(rows.map((r) => r.key)).toEqual(["claude-agent:five_hour", "codex#a:five_hour", "codex#b:five_hour"]);
  expect(rows[2]!.account).toBe("personal");
});

test("levels at 80, 95 and 100 percent", () => {
  expect([0, 79, 80, 95, 100].map(levelOf)).toEqual(["ok", "ok", "warn", "critical", "out"]);
});

test("history keeps one sample a minute when nothing changes, and restarts after a reset", () => {
  let h: History = {};
  const r = row(win(10));
  h = record(h, [r], T0);
  h = record(h, [r], T0 + 30_000);
  expect(h[r.key]).toHaveLength(1);
  h = record(h, [row(win(12))], T0 + 40_000);
  expect(h[r.key]).toHaveLength(2);
  h = record(h, [row(win(1))], T0 + 2 * MIN);
  expect(h[r.key]).toEqual([{ t: T0 + 2 * MIN, pct: 1 }]);
});

test("forecast: a steady burn runs out before the reset; a slow one is on pace; too few samples say nothing", () => {
  const samples = [0, 5, 10, 15, 20].map((m) => ({ t: T0 + m * MIN, pct: 50 + m }));
  const now = T0 + 20 * MIN;
  const fast = forecast(samples, win(70, 120), now);
  expect(fast.ratePerHour).toBeCloseTo(60);
  expect(fast.runsOutAt?.getTime()).toBeCloseTo(now + 30 * MIN, -3);
  expect(fast.onPace).toBe(false);
  const slow = forecast(samples, win(70, 10), now);
  expect(slow.runsOutAt).toBeUndefined();
  expect(slow.onPace).toBe(true);
  expect(forecast(samples.slice(0, 1), win(70), now)).toEqual({ ratePerHour: undefined, runsOutAt: undefined, onPace: false });
});

test("row note: used up, running out, on pace", () => {
  const now = new Date(T0);
  expect(rowNote(row(win(100)), { ratePerHour: undefined, runsOutAt: undefined, onPace: false }, now)).toMatch(/^Used up · resets /);
  expect(rowNote(row(win(70)), { ratePerHour: 60, runsOutAt: new Date(T0 + 30 * MIN), onPace: false }, now)).toMatch(/^Runs out ~.* · resets /);
  expect(rowNote(row(win(20)), { ratePerHour: 2, runsOutAt: undefined, onPace: true }, now)).toMatch(/^On pace · resets /);
});

test("notices: 80%, running out within 15 minutes and out, each once per reset", () => {
  const warn = row(win(85));
  const out = row(win(100), "codex", "Codex");
  const history: History = { [warn.key]: [0, 5, 10].map((m) => ({ t: T0 + m * MIN, pct: 60 + 2.4 * m })) };
  const now = T0 + 10 * MIN;
  const first = noticesFor([warn, out], history, new Set(), now, (r) => (r.engineId === "codex" ? "Claude Agent" : "Codex"));
  expect(first.map((n) => n.kind)).toEqual(["soon", "out"]);
  expect(first[0]!.body).toContain("Codex has room");
  const again = noticesFor([warn, out], history, new Set(first.map((n) => n.tag)), now, () => undefined);
  expect(again).toEqual([]);
  expect(noticesFor([row(win(82))], {}, new Set(), now, () => undefined).map((n) => n.kind)).toEqual(["warn"]);
});

test("roomiest: the ready engine whose tightest window has the most room, never one at 90% or more", () => {
  const rows = [row(win(95)), row(win(30), "codex", "Codex"), row(win(60, 600, "weekly"), "codex", "Codex"), row(win(10), "antigravity", "Antigravity")];
  expect(roomiest(rows, "claude-agent", new Set(["codex", "antigravity"]))).toEqual({ engineId: "antigravity", label: "Antigravity", usedPct: 10 });
  expect(roomiest(rows, "claude-agent", new Set(["codex"]))).toEqual({ engineId: "codex", label: "Codex", usedPct: 60 });
  expect(roomiest([row(win(92), "codex", "Codex")], "claude-agent", new Set(["codex"]))).toBeUndefined();
});

test("back again: the agent left for its limit is offered once its window resets and it has room", () => {
  const left = [{ engineId: "claude-agent", engineLabel: "Claude Agent", resetsAt: new Date(T0 + 30 * MIN).toISOString(), at: T0 }];
  const busy = [row(win(100))];
  const fresh = [row(win(3))];
  expect(backAgain(left, busy, "codex", T0 + 10 * MIN)).toBeUndefined();
  expect(backAgain(left, fresh, "codex", T0 + 40 * MIN)?.engineId).toBe("claude-agent");
  expect(backAgain(left, fresh, "claude-agent", T0 + 40 * MIN)).toBeUndefined();
});

test("a window past its reset time reads 0% until the agent reports the new one", () => {
  const past = { ...win(100), resets_at: new Date(T0 - 5 * MIN).toISOString() };
  const later = { ...win(100), resets_at: new Date(T0 + 5 * MIN).toISOString() };
  const engines = [engine("claude-agent", "Claude Agent", [past, later])];
  const rows = limitRows(engines, T0);
  expect(rows.map((r) => r.window.used_percent)).toEqual([0, 100]);
  expect(rows[0]!.window.resets_at).toBeUndefined();
  expect(limitRows(engines, T0 - 10 * MIN).map((r) => r.window.used_percent)).toEqual([100, 100]);
});

const ready = (id: string, label: string, windows: Window[], model = `${id}-model`) =>
  ({ ...engine(id, label, windows), default_model: model, models: [{ id: model }] }) as unknown as EngineDescriptor;

test("a limit-stopped message can go to every other signed-in agent that is not used up, most room first", () => {
  const choices = continueChoices(
    [ready("claude-agent", "Claude", [win(100)]), ready("codex", "Codex", [win(30)]), ready("opencode", "OpenCode", []), ready("antigravity", "Antigravity", [win(100)])],
    "claude-agent",
    T0,
  );
  expect(choices.map((c) => [c.engineId, c.usedPct])).toEqual([["codex", 30], ["opencode", undefined]]);
  expect(choices[0]!.model).toBe("codex-model");
});

test("signed-out agents and the agent that stopped are never offered", () => {
  const out = { ...ready("codex", "Codex", [win(5)]), auth: { state: "signed_out", accounts: [] } } as unknown as EngineDescriptor;
  expect(continueChoices([ready("claude-agent", "Claude", [win(100)]), out], "claude-agent", T0)).toEqual([]);
});

test("an agent with no models is not offered", () => {
  const bare = { ...engine("codex", "Codex", [win(5)]), default_model: undefined, models: [] } as unknown as EngineDescriptor;
  expect(continueChoices([bare], "claude-agent", T0)).toEqual([]);
});
