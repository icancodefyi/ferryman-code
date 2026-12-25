// Ferryman's one entry in the Windows Start menu. The --portable build keeps Electron's own executable, so Electron, on
// the first notification, adds a second entry named after that executable: "Electron", with Electron's icon
// (EnsureShortcut in its windows_toast_activator.cc; the name can't be set). Ours carries the same two ids, which is all
// Windows needs to show a notification and answer a click on it, and the second one is taken away whenever it appears.
import type { ShortcutDetails } from "electron";
import { join } from "node:path";

export const WINDOWS_APP_ID = "in.impiclabs.ferrymancode";
/** What Windows starts when a notification is clicked. Fixed, or Electron makes up another at every start. */
export const TOAST_ACTIVATOR = "{6E0B7C52-3F0A-4C0E-9B8D-7A51F2C4D9E3}";

const OURS = "Ferryman Code.lnk";
export const ELECTRONS = "Electron.lnk";

export interface ShortcutTools {
  readonly exists: (path: string) => boolean;
  readonly read: (path: string) => ShortcutDetails;
  readonly update: (path: string, details: ShortcutDetails) => boolean;
  readonly remove: (path: string) => void;
  readonly log: (line: string) => void;
}

const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();

/** Gives our entry the app's icon and ids. Another copy's entry stays that copy's. */
export function claimShortcut(menu: string, exe: string, icon: string, tools: ShortcutTools): void {
  const path = join(menu, OURS);
  if (!tools.exists(path)) return;
  const link = tools.read(path);
  if (!same(link.target, exe)) return;
  if (link.appUserModelId === WINDOWS_APP_ID && same(link.toastActivatorClsid, TOAST_ACTIVATOR)) return;
  const done = tools.update(path, { ...link, icon, iconIndex: 0, appUserModelId: WINDOWS_APP_ID, toastActivatorClsid: TOAST_ACTIVATOR });
  tools.log(`shortcut: ${done ? "given the app's id" : "could not be updated"}`);
}

/** Takes Electron's entry away, only when it opens this app and ours is there to stay. True once it is gone. */
export function removeElectronShortcut(menu: string, exe: string, tools: ShortcutTools): boolean {
  const path = join(menu, ELECTRONS);
  if (!tools.exists(path)) return true;
  const ours = join(menu, OURS);
  if (!same(tools.read(path).target, exe) || !tools.exists(ours) || !same(tools.read(ours).target, exe)) return false;
  tools.remove(path);
  tools.log("shortcut: took Electron's own entry out of the Start menu");
  return true;
}
