// Ferryman: which of the past chats an agent scan found are not in Ferryman yet (shell/PastChats.tsx). Pure.
import type { ChatImportSource, ChatImportSourceId } from "@ferryman/session-protocol";

export interface Past {
  readonly source: ChatImportSourceId;
  readonly id: string;
  readonly title: string;
  readonly updatedAt: string;
}

/** The sessions a scan found that Ferryman does not hold, newest first. */
export function notImported(sources: ReadonlyArray<ChatImportSource>): Past[] {
  const past: Past[] = [];
  for (const entry of sources) {
    if (!entry.available) continue;
    for (const session of entry.sessions) {
      if (!session.imported) past.push({ source: entry.source, id: session.id, title: session.title, updatedAt: session.updated_at });
    }
  }
  return past.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}

