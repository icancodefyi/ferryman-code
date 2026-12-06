// Ferryman: signing in to Ferryman Code with GitHub or Google (docs/login.md).
//
// The person's login lives on a Better Auth server that Ferryman Code's owner runs (FERRYMAN_AUTH_URL). This is the app's
// side of it: it opens the sign-in in the person's browser, waits on a loopback address for the one-time code the server
// sends back, exchanges it for a session token, and keeps that token. With no server configured nothing here runs and no
// sign-in is asked for (a fork, a development build).
//
// What it asks of the server, and nothing else:
//   browser   GET  /desktop/login?provider=github|google&port=N&state=S   starts the social login; when it succeeds the
//                  server redirects the browser to http://127.0.0.1:N/callback?code=C&state=S
//   app       POST /desktop/exchange  {code}  ->  {token}                  C is single use and short lived
//   app       GET  /api/auth/get-session   (Authorization: Bearer token)   ->  {user, session}, or null / 401 when it ended
//   app       POST /api/auth/sign-out      (Authorization: Bearer token)
//
// The token is never logged, never put in a URL, and never sent anywhere but that server. The loopback listener takes one
// GET, for the state it made, on 127.0.0.1 with its own Host, and closes after it or after five minutes.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export type LoginProvider = "github" | "google";
export const LOGIN_PROVIDERS: ReadonlyArray<LoginProvider> = ["github", "google"];

export interface AuthUser {
  readonly id: string;
  readonly name: string;
  readonly email?: string;
  readonly image?: string;
}

export interface StoredSession {
  readonly token: string;
  readonly user: AuthUser;
  /** When the server last said this session is good (ISO). */
  readonly verifiedAt: string;
}

export interface AppAuthStatus {
  /** A sign-in server is set. */
  readonly configured: boolean;
  /** Nobody gets past the login without signing in: whenever a server is set. */
  readonly required: boolean;
  readonly signed_in: boolean;
  readonly user?: AuthUser;
  /** A sign-in that is waiting for the browser. */
  readonly pending?: { readonly provider: LoginProvider; readonly url: string; readonly expires_at: string };
  /** Why the last attempt, or the last check of the session, did not work. */
  readonly error?: string;
}

export interface AppAuthStorage {
  readonly load: () => Promise<StoredSession | undefined>;
  readonly save: (session: StoredSession | undefined) => Promise<void>;
}

export interface AppAuthOptions {
  /** The Better Auth server's address (FERRYMAN_AUTH_URL), or undefined for none. */
  readonly url: string | undefined;
  readonly storage: AppAuthStorage;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  /** How long a session stays good while the server cannot be reached. */
  readonly offlineGraceMs?: number;
  /** How long a sign-in waits for the browser. */
  readonly waitMs?: number;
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

interface Pending {
  readonly provider: LoginProvider;
  readonly url: string;
  readonly state: string;
  readonly expiresAt: number;
  readonly server: Server;
  readonly timer: NodeJS.Timeout;
}

export class AppAuth {
  private readonly base: URL | undefined;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly graceMs: number;
  private readonly waitMs: number;
  private session: StoredSession | undefined;
  private pending: Pending | undefined;
  private error: string | undefined;
  private readonly options: AppAuthOptions;

  constructor(options: AppAuthOptions) {
    this.options = options;
    this.base = parseBase(options.url);
    this.fetcher = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
    this.graceMs = options.offlineGraceMs ?? 14 * DAY;
    this.waitMs = options.waitMs ?? 5 * 60 * 1000;
  }

  /** Reads the session kept on this computer: quick, so the first answer already knows who is signed in. Never throws. */
  async load(): Promise<void> {
    if (this.base === undefined) return;
    this.session = await this.options.storage.load().catch(() => undefined);
  }

  /** Reads the kept session and asks the server whether it still stands. Never throws. */
  async start(): Promise<void> {
    await this.load();
    await this.check();
  }

  status(): AppAuthStatus {
    const configured = this.base !== undefined;
    return {
      configured,
      required: configured,
      signed_in: this.session !== undefined,
      ...(this.session ? { user: this.session.user } : {}),
      ...(this.pending ? { pending: { provider: this.pending.provider, url: this.pending.url, expires_at: new Date(this.pending.expiresAt).toISOString() } } : {}),
      ...(this.error ? { error: this.error } : {}),
    };
  }

  /** Starts a sign-in: listens on the loopback address and answers the browser address to open. */
  async begin(provider: string): Promise<AppAuthStatus> {
    if (this.base === undefined) throw new AuthRefused("not_configured", "Sign-in isn't set up in this build of Ferryman Code.");
    if (!(LOGIN_PROVIDERS as ReadonlyArray<string>).includes(provider)) throw new AuthRefused("invalid_provider", "Sign in with GitHub or Google.");
    this.cancel();
    this.error = undefined;
    const state = randomBytes(24).toString("base64url");
    const server = createServer((req, res) => void this.callback(req.url ?? "", req.headers.host, req.method, state, res));
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const port = (server.address() as AddressInfo).port;
    const url = new URL("/desktop/login", this.base);
    url.search = new URLSearchParams({ provider, port: String(port), state }).toString();
    const timer = setTimeout(() => {
      if (this.pending?.state === state) {
        this.error = "That sign-in took too long. Try again.";
        this.cancel();
      }
    }, this.waitMs);
    timer.unref();
    this.pending = { provider: provider as LoginProvider, url: url.toString(), state, expiresAt: this.now() + this.waitMs, server, timer };
    return this.status();
  }

  /** Gives up a sign-in that is waiting. */
  cancel(): void {
    const pending = this.pending;
    if (pending === undefined) return;
    this.pending = undefined;
    clearTimeout(pending.timer);
    pending.server.close();
    pending.server.closeAllConnections();
  }

  /** Signs out here, and ends the session on the server too when it can be reached. */
  async signOut(): Promise<AppAuthStatus> {
    this.cancel();
    const session = this.session;
    this.session = undefined;
    this.error = undefined;
    await this.options.storage.save(undefined).catch(() => undefined);
    if (session !== undefined && this.base !== undefined) {
      await this.request("/api/auth/sign-out", { method: "POST", token: session.token, body: "{}" }).catch(() => undefined);
    }
    return this.status();
  }

  dispose(): void {
    this.cancel();
  }

  /** Asks the server whether the kept session still stands: a session it ended signs out; an unreachable server does not. */
  async check(): Promise<void> {
    const session = this.session;
    if (session === undefined || this.base === undefined) return;
    let response: Response;
    try {
      response = await this.request("/api/auth/get-session", { method: "GET", token: session.token });
    } catch {
      // Not reachable: the session stands for a while, so working offline is not a sign-out.
      const age = this.now() - Date.parse(session.verifiedAt);
      if (age > this.graceMs) await this.drop("Ferryman Code couldn't check your sign-in for a while. Connect to the internet and sign in again.");
      return;
    }
    if (response.status === 401 || response.status === 403) return void (await this.drop("Your sign-in ended. Sign in again."));
    if (!response.ok) return; // a server error is not an answer about the session
    const user = readUser(await response.json().catch(() => undefined));
    if (user === undefined) return void (await this.drop("Your sign-in ended. Sign in again."));
    this.error = undefined;
    await this.keep({ token: session.token, user, verifiedAt: new Date(this.now()).toISOString() });
  }

  private async drop(why: string): Promise<void> {
    this.session = undefined;
    this.error = why;
    await this.options.storage.save(undefined).catch(() => undefined);
  }

  private async keep(session: StoredSession): Promise<void> {
    this.session = session;
    await this.options.storage.save(session).catch(() => undefined);
  }

  private request(path: string, init: { readonly method: "GET" | "POST"; readonly token?: string; readonly body?: string }): Promise<Response> {
    const headers: Record<string, string> = {};
    if (init.token) headers.authorization = `Bearer ${init.token}`;
    if (init.body !== undefined) headers["content-type"] = "application/json";
    return this.fetcher(new URL(path, this.base), { method: init.method, headers, ...(init.body !== undefined ? { body: init.body } : {}), signal: AbortSignal.timeout(REQUEST_MS), redirect: "error" });
  }

  /** The one request the loopback address takes: the browser coming back with the code. */
  private async callback(rawUrl: string, host: string | undefined, method: string | undefined, state: string, res: import("node:http").ServerResponse): Promise<void> {
    const pending = this.pending;
    // The listener closes after it has answered, and not before: the browser is still waiting for this reply.
    const send = (status: number, body: string) => {
      res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", connection: "close" });
      res.end(body, () => {
        if (pending !== undefined && this.pending === undefined) {
          pending.server.close();
          pending.server.closeAllConnections();
        }
      });
    };
    if (pending === undefined || pending.state !== state) return send(410, FAILED_PAGE);
    const port = (pending.server.address() as AddressInfo | null)?.port;
    // A page on the web must not be able to aim a request here (DNS rebinding): only the loopback address itself.
    if (method !== "GET" || host !== `127.0.0.1:${port}`) return send(400, FAILED_PAGE);
    const url = new URL(rawUrl, "http://127.0.0.1");
    if (url.pathname !== "/callback") return send(404, FAILED_PAGE);
    // One use: nothing waits any more, whatever comes of this request.
    this.pending = undefined;
    clearTimeout(pending.timer);
    const returned = url.searchParams.get("state") ?? "";
    const code = url.searchParams.get("code") ?? "";
    if (!sameText(returned, state) || url.searchParams.get("error") !== null || code === "" || code.length > 512) {
      this.error = url.searchParams.get("error") !== null ? "That sign-in was cancelled. Try again." : "That sign-in didn't finish. Try again.";
      return send(400, FAILED_PAGE);
    }
    try {
      const exchanged = await this.request("/desktop/exchange", { method: "POST", body: JSON.stringify({ code }) });
      const token = exchanged.ok ? readToken(await exchanged.json().catch(() => undefined)) : undefined;
      if (token === undefined) throw new Error("exchange");
      const response = await this.request("/api/auth/get-session", { method: "GET", token });
      const user = response.ok ? readUser(await response.json().catch(() => undefined)) : undefined;
      if (user === undefined) throw new Error("session");
      this.error = undefined;
      await this.keep({ token, user, verifiedAt: new Date(this.now()).toISOString() });
      send(200, DONE_PAGE);
    } catch {
      this.error = "Ferryman Code couldn't finish signing you in. Try again.";
      send(502, FAILED_PAGE);
    }
  }
}

const parseBase = (raw: string | undefined): URL | undefined => {
  if (raw === undefined || raw.trim() === "") return undefined;
  try {
    const url = new URL(raw.trim());
    // A sign-in server is https, except on this computer (development).
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    return url.protocol === "https:" || (url.protocol === "http:" && local) ? url : undefined;
  } catch {
    return undefined;
  }
};

const text = (value: unknown, max: number): string | undefined => (typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, max) : undefined);

/** The user in Better Auth's session answer, or undefined when the answer is not a session. */
export function readUser(body: unknown): AuthUser | undefined {
  const user = (body as { user?: Record<string, unknown> } | null | undefined)?.user;
  const id = text(user?.id, 200);
  if (user === undefined || user === null || id === undefined) return undefined;
  const image = text(user.image, 500);
  const email = text(user.email, 200);
  return { id, name: text(user.name, 200) ?? email ?? "Signed in", ...(email ? { email } : {}), ...(image !== undefined && /^https:\/\//.test(image) ? { image } : {}) };
}

const readToken = (body: unknown): string | undefined => text((body as { token?: unknown } | null | undefined)?.token, 2048);
