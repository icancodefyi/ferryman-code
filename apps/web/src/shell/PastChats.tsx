// Ferryman: the past chats the coding agents on this computer have in a project's folder that Ferryman does not hold yet,
// listed inside the project in the sidebar (docs/chat-system.md, "one list"). Importing one makes it a chat in the
// folder that continues in its own agent. The list is read when the project is opened and kept for two minutes, so
// opening and closing a project does not rescan the agents each time. Read-only on the agents' side.
import type { ChatImportSource, ChatImportSourceId } from "@ferryman/session-protocol";
import { cn } from "@ferryman/ui/lib/cn";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { relativeTime } from "../components/Transcript.tsx";
import { requestId, useRuntimeClient, useRuntimeSelector } from "../state/runtime.tsx";
import { notImported, type Past } from "./past-chats-model.ts";

const LABEL: Readonly<Record<ChatImportSourceId, string>> = { claudeAgent: "Claude Code", codex: "Codex", opencode: "OpenCode", antigravity: "Antigravity", cline: "Cline" };
/** How many past chats are listed inline; the rest are one click away on the import page. */
const SHOWN = 4;
const KEEP_MS = 120_000;

/** The scans already read, by project, so reopening a project is instant. */
const cache = new Map<string, { readonly at: number; readonly sources: ReadonlyArray<ChatImportSource> }>();

export function PastChats({ projectId }: { projectId: string }) {
  const { client } = useRuntimeClient();
  const refresh = useRuntimeSelector((v) => v.refresh);
  const navigate = useNavigate();
  const [sources, setSources] = useState<ReadonlyArray<ChatImportSource> | null>(() => cache.get(projectId)?.sources ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    if (client === null) return;
    client.call("project.chat_import_scan", { project_id: projectId }).then(
      (result) => {
        cache.set(projectId, { at: Date.now(), sources: result.sources });
        setSources(result.sources);
      },
      () => undefined,
    );
  }, [client, projectId]);

  useEffect(() => {
    const kept = cache.get(projectId);
    if (kept === undefined || Date.now() - kept.at > KEEP_MS) load();
  }, [projectId, load]);

  const bring = async (item: Past) => {
    if (client === null || busy !== null) return;
    setBusy(`${item.source}:${item.id}`);
    setProblem(null);
    try {
      const made = await client.call("project.chat_import", { request_id: requestId(), project_id: projectId, source: item.source, session_id: item.id });
      cache.delete(projectId);
      refresh();
      navigate(`/w/${encodeURIComponent(made.workspace_id)}`);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const past = sources === null ? [] : notImported(sources);
  if (past.length === 0) return null;
  const row = "folder-row flex h-[28px] w-full items-center gap-1.5 rounded-lg pl-2.5 pr-1.5 text-left text-[12.5px] text-muted-foreground";
  return (
    <div className="mt-1" aria-label="Past chats from your agents">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={cn(row, "h-6 text-[11.5px] text-[hsl(var(--subtle-foreground))] outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}
      >
        <span className="min-w-0 flex-1 truncate">Past chats from your agents ({past.length})</span>
        <span aria-hidden>{open ? "−" : "+"}</span>
      </button>
      {(open ? past.slice(0, SHOWN) : []).map((item) => {
        const key = `${item.source}:${item.id}`;
        return (
          <button
            key={key}
            type="button"
            disabled={busy !== null}
            onClick={() => void bring(item)}
            title={`${item.title}: ${LABEL[item.source]}, updated ${relativeTime(item.updatedAt)}. Import it as a chat here.`}
            className={cn(row, "outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-60")}
          >
            <span className="min-w-0 flex-1 truncate">{item.title}</span>
            <span className="shrink-0 text-[11px] text-[hsl(var(--subtle-foreground))]">{busy === key ? "Importing…" : LABEL[item.source]}</span>
          </button>
        );
      })}
      {open && past.length > SHOWN ? (
        <button
          type="button"
          onClick={() => navigate(`/settings/import-chats?project=${encodeURIComponent(projectId)}`)}
          className={cn(row, "outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}
        >
          {past.length - SHOWN} more…
        </button>
      ) : null}
      {problem !== null ? (
        <p role="alert" className="pl-2.5 pr-1.5 pt-1 text-[11.5px] leading-4 text-destructive">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
