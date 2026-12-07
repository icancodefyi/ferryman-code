// Where the app's sign-in credentials are (docs/login.md): auth.json, which is never committed. A packaged app ships a copy
// in its resources (scripts/package.mjs); a development run reads apps/desktop/auth.json. FERRYMAN_AUTH_FILE, when set, wins.
import { join } from "node:path";

/** The file the runtime reads its sign-in credentials from. The file may be absent: then no sign-in is asked for. */
export function authFile(packaged: boolean, resourcesPath: string, dir: string): string {
  return packaged ? join(resourcesPath, "auth.json") : join(dir, "../auth.json");
}
