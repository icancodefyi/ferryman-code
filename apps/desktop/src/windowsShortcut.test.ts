import type { ShortcutDetails } from "electron";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claimShortcut, removeElectronShortcut, TOAST_ACTIVATOR, WINDOWS_APP_ID } from "./windowsShortcut.ts";

const MENU = "menu";
const EXE = "C:\\Programs\\Ferryman Code\\Ferryman Code.exe";
const OURS = join(MENU, "Ferryman Code.lnk");
const ELECTRONS = join(MENU, "Electron.lnk");

function startMenu(links: Record<string, ShortcutDetails>) {
  const files = new Map(Object.entries(links));
  return {
    files,
    tools: {
      exists: (p: string) => files.has(p),
      read: (p: string) => files.get(p)!,
      update: (p: string, d: ShortcutDetails) => (files.set(p, d), true),
      remove: (p: string) => void files.delete(p),
      log: () => undefined,
    },
  };
}

describe("Ferryman's entry in the Start menu", () => {
  it("carries the app's id, the notification id and the icon", () => {
    const { files, tools } = startMenu({ [OURS]: { target: EXE.toUpperCase(), appUserModelId: WINDOWS_APP_ID } });
    claimShortcut(MENU, EXE, "icon.ico", tools);
    expect(files.get(OURS)).toMatchObject({ icon: "icon.ico", appUserModelId: WINDOWS_APP_ID, toastActivatorClsid: TOAST_ACTIVATOR });
  });

  it("leaves another copy's entry alone", () => {
    const { files, tools } = startMenu({ [OURS]: { target: "D:\\other.exe" } });
    claimShortcut(MENU, EXE, "icon.ico", tools);
    expect(files.get(OURS)).toEqual({ target: "D:\\other.exe" });
  });

  it("loses the one Electron adds beside it", () => {
    const { files, tools } = startMenu({ [OURS]: { target: EXE }, [ELECTRONS]: { target: EXE } });
    expect(removeElectronShortcut(MENU, EXE, tools)).toBe(true);
    expect([...files.keys()]).toEqual([OURS]);
  });

  it("keeps an Electron entry that opens something else, or that is the only way in", () => {
    const other = startMenu({ [OURS]: { target: EXE }, [ELECTRONS]: { target: "C:\\dev\\electron.exe" } });
    expect(removeElectronShortcut(MENU, EXE, other.tools)).toBe(false);
    expect(other.files.has(ELECTRONS)).toBe(true);
    const only = startMenu({ [ELECTRONS]: { target: EXE } });
    expect(removeElectronShortcut(MENU, EXE, only.tools)).toBe(false);
    expect(only.files.has(ELECTRONS)).toBe(true);
  });
});
