// Ferryman: signing in to Ferryman Code with Google or GitHub (docs/login.md). No server of ours is involved: each
// provider is signed in to directly, the way a desktop app is meant to.
//
//   Google  OAuth 2.0 for a desktop app: the browser opens Google's page, Google sends the browser back to a loopback address
//           this app listens on for one request, and the code in it is exchanged (with PKCE) for the person's identity.
//   GitHub  the device flow: the app shows a code, the person enters it at github.com/login/device, and the app polls until
//           GitHub says yes. It needs only the OAuth app's client id.
//
// The credentials come from the file at FERRYMAN_AUTH_FILE (apps/desktop/auth.json, never committed). With neither provider
// set up nothing here runs and no sign-in is asked for (a fork, a development build).
//
// What is kept is the provider's long-lived credential (Google's refresh token, GitHub's access token), in the runtime's own
// store. It is never logged and never put in a URL the app builds. Besides its own provider, it goes to one place: each sign-in
// is registered with the Ferryman website (signinRegistry.ts), which gets the GitHub access token or a Google ID token once to
// check with the provider, and does not store it.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export type LoginProvider = "github" | "google";

export interface AuthUser {
  readonly id: string;
  readonly name: string;
  readonly email?: string;
  readonly image?: string;
}

/** What a sign-in is kept as: the provider's credential, and who it belongs to. */
export interface StoredSession {
  readonly provider: LoginProvider;
  readonly credential: string;
  readonly user: AuthUser;
  /** When the provider last said this sign-in is good (ISO). */
  readonly verifiedAt: string;
  /** GitHub's refresh token and when the access token runs out (ISO), when GitHub gave them (expiring user tokens). */
  readonly refresh?: string;
  readonly expiresAt?: string;
  /** GitHub only: the token for reading the person's notifications, granted later (a second sign-in for that one permission). */
  readonly notifications?: { readonly credential: string };
}

export interface GoogleClient {
  readonly client_id: string;
  readonly client_secret: string;
  readonly auth_uri?: string;
  readonly token_uri?: string;
}

export interface AuthConfig {
  readonly google?: GoogleClient;
  readonly github?: { readonly client_id: string };
}

export interface AppAuthStatus {
  /** At least one way to sign in is set up. */
  readonly configured: boolean;
  /** Nobody gets past the login without signing in: whenever one is set up. */
  readonly required: boolean;
  /** The ways to sign in that are set up. */
  readonly providers: ReadonlyArray<LoginProvider>;
  readonly signed_in: boolean;
  readonly user?: AuthUser;
  /** A sign-in waiting for the browser. GitHub's carries the `code` to enter at its `url`. */
  readonly pending?: { readonly provider: LoginProvider; readonly url: string; readonly expires_at: string; readonly code?: string };
  /** Why the last attempt, or the last check of the sign-in, did not work. */
  readonly error?: string;
}

export interface AppAuthStorage {
  readonly load: () => Promise<StoredSession | undefined>;
  readonly save: (session: StoredSession | undefined) => Promise<void>;
}

/** Where each provider is reached: the real addresses, changed only by tests. */
export interface AuthUrls {
  readonly googleAuth: string;
  readonly googleToken: string;
  readonly googleRevoke: string;
  readonly githubDeviceCode: string;
  readonly githubToken: string;
  readonly githubApi: string;
}

export const DEFAULT_URLS: AuthUrls = {
  googleAuth: "https://accounts.google.com/o/oauth2/v2/auth",
  googleToken: "https://oauth2.googleapis.com/token",
  googleRevoke: "https://oauth2.googleapis.com/revoke",
  githubDeviceCode: "https://github.com/login/device/code",
  githubToken: "https://github.com/login/oauth/access_token",
  githubApi: "https://api.github.com",
};

/** Registers a sign-in with the Ferryman website (signinRegistry.ts). Never rejects; a sign-in does not wait on it. */
export interface SignInReporter {
  report(provider: LoginProvider, token: string, options: { force: boolean }): Promise<void>;
}

export interface AppAuthOptions {
  readonly config: AuthConfig;
  readonly storage: AppAuthStorage;
  readonly urls?: Partial<AuthUrls>;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  /** Told of each sign-in (forced) and each good check (not forced), in the background. */
  readonly registry?: SignInReporter;
  /** How long a sign-in stays good while its provider cannot be reached. */
  readonly offlineGraceMs?: number;
  /** How long a sign-in waits for the browser. */
  readonly waitMs?: number;
  /** GitHub's polling interval, in place of the one GitHub names (tests). */
  readonly githubPollMs?: number;
}

export class AuthRefused extends Error {
  readonly reason: "not_configured" | "invalid_provider";
  constructor(reason: "not_configured" | "invalid_provider", message: string) {
    super(message);
    this.reason = reason;
  }
}

const DAY = 24 * 60 * 60 * 1000;
const REQUEST_MS = 10_000;
const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

const page = (title: string, line: string): string =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width,initial-scale=1">` +
  `<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#0c0d0f;color:#f2f4f3;font:15px/1.5 system-ui,sans-serif">` +
  `<main style="text-align:center;padding:24px"><h1 style="font-size:22px;font-weight:600;margin:0 0 8px">${title}</h1><p style="margin:0;color:#9aa19e">${line}</p></main></body></html>`;
const DONE_PAGE = page("You're signed in", "You can close this tab and go back to Ferryman Code.");
const FAILED_PAGE = page("That sign-in didn't finish", "Go back to Ferryman Code and try again.");

const sameText = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const text = (value: unknown, max: number): string | undefined => (typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, max) : undefined);
const https = (value: unknown): string | undefined => {
  const url = text(value, 500);
  return url !== undefined && /^https:\/\//.test(url) ? url : undefined;
};

/** The ways to sign in that a config sets up. */
export const providersOf = (config: AuthConfig): ReadonlyArray<LoginProvider> => [
  ...(config.github?.client_id ? (["github"] as const) : []),
  ...(config.google?.client_id && config.google.client_secret ? (["google"] as const) : []),
];

/** The sign-in file at `file`, or none when it is missing or unreadable. A field that is not text is left out. */
export function readAuthConfig(file: string | undefined): AuthConfig {
  if (file === undefined || file === "") return {};
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { google?: Record<string, unknown>; github?: Record<string, unknown> };
    const g = raw.google;
    const h = raw.github;
    const google =
      typeof g?.client_id === "string" && g.client_id !== "" && typeof g.client_secret === "string" && g.client_secret !== ""
        ? { client_id: g.client_id, client_secret: g.client_secret, ...(typeof g.auth_uri === "string" ? { auth_uri: g.auth_uri } : {}), ...(typeof g.token_uri === "string" ? { token_uri: g.token_uri } : {}) }
        : undefined;
    const github = typeof h?.client_id === "string" && h.client_id !== "" ? { client_id: h.client_id } : undefined;
    return { ...(google ? { google } : {}), ...(github ? { github } : {}) };
  } catch {
    return {};
  }
}

/** The person's identity from a Google ID token, which came straight from its token endpoint over TLS. */
export function readIdToken(idToken: unknown, clientId: string, nonce: string, now: number): AuthUser | undefined {
  if (typeof idToken !== "string") return undefined;
  const part = idToken.split(".")[1];
  if (part === undefined) return undefined;
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const id = text(claims.sub, 200);
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (id === undefined || !GOOGLE_ISSUERS.has(String(claims.iss)) || !aud.includes(clientId) || claims.nonce !== nonce) return undefined;
  if (typeof claims.exp !== "number" || claims.exp * 1000 < now) return undefined;
  const email = text(claims.email, 200);
  const image = https(claims.picture);
  return { id, name: text(claims.name, 200) ?? email ?? "Signed in", ...(email ? { email } : {}), ...(image ? { image } : {}) };
}

/** A kept sign-in the provider still accepts: Google's refresh grant also answers an ID token, held for the registry only. */
interface GoodCheck {
  readonly idToken?: string | undefined;
}

interface Pending {
  readonly provider: LoginProvider;
  readonly url: string;
  readonly code?: string;
  readonly expiresAt: number;
  readonly stop: () => void;
  readonly timer: NodeJS.Timeout;
}

const form = (values: Record<string, string>): { readonly body: string; readonly headers: Record<string, string> } => ({
  body: new URLSearchParams(values).toString(),
  headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
});

export class AppAuth {
  private readonly config: AuthConfig;
  private readonly urls: AuthUrls;
  private readonly storage: AppAuthStorage;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly graceMs: number;
  private readonly waitMs: number;
  private readonly githubPollMs: number | undefined;
  private readonly registry: SignInReporter | undefined;
  private session: StoredSession | undefined;
  private pending: Pending | undefined;
  private error: string | undefined;
  private listener: { readonly server: Server; readonly state: string } | undefined;

  constructor(options: AppAuthOptions) {
    this.config = options.config;
    this.storage = options.storage;
    this.registry = options.registry;
    this.urls = {
      ...DEFAULT_URLS,
      ...(options.config.google?.auth_uri ? { googleAuth: options.config.google.auth_uri } : {}),
      ...(options.config.google?.token_uri ? { googleToken: options.config.google.token_uri } : {}),
      ...options.urls,
    };
    this.fetcher = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
    this.graceMs = options.offlineGraceMs ?? 14 * DAY;
    this.waitMs = options.waitMs ?? 5 * 60 * 1000;
    this.githubPollMs = options.githubPollMs;
  }

  /** Reads the sign-in kept on this computer: quick, so the first answer already knows who is signed in. Never throws. */
  async load(): Promise<void> {
    if (providersOf(this.config).length === 0) return;
    this.session = await this.storage.load().catch(() => undefined);
    // A sign-in kept for a way that is no longer set up is not one.
    if (this.session !== undefined && !providersOf(this.config).includes(this.session.provider)) this.session = undefined;
  }

  /** Reads the kept sign-in and asks its provider whether it still stands. Never throws. */
  async start(): Promise<void> {
    await this.load();
    await this.check();
  }

  status(): AppAuthStatus {
    const providers = providersOf(this.config);
    return {
      configured: providers.length > 0,
      required: providers.length > 0,
      providers,
      signed_in: this.session !== undefined,
      ...(this.session ? { user: this.session.user } : {}),
      ...(this.pending
        ? { pending: { provider: this.pending.provider, url: this.pending.url, expires_at: new Date(this.pending.expiresAt).toISOString(), ...(this.pending.code ? { code: this.pending.code } : {}) } }
        : {}),
      ...(this.error ? { error: this.error } : {}),
    };
  }

  /** Starts a sign-in: answers the address to open in the browser (and, for GitHub, the code to enter there). */
  async begin(provider: string): Promise<AppAuthStatus> {
    const providers = providersOf(this.config);
    if (providers.length === 0) throw new AuthRefused("not_configured", "Sign-in isn't set up in this build of Ferryman Code.");
    if (provider !== "github" && provider !== "google") throw new AuthRefused("invalid_provider", "Sign in with Google or GitHub.");
    if (!providers.includes(provider)) throw new AuthRefused("not_configured", `Sign-in with ${provider === "github" ? "GitHub" : "Google"} isn't set up in this build of Ferryman Code.`);
    this.cancel();
    this.error = undefined;
    if (provider === "google") await this.beginGoogle(this.config.google!);
    else await this.beginGithub(this.config.github!.client_id);
    return this.status();
  }

  /**
   * Asks the person for the notifications permission on GitHub (a device sign-in for that one permission), once they are
   * signed in with GitHub. Answers the code to enter there while it waits; once it is granted, nothing more is asked.
   */
  async beginNotifications(): Promise<AppAuthStatus> {
    if (this.session?.provider !== "github") throw new AuthRefused("not_configured", "Sign in with GitHub first.");
    if (this.session.notifications !== undefined || this.pending !== undefined) return this.status();
    this.error = undefined;
    await this.beginGithub(this.config.github!.client_id, AppAuth.GITHUB_NOTIFICATIONS_SCOPE, "notifications");
    return this.status();
  }

  /** Whether the person has granted the notifications permission (and so the token to read them is held). */
  notificationsToken(): string | undefined {
    return this.session?.provider === "github" ? this.session.notifications?.credential : undefined;
  }

  /** Gives up a sign-in that is waiting. */
  cancel(): void {
    const pending = this.pending;
    if (pending === undefined) return;
    this.pending = undefined;
    clearTimeout(pending.timer);
    pending.stop();
  }

  /** Signs out here, and revokes the credential at Google when it can be reached. */
  async signOut(): Promise<AppAuthStatus> {
    this.cancel();
    const session = this.session;
    this.session = undefined;
    this.error = undefined;
    await this.storage.save(undefined).catch(() => undefined);
    if (session?.provider === "google") {
      await this.fetcher(this.urls.googleRevoke, { method: "POST", ...form({ token: session.credential }), signal: AbortSignal.timeout(REQUEST_MS) }).catch(() => undefined);
    }
    return this.status();
  }

  dispose(): void {
    this.cancel();
  }

  /** Asks the provider whether the kept sign-in still stands: one it ended signs out; an unreachable provider does not. */
  async check(): Promise<void> {
    const session = this.session;
    if (session === undefined) return;
    let verdict: "ended" | GoodCheck;
    try {
      verdict = session.provider === "google" ? await this.checkGoogle(session) : await this.checkGithub(session);
    } catch {
      // Not reachable: the sign-in stands for a while, so working offline is not a sign-out.
      if (this.now() - Date.parse(session.verifiedAt) > this.graceMs) await this.drop("Ferryman Code couldn't check your sign-in for a while. Connect to the internet and sign in again.");
      return;
    }
    if (verdict === "ended") return void (await this.drop("Your sign-in ended. Sign in again."));
    this.error = undefined;
    await this.keep({ ...session, verifiedAt: new Date(this.now()).toISOString() });
    // Counted about once a day: the website's registry takes it unless one went within 24 hours.
    if (session.provider === "google") {
      if (verdict.idToken !== undefined) this.report("google", verdict.idToken, false);
    } else this.report("github", session.credential, false);
  }

  /** The refresh grant's ID token (Google includes one with the openid scope) is handed on to the registry, never kept. */
  private async checkGoogle(session: StoredSession): Promise<"ended" | GoodCheck> {
    const google = this.config.google;
    if (google === undefined) return "ended";
    const response = await this.post(this.urls.googleToken, { client_id: google.client_id, client_secret: google.client_secret, grant_type: "refresh_token", refresh_token: session.credential });
    if (response.ok) {
      const tokens = (await response.json().catch(() => undefined)) as { id_token?: unknown } | undefined;
      return { idToken: text(tokens?.id_token, 8192) };
    }
    const body = (await response.json().catch(() => undefined)) as { error?: unknown } | undefined;
    // Google says the credential is no good (revoked, or expired: an app still in testing loses it after seven days).
    if (response.status === 400 && body?.error === "invalid_grant") return "ended";
    throw new Error("google unreachable");
  }

  private async checkGithub(session: StoredSession): Promise<"ended" | GoodCheck> {
    const response = await this.fetcher(`${this.urls.githubApi}/user`, { headers: { authorization: `Bearer ${session.credential}`, accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(REQUEST_MS) });
    if (response.ok) return {};
    if (response.status === 401) return "ended";
    throw new Error("github unreachable");
  }

  /** Registers a sign-in in the background: never awaited, and a failure here never reaches the sign-in. */
  private report(provider: LoginProvider, token: string, force: boolean): void {
    try {
      this.registry?.report(provider, token, { force }).catch(() => undefined);
    } catch {
      // ignored: registering is not signing in
    }
  }

  private async drop(why: string): Promise<void> {
    this.session = undefined;
    this.error = why;
    await this.storage.save(undefined).catch(() => undefined);
  }

  private async keep(session: StoredSession): Promise<void> {
    this.session = session;
    await this.storage.save(session).catch(() => undefined);
  }

  private post(url: string, values: Record<string, string>): Promise<Response> {
    return this.fetcher(url, { method: "POST", ...form(values), signal: AbortSignal.timeout(REQUEST_MS), redirect: "error" });
  }

  private arm(provider: LoginProvider, url: string, stop: () => void, code?: string): Pending {
    const timer = setTimeout(() => {
      if (this.pending?.timer === timer) {
        this.error = "That sign-in took too long. Try again.";
        this.cancel();
      }
    }, this.waitMs);
    timer.unref();
    const pending: Pending = { provider, url, expiresAt: this.now() + this.waitMs, stop, timer, ...(code ? { code } : {}) };
    this.pending = pending;
    return pending;
  }

  // ---------------------------------------------------------------------------------------------------------- Google

  private async beginGoogle(google: GoogleClient): Promise<void> {
    const state = randomBytes(24).toString("base64url");
    const nonce = randomBytes(24).toString("base64url");
    const verifier = randomBytes(48).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const server = createServer((req, res) => void this.googleCallback(req.url ?? "", req.headers.host, req.method, { state, nonce, verifier, google }, res));
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const port = (server.address() as AddressInfo).port;
    const url = new URL(this.urls.googleAuth);
    url.search = new URLSearchParams({
      client_id: google.client_id,
      redirect_uri: `http://127.0.0.1:${port}`,
      response_type: "code",
      scope: "openid email profile",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
      nonce,
      // A refresh token is how the sign-in is checked later without asking the person again.
      access_type: "offline",
      prompt: "select_account consent",
    }).toString();
    this.listener = { server, state };
    this.arm("google", url.toString(), () => {
      server.close();
      server.closeAllConnections();
      if (this.listener?.server === server) this.listener = undefined;
    });
  }

  /** The one request the loopback address takes: the browser coming back from Google. */
  private async googleCallback(
    rawUrl: string,
    host: string | undefined,
    method: string | undefined,
    own: { readonly state: string; readonly nonce: string; readonly verifier: string; readonly google: GoogleClient },
    res: ServerResponse,
  ): Promise<void> {
    const pending = this.pending;
    const listener = this.listener;
    // The listener closes after it has answered, and not before: the browser is still waiting for this reply.
    const send = (status: number, body: string) => {
      res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", connection: "close" });
      res.end(body, () => {
        if (this.pending === undefined && listener !== undefined) {
          listener.server.close();
          listener.server.closeAllConnections();
        }
      });
    };
    if (pending === undefined || pending.provider !== "google" || listener === undefined || listener.state !== own.state) return send(410, FAILED_PAGE);
    const port = (listener.server.address() as AddressInfo | null)?.port;
    // A page on the web must not be able to aim a request here (DNS rebinding): only the loopback address itself.
    if (method !== "GET" || host !== `127.0.0.1:${port}`) return send(400, FAILED_PAGE);
    const url = new URL(rawUrl, "http://127.0.0.1");
    if (url.pathname !== "/") return send(404, FAILED_PAGE);
    // One use: nothing waits any more, whatever comes of this request.
    this.pending = undefined;
    clearTimeout(pending.timer);
    const code = url.searchParams.get("code") ?? "";
    const denied = url.searchParams.get("error");
    if (!sameText(url.searchParams.get("state") ?? "", own.state) || denied !== null || code === "" || code.length > 2048) {
      this.error = denied === "access_denied" ? "That sign-in was cancelled. Try again." : "That sign-in didn't finish. Try again.";
      return send(400, FAILED_PAGE);
    }
    try {
      const response = await this.post(this.urls.googleToken, {
        client_id: own.google.client_id,
        client_secret: own.google.client_secret,
        code,
        code_verifier: own.verifier,
        grant_type: "authorization_code",
        redirect_uri: `http://127.0.0.1:${port}`,
      });
      const tokens = response.ok ? ((await response.json().catch(() => undefined)) as { refresh_token?: unknown; id_token?: unknown } | undefined) : undefined;
      const user = readIdToken(tokens?.id_token, own.google.client_id, own.nonce, this.now());
      const refresh = text(tokens?.refresh_token, 2048);
      if (user === undefined || refresh === undefined) throw new Error("tokens");
      this.error = undefined;
      await this.keep({ provider: "google", credential: refresh, user, verifiedAt: new Date(this.now()).toISOString() });
      // Registered in the background with the ID token this exchange returned (readIdToken took it from here); not kept.
      this.report("google", tokens?.id_token as string, true);
      send(200, DONE_PAGE);
    } catch {
      this.error = "Ferryman Code couldn't finish signing you in. Try again.";
      send(502, FAILED_PAGE);
    }
  }

  // ---------------------------------------------------------------------------------------------------------- GitHub

  /** The permissions a GitHub sign-in asks for: who the person is. Notifications are asked for later, on their own. */
  private static readonly GITHUB_LOGIN_SCOPE = "read:user user:email";
  /** The one permission the Notifications page needs, asked for when the person opens it. */
  private static readonly GITHUB_NOTIFICATIONS_SCOPE = "notifications";

  private async beginGithub(clientId: string, scope: string = AppAuth.GITHUB_LOGIN_SCOPE, grant: "login" | "notifications" = "login"): Promise<void> {
    const response = await this.post(this.urls.githubDeviceCode, { client_id: clientId, scope });
    const body = (await response.json().catch(() => undefined)) as { device_code?: unknown; user_code?: unknown; verification_uri?: unknown; interval?: unknown } | undefined;
    const deviceCode = text(body?.device_code, 500);
    const userCode = text(body?.user_code, 40);
    const verify = https(body?.verification_uri);
    if (!response.ok || deviceCode === undefined || userCode === undefined || verify === undefined) {
      throw new AuthRefused("not_configured", "GitHub didn't start the sign-in. Check the GitHub OAuth app's client id, and that Device Flow is on for it.");
    }
    let interval = this.githubPollMs ?? Math.max(5, typeof body?.interval === "number" ? body.interval : 5) * 1000;
    let timer: NodeJS.Timeout | undefined;
    let stopped = false;
    const mine = this.arm("github", verify, () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    }, userCode);
    const finish = () => {
      if (this.pending === mine) this.cancel();
    };
    const poll = async (): Promise<void> => {
      if (stopped || this.pending !== mine) return;
      try {
        const answer = await this.post(this.urls.githubToken, { client_id: clientId, device_code: deviceCode, grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
        const token = (await answer.json().catch(() => undefined)) as { access_token?: unknown; error?: unknown; refresh_token?: unknown; expires_in?: unknown } | undefined;
        const access = text(token?.access_token, 500);
        if (access !== undefined && grant === "notifications") {
          // Kept beside the sign-in it was asked from, never in place of it.
          const current = this.session;
          if (current?.provider === "github") {
            this.error = undefined;
            await this.keep({ ...current, notifications: { credential: access } });
          }
          return finish();
        }
        if (access !== undefined) {
          const user = await this.githubUser(access);
          if (user === undefined) throw new Error("user");
          this.error = undefined;
          await this.keep({ provider: "github", credential: access, user, verifiedAt: new Date(this.now()).toISOString(), ...this.githubExpiry(token) });
          this.report("github", access, true);
          return finish();
        }
        const why = token?.error;
        if (why === "slow_down") interval += 5000;
        else if (why !== "authorization_pending") {
          this.error = why === "access_denied" ? "That sign-in was cancelled. Try again." : "That sign-in expired. Try again.";
          return finish();
        }
      } catch {
        // A poll that could not reach GitHub is tried again at the next interval, until the sign-in's own time is up.
      }
      timer = setTimeout(() => void poll(), interval);
      timer.unref();
    };
    timer = setTimeout(() => void poll(), interval);
    timer.unref();
  }

  /** GitHub's refresh token and expiry, when it gave them: an expiring user token ends after `expires_in` seconds. */
  private githubExpiry(token: { refresh_token?: unknown; expires_in?: unknown } | undefined): { refresh?: string; expiresAt?: string } {
    const refresh = text(token?.refresh_token, 500);
    const seconds = typeof token?.expires_in === "number" ? token.expires_in : undefined;
    return {
      ...(refresh === undefined ? {} : { refresh }),
      ...(seconds === undefined ? {} : { expiresAt: new Date(this.now() + seconds * 1000).toISOString() }),
    };
  }

  private refreshing: Promise<string | null> | undefined;

  /**
   * The GitHub token the sign-in holds, fresh: GitHub's access token runs out, so it is refreshed a minute before it does.
   * Null when there is no GitHub sign-in or it cannot be refreshed (the person signs in again).
   */
  githubAccessToken(): Promise<string | null> {
    const session = this.session;
    if (session === undefined || session.provider !== "github") return Promise.resolve(null);
    const expires = session.expiresAt === undefined ? Number.POSITIVE_INFINITY : Date.parse(session.expiresAt);
    if (expires - this.now() > 60_000 || session.refresh === undefined) return Promise.resolve(session.credential);
    this.refreshing ??= this.refreshGithub(session).finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }

  private async refreshGithub(session: StoredSession): Promise<string | null> {
    const clientId = this.config.github?.client_id;
    if (clientId === undefined || session.refresh === undefined) return null;
    try {
      const response = await this.post(this.urls.githubToken, { client_id: clientId, grant_type: "refresh_token", refresh_token: session.refresh });
      const token = (await response.json().catch(() => undefined)) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown } | undefined;
      const access = text(token?.access_token, 500);
      if (access === undefined) return null;
      await this.keep({ ...session, credential: access, verifiedAt: new Date(this.now()).toISOString(), ...this.githubExpiry(token) });
      return access;
    } catch {
      return null;
    }
  }

  private async githubUser(token: string): Promise<AuthUser | undefined> {
    const response = await this.fetcher(`${this.urls.githubApi}/user`, { headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(REQUEST_MS) });
    if (!response.ok) return undefined;
    const user = (await response.json().catch(() => undefined)) as { id?: unknown; login?: unknown; name?: unknown; email?: unknown; avatar_url?: unknown } | undefined;
    const id = typeof user?.id === "number" || typeof user?.id === "string" ? String(user.id) : undefined;
    if (id === undefined) return undefined;
    const email = text(user?.email, 200);
    const image = https(user?.avatar_url);
    return { id, name: text(user?.name, 200) ?? text(user?.login, 200) ?? "Signed in", ...(email ? { email } : {}), ...(image ? { image } : {}) };
  }
}
