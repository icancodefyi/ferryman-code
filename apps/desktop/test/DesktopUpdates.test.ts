import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// electron's autoUpdater is Squirrel.Mac; electron-updater's runs the check and the download.
const fake = vi.hoisted(() => {
  const { EventEmitter } = require("node:events") as typeof import("node:events");
  const feeds: Record<string, { version: string; releaseNotes?: string }> = {};
  let feed = "";
  const updater = Object.assign(new EventEmitter(), {
    setFeedURL: vi.fn((options: { url: string }) => void (feed = options.url)),
    checkForUpdates: vi.fn(async () => {
      const latest = feeds[feed];
      if (latest) updater.emit("update-available", latest);
      else updater.emit("update-not-available", {});
    }),
    downloadUpdate: vi.fn(async (_token?: { cancelled: boolean }) => []),
    quitAndInstall: vi.fn(),
    autoInstallOnAppQuit: false,
    autoDownload: true,
    allowDowngrade: true,
    disableDifferentialDownload: false,
    logger: {} as unknown,
  });
  const home = (require("node:fs") as typeof import("node:fs")).mkdtempSync(
    (require("node:path") as typeof import("node:path")).join(
      (require("node:os") as typeof import("node:os")).tmpdir(),
      "ferryman-home-",
    ),
  );
  const app = Object.assign(new EventEmitter(), {
    getVersion: (): string => "0.1.0",
    getPath: (name: string): string => (name === "home" ? home : tmpdir()),
    quit: vi.fn(),
    isPackaged: true,
    runningUnderARM64Translation: false,
  });
  return { app, home, squirrel: new EventEmitter(), updater, feeds, feedNow: () => feed };
});
vi.mock("electron", () => ({ app: fake.app, autoUpdater: fake.squirrel }));
vi.mock("electron-updater", () => ({
  autoUpdater: fake.updater,
  CancellationToken: class {
    cancelled = false;
    cancel() {
      this.cancelled = true;
    }
  },
}));
const { redact, Updates, updateDisabledReason, CHANNEL_FILE, INSTALL_RECORD_FILE } =
  await import("../src/updates/DesktopUpdates.ts");
const { app, home, squirrel, updater, feeds } = fake;

const MAC = "https://tryferryman.com/updates/code/mac";
const WIN = "https://tryferryman.com/updates/code/win";

describe("update errors", () => {
  it("keep the first line and drop anything token-shaped", () => {
    const gho = `gho_${"a".repeat(36)}`;
    expect(
      redact(new Error(`HttpError: 404 for ${gho}\nheaders: {"authorization":"token ${gho}"}`)),
    ).toBe("HttpError: 404 for <token>");
    expect(redact(`authorization: Bearer github_pat_${"b".repeat(30)}`)).not.toContain(
      "github_pat_",
    );
    expect(redact("token=abc123 failed")).toBe("token=<redacted> failed");
  });
});

describe("why updates are off", () => {
  it("names development, the smoke test and a build with no feed", () => {
    expect(updateDisabledReason({ packaged: false, smoke: false, feed: MAC })).toMatch(
      /development/,
    );
    expect(updateDisabledReason({ packaged: true, smoke: true, feed: MAC })).toMatch(/smoke/);
    expect(updateDisabledReason({ packaged: true, smoke: false, feed: undefined })).toMatch(
      /no update feed/,
    );
    expect(updateDisabledReason({ packaged: true, smoke: false, feed: MAC })).toBeNull();
  });
});

describe("updates", () => {
  const resourcesPath = process.resourcesPath;
  const platform = process.platform;
  const onPlatform = (value: NodeJS.Platform) =>
    Object.defineProperty(process, "platform", { value, configurable: true });
  let version = "0.1.0";
  app.getVersion = () => version;
  const withFeed = (url: string) => {
    const resources = mkdtempSync(join(tmpdir(), "ferryman-updates-"));
    writeFileSync(join(resources, "app-update.yml"), `provider: generic\nurl: ${url}\n`);
    Object.defineProperty(process, "resourcesPath", { value: resources, configurable: true });
  };
  const fresh = (data = mkdtempSync(join(tmpdir(), "ferryman-updates-data-"))) => {
    const lines: string[] = [];
    const updates = new Updates((line) => lines.push(line), data);
    return { updates, data, lines };
  };
  beforeEach(() => {
    version = "0.1.0";
    app.getVersion = () => version;
    for (const key of Object.keys(feeds)) delete feeds[key];
    updater.removeAllListeners();
    squirrel.removeAllListeners();
    app.removeAllListeners();
    updater.checkForUpdates.mockClear();
    updater.downloadUpdate.mockClear();
    updater.quitAndInstall.mockClear();
    updater.setFeedURL.mockClear();
  });
  afterAll(() => {
    vi.useRealTimers();
    Object.defineProperty(process, "resourcesPath", { value: resourcesPath, configurable: true });
    onPlatform(platform);
  });

  it("on Windows keeps an installer the channel picked would not offer from installing at quit", async () => {
    onPlatform("win32");
    withFeed(WIN);
    const nightly = "https://tryferryman.com/updates/code/nightly/win";
    feeds[nightly] = { version: "0.2.1-nightly.20261109.7" };
    const { updates } = fresh();
    updates.start(false);
    await updates.setChannel("nightly");
    updater.emit("update-downloaded", { version: "0.2.1-nightly.20261109.7" });
    expect(updates.current).toMatchObject({ status: "ready" });
    // Back to Stable: the nightly installer stays on disk but never runs at quit.
    expect((await updates.setChannel("stable")).status).toBe("current");
    app.emit("quit");
    expect(updater.autoInstallOnAppQuit).toBe(false);
    // Picked again, Nightly offers it again.
    feeds[nightly] = { version: "0.2.1-nightly.20261109.7" };
    await updates.setChannel("nightly");
    app.emit("quit");
    expect(updater.autoInstallOnAppQuit).toBe(true);
  });

  it("on Windows offers a restart once electron-updater has the installer (NSIS has no Squirrel step), which runs silently and reopens the app", async () => {
    onPlatform("win32");
    withFeed(WIN);
    feeds[WIN] = { version: "0.2.0" };
    const { updates } = fresh();
    updates.start(false);
    expect(await updates.check()).toMatchObject({ status: "downloading", next: "0.2.0" });
    expect(await updates.install()).toBe(false);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    updater.emit("update-downloaded", { version: "0.2.0" });
    expect(updates.current).toMatchObject({ status: "ready", next: "0.2.0" });
    updater.quitAndInstall.mockImplementationOnce(
      () => void setImmediate(() => squirrel.emit("before-quit-for-update")),
    );
    expect(await updates.install()).toBe(true);
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it("tells main when the updater quits the app to install, so its before-quit lets the quit through", () => {
    withFeed(MAC);
    const { updates } = fresh();
    const onQuit = vi.fn();
    updates.onQuitForUpdate = onQuit;
    updates.start(false);
    expect(onQuit).not.toHaveBeenCalled();
    squirrel.emit("before-quit-for-update");
    expect(onQuit).toHaveBeenCalledTimes(1);
  });

  it("on Windows never installs while a runtime it did not start runs, and keeps the update ready for later", async () => {
    onPlatform("win32");
    withFeed(WIN);
    feeds[WIN] = { version: "0.2.0" };
    const { updates, data } = fresh();
    let attached = true;
    updates.installBlocked = () =>
      attached ? "Quit ferryman-code in your terminal to update." : undefined;
    updates.start(false);
    await updates.check();
    updater.emit("update-downloaded", { version: "0.2.0" });
    expect(updates.current).toMatchObject({
      status: "ready",
      next: "0.2.0",
      message: "Quit ferryman-code in your terminal to update.",
    });
    expect(await updates.install()).toBe(false);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    // Install on quit: electron-updater reads the flag in its own `quit` listener, added after this one.
    updater.autoInstallOnAppQuit = true;
    app.emit("quit");
    expect(updater.autoInstallOnAppQuit).toBe(false);
    expect(existsSync(join(data, INSTALL_RECORD_FILE))).toBe(false);

    attached = false;
    expect(updates.current).toMatchObject({
      status: "ready",
      next: "0.2.0",
      version: "0.1.0",
      message: null,
    });
    app.emit("quit");
    expect(updater.autoInstallOnAppQuit).toBe(true);
    expect(JSON.parse(readFileSync(join(data, INSTALL_RECORD_FILE), "utf8"))).toEqual({
      from: "0.1.0",
      to: "0.2.0",
    });
    // The installer started: electron-updater quits on the next turn.
    updater.quitAndInstall.mockImplementationOnce(
      () => void setImmediate(() => squirrel.emit("before-quit-for-update")),
    );
    expect(await updates.install()).toBe(true);
    // No installer to run: electron-updater emits an error and stays open, and so must the app.
    updater.quitAndInstall.mockImplementationOnce(
      () =>
        void updater.emit(
          "error",
          new Error("No update filepath provided, can't quit and install"),
        ),
    );
    expect(await updates.install()).toBe(false);
    expect(updates.current).toMatchObject({
      status: "ready",
      failed: "install",
      message: "No update filepath provided, can't quit and install",
    });
    expect(existsSync(join(data, INSTALL_RECORD_FILE))).toBe(false);
  });

  it("says when the last install did not take, and forgets one that did", () => {
    onPlatform("darwin");
    withFeed(MAC);
    const data = mkdtempSync(join(tmpdir(), "ferryman-updates-data-"));
    writeFileSync(join(data, INSTALL_RECORD_FILE), JSON.stringify({ from: "0.1.0", to: "0.2.0" }));
    const { updates, lines } = fresh(data);
    updates.start(false);
    expect(updates.current.notApplied).toBe("0.2.0");
    expect(lines).toContain("updates: the install of 0.2.0 did not take; this is still 0.1.0");
    version = "0.2.0";
    const after = fresh(data);
    after.updates.start(false);
    expect(after.updates.current.notApplied).toBeNull();
    expect(existsSync(join(data, INSTALL_RECORD_FILE))).toBe(false);
  });

  it("is off, and says why, in a build without a feed", async () => {
    Object.defineProperty(process, "resourcesPath", {
      value: mkdtempSync(join(tmpdir(), "ferryman-updates-")),
      configurable: true,
    });
    const { updates } = fresh();
    updates.start(false);
    expect(updates.current).toMatchObject({
      status: "disabled",
      message: "This build was made on this computer and has no update feed.",
    });
    expect((await updates.check()).status).toBe("disabled");
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    // The channel is still kept for when it is on.
    expect((await updates.setChannel("nightly")).channel).toBe("nightly");
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
  });
});

describe("macOS updates: offered, then installed by the helper", () => {
  let version = "0.1.0";
  const fresh = (data = mkdtempSync(join(tmpdir(), "ferryman-updates-data-"))) => {
    const lines: string[] = [];
    const updates = new Updates((line) => lines.push(line), data);
    // The download goes through the stubbed fetch here; the app itself uses Node's http client.
    updates.downloadFetch = (url, init) => fetch(url, init);
    return { updates, data, lines };
  };
  const NIGHTLY_MAC = "https://tryferryman.com/updates/code/nightly/mac";
  const UNSIGNED = "A".repeat(86) + "==";
  const apps = mkdtempSync(join(tmpdir(), "ferryman-apps-"));
  mkdirSync(join(apps, "Applications"));
  mkdirSync(join(home, ".Trash"), { recursive: true });
  const execPath = join(apps, "Applications", "Ferryman Code.app", "Contents", "MacOS", "Ferryman Code");
  const originalExecPath = process.execPath;
  const resourcesPath = process.resourcesPath;
  // The stable feed in app-update.yml, as scripts/package.mjs writes it.
  const withFeed = () => {
    const resources = mkdtempSync(join(tmpdir(), "ferryman-updates-"));
    writeFileSync(join(resources, "app-update.yml"), `provider: generic\nurl: ${MAC}\n`);
    Object.defineProperty(process, "resourcesPath", { value: resources, configurable: true });
  };
  const yaml = (entry: { version: string; releaseNotes?: string }) =>
    `version: ${entry.version}\npath: Ferryman-Code-${entry.version}-arm64.zip\nsha512: ${UNSIGNED}\nreleaseDate: '2026-11-09T10:00:00.000Z'\n` +
    (entry.releaseNotes
      ? `releaseNotes: |-\n${entry.releaseNotes
          .split("\n")
          .map((line) => `  ${line}`)
          .join("\n")}\n`
      : "");
  // The feed folder's latest-mac.yml, and a zip whose bytes never match the feed's hash.
  const serve = (url: string): Response => {
    if (url.endsWith("/latest-mac.yml")) {
      const latest = feeds[url.slice(0, -"/latest-mac.yml".length)];
      return latest ? new Response(yaml(latest), { status: 200 }) : new Response("", { status: 404 });
    }
    if (url.endsWith(".zip")) return new Response(Buffer.from("not a zip"), { status: 200 });
    return new Response("", { status: 404 });
  };
  const fetchMock = vi.fn(async (url: string) => serve(url));
  const withMac = () => {
    onPlatform("darwin");
  };
  const onPlatform = (value: NodeJS.Platform) =>
    Object.defineProperty(process, "platform", { value, configurable: true });
  const platform = process.platform;
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockClear();
    version = "0.1.0";
    app.getVersion = () => version;
    for (const key of Object.keys(feeds)) delete feeds[key];
    updater.removeAllListeners();
    squirrel.removeAllListeners();
    app.removeAllListeners();
    updater.checkForUpdates.mockClear();
    updater.downloadUpdate.mockClear();
    updater.quitAndInstall.mockClear();
    updater.setFeedURL.mockClear();
    app.quit.mockClear();
    Object.defineProperty(process, "execPath", { value: execPath, configurable: true });
    withFeed();
    withMac();
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    Object.defineProperty(process, "execPath", { value: originalExecPath, configurable: true });
    Object.defineProperty(process, "resourcesPath", { value: resourcesPath, configurable: true });
    onPlatform(platform);
  });

  it("offers a newer build from latest-mac.yml without downloading it or asking electron-updater", async () => {
    feeds[MAC] = { version: "0.2.0", releaseNotes: "- The Chief queues chats\n- Faster start" };
    const { updates } = fresh();
    updates.start(false);
    expect(updates.current).toMatchObject({ status: "idle", channel: "stable" });
    expect(await updates.check()).toMatchObject({
      status: "available",
      next: "0.2.0",
      percent: null,
    });
    expect(updates.current.notes).toEqual([
      { version: "0.2.0", items: ["The Chief queues chats", "Faster start"], releasedAt: null },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(`${MAC}/latest-mac.yml`, expect.anything());
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
    expect(updater.setFeedURL).not.toHaveBeenCalled();
  });

  it("never installs on quit: an offer stays available until Update now", async () => {
    feeds[MAC] = { version: "0.2.0" };
    const { updates, data } = fresh();
    updates.start(false);
    await updates.check();
    app.emit("quit");
    expect(updates.current.status).toBe("available");
    expect(existsSync(join(data, INSTALL_RECORD_FILE))).toBe(false);
    expect(app.quit).not.toHaveBeenCalled();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  });

  it("follows the Nightly feed beside the stable one, and keeps the channel picked across starts", async () => {
    feeds[MAC] = { version: "0.2.0" };
    feeds[NIGHTLY_MAC] = { version: "0.2.1-nightly.20261109.7", releaseNotes: "- fix(desktop): channels" };
    const first = fresh();
    first.updates.start(false);
    expect(await first.updates.setChannel("nightly")).toMatchObject({
      status: "available",
      channel: "nightly",
      next: "0.2.1-nightly.20261109.7",
    });
    expect(fetchMock).toHaveBeenCalledWith(`${NIGHTLY_MAC}/latest-mac.yml`, expect.anything());
    expect(first.updates.current.notes).toEqual([
      { version: "0.2.1-nightly.20261109.7", items: ["fix(desktop): channels"], releasedAt: "2026-11-09" },
    ]);
    expect(JSON.parse(readFileSync(join(first.data, CHANNEL_FILE), "utf8"))).toEqual({
      channel: "nightly",
    });
    const second = fresh(first.data);
    second.updates.start(false);
    expect(second.updates.current.channel).toBe("nightly");
  });

  it("switched back to Stable, a nightly build stays until a newer stable ships: never an older build", async () => {
    version = "0.2.1-nightly.20261109.7";
    feeds[MAC] = { version: "0.2.0" };
    const { updates, lines } = fresh();
    updates.start(false);
    expect(updates.current).toMatchObject({ channel: "nightly", buildChannel: "nightly" });
    expect(await updates.setChannel("stable")).toMatchObject({
      status: "current",
      channel: "stable",
      buildChannel: "nightly",
      next: null,
    });
    expect(lines).toContain(
      "updates: not offering 0.2.0: not a newer stable build than 0.2.1-nightly.20261109.7",
    );
    feeds[MAC] = { version: "0.2.1" };
    expect(await updates.check()).toMatchObject({ status: "available", next: "0.2.1" });
  });

  it("never offers a build from the other channel, even when the feed names one", async () => {
    feeds[MAC] = { version: "0.3.0-nightly.20261110.1" };
    const { updates } = fresh();
    updates.start(false);
    expect(await updates.check()).toMatchObject({ status: "current", next: null });
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
  });

  it("checks the new channel again when it changed during a check", async () => {
    feeds[MAC] = { version: "0.2.0" };
    feeds[NIGHTLY_MAC] = { version: "0.2.0-nightly.20261109.1" };
    const { updates } = fresh();
    updates.start(false);
    let release!: () => void;
    fetchMock.mockImplementationOnce(async (url: string) => {
      await new Promise<void>((done) => (release = done));
      return serve(url);
    });
    const checking = updates.check();
    expect(updates.current.status).toBe("checking");
    expect((await updates.setChannel("nightly")).status).toBe("checking");
    release();
    expect(await checking).toMatchObject({
      status: "available",
      channel: "nightly",
      next: "0.2.0-nightly.20261109.1",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("says what failed: the check, then the install's download (the hash does not match, so nothing installs), and checks again after", async () => {
    const { updates, lines } = fresh();
    updates.start(false);
    fetchMock.mockImplementationOnce(async () => {
      throw new Error("net::ERR_INTERNET_DISCONNECTED\nstack");
    });
    expect(await updates.check()).toMatchObject({
      status: "error",
      failed: "check",
      message: "net::ERR_INTERNET_DISCONNECTED",
    });
    feeds[MAC] = { version: "0.2.0" };
    expect(await updates.check()).toMatchObject({ status: "available", next: "0.2.0" });
    expect(await updates.install()).toBe(false);
    expect(updates.current).toMatchObject({
      status: "error",
      failed: "download",
      next: "0.2.0",
    });
    expect(updates.current.message).toMatch(/does not match/);
    expect(app.quit).not.toHaveBeenCalled();
    expect(existsSync(join(home, ".Trash"))).toBe(true);
    expect(lines.some((line) => line.includes("does not match"))).toBe(true);
    // The running app is untouched: checking again offers the update once more.
    expect((await updates.check()).status).toBe("available");
  });
});
