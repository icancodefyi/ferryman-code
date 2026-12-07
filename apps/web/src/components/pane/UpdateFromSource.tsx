// Ferryman: "Update from <agent>" in a chat's header. Asks the runtime to read the agent's session again now (the same
// read that runs when the chat opens, when the window regains focus and once a minute) and says what it found.
import { useState } from "react";
import { requestId, useRuntimeClient } from "../../state/runtime.tsx";
import { sourceNote, type SourceSync } from "./update-from-source.ts";

export function UpdateFromSource({ workspaceId, label }: { workspaceId: string; label: string }) {
  const { client } = useRuntimeClient();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const run = async () => {
    if (client === null || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const result = (await client.call("workspace.sync_source", { request_id: requestId(), workspace_id: workspaceId })) as SourceSync;
      setNote(sourceNote(result, label));
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="flex min-w-0 items-center gap-2">
      <button
        type="button"
        onClick={() => void run()}
        disabled={busy || client === null}
        className="h-7 shrink-0 rounded-md px-2 text-[12px] text-muted-foreground outline-none transition-colors duration-75 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        {busy ? "Updating…" : `Update from ${label}`}
      </button>
      {note ? (
        <span role="status" className="min-w-0 truncate text-[12px] text-muted-foreground">
          {note}
        </span>
      ) : null}
    </span>
  );
}
