// Starting the person's own CLIs. On Windows most come from npm as a `.cmd` launcher, which Node cannot start directly and
// which leaves the real program running when only the launcher is stopped. Elsewhere both do exactly what Node does.
import { spawn, type ChildProcess } from "node:child_process";
import { win32 } from "node:path";
import { resolveSpawnCommand } from "@ferryman/shared/shell";
import * as Effect from "effect/Effect";

/** What to hand Node to start `command args`. Rejects with Node's own "spawn x ENOENT" when Windows has no such command. */
export const hostSpawn = (command: string, args: ReadonlyArray<string>, env: NodeJS.ProcessEnv) =>
  Effect.runPromise(resolveSpawnCommand(command, args, { env, bypassNpmShim: true }));

/** Stops a process and, on Windows, everything its launcher started. */
export function stopChild(child: ChildProcess): void {
  if (process.platform === "win32" && child.pid !== undefined && child.exitCode === null)
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => child.kill());
  else child.kill();
}

/** Whether two folders are the same by path. Windows ignores case and takes either slash. */
export const sameFolder = (a: string, b: string, platform: NodeJS.Platform = process.platform): boolean =>
  platform === "win32" ? win32.resolve(a).toLowerCase() === win32.resolve(b).toLowerCase() : a === b;
