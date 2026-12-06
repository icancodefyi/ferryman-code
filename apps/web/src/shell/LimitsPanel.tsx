// Ferryman: the limits bar. Every subscription window the engines report, in the sidebar above the account row: how much is
// used, when it resets, and when it runs out at the current pace. Posts the three notices that matter (80%, out within
// 15 minutes, out) while the app is in the background. History and posted notices are kept on this device only.
import { EngineLogo } from "@ferryman/ui/components/runner-badge";
import { cn } from "@ferryman/ui/lib/cn";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { engineReady } from "../state/engines.ts";
import { backAgain, forecast, levelOf, limitRows, noticesFor, record, roomiest, rowNote, type History, type LeftBehind, type Level, type LimitRow } from "../state/limits-model.ts";
import { LEFT_KEY } from "../components/LimitHint.tsx";
import { post } from "../state/notifications.ts";
import { useRuntimeSelector } from "../state/runtime.tsx";

const HISTORY_KEY = "ferryman.limits.history";
const POSTED_KEY = "ferryman.limits.posted";
const FOLD_KEY = "ferryman.limits.open";
/** Rows shown folded: the tightest few. */
const FOLDED_ROWS = 3;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or off: the bar still shows, it just forgets its history.
  }
}

/** The limits rows with their history kept and notices posted; ticks once a minute so forecasts move with the clock. */
export function useLimits(): { rows: LimitRow[]; history: History; now: number; ready: Set<string> } {
  const engines = useRuntimeSelector((v) => v.engines);
  const navigate = useNavigate();
  const [now, setNow] = useState(() => Date.now());
  // Rebuilt each minute too, so a window that reset while the app is open reads 0% without waiting for a report.
  const rows = useMemo(() => limitRows(engines, now), [engines, now]);
  const ready = useMemo(() => new Set(engines.filter(engineReady).map((e) => e.id)), [engines]);
  const [history, setHistory] = useState<History>(() => read(HISTORY_KEY, {}));
  const shown = useRef(new Map<string, Notification>());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (rows.length === 0) return;
    const at = Date.now();
    setHistory((h) => {
      const next = record(h, rows, at);
      write(HISTORY_KEY, next);
      const posted = new Set(read<string[]>(POSTED_KEY, []));
      const notices = noticesFor(rows, next, posted, at, (row) => roomiest(rows, row.engineId, ready)?.label);
      // Ferryman: an agent left for its limit has room again; say so once (the chat's hint offers the switch).
      const back = backAgain(read<LeftBehind[]>(LEFT_KEY, []), rows, undefined, at);
      const backTag = back ? `relay-back:${back.engineId}:${back.at}` : undefined;
      const backNotice = back && backTag && !posted.has(backTag) ? [{ title: `${back.engineLabel} is back`, body: "Its limit has reset. Open the chat to switch back.", tag: backTag, path: "/" }] : [];
      if (notices.length > 0 || backNotice.length > 0) {
        post([...notices.map((n) => ({ title: n.title, body: n.body, tag: n.tag, path: "/settings/usage" })), ...backNotice], shown.current, navigate);
        write(POSTED_KEY, [...posted, ...notices.map((n) => n.tag), ...backNotice.map((n) => n.tag)].slice(-200));
      }
      return next;
    });
  }, [rows, ready, now, navigate]);

  return { rows, history, now, ready };
}

const TONE: Record<Level, string> = {
  ok: "bg-foreground/55",
  warn: "bg-warning",
  critical: "bg-warning",
  out: "bg-destructive",
};

export function LimitsPanel() {
  const { rows, history, now } = useLimits();
  const navigate = useNavigate();
  const [open, setOpen] = useState(() => read(FOLD_KEY, false));
  if (rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => b.window.used_percent - a.window.used_percent);
  const shownRows = open ? sorted : sorted.slice(0, FOLDED_ROWS);
  const hidden = sorted.length - shownRows.length;
  const toggle = () => {
    write(FOLD_KEY, !open);
    setOpen(!open);
  };
  return (
    <section aria-label="Subscription limits" className="mx-2 mb-1.5">
      <div className="flex h-7 items-center gap-1.5 px-2 text-[12px] font-medium text-muted-foreground">
        Limits
        {hidden > 0 || open ? (
          <button type="button" onClick={toggle} className="ml-auto rounded-md px-1.5 text-[11.5px] font-normal text-[hsl(var(--subtle-foreground))] outline-none transition-colors duration-75 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            {open ? "Less" : `+${hidden}`}
          </button>
        ) : null}
      </div>
      <div className="space-y-px">
        {shownRows.map((row) => (
          <LimitRowView key={row.key} row={row} history={history} now={now} onOpen={() => navigate("/settings/usage")} />
        ))}
      </div>
    </section>
  );
}

function LimitRowView({ row, history, now, onOpen }: { row: LimitRow; history: History; now: number; onOpen: () => void }) {
  const pct = Math.max(0, Math.min(100, row.window.used_percent));
  const level = levelOf(pct);
  const f = forecast(history[row.key], row.window, now);
  const note = rowNote(row, f, new Date(now));
  const name = row.account ? `${row.engineLabel} · ${row.account}` : row.engineLabel;
  const rate = f.ratePerHour !== undefined && f.ratePerHour > 0 ? ` Using about ${Math.round(f.ratePerHour)}% an hour.` : "";
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`${name}, ${row.window.label} window: ${Math.round(pct)}% used.${rate} Read from ${row.engineLabel}'s own usage report.`}
      className="group block w-full rounded-lg px-2 py-1.5 text-left outline-none transition-colors duration-75 hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-center gap-1.5 text-[12px] leading-4">
        <EngineLogo engine={row.engineId} size={12} />
        <span className="min-w-0 truncate text-sidebar-accent-foreground/90">{name}</span>
        <span className="shrink-0 text-[hsl(var(--subtle-foreground))]">{row.window.label}</span>
        <span className={cn("tnum ml-auto shrink-0", level === "out" ? "text-destructive" : level === "ok" ? "text-sidebar-accent-foreground/80" : "text-warning")}>{Math.round(pct)}%</span>
      </span>
      <span className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-secondary">
        <span className={cn("block h-full rounded-full transition-[width] duration-300 ease-snap", TONE[level])} style={{ width: `${pct}%` }} />
      </span>
      {note ? <span className={cn("mt-1 block truncate text-[11px] leading-[14px]", f.runsOutAt ? "text-warning" : "text-[hsl(var(--subtle-foreground))]")}>{note}</span> : null}
    </button>
  );
}
