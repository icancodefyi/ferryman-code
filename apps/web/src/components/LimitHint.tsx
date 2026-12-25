// Ferryman: one quiet line over the composer when the chat's agent is nearly out (95% or more, or out within 15 minutes at
// its pace) and another ready agent has room. "Continue on Codex" picks that agent for the next message; the runtime
// hands the conversation over as context when it runs (its engine switch). Dismissed per window until it resets.
import type { EngineDescriptor } from "@ferryman/session-protocol";
import { EngineLogo } from "@ferryman/ui/components/runner-badge";
import { useMemo, useState } from "react";
import { engineReady } from "../state/engines.ts";
import { backAgain, forecast, limitRows, roomiest, SOON_MS, type History, type LeftBehind } from "../state/limits-model.ts";

const HISTORY_KEY = "ferryman.limits.history";
const DISMISSED_KEY = "ferryman.limits.hint.dismissed";
/** The agents left because their limit ran out (shell/LimitsPanel.tsx reads it for the "back" notice). */
export const LEFT_KEY = "ferryman.limits.left";

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function LimitHint({ engine, engines, onSwitch }: { engine: EngineDescriptor | undefined; engines: ReadonlyArray<EngineDescriptor>; onSwitch: (engineId: string, model: string) => void }) {
  const [dismissed, setDismissed] = useState<string[]>(() => readJson(DISMISSED_KEY, []));
  const hint = useMemo(() => {
    if (!engine) return null;
    const rows = limitRows(engines);
    const history = readJson<History>(HISTORY_KEY, {});
    const now = Date.now();
    // Ferryman: the agent left for its limit has room again: offer the way back first.
    const back = backAgain(readJson<LeftBehind[]>(LEFT_KEY, []), rows, engine.id, now);
    const backTo = back ? engines.find((e) => e.id === back.engineId) : undefined;
    const backModel = backTo ? (backTo.default_model ?? backTo.models[0]?.id) : undefined;
    if (back && backTo && backModel && backTo.auth.state === "signed_in") {
      return { kind: "back" as const, key: `back:${back.engineId}:${back.at}`, what: `${back.engineLabel}'s limit has reset`, other: { engineId: back.engineId, label: back.engineLabel, usedPct: Math.max(0, ...rows.filter((r) => r.engineId === back.engineId).map((r) => r.window.used_percent)) }, model: backModel, left: undefined };
    }
    const mine = rows.filter((r) => r.engineId === engine.id);
    const tight = mine
      .map((r) => ({ r, f: forecast(history[r.key], r.window, now) }))
      .find(({ r, f }) => r.window.used_percent >= 95 || (f.runsOutAt !== undefined && f.runsOutAt.getTime() - now <= SOON_MS));
    if (!tight) return null;
    const ready = new Set(engines.filter(engineReady).map((e) => e.id));
    const other = roomiest(rows, engine.id, ready);
    const target = other ? engines.find((e) => e.id === other.engineId) : undefined;
    const model = target ? (target.default_model ?? target.models[0]?.id) : undefined;
    if (!other || !target || !model) return null;
    const key = `${tight.r.key}:${tight.r.window.resets_at ?? "none"}`;
    const out = tight.r.window.used_percent >= 100;
    const what = out
      ? `${engine.label}'s ${tight.r.window.label} limit is used up`
      : tight.f.runsOutAt
        ? `${engine.label}'s ${tight.r.window.label} limit runs out in ~${Math.max(1, Math.round((tight.f.runsOutAt.getTime() - now) / 60_000))} min`
        : `${engine.label}'s ${tight.r.window.label} limit is at ${Math.round(tight.r.window.used_percent)}%`;
    const tightReset = tight.r.window.resets_at;
    return { kind: "out" as const, key, what, other, model, left: { engineId: engine.id, engineLabel: engine.label, resetsAt: tightReset, at: now } satisfies LeftBehind };
  }, [engine, engines, dismissed]);

  if (!hint || dismissed.includes(hint.key)) return null;
  const dismiss = () => {
    const next = [...dismissed, hint.key].slice(-50);
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
    } catch {
      // Storage off: dismissed for this window's life only.
    }
    setDismissed(next);
  };
  return (
    <div role="status" className="mb-2 flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-[13px] leading-5">
      <span aria-hidden className={hint.kind === "back" ? "size-1.5 shrink-0 rounded-full bg-success" : "size-1.5 shrink-0 rounded-full bg-warning"} />
      <span className="min-w-0 flex-1 truncate">
        <span className="text-foreground">{hint.what}.</span>{" "}
        <span className="text-muted-foreground">
          {hint.kind === "back" ? `It has ${Math.round(100 - hint.other.usedPct)}% left. Switch back?` : `${hint.other.label} has ${Math.round(100 - hint.other.usedPct)}% left.`}
        </span>
      </span>
      <button type="button" onClick={dismiss} className="h-7 shrink-0 rounded-md px-2 text-[12.5px] text-muted-foreground outline-none transition-colors duration-75 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        Not now
      </button>
      <button
        type="button"
        onClick={() => {
          // Leaving for the limit: remember the way back. Coming back: that agent is no longer left behind.
          const left = readJson<LeftBehind[]>(LEFT_KEY, []).filter((l) => l.engineId !== hint.other.engineId && l.engineId !== hint.left?.engineId);
          try {
            localStorage.setItem(LEFT_KEY, JSON.stringify(hint.left ? [...left, hint.left].slice(-10) : left));
          } catch {
            // Storage off: no reminder to come back.
          }
          if (hint.kind === "back") dismiss();
          onSwitch(hint.other.engineId, hint.model);
        }}
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-primary px-2.5 text-[12.5px] font-medium text-primary-foreground outline-none transition-colors duration-75 hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <EngineLogo engine={hint.other.engineId} size={14} className="text-primary-foreground" />
        Continue on {hint.other.label}
      </button>
    </div>
  );
}
