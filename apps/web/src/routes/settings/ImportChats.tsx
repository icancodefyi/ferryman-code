// Settings > Code > Import chats: the Claude Code, Codex, OpenCode and Antigravity chats that ran in any folder on this
// computer, brought in as chats that carry on in the agent they came from (project.discover, project.chat_import_scan,
// project.chat_import). Read-only on the agents' side: their own session files and stores are never changed.
// Importing from a folder that is not a project yet adds it as a project first (project.create), since the chat has to
// live in one; browsing never adds anything.
import type {
  ChatImportSession,
  ChatImportSource,
  ChatImportSourceId,
  Project,
  ProjectCandidate,
} from "@ferryman/session-protocol";
import { Button } from "@ferryman/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ferryman/ui/components/select";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { relativeTime } from "../../components/Transcript.tsx";
import { requestId, useRuntimeClient, useRuntimeSelector } from "../../state/runtime.tsx";
import { SettingsCard, SettingsCardBody, SettingsLine } from "./rows.tsx";

/** What each agent is called, and what its chats are (one line under the card's title). */
const SOURCE: Readonly<Record<ChatImportSourceId, { readonly label: string; readonly note: string }>> = {
  claudeAgent: { label: "Claude Code", note: "Chats from its own session files." },
  codex: { label: "Codex", note: "Chats from its own session files." },
  opencode: { label: "OpenCode", note: "Chats that ran in this folder, listed by OpenCode." },
  antigravity: { label: "Antigravity", note: "Chats that ran in this folder, listed by Antigravity." },
  cline: { label: "Cline", note: "Chats that ran in this folder, read from Cline's own history." },
};

/** A folder on this computer the page can import from: a project already, or one with agent chats. */
interface Folder {
  readonly path: string;
  readonly name: string;
  /** Its project, when it is one already. */
  readonly projectId: string | undefined;
  /** Claude Code and Codex chats the discovery found here (0 when it found none, or for a project only). */
  readonly sessions: number;
}

type Scan =
  | { readonly path: string; readonly phase: "loading" }
  | { readonly path: string; readonly phase: "ready"; readonly sources: ReadonlyArray<ChatImportSource> }
  | { readonly path: string; readonly phase: "error"; readonly error: string };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Every folder the page can offer: the ones with agent chats, then the projects it already has, each once. */
function foldersOf(candidates: ReadonlyArray<ProjectCandidate>, projects: ReadonlyArray<Project>): Folder[] {
  const byPath = new Map<string, Folder>();
  for (const c of candidates) {
    if (c.path === undefined || c.sessions === 0) continue;
    byPath.set(c.path, { path: c.path, name: c.name, projectId: c.project_id, sessions: c.sessions });
  }
  for (const p of projects) {
    const existing = byPath.get(p.path);
    byPath.set(p.path, { path: p.path, name: p.name, projectId: p.id, sessions: existing?.sessions ?? 0 });
  }
  return [...byPath.values()].sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name));
}

export function ImportChatsSettings() {
  const { client } = useRuntimeClient();
  const navigate = useNavigate();
  const projects = useRuntimeSelector((v) => v.projects);
  const refresh = useRuntimeSelector((v) => v.refresh);
  // A project's "Import chats" row opens this page on that project's folder (?project=).
  const [search] = useSearchParams();
  const openedProject = search.get("project");

  const [candidates, setCandidates] = useState<ReadonlyArray<ProjectCandidate> | null>(null);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const folders = useMemo(() => foldersOf(candidates ?? [], projects), [candidates, projects]);
  const folder =
    folders.find((f) => f.path === picked) ??
    folders.find((f) => f.projectId !== undefined && f.projectId === openedProject) ??
    folders[0];

  const [scan, setScan] = useState<Scan | null>(null);
  /** The session (or source, `all:<source>`) being brought in right now; one at a time, as the runtime imports. */
  const [busy, setBusy] = useState<string | null>(null);
  /** Chats brought in this visit, by session: their ids, so their row can offer Open. */
  const [opened, setOpened] = useState<Readonly<Record<string, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  const discover = useCallback(
    (refreshFirst: boolean) => {
      if (client === null) return;
      setDiscoverError(null);
      client
        .call("project.discover", refreshFirst ? { refresh: true } : {}, { timeoutMs: 120_000 })
        .then(
          (result) => setCandidates(result.candidates),
          (error: unknown) => setDiscoverError(message(error)),
        );
    },
    [client],
  );

  useEffect(() => discover(false), [discover]);

  const scanFolder = useCallback(
    (path: string) => {
      if (client === null) {
        setScan({ path, phase: "error", error: "Not connected to Ferryman yet. Try again in a moment." });
        return;
      }
      setScan({ path, phase: "loading" });
      client.call("project.chat_import_scan", { path }).then(
        (result) =>
          setScan((current) =>
            current?.path === path && current.phase === "loading"
              ? { path, phase: "ready", sources: result.sources }
              : current,
          ),
        (error: unknown) =>
          setScan((current) =>
            current?.path === path && current.phase === "loading"
              ? { path, phase: "error", error: message(error) }
              : current,
          ),
      );
    },
    [client],
  );

  const folderPath = folder?.path;
  useEffect(() => {
    if (folderPath !== undefined) scanFolder(folderPath);
  }, [folderPath, scanFolder]);

  // What is on screen belongs to the folder picked now; anything else is still loading.
  const current = scan !== null && folder !== undefined && scan.path === folder.path ? scan : null;

  const key = (source: ChatImportSourceId, sessionId: string) => `${source}:${sessionId}`;

  /** The project the folder's chats go into: its own, else one made for it now (importing is the person's ask). */
  const projectFor = async (target: Folder): Promise<string> => {
    if (target.projectId !== undefined) return target.projectId;
    if (client === null) throw new Error("Not connected to Ferryman yet. Try again in a moment.");
    const made = await client.call("project.create", { request_id: requestId(), path: target.path });
    refresh();
    return made.id;
  };

  /** project.chat_import for one row, then the row says so (and Open, where it is a chat here now). */
  const callImport = async (source: ChatImportSourceId, session: ChatImportSession) => {
    if (folder === undefined || client === null)
      throw new Error("Not connected to Ferryman yet. Try again in a moment.");
    const projectId = await projectFor(folder);
    const result = await client.call("project.chat_import", {
      request_id: requestId(),
      project_id: projectId,
      source,
      session_id: session.id,
    });
    const sessionKey = key(source, session.id);
    setOpened((previous) => ({ ...previous, [sessionKey]: result.workspace_id }));
    setScan((previous) =>
      previous !== null && previous.path === folder.path && previous.phase === "ready"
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
      setSaid(imported ? `Brought in “${session.title}”.` : `“${session.title}” is already a chat here.`);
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
      setSaid(count === 0 ? "Nothing left to bring in." : `Brought in ${count} chat${count === 1 ? "" : "s"}.`);
    } catch (error) {
      setFailure(message(error));
    } finally {
      setBusy(null);
    }
  };

  const picker = (
    <Select {...(folder === undefined ? {} : { value: folder.path })} onValueChange={setPicked} disabled={folders.length === 0}>
      <SelectTrigger aria-label="Folder" className="w-[320px] max-w-full">
        <SelectValue placeholder="No folders with chats yet" />
      </SelectTrigger>
      <SelectContent>
        {folders.map((f) => (
          <SelectItem key={f.path} value={f.path}>
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="truncate">{f.name}</span>
              <span className="truncate text-[12px] text-muted-foreground">
                {f.sessions > 0 ? `${f.sessions} chat${f.sessions === 1 ? "" : "s"} · ` : ""}
                {f.projectId === undefined ? "not a project yet" : "project"}
              </span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <p className="max-w-[34rem] text-pretty text-[13px] leading-5 text-muted-foreground">
          Chats from the coding agents on this computer, in any folder. Each one comes in as a chat in its folder and carries on
          in its own agent; nothing in the agent's files changes. Importing from a folder that isn't a project yet adds it.
        </p>
        <div className="flex items-center gap-2">
          {picker}
          <Button
           
            variant="secondary"
            disabled={current?.phase === "loading" || client === null}
            onClick={() => discover(true)}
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

      {discoverError !== null ? (
        <SettingsCard title="Folders">
          <SettingsLine tone="bad">{discoverError}</SettingsLine>
        </SettingsCard>
      ) : candidates === null ? (
        <SettingsCard title="Folders">
          <SettingsLine status>Looking for folders with chats on this computer…</SettingsLine>
        </SettingsCard>
      ) : folder === undefined ? (
        <SettingsCard title="Folders">
          <SettingsLine>No folder on this computer has a chat from its agents yet.</SettingsLine>
        </SettingsCard>
      ) : current === null || current.phase === "loading" ? (
        <SettingsCard title={folder.name} description={folder.path}>
          <SettingsLine status>Looking through Claude Code, Codex, OpenCode and Antigravity…</SettingsLine>
        </SettingsCard>
      ) : current.phase === "error" ? (
        <SettingsCard title={folder.name} description={folder.path}>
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
              description={`${name.note} ${folder.name}`}
              actions={
                entry.available && waiting ? (
                  <Button
                   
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
                <SettingsLine>No {name.label} chats in {folder.name}.</SettingsLine>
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
                           
                            variant="secondary"
                            onClick={() => navigate(`/w/${encodeURIComponent(workspaceId)}`)}
                          >
                            Open
                          </Button>
                        ) : session.imported ? (
                          <span className="text-[12px] text-muted-foreground">Already here</span>
                        ) : (
                          <Button
                           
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
