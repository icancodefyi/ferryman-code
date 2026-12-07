import { Button } from "@ferryman/ui/components/button";
import { Input } from "@ferryman/ui/components/input";
import { Icon, ArrowRight01Icon } from "@ferryman/ui/icons/huge";
import { cn } from "@ferryman/ui/lib/cn";
import { useId, useState } from "react";
import { requestId, useRuntimeClient, useRuntimeSelector } from "../../state/runtime.tsx";

/** What `agent.add` answered, in the words the page says. */
export const addedMessage = (label: string, found: "ready" | "signed_out"): string =>
  found === "ready" ? `${label} is added and ready.` : `${label} is added. It says it needs a sign-in: sign in with its own command line, then Find agents again.`;

/**
 * Add by command: any agent that speaks the Agent Client Protocol, from the command that starts it (`cline --acp`). It
 * sits under Find agents and stays folded until asked for, so the page has one button for the common case: the
 * runtime looks for the agents it knows, and this is for one it does not. The command is checked before anything is
 * added, so a mistyped one says what went wrong and adds nothing.
 */
export function AddByCommand() {
  const { client } = useRuntimeClient();
  const refresh = useRuntimeSelector((v) => v.refresh);
  const [open, setOpen] = useState(false);
  const [command, setCommand] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ readonly tone: "ok" | "bad"; readonly text: string } | null>(null);
  const field = useId();
  const panel = useId();
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!client || busy || command.trim() === "") return;
    setBusy(true);
    setResult(null);
    try {
      const added = await client.call("agent.add", { request_id: requestId(), command: command.trim() });
      await refresh();
      setResult({ tone: "ok", text: addedMessage(added.label, added.found) });
      setCommand("");
    } catch (e) {
      setResult({ tone: "bad", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen(!open)}
        className={cn(
          "flex h-6 w-fit items-center gap-1.5 rounded-[5px] border border-border px-2 text-[12px] outline-none transition-colors duration-75 focus-visible:ring-2 focus-visible:ring-ring",
          open ? "bg-foreground/[0.09] text-foreground" : "text-muted-foreground hover:text-foreground",
        )}
      >
        Add by command
        <Icon icon={ArrowRight01Icon} className={cn("size-3.5 transition-transform motion-reduce:transition-none", open && "rotate-90")} />
      </button>
      {open ? (
        <form id={panel} onSubmit={(e) => void submit(e)} className="ml-5 flex max-w-xl flex-col gap-2">
          <label htmlFor={field} className="text-[12.5px] text-muted-foreground">
            The command that starts the agent in ACP mode. Any agent that speaks the Agent Client Protocol works, and runs on its own login, as it does in a terminal.
          </label>
          <div className="flex items-center gap-2">
            <Input id={field} value={command} onChange={(e) => setCommand(e.target.value)} placeholder="my-agent --acp" autoComplete="off" spellCheck={false} className="font-mono" disabled={!client || busy} />
            <Button type="submit" variant="secondary" disabled={!client || busy || command.trim() === ""}>
              {busy ? "Checking…" : "Add"}
            </Button>
          </div>
          {result ? (
            <p role={result.tone === "bad" ? "alert" : "status"} className={cn("text-[12.5px]", result.tone === "bad" ? "text-destructive" : "text-muted-foreground")}>
              {result.text}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
