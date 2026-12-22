import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs scripts without type declarations
import * as releaseFeed from "../scripts/releaseFeed.mjs";

const {
  digestBytes,
  digestFile,
  expectedFiles,
  feedPath,
  feedProblems,
  feedUrl,
  isDeveloperIdSigned,
  parseReleaseArgs,
  parseUpdateYml,
  validVersion,
} = releaseFeed;

const MAC_YML = `version: 0.1.1
files:
  - url: Ferryman-Code-0.1.1-arm64.zip
    sha512: ZmFrZVNoYTUxMg==
    size: 230000000
    blockMapSize: 48213
  - url: Ferryman-Code-0.1.1-arm64.dmg
    sha512: ZG1nU2hhNTEy
    size: 240000000
path: Ferryman-Code-0.1.1-arm64.zip
sha512: ZmFrZVNoYTUxMg==
releaseDate: '2026-12-22T10:00:00.000Z'
releaseNotes: |
  Fixed things.
  files: this line is notes, not a file
`;

const WIN_YML = `version: "0.1.1"
files:
  - url: Ferryman-Code-Setup-0.1.1-x64.exe
    sha512: d2luU2hhNTEy
    size: 150000000
path: Ferryman-Code-Setup-0.1.1-x64.exe
sha512: d2luU2hhNTEy
`;

describe("release arguments", () => {
  it("default to stable mac, and take the flags", () => {
    expect(parseReleaseArgs(["--version", "0.1.1"])).toEqual({
      version: "0.1.1",
      channel: "stable",
      platform: "mac",
      dryRun: false,
    });
    expect(
      parseReleaseArgs(["--version", "0.1.1-nightly.20261230.12", "--channel", "nightly", "--platform", "win", "--dry-run"]),
    ).toEqual({ version: "0.1.1-nightly.20261230.12", channel: "nightly", platform: "win", dryRun: true });
  });

  it("refuse what cannot be published", () => {
    expect(() => parseReleaseArgs([])).toThrow(/--version is required/);
    expect(() => parseReleaseArgs(["--version", "0.1"])).toThrow(/not a stable version/);
    expect(() => parseReleaseArgs(["--version", "0.1.1", "--channel", "beta"])).toThrow(/stable or nightly/);
    expect(() => parseReleaseArgs(["--version", "0.1.1-nightly.20261230.12"])).toThrow(/not a stable version/);
    expect(() => parseReleaseArgs(["--version", "0.1.1", "--platform", "linux"])).toThrow(/mac or win/);
    expect(() => parseReleaseArgs(["--version", "0.1.1", "--platform"])).toThrow(/needs a value/);
    expect(() => parseReleaseArgs(["--version", "0.1.1", "--force"])).toThrow(/unknown argument --force/);
  });

  it("know the versions of each channel", () => {
    expect(validVersion("0.1.1", "stable")).toBe(true);
    expect(validVersion("0.1.1-nightly.20261230.12", "nightly")).toBe(true);
    expect(validVersion("0.1.1-nightly.20261230.12", "stable")).toBe(false);
    expect(validVersion("v0.1.1", "stable")).toBe(false);
  });
});

describe("the feed layout", () => {
  it("names the files each platform publishes", () => {
    expect(expectedFiles("mac", "0.1.1")).toEqual({
      yml: "latest-mac.yml",
      artifact: "Ferryman-Code-0.1.1-arm64.zip",
      download: "Ferryman-Code-0.1.1-arm64.dmg",
      blockmap: "Ferryman-Code-0.1.1-arm64.zip.blockmap",
    });
    expect(expectedFiles("win", "0.1.1")).toEqual({
      yml: "latest.yml",
      artifact: "Ferryman-Code-Setup-0.1.1-x64.exe",
      download: "Ferryman-Code-Setup-0.1.1-x64.exe",
      blockmap: "Ferryman-Code-Setup-0.1.1-x64.exe.blockmap",
    });
  });

  it("put Nightly under nightly/, the same as the app's feedUrl()", () => {
    expect(feedPath("stable", "mac")).toBe("updates/code/mac");
    expect(feedPath("nightly", "win")).toBe("updates/code/nightly/win");
    expect(feedUrl("stable", "mac")).toBe("https://tryferryman.com/updates/code/mac");
    expect(feedUrl("nightly", "mac")).toBe("https://tryferryman.com/updates/code/nightly/mac");
  });
});

describe("latest*.yml", () => {
  it("parses the mac feed, the files and the top-level path and sha512", () => {
    const feed = parseUpdateYml(MAC_YML);
    expect(feed.version).toBe("0.1.1");
    expect(feed.path).toBe("Ferryman-Code-0.1.1-arm64.zip");
    expect(feed.sha512).toBe("ZmFrZVNoYTUxMg==");
    expect(feed.files).toEqual([
      { url: "Ferryman-Code-0.1.1-arm64.zip", sha512: "ZmFrZVNoYTUxMg==", size: 230000000 },
      { url: "Ferryman-Code-0.1.1-arm64.dmg", sha512: "ZG1nU2hhNTEy", size: 240000000 },
    ]);
  });

  it("unquotes values, and ignores release notes that look like keys", () => {
    const feed = parseUpdateYml(WIN_YML);
    expect(feed.version).toBe("0.1.1");
    expect(feed.files).toHaveLength(1);
    expect(parseUpdateYml(MAC_YML).files.map((file: { url: string }) => file.url)).not.toContain("this line is notes, not a file");
  });

  it("report every way a build does not match its feed", () => {
    const local = {
      "Ferryman-Code-0.1.1-arm64.zip": { sha512: "ZmFrZVNoYTUxMg==", size: 230000000 },
      "Ferryman-Code-0.1.1-arm64.dmg": { sha512: "ZG1nU2hhNTEy", size: 240000000 },
    };
    const artifact = "Ferryman-Code-0.1.1-arm64.zip";
    const ok = parseUpdateYml(MAC_YML);
    expect(feedProblems({ feed: ok, version: "0.1.1", artifact, local })).toEqual([]);

    expect(feedProblems({ feed: ok, version: "0.1.2", artifact, local })).toEqual([
      "the feed says version 0.1.1, not 0.1.2",
    ]);
    const tampered = parseUpdateYml(MAC_YML.replace("ZmFrZVNoYTUxMg==\n    size: 230000000", "AAAA\n    size: 230000000"));
    expect(feedProblems({ feed: tampered, version: "0.1.1", artifact, local })).toEqual([
      "Ferryman-Code-0.1.1-arm64.zip: sha512 in the feed does not match the file",
    ]);
    const short = { ...local, [artifact]: { sha512: "ZmFrZVNoYTUxMg==", size: 1 } };
    expect(feedProblems({ feed: ok, version: "0.1.1", artifact, local: short })).toEqual([
      "Ferryman-Code-0.1.1-arm64.zip: size in the feed is 230000000, the file is 1 bytes",
    ]);
    expect(feedProblems({ feed: ok, version: "0.1.1", artifact: "other.zip", local: {} })).toEqual([
      "the feed's path is Ferryman-Code-0.1.1-arm64.zip, not other.zip",
    ]);
    const noEntry = parseUpdateYml("version: 0.1.1\npath: a.zip\n");
    expect(feedProblems({ feed: noEntry, version: "0.1.1", artifact: "a.zip", local: { "a.zip": { sha512: "x", size: 1 } } })).toEqual([
      "the feed lists no file named a.zip",
    ]);
  });
});

describe("checksums", () => {
  it("hash a file the way electron-builder does: base64 SHA-512 and the size", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ferryman-release-"));
    const file = join(dir, "build.zip");
    const bytes = Buffer.from("ferryman release bytes\n".repeat(1000));
    writeFileSync(file, bytes);
    expect(await digestFile(file)).toEqual(digestBytes(bytes));
    expect(digestBytes(Buffer.from("abc")).sha512).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });
});

describe("the codesign check", () => {
  it("accepts only a Developer ID Application authority", () => {
    const developerId = "Executable=/x/Ferryman Code.app\nAuthority=Developer ID Application: Impic Labs (ABCDE12345)\nAuthority=Developer ID Certification Authority\n";
    expect(isDeveloperIdSigned(developerId)).toBe(true);
    expect(isDeveloperIdSigned("Signature=adhoc\nTeamIdentifier=not set\n")).toBe(false);
    expect(isDeveloperIdSigned("Authority=Apple Development: someone (ABCDE)\n")).toBe(false);
    expect(isDeveloperIdSigned("")).toBe(false);
  });
});
