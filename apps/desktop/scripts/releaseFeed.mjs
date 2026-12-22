// The parts of scripts/release.mjs that do not touch the disk beyond hashing a file or the network: the feed layout
// on the VPS, the argument check, latest*.yml parsing, the checks of a build against its feed, and the codesign check.
// Kept apart so test/releaseFeed.test.ts can run them without publishing anything.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

export const FEED_BASE = "https://tryferryman.com/updates/code";
export const VPS_HOST = "root@72.60.99.68";
export const VPS_ROOT = "/var/www/ferryman-releases";
export const CHANNELS = ["stable", "nightly"];

/** Per platform: the feed's yml, the file the updater installs, its blockmap, and the file people download. */
export const PLATFORMS = {
  mac: {
    yml: "latest-mac.yml",
    artifact: (version) => `Ferryman-Code-${version}-arm64.zip`,
    download: (version) => `Ferryman-Code-${version}-arm64.dmg`,
    blockmap: (version) => `Ferryman-Code-${version}-arm64.zip.blockmap`,
  },
  win: {
    yml: "latest.yml",
    artifact: (version) => `Ferryman-Code-Setup-${version}-x64.exe`,
    download: (version) => `Ferryman-Code-Setup-${version}-x64.exe`,
    blockmap: (version) => `Ferryman-Code-Setup-${version}-x64.exe.blockmap`,
  },
};

const STABLE_VERSION = /^\d+\.\d+\.\d+$/;
const NIGHTLY_VERSION = /^\d+\.\d+\.\d+-nightly\.\d{8}\.\d+$/;

/** A stable version is x.y.z; a nightly one is the form scripts/nightly-version.mjs writes. */
export const validVersion = (version, channel) =>
  channel === "nightly" ? NIGHTLY_VERSION.test(version) : STABLE_VERSION.test(version);

/** The files one release has, by name. `download` is the file people get by hand (the .dmg, or the installer itself). */
export const expectedFiles = (platform, version) => {
  const spec = PLATFORMS[platform];
  return {
    yml: spec.yml,
    artifact: spec.artifact(version),
    download: spec.download(version),
    blockmap: spec.blockmap(version),
  };
};

/** Where a channel's platform feed lives, relative to the web root: updates/code/mac, updates/code/nightly/mac. */
export const feedPath = (channel, platform) =>
  `updates/code/${channel === "nightly" ? "nightly/" : ""}${platform}`;

export const feedUrl = (channel, platform) => `${FEED_BASE}/${channel === "nightly" ? "nightly/" : ""}${platform}`;

/** The argument list of release.mjs. Throws with a message a person can act on. */
export const parseReleaseArgs = (argv) => {
  const options = { version: undefined, channel: "stable", platform: "mac", dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--version" || arg === "--channel" || arg === "--platform") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) throw new Error(`${arg} needs a value`);
      options[arg.slice(2)] = value;
      i += 1;
    } else throw new Error(`unknown argument ${arg}`);
  }
  if (options.version === undefined) throw new Error("--version is required, e.g. --version 0.1.1");
  if (!CHANNELS.includes(options.channel)) throw new Error(`--channel must be stable or nightly, not ${options.channel}`);
  if (!Object.hasOwn(PLATFORMS, options.platform)) throw new Error(`--platform must be mac or win, not ${options.platform}`);
  if (!validVersion(options.version, options.channel))
    throw new Error(`${options.version} is not a ${options.channel} version`);
  return options;
};

const unquote = (value) => value.replace(/^(['"])(.*)\1$/, "$2");

/**
 * Parses a latest-mac.yml / latest.yml as electron-builder writes it: top-level `version`, `path`, `sha512` and the
 * `files` list (url, sha512, size). Other keys (releaseNotes and so on) are ignored.
 */
export const parseUpdateYml = (text) => {
  const feed = { version: undefined, path: undefined, sha512: undefined, files: [] };
  let inFiles = false;
  let current;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.trim() === "" || raw.trimStart().startsWith("#")) continue;
    const top = /^([A-Za-z][A-Za-z0-9_]*):\s*(.*)$/.exec(raw);
    if (top) {
      inFiles = top[1] === "files";
      current = undefined;
      if (!inFiles && ["version", "path", "sha512"].includes(top[1])) feed[top[1]] = unquote(top[2].trim());
      continue;
    }
    if (!inFiles) continue;
    const item = /^\s*-\s+([A-Za-z0-9_]+):\s*(.*)$/.exec(raw);
    const field = item ?? /^\s+([A-Za-z0-9_]+):\s*(.*)$/.exec(raw);
    if (!field) continue;
    if (item) {
      current = {};
      feed.files.push(current);
    }
    if (current === undefined) continue;
    const [, key, value] = field;
    if (key === "url" || key === "sha512") current[key] = unquote(value.trim());
    if (key === "size") current.size = Number(value.trim());
  }
  return feed;
};

/** A file's digest as electron-builder writes it: base64 of its SHA-512, and its size in bytes. */
export const digestFile = (path) =>
  new Promise((resolve, reject) => {
    const hash = createHash("sha512");
    let size = 0;
    const stream = createReadStream(path);
    stream.on("data", (chunk) => {
      size += chunk.length;
      hash.update(chunk);
    });
    stream.on("error", reject);
    stream.on("end", () => resolve({ sha512: hash.digest("base64"), size }));
  });

/** The same digest for bytes already in memory (tests). */
export const digestBytes = (bytes) => ({
  sha512: createHash("sha512").update(bytes).digest("base64"),
  size: bytes.length,
});

/**
 * Problems with a feed yml against the build it describes: wrong version, the updater's file not the one named, and
 * any listed file whose sha512 or size differs from the local one. `local` maps file names to digests. Empty: it matches.
 */
export const feedProblems = ({ feed, version, artifact, local }) => {
  const problems = [];
  if (feed.version !== version) problems.push(`the feed says version ${feed.version ?? "(none)"}, not ${version}`);
  if (feed.path !== artifact) problems.push(`the feed's path is ${feed.path ?? "(none)"}, not ${artifact}`);
  if (feed.sha512 !== undefined && feed.path === artifact && local[artifact] && feed.sha512 !== local[artifact].sha512)
    problems.push(`the feed's top-level sha512 is not the sha512 of ${artifact}`);
  for (const [name, digest] of Object.entries(local)) {
    const entry = feed.files.find((file) => file.url === name);
    if (entry === undefined) {
      if (name === artifact) problems.push(`the feed lists no file named ${name}`);
      continue;
    }
    if (entry.sha512 !== digest.sha512) problems.push(`${name}: sha512 in the feed does not match the file`);
    if (entry.size !== digest.size) problems.push(`${name}: size in the feed is ${entry.size}, the file is ${digest.size} bytes`);
  }
  return problems;
};

/** True when `codesign -dv` output names a Developer ID Application authority (it writes to stderr). */
export const isDeveloperIdSigned = (output) => /^Authority=Developer ID Application:/m.test(output);
