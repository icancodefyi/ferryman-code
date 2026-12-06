// Relay: what a chat remembers, for the Memory card and the Memory view. The runtime answers one call (workspace.memory);
// this reads it, asks again while the project map is being built, and wraps the actions on it. The words are here, apart
// from the screens, so they are tested.
import type { ChatDecision, ChatMemoryMap, ChatMemoryPreview } from "@caveman-app/session-protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { requestId, useRuntimeClient } from "./runtime.tsx";

export interface Memory {
  readonly decisions: ReadonlyArray<ChatDecision>;
  readonly card: string | null;
  readonly earlier: { readonly count: number };
  readonly map: ChatMemoryMap;
  readonly preview: ChatMemoryPreview;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The map in one short line. */
export function mapLine(map: ChatMemoryMap): string {
  if (map.state === "building") return "Building…";
  if (map.state === "none") return "None for this folder";
  if (map.off === true) return "Off";
  if (map.sent === false) return `Not sent: only ${plural(map.files ?? 0, "file")}`;
  return `${map.shown ?? 0} of ${map.files ?? 0} files`;
}

/** The decisions in one short line: how many, and the latest. */
export function decisionsLine(decisions: ReadonlyArray<ChatDecision>): string {
  const last = decisions.at(-1);
  return last === undefined ? "None yet" : decisions.length === 1 ? last.text : `${decisions.length}: ${last.text}`;
}

/** The card's one-line summary while it is shut. */
export function memorySummary(memory: Memory | null): string {
  if (memory === null) return "…";
  const parts = [memory.decisions.length > 0 ? plural(memory.decisions.length, "decision") : "", memory.earlier.count > 0 ? `${memory.earlier.count} earlier` : "", memory.map.state === "ready" && memory.map.sent === true ? "map" : ""].filter((part) => part !== "");
  return parts.length === 0 ? "Nothing kept yet" : parts.join(" · ");
}

/** Which parts of the preview made it in, as words. */
export function includedWords(included: ChatMemoryPreview["included"]): string[] {
  return [included.note ? "where the chat is" : "", included.decisions ? "decisions" : "", included.prior ? "earlier conversation" : "", included.map ? "project map" : ""].filter((word) => word !== "");
}

/** Whether an answer has the shape of a Memory: the parts the screens read. */
export function isMemory(value: unknown): value is Memory {
  const v = value as Partial<Memory> | null | undefined;
  return v != null && Array.isArray(v.decisions) && v.earlier != null && typeof v.earlier.count === "number" && v.map != null && v.preview != null && typeof v.preview.text === "string";
}

const POLL_MS = 1_500;

export function useChatMemory(workspaceId: string) {
  const { client } = useRuntimeClient();
  const [memory, setMemory] = useState<Memory | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (client === null) return;
    try {
      const next = await client.call("workspace.memory", { workspace_id: workspaceId });
      // A runtime from before this call, or one that answers with something else, has nothing to show.
      if (live.current && isMemory(next)) setMemory(next);
    } catch (error) {
      if (live.current) setProblem(error instanceof Error ? error.message : String(error));
    }
  }, [client, workspaceId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  // The map is built in the background: ask again until it is there.
  const building = memory?.map.state === "building";
  useEffect(() => {
    if (!building) return;
    const timer = setTimeout(() => void reload(), POLL_MS);
    return () => clearTimeout(timer);
  }, [building, memory, reload]);

  const act = async (work: () => Promise<unknown>) => {
    if (client === null || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await work();
      await reload();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return {
    memory,
    problem,
    busy,
    reload,
    addDecision: (text: string) => act(() => client!.call("workspace.decision_add", { request_id: requestId(), workspace_id: workspaceId, text })),
    removeDecision: (id: string) => act(() => client!.call("workspace.decision_remove", { request_id: requestId(), workspace_id: workspaceId, decision_id: id })),
    rebuildMap: () => act(() => client!.call("workspace.map_rebuild", { request_id: requestId(), workspace_id: workspaceId })),
  };
}
