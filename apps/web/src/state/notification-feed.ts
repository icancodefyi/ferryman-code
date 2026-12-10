// The notifications feed (the Notifications page, /notifications): what changed in the chats, newest first, kept while
// the app runs. It records every notice, also while the app is in front (the desktop pop-ups only show when it is away).
// Like GitHub's, one entry stands for each chat: a newer notice for a chat replaces its older one.
import { useSyncExternalStore } from "react";

export interface FeedItem {
  readonly id: string;
  /** The chat it is about: a newer notice with the same tag replaces this one. */
  readonly tag: string;
  readonly title: string;
  readonly body: string;
  /** Where a click goes (a chat's page). */
  readonly path: string;
  readonly at: number;
  readonly read: boolean;
}

const MAX_ITEMS = 100;

let items: ReadonlyArray<FeedItem> = [];
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Records notices as they are posted. Each takes its chat's place at the top, unread. */
export function recordNotices(
  notices: ReadonlyArray<{ readonly tag: string; readonly title: string; readonly body: string; readonly path: string }>,
  now: number = Date.now(),
): void {
  if (notices.length === 0) return;
  const fresh: FeedItem[] = notices.map((notice, index) => ({
    id: `${now}-${index}-${notice.tag}`,
    tag: notice.tag,
    title: notice.title,
    body: notice.body,
    path: notice.path,
    at: now,
    read: false,
  }));
  const tags = new Set(fresh.map((item) => item.tag));
  items = [...fresh, ...items.filter((item) => !tags.has(item.tag))].slice(0, MAX_ITEMS);
  emit();
}

/** Marks one entry read (when it is opened). */
export function markRead(id: string): void {
  if (!items.some((item) => item.id === id && !item.read)) return;
  items = items.map((item) => (item.id === id ? { ...item, read: true } : item));
  emit();
}

/** Marks every entry read. */
export function markAllRead(): void {
  if (!items.some((item) => !item.read)) return;
  items = items.map((item) => (item.read ? item : { ...item, read: true }));
  emit();
}

/** The feed as it is now, newest first (outside React). */
export function currentFeed(): ReadonlyArray<FeedItem> {
  return items;
}

/** The whole feed, newest first. */
export function useFeed(): ReadonlyArray<FeedItem> {
  return useSyncExternalStore(subscribe, () => items);
}

/** How many entries are unread (the sidebar's count). */
export function useUnreadCount(): number {
  return useSyncExternalStore(subscribe, () => items.reduce((n, item) => (item.read ? n : n + 1), 0));
}

/** Test helper: empties the feed. */
export function resetFeedForTests(): void {
  items = [];
  emit();
}
