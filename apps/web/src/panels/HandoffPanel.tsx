// Ferryman: the Handoff tool. Shows the chat as a handoff document (workspace.handoff_doc: its decisions and its latest
// messages), for a new coding agent to pick up. Copy puts it on the clipboard.
import { useEffect, useState } from "react";
import { announce } from "../panes/store.ts";
import { requestId, useRuntimeClient } from "../state/runtime.tsx";

export function HandoffPanel({ workspaceId }: { workspaceId: string }) {
  const { client } = useRuntimeClient();
  const [doc, setDoc] = useState<{ markdown: string; messages: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (client === null) return;
    let live = true;
    setDoc(null);
    setProblem(null);
    client.call("workspace.handoff_doc", { request_id: requestId(), workspace_id: workspaceId }).then(
      (r) => live && setDoc(r),
      (e: unknown) => live && setProblem(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [client, workspaceId]);
  const copy = () => {
    if (doc === null) return;
    void navigator.clipboard.writeText(doc.markdown).then(
      () => announce(`Copied the handoff document (${doc.messages} messages and its decisions).`),
      () => announce("The handoff document could not be copied."),
    );
  };
  if (problem !== null) return <p className="p-4 text-[13px] text-destructive">{problem}</p>;
  if (doc === null) return <p className="p-4 text-[13px] text-muted-foreground">Preparing the handoff…</p>;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] text-muted-foreground">
          {doc.messages} {doc.messages === 1 ? "message" : "messages"}, with its decisions. Paste it into a new agent to carry on.
        </span>
        <button type="button" onClick={copy} className="h-7 shrink-0 rounded-md border border-border px-2.5 text-[12px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
          Copy
        </button>
      </div>
      <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-[12px] leading-5">{doc.markdown}</pre>
    </div>
  );
}
