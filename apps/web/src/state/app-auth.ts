// Signing in to Ferryman Code (docs/login.md): what the runtime says about the login, and the ways to change it. One
// answer is shared by everything that reads it, so signing out in Settings puts the login back up at once.

import type { Client } from "@ferryman/session-protocol/client";
import type { Result } from "@ferryman/session-protocol";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { openExternal } from "../panels/browser/BrowserBar.tsx";
import { requestId, useRuntimeClient } from "./runtime.tsx";

export type AppAuthStatus = Result<"auth.status">;
export type LoginProvider = "github" | "google";

/** What a runtime from before the login answers (it has no `auth.status`): nothing is asked of anyone. */
const NOT_ASKED: AppAuthStatus = { configured: false, required: false, providers: [], signed_in: false };

/** How often a waiting sign-in asks whether the browser has finished. */
const POLL_MS = 1500;

let held: { readonly client: Client; readonly status: AppAuthStatus } | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const publish = (client: Client, status: AppAuthStatus) => {
  held = { client, status };
  for (const listener of listeners) listener();
};

/** One read: the runtime's answer, or "nobody is asked" when it has none. */
async function read(client: Client): Promise<void> {
  try {
    publish(client, await client.call("auth.status", {}));
  } catch {
    // A runtime from before the login: no sign-in is asked for. Anything else (the link dropped) is asked again on the next read.
    if (held?.client !== client) publish(client, NOT_ASKED);
  }
}

export interface AppAuth {
  /** Null until the runtime has answered. */
  readonly status: AppAuthStatus | null;
  /** The login is asked for and this person has not signed in. */
  readonly needsLogin: boolean;
  /** The last thing that failed to start, in words. */
  readonly problem: string | null;
  readonly begin: (provider: LoginProvider) => Promise<void>;
  /** Opens the waiting sign-in's page again. */
  readonly reopen: () => void;
  readonly cancel: () => Promise<void>;
  readonly signOut: () => Promise<void>;
}

const problems = { current: null as string | null };
const problemListeners = new Set<() => void>();
const setProblem = (value: string | null) => {
  problems.current = value;
  for (const listener of problemListeners) listener();
};
const subscribeProblem = (listener: () => void) => {
  problemListeners.add(listener);
  return () => void problemListeners.delete(listener);
};

export function useAppAuth(): AppAuth {
  const { client } = useRuntimeClient();
  const snapshot = useSyncExternalStore(subscribe, () => held);
  const problem = useSyncExternalStore(subscribeProblem, () => problems.current);
  const status = client !== null && snapshot?.client === client ? snapshot.status : null;
  const waiting = status?.pending !== undefined;

  useEffect(() => {
    if (client !== null && held?.client !== client) void read(client);
  }, [client]);
  // A sign-in waiting for the browser asks whether it has finished.
  useEffect(() => {
    if (client === null || !waiting) return;
    const timer = setInterval(() => void read(client), POLL_MS);
    return () => clearInterval(timer);
  }, [client, waiting]);

  const call = useCallback(
    async (method: "auth.begin" | "auth.cancel" | "auth.sign_out", params: object) => {
      if (client === null) return null;
      try {
        setProblem(null);
        const next = await client.call(method, { request_id: requestId(), ...params } as never);
        publish(client, next as AppAuthStatus);
        return next as AppAuthStatus;
      } catch (e) {
        setProblem(e instanceof Error ? e.message : String(e));
        return null;
      }
    },
    [client],
  );

  return {
    status,
    needsLogin: status !== null && status.required && !status.signed_in,
    problem,
    begin: async (provider) => {
      const next = await call("auth.begin", { provider });
      if (next?.pending) openExternal(next.pending.url);
    },
    reopen: () => {
      if (status?.pending) openExternal(status.pending.url);
    },
    cancel: async () => void (await call("auth.cancel", {})),
    signOut: async () => void (await call("auth.sign_out", {})),
  };
}
