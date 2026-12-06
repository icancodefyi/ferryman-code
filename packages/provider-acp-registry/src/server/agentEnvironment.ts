/**
 * The environment an ACP agent runs in. ACP agents are third-party code (often
 * a binary downloaded from the registry), so they never inherit the runtime's
 * own environment and the API keys and tokens in it. They get what a process
 * needs to run, a home of their own under the runtime's state dir (their
 * logins and caches live there), and the variables configured on their
 * provider instance, which is how credentials reach an agent.
 *
 * @module provider-acp-registry/server/agentEnvironment
 */
import type { ProviderInstanceEnvironment } from "@ferryman/protocol";
import * as ProviderHost from "@ferryman/engine-core/server/ProviderHost";
import {
  isHostProcessEnvName,
  mergeProviderInstanceEnvironment,
  withoutRuntimeEnv,
} from "@ferryman/engine-core/server/instanceEnvironment";
import * as HostProcess from "@ferryman/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

export const acpAgentEnvironment = Effect.fn("acpAgentEnvironment")(function* (
  instanceId: string,
  environment: ProviderInstanceEnvironment | undefined,
  /** A local agent the person signed in to themselves: it keeps their home and the host's environment (settings.ts). */
  ownLogin: boolean = false,
  /** Its executable, when given as a full path: its folder goes first in PATH (see below). */
  commandPath: string = "",
) {
  const host = yield* HostProcess.Environment;
  if (ownLogin) {
    // Like a CLI run by hand: the host's own variables, never the runtime's (withoutRuntimeEnv), so the agent finds the
    // login it keeps in the person's home folder.
    const own: NodeJS.ProcessEnv = {};
    for (const [name, value] of Object.entries(withoutRuntimeEnv(host))) if (value !== undefined) own[name] = value;
    // A script an npm install made starts with `env node`, and the `node` it needs sits in its own folder: an app opened
    // from the Dock has a short PATH without it, so the folder goes first, at every start, and is never stored.
    if (commandPath.startsWith("/")) own.PATH = [commandPath.slice(0, commandPath.lastIndexOf("/")), own.PATH].filter(Boolean).join(":");
    return yield* mergeProviderInstanceEnvironment(environment, own);
  }
  const { paths } = yield* ProviderHost.ProviderHost;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = path.join(paths.stateDir, "acp-homes", instanceId);
  yield* fileSystem.makeDirectory(home, { recursive: true });

  const base: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(host)) {
    if (value !== undefined && isHostProcessEnvName(name)) {
      base[name] = value;
    }
  }
  Object.assign(base, {
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_DATA_HOME: path.join(home, ".local", "share"),
    XDG_CACHE_HOME: path.join(home, ".cache"),
    XDG_STATE_HOME: path.join(home, ".local", "state"),
    APPDATA: path.join(home, "AppData", "Roaming"),
    LOCALAPPDATA: path.join(home, "AppData", "Local"),
  });
  return yield* mergeProviderInstanceEnvironment(environment, base);
});
