import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  appBundlePath,
  buildInstallerScript,
  downloadFile,
  isNewer,
  parseMacFeed,
  sha512Base64,
  verifyDownload,
} from "../src/updates/macUpdate.ts";

const SHA = "A".repeat(86) + "==";
const feed = (extra: string) =>
  `version: 0.2.0\nfiles:\n  - url: Ferryman-Code-0.2.0-arm64.zip\n    sha512: ${SHA}\n    size: 12\npath: Ferryman-Code-0.2.0-arm64.zip\nsha512: ${SHA}\nreleaseDate: '2026-12-20T10:00:00.000Z'\n${extra}`;
const work = () => mkdtempSync(join(tmpdir(), "ferryman-mac-update-"));

describe("parseMacFeed", () => {
  it("reads the version, the zip's name and its hash from electron-builder's latest-mac.yml", () => {
    expect(parseMacFeed(feed(""))).toEqual({
      version: "0.2.0",
      zipName: "Ferryman-Code-0.2.0-arm64.zip",
      sha512: SHA,
      releaseNotes: null,
    });
  });

  it("reads multi-line release notes (a block scalar) and quoted ones", () => {
    const block = feed(
      "releaseNotes: |-\n  - The Chief queues chats\n  - Faster start\n\n  Thanks to everyone.\n",
    );
    expect(parseMacFeed(block).releaseNotes).toBe(
      "- The Chief queues chats\n- Faster start\n\nThanks to everyone.",
    );
    expect(parseMacFeed(feed('releaseNotes: "line one\\nline two"\n')).releaseNotes).toBe(
      "line one\nline two",
    );
    expect(parseMacFeed(feed("releaseNotes: 'it''s new'\n")).releaseNotes).toBe("it's new");
  });

  it("rejects a feed missing version, path or sha512", () => {
    expect(() => parseMacFeed(feed("").replace(/^version: .*\n/m, ""))).toThrow(/no version/);
    expect(() => parseMacFeed(feed("").replace(/^path: .*\n/m, ""))).toThrow(/no path/);
    expect(() => parseMacFeed(feed("").replace(/^sha512: .*\n/m, ""))).toThrow(/no sha512/);
  });

  it("rejects a zip name with a slash, a backslash or '..'", () => {
    for (const name of ["sub/Ferryman.zip", "..\\Ferryman.zip", "../Ferryman.zip", "a..b.zip"])
      expect(() => parseMacFeed(feed("").replace(/^path: .*$/m, `path: ${name}`))).toThrow(
        /unexpected file/,
      );
  });

  it("rejects a version that is not one and a hash that is not a base64 SHA-512", () => {
    expect(() => parseMacFeed(feed("").replace(/^version: .*$/m, "version: next"))).toThrow(
      /not one/,
    );
    expect(() => parseMacFeed(feed("").replace(/^sha512: .*$/m, "sha512: abc"))).toThrow(
      /not a base64 SHA-512/,
    );
  });
});

describe("isNewer", () => {
  it("offers only a newer version", () => {
    expect(isNewer("0.2.0", "0.1.0")).toBe(true);
    expect(isNewer("0.1.0", "0.1.0")).toBe(false);
    expect(isNewer("0.0.9", "0.1.0")).toBe(false);
  });

  it("sorts a nightly below the stable release of its number, and nightlies by their build", () => {
    expect(isNewer("0.4.3", "0.4.3-nightly.20261109.12")).toBe(true);
    expect(isNewer("0.4.3-nightly.20261109.12", "0.4.3")).toBe(false);
    expect(isNewer("0.4.3-nightly.20261110.1", "0.4.3-nightly.20261109.12")).toBe(true);
    expect(isNewer("0.4.3-nightly.20261109.12", "0.4.3-nightly.20261109.12")).toBe(false);
  });
});

describe("sha512Base64 and verifyDownload", () => {
  it("hashes a file the way the feed does (base64 SHA-512)", async () => {
    const file = join(work(), "a.zip");
    writeFileSync(file, "ferryman");
    const expected = createHash("sha512").update("ferryman").digest("base64");
    expect(await sha512Base64(file)).toBe(expected);
  });

  it("throws on a mismatch and deletes the download: nothing installs", async () => {
    const file = join(work(), "a.zip");
    writeFileSync(file, "tampered");
    await expect(verifyDownload(file, SHA)).rejects.toThrow(/does not match/);
    expect(existsSync(file)).toBe(false);
  });

  it("passes a file whose hash matches", async () => {
    const file = join(work(), "a.zip");
    writeFileSync(file, "ferryman");
    await expect(
      verifyDownload(file, createHash("sha512").update("ferryman").digest("base64")),
    ).resolves.toBeUndefined();
    expect(existsSync(file)).toBe(true);
  });
});

describe("downloads", () => {
  it("accepts plain HTTP only from this computer (a loopback test feed)", async () => {
    const dest = join(work(), "loop.zip");
    await expect(
      downloadFile("http://127.0.0.1:8099/a.zip", dest, {
        fetchImpl: async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-length": "3" } }),
      }),
    ).resolves.toBeUndefined();
    await expect(
      downloadFile("http://example.com/a.zip", join(work(), "x.zip"), {
        fetchImpl: async () => new Response("x"),
      }),
    ).rejects.toThrow(/HTTPS/);
  });

  it("refuses a URL that is not HTTPS, before any request", async () => {
    let asked = false;
    await expect(
      downloadFile("http://tryferryman.com/a.zip", join(work(), "a.zip"), {
        fetchImpl: async () => {
          asked = true;
          return new Response("x");
        },
      }),
    ).rejects.toThrow(/HTTPS/);
    expect(asked).toBe(false);
  });

  it("follows an HTTPS redirect and streams the file, reporting percent from the length", async () => {
    const dest = join(work(), "a.zip");
    const percents: number[] = [];
    const bytes = Buffer.from("0123456789");
    await downloadFile("https://tryferryman.com/x/a.zip", dest, {
      onPercent: (percent) => percents.push(percent),
      fetchImpl: async (url) =>
        url.endsWith("/x/a.zip")
          ? new Response(null, {
              status: 302,
              headers: { location: "https://cdn.tryferryman.com/a.zip" },
            })
          : new Response(bytes, { status: 200, headers: { "content-length": "10" } }),
    });
    expect(readFileSync(dest)).toEqual(bytes);
    expect(percents.at(-1)).toBe(100);
  });

  it("refuses a redirect to plain HTTP", async () => {
    await expect(
      downloadFile("https://tryferryman.com/a.zip", join(work(), "a.zip"), {
        fetchImpl: async () =>
          new Response(null, { status: 302, headers: { location: "http://evil.example/a.zip" } }),
      }),
    ).rejects.toThrow(/HTTPS/);
  });
});

describe("the app's own download (Node's http client, no fetch)", () => {
  const serve = (handler: Parameters<typeof createServer>[1]): Promise<{ server: Server; base: string }> =>
    new Promise((resolve) => {
      const server = createServer(handler);
      server.listen(0, "127.0.0.1", () => {
        resolve({ server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
      });
    });
  const close = (server: Server) => new Promise<void>((resolve) => server.close(() => resolve()));

  it("downloads a large file whole over a connection the server closes, reporting percent", async () => {
    const body = Buffer.alloc(24 * 1024 * 1024, 7);
    const { server, base } = await serve((_req, res) => {
      res.writeHead(200, { "content-length": String(body.length), connection: "close" });
      res.end(body);
    });
    const dest = join(work(), "big.zip");
    const seen: number[] = [];
    try {
      await downloadFile(`${base}/big.zip`, dest, { onPercent: (p) => seen.push(p) });
    } finally {
      await close(server);
    }
    expect(readFileSync(dest).length).toBe(body.length);
    expect(seen.at(-1)).toBe(100);
  });

  it("follows a redirect on this computer", async () => {
    const { server, base } = await serve((req, res) => {
      if (req.url === "/old.zip") {
        res.writeHead(302, { location: "/new.zip" });
        return res.end();
      }
      res.writeHead(200, { "content-length": "3" });
      res.end("abc");
    });
    const dest = join(work(), "r.zip");
    try {
      await downloadFile(`${base}/old.zip`, dest);
    } finally {
      await close(server);
    }
    expect(readFileSync(dest, "utf8")).toBe("abc");
  });

  it("fails on a 404 and on a cut-off file, leaving no file behind", async () => {
    const { server, base } = await serve((req, res) => {
      if (req.url === "/missing.zip") {
        res.writeHead(404);
        return res.end();
      }
      // Says 1000 bytes, sends 10, then drops the connection.
      res.writeHead(200, { "content-length": "1000" });
      res.write("0123456789");
      res.socket?.destroy();
    });
    const missing = join(work(), "m.zip");
    const cut = join(work(), "c.zip");
    try {
      await expect(downloadFile(`${base}/missing.zip`, missing)).rejects.toThrow(/404/);
      await expect(downloadFile(`${base}/cut.zip`, cut)).rejects.toThrow(/cut off|aborted|socket hang up/i);
    } finally {
      await close(server);
    }
    expect(existsSync(missing)).toBe(false);
    expect(existsSync(cut)).toBe(false);
  });

  it("refuses plain HTTP from another computer", async () => {
    await expect(downloadFile("http://example.com/a.zip", join(work(), "x.zip"))).rejects.toThrow(/HTTPS/);
  });
});

describe("appBundlePath", () => {
  it("finds the .app a running copy lives in, and nothing outside one", () => {
    expect(appBundlePath("/Applications/Ferryman Code.app/Contents/MacOS/Ferryman Code")).toBe(
      "/Applications/Ferryman Code.app",
    );
    expect(appBundlePath("/usr/local/bin/node")).toBeUndefined();
  });
});

describe("buildInstallerScript", () => {
  const scriptFile = () => {
    const file = join(work(), "install-update.sh");
    writeFileSync(file, buildInstallerScript());
    return file;
  };

  it("is valid sh", () => {
    expect(() => execFileSync("/bin/sh", ["-n", scriptFile()])).not.toThrow();
  });

  it("moves the old app to the Trash and the new one in, and never deletes", () => {
    const script = buildInstallerScript();
    expect(script).toMatch(/mv "\$TARGET" "\$OLD"/);
    expect(script).toMatch(/mv "\$STAGED" "\$TARGET"/);
    expect(script).toMatch(/xattr -dr com\.apple\.quarantine/);
    expect(script).not.toMatch(/(^|[\s;&|])rm\s/m);
    expect(script).not.toMatch(/\bfind\b.*-delete/);
  });

  it("refuses, leaving the old app in place, when the staged app is missing", () => {
    const dir = work();
    const target = join(dir, "Ferryman Code.app");
    mkdirSync(target);
    writeFileSync(join(target, "marker"), "old");
    const trash = join(dir, "Trash");
    mkdirSync(trash);
    let status = 0;
    try {
      execFileSync("/bin/sh", [scriptFile(), "999999", join(dir, "missing.app"), target, trash], {
        stdio: "pipe",
      });
    } catch (error) {
      status = (error as { status: number }).status;
    }
    expect(status).toBe(1);
    expect(readFileSync(join(target, "marker"), "utf8")).toBe("old");
  });
});
