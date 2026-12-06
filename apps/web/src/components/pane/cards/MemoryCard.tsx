// Relay: the Memory card in the Overview. A glance at what this chat keeps for the next agent; the button opens the whole
// view in a tab.
import { Bookmark01Icon, File01Icon, Folder01Icon, Icon, ViewIcon } from "@caveman-app/ui/icons/huge";
import { openSurface } from "../../../panels/store.ts";
import { decisionsLine, mapLine, memorySummary, useChatMemory } from "../../../state/memory.ts";
import { Card, Row } from "./Card.tsx";

export function MemoryCard({ workspaceId }: { workspaceId: string }) {
  const { memory } = useChatMemory(workspaceId);
  return (
    <Card title="Memory" summary={<span className="text-[12px] text-muted-foreground">{memorySummary(memory)}</span>}>
      {memory === null ? (
        <p className="px-1 pb-1 text-[13px] text-muted-foreground">Reading…</p>
      ) : (
        <>
          <Row icon={Bookmark01Icon} label="Decisions" meta={decisionsLine(memory.decisions)} />
          {memory.earlier.count > 0 ? <Row icon={File01Icon} label="Earlier" meta={`${memory.earlier.count} messages from another agent`} /> : null}
          <Row icon={Folder01Icon} label="Project map" meta={mapLine(memory.map)} />
          <button
            type="button"
            onClick={() => openSurface(workspaceId, "memory", {})}
            className="mt-0.5 flex h-8 w-full items-center gap-2 rounded-md px-1 text-left text-[13px] text-foreground transition-colors duration-75 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon icon={ViewIcon} className="size-4 shrink-0" />
            Open the Memory view
            <span className="ml-auto text-[12px] tabular-nums text-muted-foreground">{memory.preview.tokens > 0 ? `${memory.preview.tokens.toLocaleString("en-US")} tokens` : ""}</span>
          </button>
        </>
      )}
    </Card>
  );
}
