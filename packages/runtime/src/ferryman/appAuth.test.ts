import { createServer, request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppAuth, AuthRefused, readUser, type StoredSession } from "./appAuth.ts";

// A stand-in for the Better Auth server the app signs in to: the four routes appAuth.ts asks of it.
interface Fake {
  readonly url: string;
  readonly calls: Array<{ method: string; path: string; authorization?: string; body?: string }>;
  /** Codes the server has issued, each good once, to the token it exchanges for. */
  readonly codes: Map<string, string>;
  /** Tokens the server holds a session for, to the user. */
  readonly sessions: Map<string, { id: string; name: string; email: string; image: string }>;
  down: boolean;
  close: () => Promise<void>;
}

async function fakeServer(): Promise<Fake> {
  const calls: Fake["calls"] = [];
  const codes = new Map<string, string>();
  const sessions: Fake["sessions"] = new Map();
  const fake = { calls, codes, sessions, down: false } as Fake;
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0]!;
      calls.push({ method: req.method ?? "", path, ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}), ...(body ? { body } : {}) });
      const json = (status: number, value: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(value));
      };
      if (fake.down) return void req.socket.destroy();
      if (path === "/desktop/exchange" && req.method === "POST") {
        const code = (JSON.parse(body || "{}") as { code?: string }).code ?? "";
        const token = codes.get(code);
        if (token === undefined) return json(400, { error: "bad code" });
        codes.delete(code);
        return json(200, { token });
      }
      if (path === "/api/auth/get-session") {
        const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
        const user = sessions.get(token);
        return user === undefined ? json(200, null) : json(200, { user, session: { token } });
      }
      if (path === "/api/auth/sign-out") {
        sessions.delete((req.headers.authorization ?? "").replace(/^Bearer /, ""));
        return json(200, { success: true });
      }
      json(404, {});
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  Object.assign(fake, { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); }) });
  return fake;
}

const USER = { id: "u1", name: "Ada Lovelace", email: "ada@example.com", image: "https://avatars.example.com/ada.png" };

function memoryStorage() {
  const box: { session: StoredSession | undefined } = { session: undefined };
  return { box, storage: { load: async () => box.session, save: async (s: StoredSession | undefined) => void (box.session = s) } };
}

/** What a browser does when the server redirects it back to the app: one GET on the loopback address. */
async function comeBack(loginUrl: string, params: Record<string, string>, host?: string): Promise<{ status: number; body: string }> {
  const login = new URL(loginUrl);
  const target = new URL(`http://127.0.0.1:${login.searchParams.get("port")}/callback`);
  target.search = new URLSearchParams({ state: login.searchParams.get("state")!, ...params }).toString();
  return new Promise((resolve, reject) => {
    const req = httpRequest(target, { headers: host ? { host } : {} }, (res) => {
      let body = "";
      res.on("data", (d) => (body += d));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

let fake: Fake;
let auth: AppAuth | undefined;
beforeEach(async () => {
  fake = await fakeServer();
});
afterEach(async () => {
  auth?.dispose();
  auth = undefined;
  await fake.close();
});

describe("with no sign-in server", () => {
  it("asks for nothing: no login is required and none can start", async () => {
    const { storage } = memoryStorage();
    auth = new AppAuth({ url: undefined, storage });
    await auth.start();
    expect(auth.status()).toEqual({ configured: false, required: false, signed_in: false });
    await expect(auth.begin("github")).rejects.toBeInstanceOf(AuthRefused);
  });

  it("does not take an http server that is not on this computer", () => {
    const { storage } = memoryStorage();
    expect(new AppAuth({ url: "http://auth.example.com", storage }).status().configured).toBe(false);
    expect(new AppAuth({ url: "https://auth.example.com", storage }).status().configured).toBe(true);
    expect(new AppAuth({ url: "not a url", storage }).status().configured).toBe(false);
  });
});

describe("signing in", () => {
  it("opens the server's login for GitHub, takes the code the browser brings back, and signs in", async () => {
    const { storage, box } = memoryStorage();
    auth = new AppAuth({ url: fake.url, storage });
    const waiting = await auth.begin("github");
    expect(waiting).toMatchObject({ configured: true, required: true, signed_in: false });
    const login = new URL(waiting.pending!.url);
    expect(`${login.origin}${login.pathname}`).toBe(`${fake.url}/desktop/login`);
    expect(login.searchParams.get("provider")).toBe("github");
    expect(login.searchParams.get("port")).toMatch(/^\d+$/);
    expect(login.searchParams.get("state")!.length).toBeGreaterThan(20);

    fake.codes.set("one-time-code", "session-token-1");
    fake.sessions.set("session-token-1", USER);
    const back = await comeBack(waiting.pending!.url, { code: "one-time-code" });
    expect(back.status).toBe(200);
    expect(back.body).toContain("You're signed in");

    const status = auth.status();
    expect(status).toMatchObject({ signed_in: true, user: { id: "u1", name: "Ada Lovelace", email: "ada@example.com" } });
    expect(status.pending).toBeUndefined();
    expect(box.session?.token).toBe("session-token-1");
    // The token reaches the server only as a bearer header, never in a URL, and never in the status.
    expect(JSON.stringify(status)).not.toContain("session-token-1");
    expect(fake.calls.every((c) => !c.path.includes("session-token-1"))).toBe(true);
    expect(fake.calls.map((c) => `${c.method} ${c.path}`)).toEqual(["POST /desktop/exchange", "GET /api/auth/get-session"]);
    // The code was good once.
    expect(fake.codes.has("one-time-code")).toBe(false);
  });

  it("takes Google too, and nothing else", async () => {
    const { storage } = memoryStorage();
    auth = new AppAuth({ url: fake.url, storage });
    expect(new URL((await auth.begin("google")).pending!.url).searchParams.get("provider")).toBe("google");
    await expect(auth.begin("facebook")).rejects.toMatchObject({ reason: "invalid_provider" });
  });

  it("closes the loopback address after the browser has been and gone", async () => {
    const { storage } = memoryStorage();
    auth = new AppAuth({ url: fake.url, storage });
    const waiting = await auth.begin("github");
    fake.codes.set("c", "t");
    fake.sessions.set("t", USER);
    await comeBack(waiting.pending!.url, { code: "c" });
    await expect(comeBack(waiting.pending!.url, { code: "c" })).rejects.toThrow();
  });

  it("refuses a browser that brings the wrong state, and signs nobody in", async () => {
    const { storage } = memoryStorage();
    auth = new AppAuth({ url: fake.url, storage });
    const waiting = await auth.begin("github");
    fake.codes.set("c", "t");
    fake.sessions.set("t", USER);
    const login = new URL(waiting.pending!.url);
    const wrong = await new Promise<number>((resolve, reject) => {
      httpRequest(`http://127.0.0.1:${login.searchParams.get("port")}/callback?code=c&state=forged`, (res) => (res.resume(), resolve(res.statusCode ?? 0))).on("error", reject).end();
    });
    expect(wrong).toBe(400);
    expect(auth.status().signed_in).toBe(false);
    expect(auth.status().error).toContain("didn't finish");
    // The code was never spent.
    expect(fake.codes.has("c")).toBe(true);
  });

  it("refuses a request whose Host is not the loopback address (a web page aiming at it)", async () => {
    const { storage } = memoryStorage();
    auth = new AppAuth({ url: fake.url, storage });
    const waiting = await auth.begin("github");
    fake.codes.set("c", "t");
    fake.sessions.set("t", USER);
    const back = await comeBack(waiting.pending!.url, { code: "c" }, "evil.example.com");
    expect(back.status).toBe(400);
    expect(auth.status().signed_in).toBe(false);
    expect(fake.codes.has("c")).toBe(true);
  });

  it("says so when the person cancels at GitHub or Google", async () => {
    const { storage } = memoryStorage();
    auth = new AppAuth({ url: fake.url, storage });
    const waiting = await auth.begin("google");
    const back = await comeBack(waiting.pending!.url, { error: "access_denied" });
    expect(back.status).toBe(400);
    expect(auth.status()).toMatchObject({ signed_in: false, error: "That sign-in was cancelled. Try again." });
  });

  it("says so when the code does not exchange, and signs nobody in", async () => {
    const { storage } = memoryStorage();
    auth = new AppAuth({ url: fake.url, storage });
    const waiting = await auth.begin("github");
    const back = await comeBack(waiting.pending!.url, { code: "never-issued" });
    expect(back.status).toBe(502);
    expect(auth.status()).toMatchObject({ signed_in: false, error: expect.stringContaining("couldn't finish signing you in") });
  });

  it("gives up a sign-in that waits too long, and one the person cancels", async () => {
    const { storage } = memoryStorage();
    auth = new AppAuth({ url: fake.url, storage, waitMs: 40 });
    const waiting = await auth.begin("github");
    await new Promise((r) => setTimeout(r, 120));
    expect(auth.status().pending).toBeUndefined();
    expect(auth.status().error).toContain("took too long");
    await expect(comeBack(waiting.pending!.url, { code: "c" })).rejects.toThrow();

    const second = await auth.begin("github");
    auth.cancel();
    expect(auth.status().pending).toBeUndefined();
    await expect(comeBack(second.pending!.url, { code: "c" })).rejects.toThrow();
  });
});

describe("a session that was kept", () => {
  const kept = (now: number): StoredSession => ({ token: "tok", user: { id: "u1", name: "Ada" }, verifiedAt: new Date(now).toISOString() });

  it("is checked with the server on start, and stands while the server says it does", async () => {
    const { storage, box } = memoryStorage();
    box.session = kept(Date.now() - 1000);
    fake.sessions.set("tok", USER);
    auth = new AppAuth({ url: fake.url, storage });
    await auth.start();
    expect(auth.status()).toMatchObject({ signed_in: true, user: { name: "Ada Lovelace" } });
    expect(fake.calls[0]).toMatchObject({ method: "GET", path: "/api/auth/get-session", authorization: "Bearer tok" });
  });

  it("signs out when the server says the session ended, with the reason", async () => {
    const { storage, box } = memoryStorage();
    box.session = kept(Date.now());
    // The server has no session for the token: Better Auth answers null.
    auth = new AppAuth({ url: fake.url, storage });
    await auth.start();
    expect(auth.status()).toMatchObject({ signed_in: false, error: "Your sign-in ended. Sign in again." });
    expect(box.session).toBeUndefined();
  });

  it("stands while the server cannot be reached, for a while, so working offline is not a sign-out", async () => {
    const { storage, box } = memoryStorage();
    let now = Date.now();
    box.session = kept(now);
    auth = new AppAuth({ url: fake.url, storage, now: () => now, offlineGraceMs: 7 * 86_400_000 });
    fake.down = true;
    await auth.start();
    expect(auth.status().signed_in).toBe(true);
    now += 8 * 86_400_000;
    await auth.check();
    expect(auth.status()).toMatchObject({ signed_in: false, error: expect.stringContaining("couldn't check your sign-in") });
  });

  it("does not sign out on a server error: that is not an answer about the session", async () => {
    const { storage, box } = memoryStorage();
    box.session = kept(Date.now());
    const failing = (async () => new Response("boom", { status: 500 })) as unknown as typeof fetch;
    auth = new AppAuth({ url: fake.url, storage, fetch: failing });
    await auth.start();
    expect(auth.status().signed_in).toBe(true);
  });

  it("signs out here and at the server, and forgets the token", async () => {
    const { storage, box } = memoryStorage();
    box.session = kept(Date.now());
    fake.sessions.set("tok", USER);
    auth = new AppAuth({ url: fake.url, storage });
    await auth.start();
    expect((await auth.signOut()).signed_in).toBe(false);
    expect(box.session).toBeUndefined();
    expect(fake.sessions.has("tok")).toBe(false);
    expect(fake.calls.at(-1)).toMatchObject({ method: "POST", path: "/api/auth/sign-out", authorization: "Bearer tok" });
  });
});

describe("readUser", () => {
  it("reads Better Auth's session answer, keeps an https avatar only, and refuses what is not a session", () => {
    expect(readUser({ user: { id: "1", name: "Ada", email: "a@b.c", image: "https://x.test/a.png" } })).toEqual({ id: "1", name: "Ada", email: "a@b.c", image: "https://x.test/a.png" });
    expect(readUser({ user: { id: "1", email: "a@b.c", image: "http://x.test/a.png" } })).toEqual({ id: "1", name: "a@b.c", email: "a@b.c", image: undefined });
    expect(readUser(null)).toBeUndefined();
    expect(readUser({ user: {} })).toBeUndefined();
    expect(readUser("nope")).toBeUndefined();
  });
});
