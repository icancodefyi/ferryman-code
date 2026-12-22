import { describe, expect, it } from "vitest";

import { canDismiss, dialogPhase, FALLBACK_NOTE, primaryLabel, progressLabel, shouldShow, whatsNewItems } from "./dialogModel.ts";
import type { UpdateStateView } from "../state/desktop.ts";

const base: UpdateStateView = {
  status: "available",
  version: "0.1.0",
  channel: "stable",
  buildChannel: "stable",
  next: "0.1.1",
  percent: null,
  message: null,
  failed: null,
  notes: [],
  notApplied: null,
};
const as = (patch: Partial<UpdateStateView>): UpdateStateView => ({ ...base, ...patch });

describe("when the update dialog is open", () => {
  it("opens for an offer, a download and a failed download on every platform", () => {
    for (const platform of ["mac", "windows", "linux", "other"] as const) {
      expect(shouldShow(as({ status: "available" }), null, platform)).toBe(true);
      expect(shouldShow(as({ status: "downloading", percent: 40 }), null, platform)).toBe(true);
      expect(shouldShow(as({ status: "error", failed: "download", message: "offline" }), null, platform)).toBe(true);
    }
  });

  it("opens a ready update on Windows only: a Mac's ready update installs on quit and waits in Settings", () => {
    expect(shouldShow(as({ status: "ready", percent: 100 }), null, "windows")).toBe(true);
    expect(shouldShow(as({ status: "ready", percent: 100 }), null, "mac")).toBe(false);
    expect(shouldShow(as({ status: "ready", percent: 100 }), null, "linux")).toBe(false);
  });

  it("stays closed for states that are not an offer, and when no version is named", () => {
    for (const status of ["disabled", "idle", "checking", "current"] as const) {
      expect(shouldShow(as({ status, next: null }), null, "mac")).toBe(false);
    }
    expect(shouldShow(as({ status: "available", next: null }), null, "mac")).toBe(false);
    expect(shouldShow(as({ status: "error", failed: "check", message: "offline" }), null, "mac")).toBe(false);
    expect(shouldShow(as({ status: "error", failed: "install" }), null, "windows")).toBe(false);
  });

  it("stays hidden for the version Later was chosen on, and opens again for a newer one", () => {
    expect(shouldShow(as({ status: "available", next: "0.1.1" }), "0.1.1", "mac")).toBe(false);
    expect(shouldShow(as({ status: "available", next: "0.1.2" }), "0.1.1", "mac")).toBe(true);
  });
});

describe("what the dialog shows", () => {
  it("names the phase for each state", () => {
    expect(dialogPhase(as({ status: "available" }), "mac")).toBe("offer");
    expect(dialogPhase(as({ status: "downloading" }), "mac")).toBe("downloading");
    expect(dialogPhase(as({ status: "ready" }), "windows")).toBe("restart");
    expect(dialogPhase(as({ status: "error", failed: "download" }), "mac")).toBe("failed");
  });

  it("only downloads block Later, so Escape and the close button keep working on an offer", () => {
    expect(canDismiss(as({ status: "available" }))).toBe(true);
    expect(canDismiss(as({ status: "ready" }))).toBe(true);
    expect(canDismiss(as({ status: "error", failed: "download" }))).toBe(true);
    expect(canDismiss(as({ status: "downloading" }))).toBe(false);
  });

  it("labels the progress with the percent, clamped and whole", () => {
    expect(progressLabel(40)).toBe("Downloading… 40%");
    expect(progressLabel(40.9)).toBe("Downloading… 40%");
    expect(progressLabel(140)).toBe("Downloading… 100%");
    expect(progressLabel(-3)).toBe("Downloading… 0%");
    expect(progressLabel(null)).toBe("Downloading…");
    expect(progressLabel(Number.NaN)).toBe("Downloading…");
  });

  it("labels the primary button for each state", () => {
    expect(primaryLabel(as({ status: "available" }))).toBe("Update now");
    expect(primaryLabel(as({ status: "downloading", percent: 10 }))).toBe("Downloading…");
    expect(primaryLabel(as({ status: "ready" }))).toBe("Restart to update");
    expect(primaryLabel(as({ status: "error", failed: "download" }))).toBe("Try again");
  });

  it("lists the notes of the offered version, and says so plainly when there are none", () => {
    const notes = [
      { version: "0.1.0", items: ["Old thing"], releasedAt: null },
      { version: "0.1.1", items: ["Faster startup", "Fixed copy button"], releasedAt: "2026-12-20" },
    ];
    expect(whatsNewItems(as({ notes }))).toEqual(["Faster startup", "Fixed copy button"]);
    expect(whatsNewItems(as({ notes: [{ version: "0.1.1", items: [], releasedAt: null }] }))).toEqual([FALLBACK_NOTE]);
    expect(whatsNewItems(as({ notes: [{ version: "0.1.0", items: ["Old thing"], releasedAt: null }] }))).toEqual([FALLBACK_NOTE]);
    expect(FALLBACK_NOTE).toBe("Bug fixes and improvements.");
  });
});
