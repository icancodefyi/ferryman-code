// Desktop notifications for the stored Settings.notifications: a session that
// needs you (a question or an approval) and a session that finished. Shown only while the app is in the
// background; the inbox and the sidebar already say it in the foreground. The
// desktop's Dock badge counts what was posted since the app was last in front.
// Modelled on T3 Code's ThreadNotificationCoordinator.

import type { Settings, Workspace } from "@ferryman/session-protocol";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useNavigate } from "react-router";
import { useChatList, useRuntimeClient, useRuntimeSelector, useSyncHub } from "./runtime.tsx";
import { noticeable } from "./sync/chats-view.ts";
import { recordNotices } from "./notification-feed.ts";

export interface WorkspaceNotice {
  readonly title: string;
  readonly body: string;
}

/** A notice as posted: `tag` makes a newer one with the same tag replace it; a click opens `path`. */
export interface PostedNotice extends WorkspaceNotice {
  readonly tag: string;
  readonly path: string;
  /** A chat's Finished or Stopped, which says nothing when the chat's own notice is already up under its tag. */
  readonly yields?: true;
}

const RUNNING = new Set<Workspace["status"]>(["starting", "working", "waiting"]);

/** A chat that speaks for another (a delegated agent's lead, the chat whose Mac mail another runs) is at work. */
const atWork = (w: Workspace | undefined) => w !== undefined && (RUNNING.has(w.status) || w.status === "needs_input");

/**
 * What a status change says to someone away from the app, or null when it says nothing. `lead`: a delegated
 * agent's lead, as the list has it now. `asker`: for a chat running mail from a chat on another of the person's Macs
 * (asked_by_session_id), that chat, as the list has it now.
 */
export function noticeFor(before: Workspace | undefined, after: Workspace, settings: Settings["notifications"], lead?: Workspace, asker?: Workspace): WorkspaceNotice | null {
  // Nothing on first sight (the app just opened), nor for a workspace of a special kind, which workspace.changed pushes
  // carry but the list leaves out.
  if (!before || after.kind !== undefined) return null;
  // A lead's agents, and a chat running another Mac's chat's mail (decision 33): the chat they work for speaks for them,
  // except one that waits on the person while that chat is not at work. Neither can answer an approval for it, and a
  // chat that has stopped answers nothing. Never "Finished": that chat says how the work went.
  const speaker = after.parent_workspace_id ? lead : after.asked_by_session_id ? asker : undefined;
  if (after.parent_workspace_id || after.asked_by_session_id) {
    if (atWork(speaker) || after.status !== "needs_input" || before.status === "needs_input" || !settings.needs_input) return null;
    if (speaker === undefined) return { title: "Needs you", body: after.title };
    return { title: "Needs you", body: `${after.title} · ${after.parent_workspace_id ? "agent of" : "asked by"} ${speaker.title}` };
  }
  if (after.status === "needs_input" && before.status !== "needs_input")
    return settings.needs_input ? { title: "Needs you", body: after.title } : null;
  // A turn that ended while work that will wake it still runs (activity.awaiting) has not finished the chat's work. It
  // finishes when that work settles without waking it (a watched pull request merged): that is its Finished.
  if (RUNNING.has(before.status) && after.status === "idle" && after.activity?.awaiting) return null;
  if (before.status === "idle" && before.activity?.awaiting && after.status === "idle" && !after.activity?.awaiting)
    return settings.turn_done ? { title: "Finished", body: after.title } : null;
  if (RUNNING.has(before.status) && (after.status === "idle" || after.status === "failed"))
    return settings.turn_done ? { title: after.status === "failed" ? "Stopped with an error" : "Finished", body: after.title } : null;
  return null;
}

const away = () => document.visibilityState !== "visible" || !document.hasFocus();

/** What changed between two views of the chats, one notice per chat whose status moved (noticeFor). */
export function noticesBetween(before: ReadonlyMap<string, Workspace>, after: ReadonlyMap<string, Workspace>, settings: Settings["notifications"]): Array<{ readonly workspace: Workspace; readonly notice: WorkspaceNotice }> {
  const out: Array<{ readonly workspace: Workspace; readonly notice: WorkspaceNotice }> = [];
  for (const w of after.values()) {
    const notice = noticeFor(before.get(w.id), w, settings, w.parent_workspace_id ? after.get(w.parent_workspace_id) : undefined, askerOf(after, w));
    if (notice) out.push({ workspace: w, notice });
  }
  return out;
}

/** The chat on another of the person's Macs whose mail `w` runs (asked_by_session_id), when the list has it. */
function askerOf(workspaces: ReadonlyMap<string, Workspace>, w: Workspace): Workspace | undefined {
  if (!w.asked_by_session_id) return undefined;
  for (const other of workspaces.values()) if (other.session_id === w.asked_by_session_id) return other;
  return undefined;
}

/**
 * Posts notices while the app is away, each replacing the one posted before it with its tag, and badges the Dock with
 * how many are up; clicking one brings the window back and opens its page.
 */
export function post(notices: ReadonlyArray<PostedNotice>, shown: Map<string, Notification>, open: (path: string) => void): void {
  if (notices.length === 0 || typeof Notification === "undefined" || Notification.permission !== "granted" || !away()) return;
  const count = shown.size;
  for (const notice of notices) {
    const held = shown.get(notice.tag);
    try {
      held?.close();
      const n = new Notification(notice.title, { body: notice.body, tag: notice.tag, silent: true });
      shown.set(notice.tag, n);
      n.addEventListener("click", () => {
        n.close();
        // The desktop window may be closed (hidden): only the shell can bring it back.
        window.ferrymanDesktop?.showWindow?.();
        window.focus();
        open(notice.path);
      });
    } catch {
      // Some browsers expose Notification but refuse to show one.
    }
  }
  if (shown.size !== count) window.ferrymanDesktop?.setBadge?.(shown.size);
}

/** Posts what changed in the chats while the app is away, one notice per chat; clicking one opens its session. */
export function postNotices(
  before: ReadonlyMap<string, Workspace>,
  after: ReadonlyMap<string, Workspace>,
  settings: Settings["notifications"],
  shown: Map<string, Notification>,
  open: (path: string) => void,
): void {
  const notices = noticesBetween(before, after, settings).map(({ workspace: w, notice }) => ({ ...notice, tag: `workspace:${w.id}`, path: `/w/${w.id}`, ...(w.status === "needs_input" ? {} : { yields: true as const }) }));
  // The Notifications page keeps every notice, also while the app is in front; the pop-ups below only show when away.
  recordNotices(notices);
  post(notices, shown, open);
}

/**
 * How many wait on the person: each asking chat once, and a lead's agent (or a chat running another Mac's chat's
 * mail) only when the chat it works for is not at work (then that chat speaks for it, as noticeFor has it).
 */
export function needsYouCount(workspaces: ReadonlyMap<string, Workspace>): number {
  let n = 0;
  for (const w of workspaces.values()) {
    if (w.status !== "needs_input" || w.kind !== undefined) continue;
    const lead = w.parent_workspace_id ? workspaces.get(w.parent_workspace_id) : undefined;
    if (atWork(lead) || atWork(askerOf(workspaces, w))) continue;
    n++;
  }
  return n;
}

/** Longest notice body: about two lines of a notification banner. */
const BODY_MAX = 160;

/** On one line, at most `max` characters, cut at a word where one is near, with an ellipsis. */
export function clip(text: string, max = BODY_MAX): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const breakAt = cut.lastIndexOf(" ");
  return `${(breakAt > max * 0.6 ? cut.slice(0, breakAt) : cut).trimEnd()}…`;
}

/** The tab's (and window's) title: "(2) Ferryman" while two wait on you, so a background tab says so. */
export function titleFor(needsYou: number, base = "Ferryman"): string {
  return needsYou > 0 ? `(${needsYou}) ${base}` : base;
}

/**
 * Every chat of the person's, on any computer, as a workspace: this runtime's own, and the rest from Cloud's list
 * (sync/chats-view.ts noticeable). Without Cloud, this runtime's.
 */
function useAllChats(): ReadonlyMap<string, Workspace> {
  const raw = useRuntimeSelector((v) => v.raw);
  const hub = useSyncHub();
  const list = useChatList(hub);
  const home = hub?.homeRuntimeId() ?? null;
  return useMemo(() => noticeable(raw, list, home), [raw, list, home]);
}

/** How many wait on you, on every computer: the title's count, and the dot on a phone's menu button. */
export function useNeedsYou(): number {
  return needsYouCount(useAllChats());
}

/** Mounted once in the shell: keeps the title's count of what waits on you. */
export function useNeedsYouTitle(): void {
  const count = useNeedsYou();
  useEffect(() => {
    document.title = titleFor(count);
  }, [count]);
}

/** Coming back to the app clears what was posted. */
export function clearNotices(shown: Map<string, Notification>): void {
  for (const n of shown.values()) n.close();
  shown.clear();
  window.ferrymanDesktop?.setBadge?.(0);
}

/**
 * What is known of each workspace after `incoming`: the 2 s poll's whole list (`whole`: workspaces missing from it are
 * gone) or one workspace.changed push. A record older than the one known (by updated_at, which every status change
 * bumps) never replaces it: a poll answer read before a push but delivered after it must not undo it.
 */
export function mergeNewer(known: ReadonlyMap<string, Workspace>, incoming: Iterable<Workspace>, whole: boolean): Map<string, Workspace> {
  const next = new Map(whole ? [] : known);
  for (const w of incoming) {
    const held = known.get(w.id);
    next.set(w.id, held && held.updated_at > w.updated_at ? held : w);
  }
  return next;
}

/**
 * Mounted once in the shell: watches the workspaces and posts notices while the app is away. The
 * runtime's workspace.changed pushes carry every status change, so a turn shorter than the poll still says it finished
 * or failed; the poll fills in the rest.
 */
export function useWorkspaceNotifications(): void {
  // Every computer's chats: a chat on a Cloud computer or another Mac that needs you says so here too (Cloud's list).
  const all = useAllChats();
  const hub = useSyncHub();
  const settings = useRuntimeSelector((v) => v.settings);
  const { client } = useRuntimeClient();
  const navigate = useNavigate();
  const known = useRef<Map<string, Workspace> | null>(null);
  const shown = useRef(new Map<string, Notification>());
  const latest = useRef({ settings, navigate });
  latest.current = { settings, navigate };
  const wanted = settings !== null && (settings.notifications.needs_input || settings.notifications.turn_done);

  useEffect(() => {
    const clear = () => clearNotices(shown.current);
    window.addEventListener("focus", clear);
    return () => window.removeEventListener("focus", clear);
  }, []);

  // A browser asks once, on a click (prompts need a gesture). The desktop app's permission handler grants it.
  useEffect(() => {
    if (!wanted || typeof Notification === "undefined" || Notification.permission !== "default") return;
    const ask = () => void Notification.requestPermission().catch(() => undefined);
    document.addEventListener("pointerdown", ask, { once: true });
    return () => document.removeEventListener("pointerdown", ask);
  }, [wanted]);

  const step = (next: Map<string, Workspace>) => {
    const before = known.current;
    known.current = next;
    const { settings, navigate } = latest.current;
    if (before && settings) postNotices(before, next, settings.notifications, shown.current, navigate);
  };
  useEffect(() => step(mergeNewer(known.current ?? new Map(), all.values(), true)), [all]);
  // Nothing before the first poll: that is first sight, which says nothing. A push about a chat that now runs on another
  // computer is this runtime's parked record of it: Cloud's list speaks for that chat, once.
  useEffect(
    () => client?.on("workspace.changed", (w) => known.current && !hub?.elsewhere(w.session_id) && step(mergeNewer(known.current, [w], false))),
    [client, hub],
  );
}
