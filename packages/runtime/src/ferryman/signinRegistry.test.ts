import { describe, expect, it } from "vitest";
import { makeSigninRegistry, REGISTER_EVERY_MS } from "./signinRegistry.ts";

const URL_ = "https://tryferryman.com/api/signins";
const TOKEN = "gho_SECRET_TOKEN_VALUE_123";
const ID_TOKEN = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJnLTEifQ.SECRET_SIGNATURE";

interface Call {
  url: string;
  init: RequestInit;
}

function fakeFetch(answer: (call: number) => Response | Error) {
  const calls: Call[] = [];
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const result = answer(calls.length);
    if (result instanceof Error) throw result;
    return result;
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

const ok = () => new Response(JSON.stringify({ registered: true, first: false }), { status: 201, headers: { "content-type": "application/json" } });
const status = (code: number, body: unknown = { error: "nope" }) => new Response(JSON.stringify(body), { status: code, headers: { "content-type": "application/json" } });

function setup(opts: { answer?: (call: number) => Response | Error; now?: number; url?: string; last?: string } = {}) {
  const { fetch, calls } = fakeFetch(opts.answer ?? (() => ok()));
  const logs: string[] = [];
  const box: { last: string | undefined; sets: string[] } = { last: opts.last, sets: [] };
  let clock = opts.now ?? Date.parse("2026-12-21T10:00:00.000Z");
  const registry = makeSigninRegistry({
    ...(opts.url ? { url: opts.url } : {}),
    fetch,
    now: () => clock,
    appVersion: "1.2.3",
    platform: "darwin-arm64",
    log: (line) => logs.push(line),
    lastSent: {
      get: async () => box.last,
      set: async (iso) => {
        box.sets.push(iso);
        box.last = iso;
      },
    },
  });
  return { registry, calls, logs, box, advance: (ms: number) => (clock += ms) };
}

describe("the sign-in registry", () => {
  it("posts the contract body for a GitHub sign-in, to the website's sign-in address, over HTTPS", async () => {
    const { registry, calls } = setup();
    await registry.report("github", TOKEN, { force: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(URL_);
    expect(calls[0]!.init.method).toBe("POST");
    expect(calls[0]!.init.redirect).toBe("error");
    expect(calls[0]!.init.headers).toMatchObject({ "content-type": "application/json", "user-agent": "ferryman-code-desktop" });
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ provider: "github", token: TOKEN, app_version: "1.2.3", platform: "darwin-arm64" });
  });

  it("posts a Google ID token as the google provider", async () => {
    const { registry, calls } = setup();
    await registry.report("google", ID_TOKEN, { force: true });
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ provider: "google", token: ID_TOKEN, app_version: "1.2.3", platform: "darwin-arm64" });
  });

  it("keeps app_version and platform within the contract's 40 characters", async () => {
    const { fetch, calls } = fakeFetch(() => ok());
    const registry = makeSigninRegistry({ fetch, appVersion: "v".repeat(60), platform: "p".repeat(60), log: () => undefined, lastSent: { get: async () => undefined, set: async () => undefined } });
    await registry.report("github", TOKEN, { force: true });
    const body = JSON.parse(String(calls[0]!.init.body)) as { app_version: string; platform: string };
    expect(body.app_version).toHaveLength(40);
    expect(body.platform).toHaveLength(40);
  });

  it("a forced report goes through even within the last 24 hours", async () => {
    const { registry, calls, box } = setup({ last: new Date(Date.parse("2026-12-21T09:00:00.000Z")).toISOString() });
    await registry.report("github", TOKEN, { force: true });
    expect(calls).toHaveLength(1);
    expect(box.sets).toHaveLength(1);
  });

  it("an unforced report within 24 hours of the last one does nothing", async () => {
    const { registry, calls, box } = setup({ last: "2026-12-21T09:00:00.000Z" });
    await registry.report("github", TOKEN, { force: false });
    expect(calls).toHaveLength(0);
    expect(box.sets).toHaveLength(0);
  });

  it("an unforced report goes once the 24 hours are up, or when nothing went before", async () => {
    const first = setup();
    await first.registry.report("github", TOKEN, { force: false });
    expect(first.calls).toHaveLength(1);

    const later = setup({ last: "2026-12-20T09:59:00.000Z" });
    await later.registry.report("github", TOKEN, { force: false });
    expect(later.calls).toHaveLength(1);
    expect(REGISTER_EVERY_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("records lastSent only after a 2xx", async () => {
    const good = setup();
    await good.registry.report("github", TOKEN, { force: true });
    expect(good.box.last).toBe("2026-12-21T10:00:00.000Z");

    for (const bad of [status(500), status(401), status(400), status(429), status(413), status(502), status(503)]) {
      const failing = setup({ answer: () => bad });
      await failing.registry.report("github", TOKEN, { force: true });
      expect(failing.calls).toHaveLength(1);
      expect(failing.box.sets).toHaveLength(0);
      expect(failing.box.last).toBeUndefined();
    }
  });

  it("does not retry a failed report: one attempt, then dropped with a log line", async () => {
    const failing = setup({ answer: () => status(500, { error: "The registry is down." }) });
    await failing.registry.report("google", ID_TOKEN, { force: true });
    expect(failing.calls).toHaveLength(1);
    expect(failing.logs.join("\n")).toContain("500");
    expect(failing.logs.join("\n")).toContain("The registry is down.");
  });

  it("never throws on a network error, a 500 or a 401", async () => {
    for (const answer of [() => new TypeError("fetch failed"), () => status(500), () => status(401, { error: "bad token" })]) {
      const { registry } = setup({ answer });
      await expect(registry.report("github", TOKEN, { force: true })).resolves.toBeUndefined();
    }
  });

  it("never throws when the store or the log fails", async () => {
    const { fetch } = fakeFetch(() => ok());
    const registry = makeSigninRegistry({
      fetch,
      appVersion: "1",
      platform: "x",
      log: () => {
        throw new Error("log broke");
      },
      lastSent: {
        get: async () => {
          throw new Error("store broke");
        },
        set: async () => {
          throw new Error("store broke");
        },
      },
    });
    await expect(registry.report("github", TOKEN, { force: false })).resolves.toBeUndefined();
  });

  it("never puts the token in any log line, on success or failure", async () => {
    const answers: Array<() => Response | Error> = [() => ok(), () => status(500), () => status(401, { error: "bad" }), () => new TypeError("socket hang up")];
    for (const answer of answers) {
      const { registry, logs } = setup({ answer });
      await registry.report("github", TOKEN, { force: true });
      await registry.report("google", ID_TOKEN, { force: true });
      expect(logs.length).toBeGreaterThan(0);
      for (const line of logs) {
        expect(line).not.toContain(TOKEN);
        expect(line).not.toContain("SECRET_SIGNATURE");
      }
    }
  });

  it("refuses a non-HTTPS address, and sends nothing", async () => {
    const { registry, calls, logs } = setup({ url: "http://tryferryman.com/api/signins" });
    await registry.report("github", TOKEN, { force: true });
    expect(calls).toHaveLength(0);
    expect(logs.join("\n")).toContain("HTTPS");
  });

  it("allows a loopback address over plain HTTP, for development and tests", async () => {
    const { registry, calls } = setup({ url: "http://127.0.0.1:4000/api/signins" });
    await registry.report("github", TOKEN, { force: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("http://127.0.0.1:4000/api/signins");
  });
});
