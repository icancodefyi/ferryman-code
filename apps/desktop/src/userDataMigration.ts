// Ferryman Code: the app's data folder is named after the app, so renaming the app would leave every chat behind. When the
// folder under the new name does not exist yet and one under a former name does, it is moved (one rename on the same
// disk, so it either happened or it did not) and the app carries on with its chats, settings and logins as they were.
import { existsSync, renameSync } from "node:fs";
import { join } from "node:path";

/** The folder names this app's data lived under before it was called Ferryman Code. */
export const FORMER_DATA_FOLDERS: ReadonlyArray<string> = ["Relay (Dev)"];

/** Moves a former data folder to `name` when `name` does not exist yet. Returns the folder it moved, or null. */
export function migrateUserData(appData: string, name: string, former: ReadonlyArray<string> = FORMER_DATA_FOLDERS): string | null {
  const target = join(appData, name);
  if (existsSync(target)) return null;
  for (const old of former) {
    const from = join(appData, old);
    if (existsSync(from)) {
      renameSync(from, target);
      return old;
    }
  }
  return null;
}
