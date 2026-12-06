// Relay: the decisions recorded on this chat, in the pane's header. A decision is something the person chose that every
// agent working on the chat should keep to ("we use Postgres, not MySQL"). Only added here, by hand: nothing is guessed
// from the conversation. They go with every handoff to another agent, even when most of the chat is left out.
import type { ChatDecision } from "@caveman-app/session-protocol";
import { Popover, PopoverContent, PopoverTrigger } from "@caveman-app/ui/components/popover";
import { Bookmark01Icon, Cancel01Icon, Icon } from "@caveman-app/ui/icons/huge";
import { cn } from "@caveman-app/ui/lib/cn";
import { useCallback, useEffect, useState } from "react";
import { requestId, useRuntimeClient } from "../../state/runtime.tsx";

export function DecisionsButton({ workspaceId }: { workspaceId: string }) {
  const { client } = useRuntimeClient();
  const [decisions, setDecisions] = useState<ReadonlyArray<ChatDecision>>([]);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (client === null) return;
    client.call("workspace.decisions", { workspace_id: workspaceId }).then(
      (result) => setDecisions(result.decisions ?? []),
      () => undefined,
    );
  }, [client, workspaceId]);
  useEffect(load, [load]);

  const add = async () => {
    if (client === null || busy || text.trim().length === 0) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await client.call("workspace.decision_add", { request_id: requestId(), workspace_id: workspaceId, text });
      setDecisions(result.decisions ?? []);
      setText("");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    if (client === null || busy) return;
    setBusy(true);
    try {
      const result = await client.call("workspace.decision_remove", { request_id: requestId(), workspace_id: workspaceId, decision_id: id });
      setDecisions(result.decisions ?? []);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover onOpenChange={(open) => open && load()}>
      <PopoverTrigger
        aria-label={decisions.length > 0 ? `Decisions (${decisions.length})` : "Decisions"}
        title="Decisions this chat keeps to, whichever agent runs it"
        className="flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-[12.5px] text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon icon={Bookmark01Icon} className="size-4" />
        {decisions.length > 0 ? <span className="tabular-nums">{decisions.length}</span> : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-2">
        <div>
          <p className="font-medium text-foreground">Decisions in this chat</p>
          <p className="text-muted-foreground">Every agent you switch to is told these first.</p>
        </div>
        {decisions.length === 0 ? (
          <p className="text-muted-foreground">None yet. Add something you have settled, for example “We use Postgres, not MySQL, for JSONB.”</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {decisions.map((decision) => (
              <li key={decision.id} className="flex items-start gap-2">
                <span className="min-w-0 flex-1 whitespace-pre-wrap text-foreground">{decision.text}</span>
                <button
                  type="button"
                  aria-label={`Remove: ${decision.text}`}
                  title="Remove"
                  disabled={busy}
                  onClick={() => void remove(decision.id)}
                  className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <Icon icon={Cancel01Icon} className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-label="New decision"
            placeholder="A decision to keep"
            className={cn("h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-[13px] text-foreground outline-none", "focus-visible:border-ring/60")}
          />
          <button
            type="submit"
            disabled={busy || text.trim().length === 0}
            className="h-8 shrink-0 rounded-md border border-border px-3 text-foreground outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            Add
          </button>
        </form>
        {problem !== null ? (
          <p role="alert" className="text-destructive">
            {problem}
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
