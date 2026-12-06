// Ferryman: how a coding agent's own chats reach Ferryman's one chat record (docs/chat-system.md). Each agent gets one adapter
// behind this interface: it lists the agent's sessions in a folder and loads one as messages. Adapters are read-only on
// the agent's side, isolate their own failures, and never read credentials. This file is types and pure helpers only; the
// adapters themselves close over the runtime's services and are built in session-protocol/handlers.ts.
import type * as Effect from "effect/Effect";

/** The agents whose chats Ferryman can read. Matches ChatImportSourceId in the session protocol. */
export type ChatSourceId = "claudeAgent" | "codex" | "opencode" | "antigravity" | "cline";
export const CHAT_SOURCES: ReadonlyArray<ChatSourceId> = ["claudeAgent", "codex", "opencode", "antigravity", "cline"];

/** One session an agent has in a folder, as the agent names it. */
export interface SourceSession {
  readonly id: string;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** The agent's own hint that Ferryman already has it (Antigravity says so itself); Ferryman's own records are checked too. */
  readonly importedHint?: boolean;
}

/** An agent's answer to "what sessions do you have here": its sessions, or why it cannot say. Never throws. */
export type SourceListing =
  | { readonly available: true; readonly sessions: ReadonlyArray<SourceSession> }
  | { readonly available: false; readonly problem: string; readonly sessions: readonly [] };

/** One message of a session. */
export interface SourceMessage {
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly at: string;
}

export interface ChatSourceAdapter<Loaded, E = never, R = never> {
  readonly source: ChatSourceId;
  /** The sessions this agent has in `root`, newest first. A source that cannot be read answers `available: false`. */
  readonly list: (root: string) => Effect.Effect<SourceListing, E, R>;
  /** One session as the chat it becomes. Fails with a message the page can show. */
  readonly load: (root: string, sessionId: string) => Effect.Effect<Loaded, E, R>;
}

/** The listing for a source that is not here, with the reason. */
export const unavailable = (problem: string): SourceListing => ({ available: false, problem, sessions: [] });

/** Newest first by update time, then by id, so a page never reorders between reads. */
export function newestFirst<T extends { readonly updatedAt: string; readonly id: string }>(sessions: ReadonlyArray<T>): T[] {
  return [...sessions].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Each session id once, the first listing of it winning (a scanner may meet one session in two files). */
export function uniqueById<T extends { readonly id: string }>(sessions: ReadonlyArray<T>): T[] {
  const seen = new Set<string>();
  return sessions.filter((session) => (seen.has(session.id) ? false : (seen.add(session.id), true)));
}
