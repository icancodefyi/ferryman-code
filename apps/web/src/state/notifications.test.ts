import type { Settings, Workspace } from "@ferryman/session-protocol";
import { expect, test, vi } from "vitest";

vi.mock("./runtime.tsx", () => ({}));
import {
  clearNotices,
  clip,
  mergeNewer,
  needsYouCount,
  noticeFor,
  post,
  postNotices,
  titleFor,
} from "./notifications.ts";

const on = { needs_input: true, turn_done: true };
const ws = (status: Workspace["status"], extra: Partial<Workspace> = {}) => ({ id: "w1", title: "Fix webhook retry storm", status, ...extra }) as Workspace;

test("a session that starts waiting on you says so", () => {
  expect(noticeFor(ws("working"), ws("needs_input"), on)).toEqual({ title: "Needs you", body: "Fix webhook retry storm" });
  expect(noticeFor(ws("needs_input"), ws("needs_input"), on)).toBeNull();
});

test("a session that finishes or fails says so", () => {
  expect(noticeFor(ws("working"), ws("idle"), on)?.title).toBe("Finished");
  expect(noticeFor(ws("starting"), ws("failed"), on)?.title).toBe("Stopped with an error");
  // Archiving or restoring a finished one is not news.
  expect(noticeFor(ws("archived"), ws("idle"), on)).toBeNull();
});

test("a turn that ends while work that wakes it still runs is not finished; a failure still says so", () => {
  const awaiting = { activity: { last_outcome: "completed" as const, awaiting: true as const } };
  expect(noticeFor(ws("working"), ws("idle", awaiting), on)).toBeNull();
  expect(noticeFor(ws("working"), ws("failed", awaiting), on)?.title).toBe("Stopped with an error");
});

test("a chat whose waited-on work settles without waking it (a watched pull request merged) says Finished once", () => {
  const awaiting = { activity: { last_outcome: "completed" as const, awaiting: true as const } };
  const settled = { activity: { last_outcome: "completed" as const } };
  expect(noticeFor(ws("working"), ws("idle", awaiting), on)).toBeNull();
  expect(noticeFor(ws("idle", awaiting), ws("idle", settled), on)?.title).toBe("Finished");
  expect(noticeFor(ws("idle", settled), ws("idle", settled), on)).toBeNull();
  expect(noticeFor(ws("idle", awaiting), ws("idle", settled), { needs_input: true, turn_done: false })).toBeNull();
});

test("each kind follows its own setting", () => {
  expect(noticeFor(ws("working"), ws("needs_input"), { needs_input: false, turn_done: true })).toBeNull();
  expect(noticeFor(ws("working"), ws("idle"), { needs_input: true, turn_done: false })).toBeNull();
});

test("nothing on first sight, and nothing for a lead's builders or the Chief", () => {
  expect(noticeFor(undefined, ws("needs_input"), on)).toBeNull();
  expect(noticeFor(ws("working"), ws("idle", { parent_workspace_id: "lead" }), on)).toBeNull();
  expect(noticeFor(ws("working", { kind: "chief" }), ws("idle", { kind: "chief" }), on)).toBeNull();
});

test("a lead's agent that waits on you while its lead is not at work says so (an approval the lead cannot answer)", () => {
  const lead = (status: Workspace["status"]) => ({ id: "lead", title: "Ship the release", status }) as Workspace;
  const agent = (status: Workspace["status"]) => ws(status, { parent_workspace_id: "lead", title: "Write the notes" });
  expect(noticeFor(agent("working"), agent("needs_input"), on, lead("idle"))).toEqual({ title: "Needs you", body: "Write the notes · agent of Ship the release" });
  // A lead at work (or itself waiting on you) speaks for its agents.
  expect(noticeFor(agent("working"), agent("needs_input"), on, lead("working"))).toBeNull();
  expect(noticeFor(agent("working"), agent("needs_input"), on, lead("needs_input"))).toBeNull();
  // Only the moment it starts waiting, only with the setting on, and never a finished agent.
  expect(noticeFor(agent("needs_input"), agent("needs_input"), on, lead("idle"))).toBeNull();
  expect(noticeFor(agent("working"), agent("needs_input"), { needs_input: false, turn_done: true }, lead("idle"))).toBeNull();
  expect(noticeFor(agent("working"), agent("idle"), on, lead("idle"))).toBeNull();
});

// The posting itself, on stand-ins for the browser's Notification, document and window.
class FakeNotice {
  static permission: NotificationPermission = "granted";
  static posted: FakeNotice[] = [];
  closed = false;
  private onClick: (() => void) | undefined;
  readonly title: string;
  readonly options: NotificationOptions;
  constructor(title: string, options: NotificationOptions) {
    this.title = title;
    this.options = options;
    FakeNotice.posted.push(this);
  }
  close() {
    this.closed = true;
  }
  addEventListener(_: "click", fn: () => void) {
    this.onClick = fn;
  }
  click() {
    this.onClick?.();
  }
}

function browser(visible: boolean, permission: NotificationPermission = "granted") {
  FakeNotice.permission = permission;
  FakeNotice.posted = [];
  vi.stubGlobal("Notification", FakeNotice);
  vi.stubGlobal("document", { visibilityState: visible ? "visible" : "hidden", hasFocus: () => visible });
  const focus = vi.fn();
  vi.stubGlobal("window", { focus });
  return focus;
}

const list = (...items: Workspace[]) => new Map(items.map((w) => [w.id, w]));

test("posts only while the app is away and allowed; a click opens the session; coming back clears", () => {
  const before = list(ws("working"));
  const after = list(ws("needs_input"));
  const open = vi.fn();

  browser(true);
  postNotices(before, after, on, new Map(), open);
  expect(FakeNotice.posted).toHaveLength(0);

  browser(false, "default");
  postNotices(before, after, on, new Map(), open);
  expect(FakeNotice.posted).toHaveLength(0);

  const focus = browser(false);
  const shown = new Map<string, Notification>();
  postNotices(before, after, on, shown, open);
  expect(FakeNotice.posted.map((n) => [n.title, n.options.body, n.options.tag])).toEqual([["Needs you", "Fix webhook retry storm", "workspace:w1"]]);
  FakeNotice.posted[0]!.click();
  expect(focus).toHaveBeenCalled();
  expect(open).toHaveBeenCalledWith("/w/w1");

  postNotices(list(ws("working")), list(ws("idle")), on, shown, open);
  expect(FakeNotice.posted[0]!.closed).toBe(true); // the newer notice replaces it
  clearNotices(shown);
  expect(FakeNotice.posted[1]!.closed).toBe(true);
  expect(shown.size).toBe(0);
  vi.unstubAllGlobals();
});

test("the desktop's Dock badge counts the sessions posted while away, and coming back clears it", () => {
  browser(false);
  const setBadge = vi.fn();
  vi.stubGlobal("window", { focus: vi.fn(), ferrymanDesktop: { setBadge } });
  const shown = new Map<string, Notification>();
  const two = (status: Workspace["status"]) => list(ws(status), ws(status, { id: "w2", title: "Ship the docs" }));
  postNotices(two("working"), two("needs_input"), on, shown, vi.fn());
  expect(setBadge).toHaveBeenLastCalledWith(2);
  // The same sessions again replace their notices: still two.
  setBadge.mockClear();
  postNotices(two("working"), two("idle"), on, shown, vi.fn());
  expect(setBadge).not.toHaveBeenCalled();
  clearNotices(shown);
  expect(setBadge).toHaveBeenLastCalledWith(0);
  vi.unstubAllGlobals();
});

test("pushes catch a turn shorter than the poll; an older poll answer never undoes a push", () => {
  const at = (status: Workspace["status"], t: number, extra: Partial<Workspace> = {}) => ws(status, { updated_at: `2026-10-17T20:00:0${t}.000Z`, ...extra });
  // The poll saw it idle; the runtime then pushed working and failed, both inside one 2 s poll.
  let known = mergeNewer(new Map(), [at("idle", 0)], true);
  const steps: Array<string | null> = [];
  for (const w of [at("working", 1), at("failed", 2)]) {
    const next = mergeNewer(known, [w], false);
    steps.push(noticeFor(known.get(w.id), next.get(w.id)!, on)?.title ?? null);
    known = next;
  }
  expect(steps).toEqual([null, "Stopped with an error"]);
  // A poll answer read before the last push arrives after it: the push stands, so no second notice.
  const polled = mergeNewer(known, [at("working", 1), at("idle", 0, { id: "w2" })], true);
  expect(polled.get("w1")!.status).toBe("failed");
  expect(noticeFor(known.get("w1"), polled.get("w1")!, on)).toBeNull();
  // A whole list drops what it no longer has; a push keeps the rest.
  expect([...mergeNewer(polled, [at("idle", 3, { id: "w2" })], true).keys()]).toEqual(["w2"]);
  expect([...mergeNewer(polled, [at("idle", 3, { id: "w3" })], false).keys()]).toEqual(["w1", "w2", "w3"]);
});

test("a notice clicked while the desktop window is closed brings the window back", () => {
  browser(false);
  const showWindow = vi.fn();
  const focus = vi.fn();
  vi.stubGlobal("window", { focus, ferrymanDesktop: { showWindow, setBadge: vi.fn() } });
  const open = vi.fn();
  postNotices(list(ws("working")), list(ws("needs_input")), on, new Map(), open);
  FakeNotice.posted[0]!.click();
  expect(showWindow).toHaveBeenCalledTimes(1);
  expect(focus).toHaveBeenCalled();
  expect(open).toHaveBeenCalledWith("/w/w1");
  vi.unstubAllGlobals();
});

test("the title counts the chats waiting on you, so a background tab says so", () => {
  const w = (id: string, status: Workspace["status"], over: Partial<Workspace> = {}) => [id, { id, title: id, status, updated_at: "2026-10-17T10:00:00Z", ...over } as Workspace] as const;
  const list = new Map([
    w("a", "needs_input"),
    w("b", "working"),
    w("lead", "working"),
    // The lead is at work: it speaks for its agent.
    w("agent", "needs_input", { parent_workspace_id: "lead" }),
    w("idle-lead", "idle"),
    // Its lead has stopped: nobody but the person can answer it.
    w("orphan", "needs_input", { parent_workspace_id: "idle-lead" }),
    w("chief", "needs_input", { kind: "chief" }),
  ]);
  expect(needsYouCount(list)).toBe(2);
  expect(titleFor(2)).toBe("(2) Ferryman");
  expect(titleFor(0)).toBe("Ferryman");
});

test("a chat running mail from a chat on another Mac leaves the telling to that chat, except when it waits on you while that chat is not at work", () => {
  const asked = (status: Workspace["status"]) => ws(status, { asked_by_session_id: "sess-on-studio" });
  const asker = (status: Workspace["status"]) => ({ id: "w-asker", session_id: "sess-on-studio", title: "Plan the migration", status }) as Workspace;
  expect(noticeFor(asked("working"), asked("idle"), on, undefined, asker("idle"))).toBeNull();
  expect(noticeFor(asked("working"), asked("failed"), on, undefined, asker("idle"))).toBeNull();
 // The lead rule: the asking chat at work, or itself waiting on you, speaks for it.
  expect(noticeFor(asked("working"), asked("needs_input"), on, undefined, asker("working"))).toBeNull();
  expect(noticeFor(asked("working"), asked("needs_input"), on, undefined, asker("needs_input"))).toBeNull();
  expect(noticeFor(asked("working"), asked("needs_input"), on, undefined, asker("idle"))).toEqual({ title: "Needs you", body: "Fix webhook retry storm · asked by Plan the migration" });
  // An asking chat the list does not have (not synced) cannot speak for it.
  expect(noticeFor(asked("working"), asked("needs_input"), on)).toEqual({ title: "Needs you", body: "Fix webhook retry storm" });
  // Its own turns again once that mail's turn ended.
  expect(noticeFor(asked("working"), ws("idle"), on)?.title).toBe("Finished");

  // The count and the posted notices find the asking chat in the list by its session.
  const helper = { ...asked("needs_input"), id: "w-helper" } as Workspace;
  expect(needsYouCount(new Map([["w-helper", helper], ["w-asker", asker("working")]]))).toBe(0);
  expect(needsYouCount(new Map([["w-helper", helper], ["w-asker", asker("idle")]]))).toBe(1);
});
