import { createServer, request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppAuth, AuthRefused, providersOf, readAuthConfig, readIdToken, type AuthConfig, type StoredSession } from "./appAuth.ts";

// A stand-in for Google's and GitHub's endpoints: the routes appAuth.ts calls, each answering what the real service would.
interface Fake {
  readonly url: string;
  readonly calls: Array<{ method: string; path: string; body: string; authorization?: string }>;
  /** Google: the id token it issues (its claims), and whether a refresh token is still good. */
  googleNonce: () => string | undefined;
  googleRefreshGood: boolean;
  /** Google's refresh grant answers an ID token too, as it does with the openid scope. */
  googleRefreshIdToken: boolean;
  /** GitHub: pending answers to the device-flow poll, in order, and the user behind the token. */
  githubPolls: Array<Record<string, unknown>>;
  githubUser: Record<string, unknown>;
  githubTokenGood: boolean;
  setNonce: (nonce: string) => void;
  close: () => Promise<void>;
}

const ID_CLAIMS = { sub: "g-1", iss: "https://accounts.google.com", aud: "client-1.apps.googleusercontent.com", email: "ada@example.com", name: "Ada Lovelace", picture: "https://lh3.example.com/ada.png", exp: Math.floor(Date.now() / 1000) + 3600 };

async function fakeProviders(): Promise<Fake> {
  const fake = { calls: [], googleRefreshGood: true, googleRefreshIdToken: true, githubPolls: [], githubUser: { id: 42, login: "ada", name: "Ada Lovelace", email: "ada@example.com", avatar_url: "https://avatars.example.com/42" }, githubTokenGood: true } as unknown as Fake;
  let nonce: string | undefined;
  fake.googleNonce = () => nonce;
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0]!;
      fake.calls.push({ method: req.method ?? "", path, body, ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}) });
      const json = (status: number, value: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(value));
      };
      if (path === "/token" && req.method === "POST") {
        const params = new URLSearchParams(body);
        if (params.get("grant_type") === "authorization_code") {
          if (params.get("code") !== "good-code") return json(400, { error: "invalid_grant" });
          // PKCE: the verifier must match the challenge sent to Google, which the test checks separately.
          const idClaims = { ...ID_CLAIMS, nonce };
          const idToken = `h.${Buffer.from(JSON.stringify(idClaims)).toString("base64url")}.s`;
          return json(200, { refresh_token: "refresh-1", id_token: idToken, access_token: "a" });
        }
        if (params.get("grant_type") === "refresh_token") {
          if (!fake.googleRefreshGood) return json(400, { error: "invalid_grant" });
          const refreshed = fake.googleRefreshIdToken ? { id_token: `h.${Buffer.from(JSON.stringify(ID_CLAIMS)).toString("base64url")}.s` } : {};
          return json(200, { access_token: "a2", ...refreshed });
        }
        return json(400, { error: "unsupported_grant_type" });
      }
      if (path === "/revoke") return json(200, {});
      if (path === "/device/code") return json(200, { device_code: "dev-1", user_code: "WDJB-MJHT", verification_uri: "https://github.com/login/device", interval: 1 });
      if (path === "/gh/token") return json(200, fake.githubPolls.shift() ?? { error: "authorization_pending" });
      if (path === "/user") {
        if (!fake.githubTokenGood) return json(401, { message: "Bad credentials" });
        return json(200, fake.githubUser);
      }
      json(404, {});
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(fake, { url: base, setNonce: (n: string) => (nonce = n), close: () => new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); }) });
  return fake;
}

const GOOGLE: AuthConfig = { google: { client_id: "client-1.apps.googleusercontent.com", client_secret: "secret-1" } };
const GITHUB: AuthConfig = { github: { client_id: "gh-client" } };

function memoryStorage() {
  const box: { session: StoredSession | undefined } = { session: undefined };
  return { box, storage: { load: async () => box.session, save: async (s: StoredSession | undefined) => void (box.session = s) } };
}

/** The browser follows Google's redirect back to the app's loopback address with the code and state. */
async function comeBack(loginUrl: string, params: Record<string, string>, host?: string): Promise<{ status: number; body: string }> {
  const login = new URL(loginUrl);
  const back = new URL(login.searchParams.get("redirect_uri")!);
  back.search = new URLSearchParams({ state: login.searchParams.get("state")!, ...params }).toString();
  return new Promise((resolve, reject) => {
    const req = httpRequest(back, { headers: host ? { host } : {} }, (res) => {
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
afterEach(async () => {
  auth?.dispose();
  auth = undefined;
  await fake?.close();
});

describe("with no sign-in set up", () => {
  it("asks for nothing and can start nothing", async () => {
    const { storage } = memoryStorage();
    auth = new AppAuth({ config: {}, storage });
    await auth.start();
    expect(auth.status()).toEqual({ configured: false, required: false, providers: [], signed_in: false });
    await expect(auth.begin("google")).rejects.toBeInstanceOf(AuthRefused);
  });

  it("reads the credentials file, and a Google client without its secret is not a sign-in", () => {
    expect(providersOf({ google: { client_id: "x", client_secret: "" } })).toEqual([]);
    expect(providersOf({ github: { client_id: "gh" }, google: { client_id: "x", client_secret: "y" } })).toEqual(["github", "google"]);
    expect(readAuthConfig(undefined)).toEqual({});
    expect(readAuthConfig("/no/such/file.json")).toEqual({});
  });
});

describe("Google: the desktop loopback flow", () => {
  it("opens Google with PKCE and a nonce, takes the code the browser brings back, and signs in", async () => {
    fake = await fakeProviders();
    const { storage, box } = memoryStorage();
    auth = new AppAuth({ config: GOOGLE, storage, urls: { googleAuth: `${fake.url}/auth`, googleToken: `${fake.url}/token`, googleRevoke: `${fake.url}/revoke` } });
    const waiting = await auth.begin("google");
    expect(waiting.pending?.provider).toBe("google");
    const login = new URL(waiting.pending!.url);
    expect(login.searchParams.get("client_id")).toBe(GOOGLE.google!.client_id);
    expect(login.searchParams.get("code_challenge_method")).toBe("S256");
    expect(login.searchParams.get("code_challenge")!.length).toBeGreaterThan(40);
    expect(login.searchParams.get("redirect_uri")).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    fake.setNonce(login.searchParams.get("nonce")!);

    const back = await comeBack(waiting.pending!.url, { code: "good-code" });
    expect(back.status).toBe(200);
    expect(back.body).toContain("You're signed in");
    expect(auth.status()).toMatchObject({ signed_in: true, user: { name: "Ada Lovelace", email: "ada@example.com" } });
    expect(box.session).toMatchObject({ provider: "google", credential: "refresh-1" });
    // The client secret is sent only to Google's token endpoint, and the status never carries a credential.
    expect(JSON.stringify(auth.status())).not.toContain("refresh-1");
    expect(JSON.stringify(auth.status())).not.toContain("secret-1");
    const exchange = fake.calls.find((c) => c.path === "/token" && c.body.includes("authorization_code"));
    expect(new URLSearchParams(exchange!.body).get("code_verifier")).toBeTruthy();
  });

  it("refuses a browser that brings the wrong state, and spends no code", async () => {
    fake = await fakeProviders();
    const { storage } = memoryStorage();
    auth = new AppAuth({ config: GOOGLE, storage, urls: { googleAuth: `${fake.url}/auth`, googleToken: `${fake.url}/token` } });
    const waiting = await auth.begin("google");
    const login = new URL(waiting.pending!.url);
    const wrong = await new Promise<number>((resolve, reject) => {
      httpRequest(`${login.searchParams.get("redirect_uri")}/?code=good-code&state=forged`, (res) => (res.resume(), resolve(res.statusCode ?? 0))).on("error", reject).end();
    });
    expect(wrong).toBe(400);
    expect(auth.status().signed_in).toBe(false);
    expect(fake.calls.some((c) => c.body.includes("authorization_code"))).toBe(false);
  });

  it("refuses a request whose Host is not the loopback address (a web page aiming at it)", async () => {
    fake = await fakeProviders();
    const { storage } = memoryStorage();
    auth = new AppAuth({ config: GOOGLE, storage, urls: { googleAuth: `${fake.url}/auth`, googleToken: `${fake.url}/token` } });
    const waiting = await auth.begin("google");
    const back = await comeBack(waiting.pending!.url, { code: "good-code" }, "evil.example.com");
    expect(back.status).toBe(400);
    expect(auth.status().signed_in).toBe(false);
  });

  it("says so when the person cancels at Google", async () => {
    fake = await fakeProviders();
    const { storage } = memoryStorage();
    auth = new AppAuth({ config: GOOGLE, storage, urls: { googleAuth: `${fake.url}/auth`, googleToken: `${fake.url}/token` } });
    const waiting = await auth.begin("google");
    const back = await comeBack(waiting.pending!.url, { error: "access_denied" });
    expect(back.status).toBe(400);
    expect(auth.status()).toMatchObject({ signed_in: false, error: "That sign-in was cancelled. Try again." });
  });

  it("a code Google does not exchange signs nobody in", async () => {
    fake = await fakeProviders();
    const { storage } = memoryStorage();
    auth = new AppAuth({ config: GOOGLE, storage, urls: { googleAuth: `${fake.url}/auth`, googleToken: `${fake.url}/token` } });
    const waiting = await auth.begin("google");
    const back = await comeBack(waiting.pending!.url, { code: "never-issued" });
    expect(back.status).toBe(502);
    expect(auth.status()).toMatchObject({ signed_in: false, error: expect.stringContaining("couldn't finish") });
  });

  it("rejects an id token whose nonce, audience or issuer is not ours", () => {
    const token = (claims: Record<string, unknown>) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
    const now = Date.now();
    expect(readIdToken(token({ ...ID_CLAIMS, nonce: "n1" }), ID_CLAIMS.aud, "n1", now)).toMatchObject({ id: "g-1" });
    expect(readIdToken(token({ ...ID_CLAIMS, nonce: "other" }), ID_CLAIMS.aud, "n1", now)).toBeUndefined();
    expect(readIdToken(token({ ...ID_CLAIMS, nonce: "n1", aud: "someone-else" }), ID_CLAIMS.aud, "n1", now)).toBeUndefined();
    expect(readIdToken(token({ ...ID_CLAIMS, nonce: "n1", iss: "https://evil.example" }), ID_CLAIMS.aud, "n1", now)).toBeUndefined();
    expect(readIdToken(token({ ...ID_CLAIMS, nonce: "n1", exp: 1 }), ID_CLAIMS.aud, "n1", now)).toBeUndefined();
  });

  it("checks the kept Google sign-in with its refresh token: a Google that says no ends it, with the reason", async () => {
    fake = await fakeProviders();
    const { storage, box } = memoryStorage();
    box.session = { provider: "google", credential: "refresh-1", user: { id: "g-1", name: "Ada" }, verifiedAt: new Date().toISOString() };
    auth = new AppAuth({ config: GOOGLE, storage, urls: { googleToken: `${fake.url}/token` } });
    await auth.start();
    expect(auth.status().signed_in).toBe(true);
    fake.googleRefreshGood = false;
    await auth.check();
    expect(auth.status()).toMatchObject({ signed_in: false, error: "Your sign-in ended. Sign in again." });
    expect(box.session).toBeUndefined();
  });

  it("signs out here and revokes the Google credential", async () => {
    fake = await fakeProviders();
    const { storage, box } = memoryStorage();
    box.session = { provider: "google", credential: "refresh-1", user: { id: "g-1", name: "Ada" }, verifiedAt: new Date().toISOString() };
    auth = new AppAuth({ config: GOOGLE, storage, urls: { googleRevoke: `${fake.url}/revoke`, googleToken: `${fake.url}/token` } });
    await auth.start();
    expect((await auth.signOut()).signed_in).toBe(false);
    expect(box.session).toBeUndefined();
    expect(fake.calls.some((c) => c.path === "/revoke")).toBe(true);
  });
});

describe("GitHub: the device flow", () => {
  it("shows the code to enter, polls until GitHub says yes, and signs in", async () => {
    fake = await fakeProviders();
    fake.githubPolls.push({ error: "authorization_pending" }, { access_token: "gho_token" });
    const { storage, box } = memoryStorage();
    auth = new AppAuth({ config: GITHUB, storage, githubPollMs: 20, urls: { githubDeviceCode: `${fake.url}/device/code`, githubToken: `${fake.url}/gh/token`, githubApi: fake.url } });
    const waiting = await auth.begin("github");
    expect(waiting.pending).toMatchObject({ provider: "github", url: "https://github.com/login/device", code: "WDJB-MJHT" });
    await new Promise((r) => setTimeout(r, 400));
    expect(auth.status()).toMatchObject({ signed_in: true, user: { name: "Ada Lovelace", email: "ada@example.com" } });
    expect(auth.status().pending).toBeUndefined();
    expect(box.session).toMatchObject({ provider: "github", credential: "gho_token" });
    expect(JSON.stringify(auth.status())).not.toContain("gho_token");
  });

  it("stops when the person refuses at GitHub, and says so", async () => {
    fake = await fakeProviders();
    fake.githubPolls.push({ error: "access_denied" });
    const { storage } = memoryStorage();
    auth = new AppAuth({ config: GITHUB, storage, githubPollMs: 20, urls: { githubDeviceCode: `${fake.url}/device/code`, githubToken: `${fake.url}/gh/token`, githubApi: fake.url } });
    await auth.begin("github");
    await new Promise((r) => setTimeout(r, 300));
    expect(auth.status()).toMatchObject({ signed_in: false, error: "That sign-in was cancelled. Try again." });
    expect(auth.status().pending).toBeUndefined();
  });

  it("gives up after its time, and a cancelled one stops polling", async () => {
    fake = await fakeProviders();
    const { storage } = memoryStorage();
    auth = new AppAuth({ config: GITHUB, storage, githubPollMs: 20, waitMs: 60, urls: { githubDeviceCode: `${fake.url}/device/code`, githubToken: `${fake.url}/gh/token`, githubApi: fake.url } });
    await auth.begin("github");
    await new Promise((r) => setTimeout(r, 200));
    expect(auth.status().error).toContain("took too long");
    await auth.begin("github");
    auth.cancel();
    const polls = fake.calls.filter((c) => c.path === "/gh/token").length;
    await new Promise((r) => setTimeout(r, 120));
    expect(fake.calls.filter((c) => c.path === "/gh/token").length).toBe(polls);
  });

  it("checks the kept GitHub sign-in: a token GitHub no longer accepts ends it", async () => {
    fake = await fakeProviders();
    fake.githubTokenGood = false;
    const { storage, box } = memoryStorage();
    box.session = { provider: "github", credential: "gho_old", user: { id: "42", name: "Ada" }, verifiedAt: new Date().toISOString() };
    auth = new AppAuth({ config: GITHUB, storage, urls: { githubApi: fake.url } });
    await auth.start();
    expect(auth.status()).toMatchObject({ signed_in: false, error: "Your sign-in ended. Sign in again." });
    expect(box.session).toBeUndefined();
  });

  it("a kept sign-in for a way no longer set up is dropped", async () => {
    const { storage, box } = memoryStorage();
    box.session = { provider: "google", credential: "r", user: { id: "g", name: "Ada" }, verifiedAt: new Date().toISOString() };
    auth = new AppAuth({ config: GITHUB, storage });
    await auth.start();
    expect(auth.status().signed_in).toBe(false);
  });

  it("refuses a way that is not set up, with what to do", async () => {
    const { storage } = memoryStorage();
    auth = new AppAuth({ config: GITHUB, storage });
    await expect(auth.begin("google")).rejects.toMatchObject({ reason: "not_configured" });
    await expect(auth.begin("facebook")).rejects.toMatchObject({ reason: "invalid_provider" });
  });
});

describe("GitHub: the notifications permission, asked for later", () => {
  const urls = () => ({ githubDeviceCode: `${fake.url}/device/code`, githubToken: `${fake.url}/gh/token`, githubApi: fake.url });
  const deviceScopes = () => fake.calls.filter((c) => c.path === "/device/code").map((c) => new URLSearchParams(c.body).get("scope"));
  const signedIn = async () => {
    fake = await fakeProviders();
    fake.githubTokenGood = true;
    fake.githubPolls.push({ access_token: "gho_login" });
    const { storage, box } = memoryStorage();
    auth = new AppAuth({ config: GITHUB, storage, githubPollMs: 20, urls: urls() });
    await auth.begin("github");
    await new Promise((r) => setTimeout(r, 300));
    expect(auth.status().signed_in).toBe(true);
    return box;
  };

  it("the sign-in asks for who the person is, and not for notifications", async () => {
    await signedIn();
    expect(deviceScopes()).toEqual(["read:user user:email"]);
    expect(auth!.notificationsToken()).toBeUndefined();
  });

  it("asks for notifications on their own, shows the code, and keeps the token beside the sign-in", async () => {
    const box = await signedIn();
    fake.githubPolls.push({ error: "authorization_pending" }, { access_token: "gho_notifications" });
    const waiting = await auth!.beginNotifications();
    expect(waiting.pending).toMatchObject({ provider: "github", code: "WDJB-MJHT" });
    expect(deviceScopes()).toEqual(["read:user user:email", "notifications"]);
    await new Promise((r) => setTimeout(r, 400));
    expect(auth!.notificationsToken()).toBe("gho_notifications");
    // The sign-in itself is untouched, and the token is held, never shown in the status.
    expect(box.session).toMatchObject({ provider: "github", credential: "gho_login", notifications: { credential: "gho_notifications" } });
    expect(JSON.stringify(auth!.status())).not.toContain("gho_");
  });

  it("asking again while it waits, or once it is granted, starts no second sign-in", async () => {
    await signedIn();
    fake.githubPolls.push({ error: "authorization_pending" }, { error: "authorization_pending" }, { access_token: "gho_notifications" });
    await auth!.beginNotifications();
    await auth!.beginNotifications();
    expect(deviceScopes()).toEqual(["read:user user:email", "notifications"]);
    await new Promise((r) => setTimeout(r, 500));
    await auth!.beginNotifications();
    expect(deviceScopes()).toEqual(["read:user user:email", "notifications"]);
  });

  it("needs a GitHub sign-in first", async () => {
    fake = await fakeProviders();
    const { storage } = memoryStorage();
    auth = new AppAuth({ config: GITHUB, storage, githubPollMs: 20, urls: urls() });
    await expect(auth.beginNotifications()).rejects.toMatchObject({ message: "Sign in with GitHub first." });
  });

  it("signing out clears the notifications token too", async () => {
    const box = await signedIn();
    fake.githubPolls.push({ access_token: "gho_notifications" });
    await auth!.beginNotifications();
    await new Promise((r) => setTimeout(r, 300));
    expect(auth!.notificationsToken()).toBe("gho_notifications");
    await auth!.signOut();
    expect(auth!.notificationsToken()).toBeUndefined();
    expect(box.session).toBeUndefined();
  });
});

describe("the GitHub token the sign-in hands out", () => {
  beforeEach(async () => {
    fake = await fakeProviders();
  });
  it("a token that runs out within a minute is refreshed first, and the new refresh token is kept", async () => {
    fake.githubPolls.push({ access_token: "gho_refreshed", refresh_token: "r2", expires_in: 28800 });
    const { storage, box } = memoryStorage();
    box.session = {
      provider: "github",
      credential: "gho_old",
      user: { id: "42", name: "Ada Lovelace" },
      verifiedAt: new Date().toISOString(),
      refresh: "r1",
      expiresAt: new Date(Date.now() + 1_000).toISOString(),
    };
    auth = new AppAuth({ config: GITHUB, storage, urls: { githubToken: `${fake.url}/gh/token` } });
    await auth.load();
    expect(await auth.githubAccessToken()).toBe("gho_refreshed");
    expect(box.session).toMatchObject({ credential: "gho_refreshed", refresh: "r2" });
  });

  it("a token that is still fresh is handed out as it is, with no refresh", async () => {
    const { storage, box } = memoryStorage();
    box.session = {
      provider: "github",
      credential: "gho_fresh",
      user: { id: "42", name: "Ada Lovelace" },
      verifiedAt: new Date().toISOString(),
      refresh: "r1",
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    };
    auth = new AppAuth({ config: GITHUB, storage, urls: { githubToken: `${fake.url}/gh/token` } });
    await auth.load();
    expect(await auth.githubAccessToken()).toBe("gho_fresh");
    expect(fake.calls.filter((c) => c.path === "/gh/token")).toHaveLength(0);
  });
});

describe("the registry: each sign-in is registered with the website, in the background", () => {
  interface Report {
    readonly provider: string;
    readonly token: string;
    readonly force: boolean;
  }
  const recorder = (reject = false) => {
    const reports: Report[] = [];
    const registry = {
      report: (provider: "github" | "google", token: string, options: { force: boolean }) => {
        reports.push({ provider, token, force: options.force });
        return reject ? Promise.reject(new Error("registry down")) : Promise.resolve();
      },
    };
    return { reports, registry };
  };
  const googleLogin = async (registry: { report: (...args: never[]) => Promise<void> }, storage: ReturnType<typeof memoryStorage>["storage"]) => {
    const urls = { googleAuth: `${fake.url}/auth`, googleToken: `${fake.url}/token`, googleRevoke: `${fake.url}/revoke` };
    auth = new AppAuth({ config: GOOGLE, storage, urls, registry: registry as never });
    const waiting = await auth.begin("google");
    fake.setNonce(new URL(waiting.pending!.url).searchParams.get("nonce")!);
    return comeBack(waiting.pending!.url, { code: "good-code" });
  };
  const githubLogin = async (registry: { report: (...args: never[]) => Promise<void> }, storage: ReturnType<typeof memoryStorage>["storage"]) => {
    fake.githubPolls.push({ access_token: "gho_token" });
    auth = new AppAuth({ config: GITHUB, storage, githubPollMs: 20, registry: registry as never, urls: { githubDeviceCode: `${fake.url}/device/code`, githubToken: `${fake.url}/gh/token`, githubApi: fake.url } });
    await auth.begin("github");
    await new Promise((r) => setTimeout(r, 300));
  };

  beforeEach(async () => {
    fake = await fakeProviders();
  });

  it("a new Google sign-in reports once, forced, with the ID token from the code exchange, and keeps no ID token", async () => {
    const { reports, registry } = recorder();
    const { storage, box } = memoryStorage();
    const back = await googleLogin(registry, storage);
    expect(back.status).toBe(200);
    expect(auth!.status().signed_in).toBe(true);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ provider: "google", force: true });
    expect(reports[0]!.token.split(".")[1]).toBeTruthy();
    expect(JSON.parse(Buffer.from(reports[0]!.token.split(".")[1]!, "base64url").toString()).sub).toBe("g-1");
    expect(JSON.stringify(box.session)).not.toContain(reports[0]!.token);
  });

  it("a new GitHub sign-in reports once, forced, with the access token, and keeps it only as the session", async () => {
    const { reports, registry } = recorder();
    const { storage, box } = memoryStorage();
    await githubLogin(registry, storage);
    expect(auth!.status().signed_in).toBe(true);
    expect(reports).toEqual([{ provider: "github", token: "gho_token", force: true }]);
    expect(box.session).toMatchObject({ provider: "github", credential: "gho_token" });
  });

  it("a startup check of a kept Google sign-in reports once, not forced, with the refresh grant's ID token", async () => {
    const { reports, registry } = recorder();
    const { storage, box } = memoryStorage();
    box.session = { provider: "google", credential: "refresh-1", user: { id: "g-1", name: "Ada" }, verifiedAt: new Date().toISOString() };
    auth = new AppAuth({ config: GOOGLE, storage, urls: { googleToken: `${fake.url}/token` }, registry });
    await auth.start();
    await new Promise((r) => setTimeout(r, 20));
    expect(auth.status().signed_in).toBe(true);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ provider: "google", force: false });
    expect(JSON.stringify(box.session)).not.toContain(reports[0]!.token);
  });

  it("a Google check that brings no ID token reports nothing", async () => {
    fake.googleRefreshIdToken = false;
    const { reports, registry } = recorder();
    const { storage, box } = memoryStorage();
    box.session = { provider: "google", credential: "refresh-1", user: { id: "g-1", name: "Ada" }, verifiedAt: new Date().toISOString() };
    auth = new AppAuth({ config: GOOGLE, storage, urls: { googleToken: `${fake.url}/token` }, registry });
    await auth.start();
    expect(auth.status().signed_in).toBe(true);
    expect(reports).toHaveLength(0);
  });

  it("a startup check of a kept GitHub sign-in reports once, not forced, with the kept access token", async () => {
    const { reports, registry } = recorder();
    const { storage, box } = memoryStorage();
    box.session = { provider: "github", credential: "gho_old", user: { id: "42", name: "Ada" }, verifiedAt: new Date().toISOString() };
    auth = new AppAuth({ config: GITHUB, storage, urls: { githubApi: fake.url }, registry });
    await auth.start();
    await new Promise((r) => setTimeout(r, 20));
    expect(auth.status().signed_in).toBe(true);
    expect(reports).toEqual([{ provider: "github", token: "gho_old", force: false }]);
  });

  it("a failing registry does not break a Google or a GitHub sign-in", async () => {
    const { storage: googleStorage } = memoryStorage();
    const { reports, registry } = recorder(true);
    const back = await googleLogin(registry, googleStorage);
    expect(back.status).toBe(200);
    expect(auth!.status()).toMatchObject({ signed_in: true, user: { name: "Ada Lovelace" } });
    expect(reports).toHaveLength(1);

    const throwing = { report: () => { throw new Error("sync boom"); } };
    const { storage: githubStorage } = memoryStorage();
    await githubLogin(throwing as never, githubStorage);
    expect(auth!.status()).toMatchObject({ signed_in: true, user: { name: "Ada Lovelace" } });
  });

  it("signing out reports nothing", async () => {
    const { reports, registry } = recorder();
    const { storage, box } = memoryStorage();
    box.session = { provider: "google", credential: "refresh-1", user: { id: "g-1", name: "Ada" }, verifiedAt: new Date().toISOString() };
    auth = new AppAuth({ config: GOOGLE, storage, urls: { googleRevoke: `${fake.url}/revoke`, googleToken: `${fake.url}/token` }, registry });
    await auth.start();
    reports.length = 0;
    await auth.signOut();
    expect(reports).toHaveLength(0);
  });
});
