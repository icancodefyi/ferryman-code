// Ferryman: keeps a chat up to date with the agent session it continues (workspace.sync_source; docs/chat-system.md).
// A turn taken in that agent's own CLI or app reaches the chat when it is opened, when the window regains focus, and once
// a minute while it is on screen. The runtime reads the agent's session and adds only what the chat does not hold, so
// asking more often than needed costs a read and changes nothing. A chat with no source session answers at once.
import { useEffect } from "react";
import { requestId, useRuntimeClient } from "./runtime.tsx";

/** How often an open chat checks its source while the window is visible. */
export const SYNC_EVERY_MS = 60_000;

export function useSyncSource(workspaceId: string | undefined): void {
  const { client } = useRuntimeClient();
  useEffect(() => {
    if (client === null || workspaceId === undefined) return;
    let running = false;
    const sync = () => {
      if (running || document.visibilityState !== "visible") return;
      running = true;
      // Best effort: a source that cannot be read leaves the chat as it was, and the next check tries again.
      client
        .call("workspace.sync_source", { request_id: requestId(), workspace_id: workspaceId })
        .catch(() => undefined)
        .finally(() => {
          running = false;
        });
    };
    sync();
    window.addEventListener("focus", sync);
    const timer = setInterval(sync, SYNC_EVERY_MS);
    return () => {
      window.removeEventListener("focus", sync);
      clearInterval(timer);
    };
  }, [client, workspaceId]);
}
