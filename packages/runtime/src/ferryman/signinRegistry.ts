// Ferryman: each sign-in is registered with the Ferryman website (docs/login.md). The app POSTs the provider and the credential
// it holds (Google's ID token, GitHub's access token) to the website's /api/signins, which checks it with the provider once
// and never stores it. That is how the website knows who uses Ferryman Code.
//
// Registration never waits on or fails a sign-in: the caller does not await it, a report that does not go is dropped with a
// log line, and nothing is retried or queued. Sent over HTTPS only (or a loopback address, for development and tests).
import { secureCloudUrl } from "../bugReports/sender.ts";
import type { LoginProvider } from "./appAuth.ts";

/** The website's sign-in registry (src/app/api/signins). Set FERRYMAN_SIGNINS_URL to point a development build elsewhere. */
export const SIGNINS_URL = process.env.FERRYMAN_SIGNINS_URL ?? "https://tryferryman.com/api/signins";

/** A sign-in that is checked again (not forced) is registered at most this often. */
export const REGISTER_EVERY_MS = 24 * 60 * 60 * 1000;
const REQUEST_MS = 5_000;

export interface SigninRegistryDeps {
  /** Where reports go; SIGNINS_URL when not given (tests). */
  readonly url?: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  readonly appVersion: string;
  readonly platform: string;
  readonly log: (line: string) => void;
  /** When a report last went through (ISO), kept by the caller. */
  readonly lastSent: {
    readonly get: () => Promise<string | undefined>;
    readonly set: (iso: string) => Promise<void>;
  };
}

export interface SigninRegistry {
  /**
   * Registers a sign-in. A forced report always goes; an unforced one is skipped when one went within the last 24 hours.
   * Resolves once it is done or dropped, and never rejects.
   */
  report(provider: LoginProvider, token: string, options: { force: boolean }): Promise<void>;
}

const clip = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

async function reason(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    return typeof body.error === "string" ? clip(body.error, 200) : `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

export function makeSigninRegistry(deps: SigninRegistryDeps): SigninRegistry {
  const url = deps.url ?? SIGNINS_URL;
  const fetchImpl = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const appVersion = deps.appVersion.slice(0, 40);
  const platform = deps.platform.slice(0, 40);
  // Logging must never break a report, and a report never breaks a sign-in.
  const log = (line: string): void => {
    try {
      deps.log(line);
    } catch {
      // ignored
    }
  };

  const send = async (provider: LoginProvider, token: string, force: boolean): Promise<void> => {
    if (!secureCloudUrl(url)) {
      log(`sign-in not registered (${provider}): the sign-in address isn't on HTTPS`);
      return;
    }
    if (!force) {
      const last = Date.parse((await deps.lastSent.get().catch(() => undefined)) ?? "");
      if (Number.isFinite(last) && now() - last < REGISTER_EVERY_MS) return;
    }
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "ferryman-code-desktop" },
        body: JSON.stringify({ provider, token, app_version: appVersion, platform }),
        redirect: "error",
        signal: AbortSignal.timeout(REQUEST_MS),
      });
    } catch (error) {
      log(`sign-in not registered (${provider}): ${error instanceof Error ? error.message : String(error)}; dropped`);
      return;
    }
    if (!response.ok) {
      log(`sign-in not registered (${provider}): the website answered ${response.status} (${await reason(response)}); dropped`);
      return;
    }
    await deps.lastSent.set(new Date(now()).toISOString()).catch(() => undefined);
    log(`sign-in registered (${provider})`);
  };

  return {
    report: (provider, token, options) =>
      send(provider, token, options.force).catch((error) => {
        log(`sign-in not registered (${provider}): ${error instanceof Error ? error.message : String(error)}; dropped`);
      }),
  };
}
