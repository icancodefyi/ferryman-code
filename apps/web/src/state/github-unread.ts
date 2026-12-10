// How many GitHub notifications are unread, for the sidebar's count (Notifications). One number, shared: the Notifications
// page sets it whenever it has read the list, and the sidebar keeps it fresh in the background, so the count is right
// before the page is ever opened. Nothing is asked of the person here: without the GitHub permission there is no count.
import type { Result } from "@ferryman/session-protocol";
import type { Client } from "@ferryman/session-protocol/client";
import { useEffect, useSyncExternalStore } from "react";
import { requestId, useRuntimeClient } from "./runtime.tsx";

/** How often the count is read again while the app is open (GitHub asks clients to poll no faster than every minute). */
export const GITHUB_UNREAD_REFRESH_MS = 5 * 60_000;

let unread: number | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Sets the count (null: not known, as before the permission is given). */
export function setGithubUnread(next: number | null): void {
  if (unread === next) return;
  unread = next;
  for (const listener of listeners) listener();
}

/** The count as it is now (outside React). */
export const currentGithubUnread = (): number | null => unread;

/** The count from a notifications answer: none when the answer is a problem (signed out, no permission, GitHub down). */
export function unreadIn(answer: Result<"github.notifications">): number | null {
  return answer.problem !== undefined ? null : answer.items.filter((item) => item.unread).length;
}

/**
 * Takes the count from a notifications answer. A failed read (GitHub down, a bad answer) leaves the count as it was;
 * only a clear answer, a list or "no permission yet" or "signed out", sets it.
 */
export function publishGithubUnread(answer: Result<"github.notifications">): void {
  if (answer.problem === undefined || answer.problem === "needs_permission" || answer.problem === "signed_out") setGithubUnread(unreadIn(answer));
}

async function refresh(client: Client): Promise<void> {
  try {
    publishGithubUnread((await client.call("github.notifications", { request_id: requestId() } as never)) as Result<"github.notifications">);
  } catch {
    // The runtime is not reachable: the last count stands.
  }
}

/** The unread GitHub count for the sidebar (0 until known), kept fresh while the app is open. */
export function useGithubUnreadCount(): number {
  const { client } = useRuntimeClient();
  const value = useSyncExternalStore(subscribe, () => unread);
  useEffect(() => {
    if (client === null) return;
    void refresh(client);
    const timer = setInterval(() => void refresh(client), GITHUB_UNREAD_REFRESH_MS);
    return () => clearInterval(timer);
  }, [client]);
  return value ?? 0;
}
