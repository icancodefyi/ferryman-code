// Settings > Code > Import chats: the Claude Code, Codex, OpenCode and Antigravity sessions that ran in a project's
// folder, brought in as chats that carry on in the agent they came from (project.chat_import_scan / .chat_import).
// Read-only on the agents' side: their own session files and stores are never changed. A chat brought in runs in the
// project's folder itself (no worktree), as the session did, and continues its own session natively.
import type {
  ChatImportSession,
  ChatImportSource,
  ChatImportSourceId,
} from "@caveman-app/session-protocol";
import { Button } from "@caveman-app/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@caveman-app/ui/components/select";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { relativeTime } from "../../components/Transcript.tsx";
import { requestId, useRuntimeClient, useRuntimeSelector } from "../../state/runtime.tsx";
import { SettingsCard, SettingsCardBody, SettingsLine } from "./rows.tsx";

/** What each agent is called, and where its sessions come from (one line under the card's title). */
const SOURCE: Readonly<
  Record<ChatImportSourceId, { readonly label: string; readonly note: string }>
> = {
  claudeAgent: { label: "Claude Code", note: "Chats from its own session files." },
  codex: { label: "Codex", note: "Chats from its own session files." },
  opencode: { label: "OpenCode", note: "Chats that ran in this folder, listed by OpenCode." },
  antigravity: { label: "Antigravity", note: "Chats that ran here, listed by Antigravity." },
};

type Scan =
  | { readonly projectId: string; readonly phase: "loading" }
  | {
      readonly projectId: string;
      readonly phase: "ready";
      readonly sources: ReadonlyArray<ChatImportSource>;
    }
  | { readonly projectId: string; readonly phase: "error"; readonly error: string };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function ImportChatsSettings() {
  const { client } = useRuntimeClient();
  const navigate = useNavigate();
  const projects = useRuntimeSelector((v) => v.projects);
  // A folder's "Import chats" row opens this page on that project (?project=).
  const [search] = useSearchParams();
  const [picked, setPicked] = useState<string | null>(search.get("project"));
  const project = projects.find((p) => p.id === picked) ?? projects[0];
  const projectId = project?.id;

  // The scan is kept with the project it was for, so a slow answer to another project never lands on this one.
  const [scan, setScan] = useState<Scan | null>(null);
  /** The session (or source, `all:<source>`) being brought in right now; one at a time, as the runtime imports. */
  const [busy, setBusy] = useState<string | null>(null);
  /** Chats brought in this visit, by session: their ids, so their row can offer Open. */
  const [opened, setOpened] = useState<Readonly<Record<string, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  const scanProject = useCallback(
    (projectId: string) => {
      if (client === null) {
        setScan({
          projectId,
          phase: "error",
          error: "Not connected to Relay yet. Try again in a moment.",
        });
        return;
      }
      setScan({ projectId, phase: "loading" });
      client.call("project.chat_import_scan", { project_id: projectId }).then(
        (result) =>
          setScan((current) =>
            current?.projectId === projectId && current.phase === "loading"
              ? { projectId, phase: "ready", sources: result.sources }
              : current,
          ),
        (error: unknown) =>
          setScan((current) =>
            current?.projectId === projectId && current.phase === "loading"
              ? { projectId, phase: "error", error: message(error) }
              : current,
          ),
      );
    },
    [client],
  );

  useEffect(() => {
    if (projectId !== undefined) scanProject(projectId);
  }, [projectId, scanProject]);

  // What is on screen belongs to the project picked now; anything else is still loading.
  const current = scan !== null && scan.projectId === projectId ? scan : null;

  const key = (source: ChatImportSourceId, sessionId: string) => `${source}:${sessionId}`;

  /** project.chat_import for one row, then the row says so (and Open, where it is a chat here now). */
  const callImport = async (source: ChatImportSourceId, session: ChatImportSession) => {
    if (project === undefined || client === null)
      throw new Error("Not connected to Relay yet. Try again in a moment.");
    const result = await client.call("project.chat_import", {
      request_id: requestId(),
      project_id: project.id,
      source,
      session_id: session.id,
    });
    const sessionKey = key(source, session.id);
    setOpened((previous) => ({ ...previous, [sessionKey]: result.workspace_id }));
    setScan((previous) =>
      previous !== null && previous.projectId === project.id && previous.phase === "ready"
        ? {
            ...previous,
            sources: previous.sources.map((entry) =>
              entry.source === source
                ? {
                    ...entry,
                    sessions: entry.sessions.map((one) =>
                      one.id === session.id ? { ...one, imported: true } : one,
                    ),
                  }
                : entry,
            ),
          }
        : previous,
    );
    return result.imported;
  };

  const bring = async (source: ChatImportSourceId, session: ChatImportSession) => {
    setFailure(null);
    setSaid(null);
    setBusy(key(source, session.id));
    try {
      const imported = await callImport(source, session);
      setSaid(
        imported ? `Brought in “${session.title}”.` : `“${session.title}” is already a chat here.`,
      );
    } catch (error) {
      setFailure(message(error));
    } finally {
      setBusy(null);
    }
  };

  /** One at a time, in the page's order: the runtime imports one at a time too, and each row updates as it lands. */
  const bringAll = async (entry: ChatImportSource) => {
    setFailure(null);
    setSaid(null);
    setBusy(`all:${entry.source}`);
    let count = 0;
    try {
      for (const session of entry.sessions) {
        if (session.imported) continue;
        setBusy(key(entry.source, session.id));
        if (await callImport(entry.source, session)) count += 1;
      }
      setSaid(
        count === 0
          ? "Nothing left to bring in."
          : `Brought in ${count} chat${count === 1 ? "" : "s"}.`,
      );
    } catch (error) {
      setFailure(message(error));
    } finally {
      setBusy(null);
    }
  };

  const picker = useMemo(
    () => (
      <Select {...(projectId === undefined ? {} : { value: projectId })} onValueChange={setPicked}>
        <SelectTrigger aria-label="Project" className="h-8 w-auto min-w-[180px] text-[13px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {projects.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    ),
    [projectId, projects],
  );

  if (project === undefined) {
    return (
      <SettingsCard title="Project">
        <SettingsLine>Add a project on the left first: imported chats live in one.</SettingsLine>
      </SettingsCard>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <p className="max-w-[34rem] text-pretty text-[13px] leading-5 text-muted-foreground">
          Chats that ran in this project's folder, from the coding agents on this computer. Each one
          comes in as a chat in the folder itself and carries on in its own agent; nothing in the
          agent's files changes.
        </p>
        <div className="flex items-center gap-2">
          {picker}
          <Button
            size="sm"
            variant="secondary"
            disabled={current?.phase === "loading"}
            onClick={() => scanProject(project.id)}
          >
            Rescan
          </Button>
        </div>
      </div>

      {failure !== null ? (
        <p role="alert" className="text-[13px] leading-5 text-destructive">
          {failure}
        </p>
      ) : null}
      {said !== null ? (
        <p role="status" className="text-[13px] leading-5 text-muted-foreground">
          {said}
        </p>
      ) : null}

      {current === null || current.phase === "loading" ? (
        <SettingsCard title="Agents on this computer">
          <SettingsLine status>
            Looking through Claude Code, Codex, OpenCode and Antigravity…
          </SettingsLine>
        </SettingsCard>
      ) : current.phase === "error" ? (
        <SettingsCard title="Agents on this computer">
          <SettingsLine tone="bad">{current.error}</SettingsLine>
        </SettingsCard>
      ) : (
        current.sources.map((entry) => {
          const name = SOURCE[entry.source];
          const waiting = entry.sessions.some((session) => !session.imported);
          return (
            <SettingsCard
              key={entry.source}
              title={name.label}
              description={name.note}
              actions={
                entry.available && waiting ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy !== null}
                    onClick={() => void bringAll(entry)}
                  >
                    {busy === `all:${entry.source}` ? "Bringing in…" : "Import all"}
                  </Button>
                ) : undefined
              }
            >
              {!entry.available ? (
                <SettingsLine>{entry.problem}</SettingsLine>
              ) : entry.sessions.length === 0 ? (
                <SettingsLine>No chats in this project's folder.</SettingsLine>
              ) : (
                <SettingsCardBody className="flex flex-col gap-4">
                  {entry.sessions.map((session) => {
                    const sessionKey = key(entry.source, session.id);
                    const workspaceId = opened[sessionKey];
                    return (
                      <div key={session.id} className="flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium" title={session.title}>
                            {session.title}
                          </p>
                          <p className="text-[12px] leading-4 text-muted-foreground">
                            Updated {relativeTime(session.updated_at)}
                          </p>
                        </div>
                        {workspaceId !== undefined ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => navigate(`/w/${encodeURIComponent(workspaceId)}`)}
                          >
                            Open
                          </Button>
                        ) : session.imported ? (
                          <span className="text-[12px] text-muted-foreground">Already here</span>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busy !== null}
                            onClick={() => void bring(entry.source, session)}
                          >
                            {busy === sessionKey ? "Bringing in…" : "Import"}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </SettingsCardBody>
              )}
            </SettingsCard>
          );
        })
      )}
    </div>
  );
}
