// Where a window reads the person's Ferryman account (account.get's answer): its runtime, or, in a browser window with
// no computer behind it, Ferryman Cloud itself on this origin (state/cloud.ts hostedAccount).
import type { AccountSummary } from "@ferryman/session-protocol";
import { useMemo } from "react";
import { hostedAccount } from "./cloud.ts";
import { useRuntimeClient, useWebWindow } from "./runtime.tsx";

/** Reads the account; null while there is nothing to ask (the app before its runtime is up). */
export function useAccountRead(): (() => Promise<AccountSummary>) | null {
  const { client } = useRuntimeClient();
  const web = useWebWindow() !== null;
  return useMemo(
    () => (client ? () => client.call("account.get", {}) : web ? hostedAccount.get : null),
    [client, web],
  );
}
