// The update offer: a newer Ferryman Code is on the feed. Update now starts the download (the desktop installs and
// relaunches by itself on Mac; on Windows a downloaded update waits for Restart to update). Mounted once in
// routes/FirstRun.tsx, beside What's new. Desktop only: a browser has no updater, so this renders nothing there.
import { Button } from "@ferryman/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@ferryman/ui/components/dialog";
import { Progress } from "@ferryman/ui/components/progress";
import { useEffect, useRef, useState } from "react";
import { OS } from "../lib/platform.ts";
import type { UpdateStateView } from "../state/desktop.ts";
import { canDismiss, dialogPhase, primaryLabel, progressLabel, shouldShow, whatsNewItems } from "./dialogModel.ts";

const DISMISSED_KEY = "ferryman.update.dismissed";
/** The same cadence as Settings > General (DesktopAppSettings): the desktop has no change event to subscribe to. */
const POLL_MS = 2_000;

/** The version the person chose Later on, or null. A storage that throws (private mode) reads as nothing dismissed. */
function readDismissed(): string | null {
  try {
    return localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

function writeDismissed(version: string): void {
  try {
    localStorage.setItem(DISMISSED_KEY, version);
  } catch {
    // Without storage the dialog stays dismissed for this launch only, which is fine.
  }
}

export function UpdateDialog() {
  const updates = window.ferrymanDesktop?.updates;
  const [state, setState] = useState<UpdateStateView | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(readDismissed);
  // Update now was pressed while the status read this: the button waits until the status moves on. If it stays
  // 'available' (the install did nothing), Later still closes the dialog.
  const [askedFrom, setAskedFrom] = useState<UpdateStateView["status"] | null>(null);
  const primary = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!updates) return;
    let live = true;
    const read = () =>
      void updates.state().then(
        (next) => live && setState(next as UpdateStateView | null),
        () => undefined,
      );
    read();
    const timer = setInterval(read, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [updates]);

  if (!updates || !state) return null;
  const open = shouldShow(state, dismissed, OS);
  const phase = dialogPhase(state, OS);
  if (!open || !phase || !state.next) return null;

  const next = state.next;
  const busy = phase === "downloading" || askedFrom === state.status;
  const dismissable = canDismiss(state);

  const later = () => {
    writeDismissed(next);
    setDismissed(next);
  };
  // Dismissed for this version: it stays hidden on later launches too. A newer version opens the dialog again.
  // The update still applies on its own: Settings > General shows it, and a Mac installs it on quit.
  const onOpenChange = (value: boolean) => {
    if (!value && dismissable) later();
  };
  const onPrimary = () => {
    if (phase === "restart" || phase === "offer" || phase === "failed") {
      setAskedFrom(state.status);
      updates.install();
    }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        size="md"
        // Escape is Later, but not while the download runs.
        onEscapeKeyDown={(event) => {
          if (!dismissable) event.preventDefault();
        }}
        onOpenAutoFocus={(event) => {
          // The primary button is the focus target; a disabled one (mid-download) keeps Radix's default.
          if (primary.current && !primary.current.disabled) {
            event.preventDefault();
            primary.current.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{`Ferryman Code ${next} is available`}</DialogTitle>
          <DialogDescription>{`You have ${state.version}.`}</DialogDescription>
        </DialogHeader>

        {phase !== "failed" ? (
          <section aria-labelledby="update-whats-new-title" className="flex flex-col gap-2">
            <h3 id="update-whats-new-title" className="text-[13px] font-medium text-foreground">
              What's new
            </h3>
            <ul className="list-disc space-y-1 pl-5 text-[13px] leading-snug text-muted-foreground">
              {whatsNewItems(state).map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ) : null}

        {phase === "downloading" ? (
          <div className="flex flex-col gap-2">
            <Progress value={state.percent ?? 0} aria-label="Download progress" />
            <p aria-live="polite" className="font-mono text-[12px] tabular-nums text-muted-foreground">
              {progressLabel(state.percent)}
            </p>
          </div>
        ) : null}

        {phase === "failed" ? (
          <p role="alert" className="text-[13px] leading-snug text-destructive">
            {`Couldn't download ${next}${state.message ? `: ${state.message}` : "."}`}
          </p>
        ) : null}

        {phase === "restart" && state.message ? (
          <p className="text-[13px] leading-snug text-muted-foreground">{state.message}</p>
        ) : null}

        <DialogFooter>
          <Button variant="outline" size="sm" disabled={!dismissable} onClick={later}>
            Later
          </Button>
          <Button ref={primary} size="sm" disabled={busy} onClick={onPrimary}>
            {busy && phase !== "downloading" ? "Starting…" : primaryLabel(state)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
