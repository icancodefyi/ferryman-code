// Ferryman: the Handoff tool. Shows the chat as a handoff document (workspace.handoff_doc): its decisions and the
// messages since the marker picked here (a switch of agent, or the import). Copy puts it on the clipboard.
import { useEffect, useState } from "react";
import { announce } from "../panes/store.ts";
import { requestId, useRuntimeClient } from "../state/runtime.tsx";

interface Marker {
  readonly cursor: number;
  readonly title: string;
  readonly at: string;
}

export function HandoffPanel({ workspaceId }: { workspaceId: string }) {
  const { client } = useRuntimeClient();
  const [markers, setMarkers] = useState<ReadonlyArray<Marker> | null>(null);
  // "" follows the latest marker; "0" is the whole chat; otherwise a marker's cursor.
  const [from, setFrom] = useState("");
  const [doc, setDoc] = useState<{ markdown: string; messages: number; covers: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (client === null) return;
    let live = true;
    client.call("workspace.handoff_markers", { request_id: requestId(), workspace_id: workspaceId }).then(
      (r) => live && setMarkers(r.markers),
      (e: unknown) => live && setProblem(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [client, workspaceId]);

  useEffect(() => {
    if (client === null) return;
    let live = true;
    setDoc(null);
    setProblem(null);
    client
      .call("workspace.handoff_doc", {
        request_id: requestId(),
        workspace_id: workspaceId,
        ...(from === "" ? {} : { from: Number(from) }),
      })
      .then(
        (r) => live && setDoc(r),
        (e: unknown) => live && setProblem(e instanceof Error ? e.message : String(e)),
      );
    return () => {
      live = false;
    };
  }, [client, workspaceId, from]);

  const copy = () => {
    if (doc === null) return;
    void navigator.clipboard.writeText(doc.markdown).then(
      () => announce(`Copied the handoff document (${doc.messages} messages, ${doc.covers}).`),
      () => announce("The handoff document could not be copied."),
    );
  };

  if (problem !== null) return <p className="p-4 text-[13px] text-destructive">{problem}</p>;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
      <div className="flex items-center gap-2">
        <label className="shrink-0 text-[12px] text-muted-foreground" htmlFor="handoff-from">
          Start from
        </label>
        <select
          id="handoff-from"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-[12px]"
        >
          <option value="">Latest marker</option>
          <option value="0">The whole chat</option>
          {(markers ?? []).map((m) => (
            <option key={m.cursor} value={String(m.cursor)}>
              {m.title} · {new Date(m.at).toLocaleString()}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={copy}
          disabled={doc === null}
          className="h-7 shrink-0 rounded-md border border-border px-2.5 text-[12px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          Copy
        </button>
      </div>
      {doc === null ? (
        <p className="text-[13px] text-muted-foreground">Preparing the handoff…</p>
      ) : (
        <>
          <span className="text-[12px] text-muted-foreground">
            {doc.messages} {doc.messages === 1 ? "message" : "messages"}, {doc.covers}.
          </span>
          <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-[12px] leading-5">{doc.markdown}</pre>
        </>
      )}
    </div>
  );
}
