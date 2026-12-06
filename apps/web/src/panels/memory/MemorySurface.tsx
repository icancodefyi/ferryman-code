// Relay: the Memory view. What this chat keeps for any agent that takes it over, and exactly what such an agent would be
// told: the decisions (added and removed here), where the chat is, the earlier conversation from another agent, and the
// project map. Nothing here is guessed; it is what the runtime holds, read back.
import { Icon, Cancel01Icon, Refresh01Icon } from "@caveman-app/ui/icons/huge";
import { cn } from "@caveman-app/ui/lib/cn";
import { useState, type FormEvent, type ReactNode } from "react";
import { includedWords, mapLine, useChatMemory } from "../../state/memory.ts";
import { QuietButton, SectionHeader, SurfaceEmpty } from "../chrome.tsx";
import type { SurfaceProps } from "../registry.ts";

export default function MemorySurface({ workspaceId }: SurfaceProps<"memory">) {
  const { memory, problem, busy, addDecision, removeDecision, rebuildMap } = useChatMemory(workspaceId);
  const [text, setText] = useState("");
  if (memory === null) {
    return problem !== null ? <SurfaceEmpty title="Memory could not be read">{problem}</SurfaceEmpty> : <SurfaceEmpty title="Reading what this chat remembers…" />;
  }
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (text.trim() === "") return;
    await addDecision(text);
    setText("");
  };
  const parts = includedWords(memory.preview.included);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 py-3 text-[13px]">
      <Section title="What the next agent is told" hint={memory.preview.text === "" ? undefined : `about ${memory.preview.tokens.toLocaleString("en-US")} tokens`}>
        {memory.preview.text === "" ? (
          <p className="px-1 text-muted-foreground">Nothing yet. Once the chat has messages, decisions or a project map, an agent that takes it over is told them first.</p>
        ) : (
          <>
            <p className="px-1 text-muted-foreground">Includes {parts.join(", ")}. The history itself is read back by the agent when it needs it.</p>
            <Block label="What an agent would be sent" text={memory.preview.text} tall />
            <p className="px-1 text-[12px] text-[hsl(var(--subtle-foreground))]">Put together by the same code as a real handoff. The real size follows each agent's own room, and the map goes first when room is short.</p>
          </>
        )}
      </Section>

      <Section title="Decisions" count={memory.decisions.length}>
        {memory.decisions.length === 0 ? <p className="px-1 text-muted-foreground">None yet. Add what you have settled, for example “We use Postgres, not MySQL, for JSONB.”</p> : null}
        <ul className="flex flex-col gap-1">
          {memory.decisions.map((decision) => (
            <li key={decision.id} className="flex items-start gap-2 rounded-md px-1 py-0.5">
              <span className="min-w-0 flex-1 whitespace-pre-wrap text-foreground">{decision.text}</span>
              <button
                type="button"
                aria-label={`Remove: ${decision.text}`}
                title="Remove"
                disabled={busy}
                onClick={() => void removeDecision(decision.id)}
                className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <Icon icon={Cancel01Icon} className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
        <form className="flex items-center gap-2" onSubmit={(event) => void add(event)}>
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-label="New decision"
            placeholder="A decision to keep"
            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-[13px] text-foreground outline-none focus-visible:border-ring/60"
          />
          <QuietButton type="submit" disabled={busy || text.trim() === ""}>
            Add
          </QuietButton>
        </form>
        {problem !== null ? (
          <p role="alert" className="px-1 text-destructive">
            {problem}
          </p>
        ) : null}
      </Section>

      <Section title="Where this chat is">
        {memory.card === null ? <p className="px-1 text-muted-foreground">No messages yet.</p> : <Block label="The chat's state card" text={memory.card} />}
      </Section>

      <Section title="Earlier conversation" count={memory.earlier.count}>
        <p className="px-1 text-muted-foreground">
          {memory.earlier.count === 0
            ? "None from another agent. This chat's whole history is its own."
            : `${memory.earlier.count} messages came in from another agent (an import or a sync). A new agent is told the latest of them, and they stay in the chat.`}
        </p>
      </Section>

      <Section
        title="Project map"
        hint={
          <span className="flex items-center gap-2">
            <span>{mapLine(memory.map)}</span>
            <QuietButton type="button" disabled={busy || memory.map.state === "building" || memory.map.state === "none" || memory.map.off === true} onClick={() => void rebuildMap()} aria-label="Rebuild the map">
              <Icon icon={Refresh01Icon} className="size-3.5" /> Rebuild
            </QuietButton>
          </span>
        }
      >
        {memory.map.state === "ready" && memory.map.text !== undefined ? (
          <>
            <p className="px-1 text-muted-foreground">
              {memory.map.off === true
                ? "Not sent. Relay measured a project map and found it did not save tokens, and on a big project it made agents slower and less accurate, so handoffs leave it out. It is shown here for reference."
                : memory.map.sent === false
                  ? "This project is small, so no map is sent: an agent lists it in one command."
                  : "Sent to an agent that has not seen this project, so it need not read the repository to find its way."}
            </p>
            <Block label={`The map at commit ${memory.map.head?.slice(0, 8) ?? ""}`} text={memory.map.text} />
          </>
        ) : (
          <p className="px-1 text-muted-foreground">{memory.map.state === "building" ? "Reading the project's files. This takes a few seconds." : "This folder has no source files Relay can map, or is not a git project."}</p>
        )}
      </Section>
    </div>
  );
}

function Section({ title, count, hint, children }: { title: string; count?: number; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <SectionHeader className="flex h-6 items-center gap-2 px-1 pb-0" {...(count !== undefined ? { count } : {})}>
        <span>{title}</span>
        {hint ? <span className="ml-auto text-[12px] text-muted-foreground">{hint}</span> : null}
      </SectionHeader>
      {children}
    </section>
  );
}

/** A text the runtime built, shown as it is, in a box that scrolls. */
function Block({ label, text, tall }: { label: string; text: string; tall?: boolean }) {
  return (
    <pre aria-label={label} tabIndex={0} className={cn("overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-[hsl(var(--foreground)/0.03)] p-2.5 font-mono text-[12px] leading-[18px] text-foreground/90", tall ? "max-h-72" : "max-h-48")}>
      {text}
    </pre>
  );
}
