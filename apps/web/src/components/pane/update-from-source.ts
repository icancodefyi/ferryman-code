// Ferryman: what the "Update from <agent>" control says after workspace.sync_source (docs/chat-system.md). Pure.

export interface SourceSync {
  readonly added: number;
  readonly status: "synced" | "not_linked" | "diverged" | "unavailable";
  readonly problem?: string;
}

/** The line the control shows once a check finished, in words the person can act on. */
export function sourceNote(result: SourceSync, label: string): string {
  switch (result.status) {
    case "synced":
      if (result.added === 0) return `Up to date with ${label}.`;
      return `Added ${result.added} new ${result.added === 1 ? "message" : "messages"} from ${label}.`;
    case "not_linked":
      return `This chat is not linked to a ${label} session, so there is nothing to update from.`;
    case "diverged":
      return `${label}'s session no longer matches this chat, so nothing was added. ${result.problem ?? ""}`.trim();
    case "unavailable":
      return result.problem ?? `${label}'s session could not be read right now.`;
  }
}
