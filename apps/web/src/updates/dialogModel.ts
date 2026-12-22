// The update dialog's decisions as pure functions (UpdateDialog.tsx draws them). No React, no window: tested in
// dialogModel.test.ts. The state is the desktop updater's (apps/desktop/src/updates/updateMachine.ts) with `available`.
import type { Os } from "../lib/platform.ts";
import type { UpdateStateView } from "../state/desktop.ts";

/** The line shown when a release has no notes in its feed. */
export const FALLBACK_NOTE = "Bug fixes and improvements.";

/** What the dialog shows: an offer, a download in progress, a Windows restart, or a failed download. */
export type DialogPhase = "offer" | "downloading" | "restart" | "failed";

/**
 * The dialog's content for this state, or null when it stays closed. `ready` opens only on Windows: a Mac's ready
 * update already installs on quit (Squirrel.Mac took it), so it waits in Settings > General.
 */
export function dialogPhase(state: UpdateStateView, platform: Os): DialogPhase | null {
  if (!state.next) return null;
  switch (state.status) {
    case "available":
      return "offer";
    case "downloading":
      return "downloading";
    case "ready":
      return platform === "windows" ? "restart" : null;
    case "error":
      return state.failed === "download" ? "failed" : null;
    default:
      return null;
  }
}

/**
 * Whether the dialog is open. `dismissedVersion` is the version the person chose Later on; it stays hidden for that
 * version across launches (localStorage, UpdateDialog.tsx), and a newer version opens the dialog again.
 */
export function shouldShow(state: UpdateStateView, dismissedVersion: string | null, platform: Os): boolean {
  if (dialogPhase(state, platform) === null) return false;
  return dismissedVersion !== (state.next ?? null);
}

/** Later closes the dialog, except while the download runs (it cannot be cancelled from here). */
export function canDismiss(state: UpdateStateView): boolean {
  return state.status !== "downloading";
}

/** "Downloading… 40%", or "Downloading…" until the first percent arrives. */
export function progressLabel(percent: number | null | undefined): string {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return "Downloading…";
  return `Downloading… ${Math.max(0, Math.min(100, Math.floor(percent)))}%`;
}

/** The primary button's label for this state. */
export function primaryLabel(state: UpdateStateView): string {
  switch (state.status) {
    case "ready":
      return "Restart to update";
    case "downloading":
      return "Downloading…";
    case "error":
      return "Try again";
    default:
      return "Update now";
  }
}

/** The release's notes as bulleted lines, or the fallback line when the feed has none for it. */
export function whatsNewItems(state: UpdateStateView): ReadonlyArray<string> {
  const items = (state.notes ?? []).find((note) => note.version === state.next)?.items ?? [];
  return items.length > 0 ? items : [FALLBACK_NOTE];
}
