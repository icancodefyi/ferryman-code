// Mac updates without an Apple Developer ID. Squirrel.Mac (electron-updater's Mac path) installs only an update signed
// the same way as the running app, and Mac builds are not signed yet, so the Mac path here does what
// apps/desktop/scripts/update-mac.sh does: read the feed (latest-mac.yml), download the zip, check its SHA-512 against
// the feed, unpack it with ditto, and have a small helper process (buildInstallerScript) move the old app to the Trash,
// move the new one in, clear the quarantine flag and open it, once this app has quit. Nothing here deletes user data:
// the old app goes to the Trash, and a failed install leaves the running app as it was.
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { compareSemverVersions, parseSemver } from "../../../../packages/shared/src/semver.ts";

/** The app bundle's name in the zip and in /Applications. */
export const APP_BUNDLE_NAME = "Ferryman Code.app";
/** The helper's file name in the app's userData folder. */
export const INSTALLER_SCRIPT_FILE = "install-update.sh";
export const FEED_FILE = "latest-mac.yml";
export const FEED_TIMEOUT_MS = 60_000;
export const DOWNLOAD_TIMEOUT_MS = 15 * 60_000;
const MAX_REDIRECTS = 5;

export interface MacFeed {
  readonly version: string;
  /** The zip's file name in the feed folder (never a path). */
  readonly zipName: string;
  /** Base64 SHA-512 of the zip. */
  readonly sha512: string;
  readonly releaseNotes: string | null;
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const SHA512_BASE64 = /^[A-Za-z0-9+/]{86}==$/;

/** A YAML scalar's text: quotes removed (double quotes as JSON, single quotes with '' for '), a trailing comment dropped. */
const scalar = (raw: string): string => {
  const value = raw.trim();
  if (value.startsWith('"')) return JSON.parse(value) as string;
  if (value.startsWith("'")) return value.slice(1, value.endsWith("'") ? -1 : undefined).replace(/''/g, "'");
  return value.replace(/\s+#.*$/, "").trim();
};

/**
 * A block scalar (`|`, `|-`, `>`, ...): the lines indented under its key, the common indent removed. `|` keeps the
 * line breaks; `>` joins the lines of each paragraph. Trailing newlines are dropped (the notes are read as text).
 */
const blockScalar = (header: string, lines: ReadonlyArray<string>): string => {
  const indents = lines
    .filter((line) => line.trim() !== "")
    .map((line) => line.length - line.trimStart().length);
  const indent = indents.length > 0 ? Math.min(...indents) : 0;
  const body = lines.map((line) => (line.trim() === "" ? "" : line.slice(indent))).join("\n");
  const text = header.startsWith(">")
    ? body
        .split(/\n{2,}/)
        .map((paragraph) => paragraph.split("\n").join(" "))
        .join("\n\n")
    : body;
  return text.replace(/\n+$/, "");
};

/**
 * The fields of electron-builder's latest-mac.yml this updater reads: top-level `version`, `path` (the zip's name),
 * `sha512`, and the `releaseNotes` string when the release has one. Other keys (files, releaseDate...) are ignored.
 * Rejects a feed missing version, path or sha512, a version that is not one, a zip name with a '/', a '\\' or a '..',
 * and a hash that is not a base64 SHA-512.
 */
export const parseMacFeed = (yamlText: string): MacFeed => {
  const lines = yamlText.replace(/\r\n?/g, "\n").split("\n");
  const fields = new Map<string, string>();
  let releaseNotes: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*):(?:[ \t]+(.*))?$/.exec(lines[i]!);
    if (!match) continue;
    const [, key, rawValue = ""] = match;
    // Continuation lines: everything indented under this key, up to the next top-level key.
    const rest: string[] = [];
    let j = i + 1;
    while (j < lines.length && (lines[j] === "" || /^[ \t]/.test(lines[j]!))) rest.push(lines[j++]!);
    if (key === "releaseNotes") {
      const header = rawValue.trim();
      if (/^[|>][-+0-9]*(\s+#.*)?$/.test(header)) {
        releaseNotes = blockScalar(header, rest);
      } else if (header === "") {
        const text = rest.map((line) => line.trim()).filter(Boolean);
        if (text.some((line) => line.startsWith("- ")))
          throw new Error("the feed's releaseNotes is not a string");
        releaseNotes = text.join(" ") || null;
      } else {
        releaseNotes = scalar(header) || null;
      }
    } else if (!fields.has(key!)) {
      fields.set(key!, scalar(rawValue));
    }
    i = j - 1;
  }
  const version = fields.get("version");
  const zipName = fields.get("path");
  const sha512 = fields.get("sha512");
  if (!version) throw new Error("the feed has no version");
  if (!zipName) throw new Error("the feed has no path");
  if (!sha512) throw new Error("the feed has no sha512");
  if (parseSemver(version) === null) throw new Error(`the feed's version is not one: ${version}`);
  if (zipName.includes("/") || zipName.includes("\\") || zipName.includes(".."))
    throw new Error(`the feed names an unexpected file: ${zipName}`);
  if (!SHA512_BASE64.test(sha512)) throw new Error("the feed's sha512 is not a base64 SHA-512");
  return { version, zipName, sha512, releaseNotes };
};

/** Whether `candidate` is a version newer than `current` (never older, never equal). */
export const isNewer = (candidate: string, current: string): boolean =>
  parseSemver(candidate) !== null &&
  parseSemver(current) !== null &&
  compareSemverVersions(candidate, current) > 0;

/** The base64 SHA-512 of a file, streamed (the zip can be hundreds of MB). */
export const sha512Base64 = (filePath: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const hash = createHash("sha512");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("base64")));
  });

/** Checks a downloaded zip against the feed's hash. A mismatch deletes the file and throws: nothing installs. */
export const verifyDownload = async (zipPath: string, expectedSha512: string): Promise<void> => {
  if ((await sha512Base64(zipPath)) === expectedSha512) return;
  rmSync(zipPath, { force: true });
  throw new Error("the download does not match the feed's SHA-512; nothing was installed");
};

/** The app bundle that runs `execPath` (…/Ferryman Code.app/Contents/MacOS/Ferryman Code), or undefined outside one. */
export const appBundlePath = (execPath: string): string | undefined =>
  /^(.*?\.app)(?=\/)/.exec(execPath)?.[1];

/**
 * The helper, a POSIX sh script: `sh install-update.sh <pid> <staged app> <installed app> <Trash folder>`.
 * It waits (up to 120 s) for <pid> to exit, moves the installed app into the Trash under a unique name (with its
 * version), moves the staged app into its place, clears the quarantine flag and opens it. It never deletes:
 * a missing staged app, a missing Trash folder, or a failed move exits 1 before anything is lost, and a failed move
 * of the new app puts the old one back.
 */
export const buildInstallerScript = (): string =>
  `#!/bin/sh
# Ferryman Code's Mac updater (written by the app, src/updates/macUpdate.ts): waits for the app to quit, moves the
# installed app to the Trash, moves the new one in, clears the download quarantine flag, and opens it.
# Usage: sh install-update.sh <pid> <staged app> <installed app> <Trash folder>
# It deletes nothing: the old app goes to the Trash.
set -u

PID="\${1:-}"
STAGED="\${2:-}"
TARGET="\${3:-}"
TRASH="\${4:-}"

die() {
  printf 'Ferryman update: %s\\n' "$*" >&2
  exit 1
}

[ -n "$PID" ] && [ -n "$STAGED" ] && [ -n "$TARGET" ] && [ -n "$TRASH" ] || die "missing arguments; the installed app is unchanged"
[ -d "$STAGED" ] || die "the new app is missing ($STAGED); the installed app is unchanged"
[ -d "$TRASH" ] || die "the Trash folder is missing ($TRASH); the installed app is unchanged"

waited=0
while kill -0 "$PID" 2>/dev/null; do
  waited=$((waited + 1))
  [ "$waited" -ge 120 ] && die "the app is still running after 120 seconds; the installed app is unchanged"
  sleep 1
done

[ -d "$STAGED" ] || die "the new app is missing ($STAGED); the installed app is unchanged"

OLD=""
if [ -e "$TARGET" ]; then
  OLD_VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$TARGET/Contents/Info.plist" 2>/dev/null || true)"
  BASE="$(basename "$TARGET" .app)"
  STAMP="$(date +%Y%m%d-%H%M%S)"
  OLD="$TRASH/$BASE \${OLD_VERSION:-old} $STAMP.app"
  n=1
  while [ -e "$OLD" ]; do
    n=$((n + 1))
    OLD="$TRASH/$BASE \${OLD_VERSION:-old} $STAMP-$n.app"
  done
  mv "$TARGET" "$OLD" || die "could not move the installed app to the Trash; it is unchanged"
  printf 'Old version moved to the Trash: %s\\n' "$OLD"
fi

if [ -e "$TARGET" ]; then
  die "$TARGET is still in place; the new app was not installed"
fi

if ! mv "$STAGED" "$TARGET"; then
  if [ -n "$OLD" ]; then mv "$OLD" "$TARGET" 2>/dev/null || true; fi
  die "could not move the new app into place; the old app is back in $TARGET"
fi

xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true
printf 'Installed the new version in %s\\n' "$TARGET"
open "$TARGET" || printf 'Ferryman update: installed, but could not open %s\\n' "$TARGET" >&2
exit 0
`;

/** Writes the helper into `dir` (the app's userData) and returns its path. */
export const writeInstallerScript = (dir: string): string => {
  const file = join(dir, INSTALLER_SCRIPT_FILE);
  writeFileSync(file, buildInstallerScript(), { mode: 0o700 });
  return file;
};

/** Starts the helper detached from this app, so it outlives the quit. Resolves once the spawn is known to have worked. */
export const startInstaller = (
  scriptFile: string,
  args: { pid: number; staged: string; target: string; trash: string },
): Promise<void> =>
  new Promise((resolve, reject) => {
    const child = spawn(
      "/bin/sh",
      [scriptFile, String(args.pid), args.staged, args.target, args.trash],
      { detached: true, stdio: "ignore" },
    );
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });

/**
 * Fetches a URL over HTTPS only, following redirects (each hop must also be HTTPS). Non-2xx is an error.
 * `fetchImpl` is the global fetch unless a test passes its own.
 */
const httpsGet = async (
  url: string,
  signal: AbortSignal,
  fetchImpl: FetchLike,
): Promise<Response> => {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    // HTTPS, or plain HTTP to this computer only (a test feed on 127.0.0.1 or localhost): nothing off the machine can answer that.
    if (!/^https:\/\//i.test(current) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(current))
      throw new Error("the update must come over HTTPS");
    const response = await fetchImpl(current, { redirect: "manual", signal });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error(`the update server sent a redirect with no location`);
      current = new URL(location, current).toString();
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`the update server answered ${response.status}`);
    }
    return response;
  }
  throw new Error("the update server redirected too many times");
};

/** A feed's text (latest-mac.yml). */
export const readFeedText = async (
  url: string,
  fetchImpl: FetchLike = fetch,
): Promise<string> => {
  const response = await httpsGet(url, AbortSignal.timeout(FEED_TIMEOUT_MS), fetchImpl);
  return response.text();
};

/** HTTPS, or plain HTTP to this computer only (a test feed on 127.0.0.1 or localhost). */
const allowedUpdateUrl = (url: string): boolean =>
  /^https:\/\//i.test(url) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(url);

/**
 * Downloads `url` to `dest` with Node's own http/https client: redirects followed (each hop checked), percent from
 * content-length, a size check against content-length, and the file removed on any failure.
 */
const nodeDownload = (
  url: string,
  dest: string,
  onPercent: ((percent: number) => void) | undefined,
  timeoutMs: number,
): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    const deadline = setTimeout(() => fail(new Error("the update download timed out")), timeoutMs);
    let settled = false;
    let file: ReturnType<typeof createWriteStream> | undefined;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      file?.destroy();
      rmSync(dest, { force: true });
      reject(error);
    };
    const get = (current: string, hop: number) => {
      if (!allowedUpdateUrl(current)) return fail(new Error("the update must come over HTTPS"));
      if (hop > MAX_REDIRECTS) return fail(new Error("the update server redirected too many times"));
      const client = current.startsWith("https:") ? httpsRequest : httpRequest;
      const request = client(current, (response) => {
        const status = response.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          const location = response.headers.location;
          response.resume();
          if (!location) return fail(new Error("the update server sent a redirect with no location"));
          return get(new URL(location, current).toString(), hop + 1);
        }
        if (status < 200 || status >= 300) {
          response.resume();
          return fail(new Error(`the update server answered ${status}`));
        }
        const total = Number(response.headers["content-length"]) || 0;
        let received = 0;
        file = createWriteStream(dest);
        response.on("data", (chunk: Buffer) => {
          received += chunk.length;
          if (total > 0 && onPercent) onPercent(Math.min(100, Math.floor((received * 100) / total)));
        });
        response.on("error", (error) => fail(error));
        response.on("aborted", () => fail(new Error("the update download was cut off")));
        file.on("error", (error) => fail(error));
        file.on("finish", () => {
          if (settled) return;
          if (total > 0 && received !== total)
            return fail(new Error(`the update download was cut off (${received} of ${total} bytes)`));
          settled = true;
          clearTimeout(deadline);
          resolve();
        });
        response.pipe(file);
      });
      request.on("error", (error) => fail(error));
      request.end();
    };
    get(url, 0);
  });

/**
 * Streams a file to `dest` (never a directory that exists already: the caller makes a fresh one). `onPercent` gets
 * 0-100 when the server sent a content length. A failed or timed-out download deletes what it wrote.
 */
export const downloadFile = async (
  url: string,
  dest: string,
  options: {
    onPercent?: (percent: number) => void;
    fetchImpl?: FetchLike;
    timeoutMs?: number;
  } = {},
): Promise<void> => {
  // The app's own download uses Node's http/https client, never fetch: undici (fetch's engine) throws
  // `assert(!this.paused)` from its socket end handler and stalls the download when the server closes the connection
  // while the body is paused (seen at 75% of a 225 MB zip). Tests pass their own fetchImpl and take the loop below.
  if (options.fetchImpl === undefined) return nodeDownload(url, dest, options.onPercent, options.timeoutMs ?? DOWNLOAD_TIMEOUT_MS);
  const response = await httpsGet(
    url,
    AbortSignal.timeout(options.timeoutMs ?? DOWNLOAD_TIMEOUT_MS),
    options.fetchImpl,
  );
  if (!response.body) throw new Error("the update server sent no file");
  const total = Number(response.headers.get("content-length")) || 0;
  // A plain read-and-write loop, not Readable.fromWeb + pipeline: undici's body stream tripped its own
  // `assert(!this.paused)` when the file was written more slowly than it arrived (the update still finished, but the
  // person saw a JavaScript error). Writing each chunk and waiting for 'drain' keeps the stream's pauses in its hands.
  const file = createWriteStream(dest);
  let received = 0;
  try {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!file.write(value)) await once(file, "drain");
      received += value.byteLength;
      if (total > 0 && options.onPercent)
        options.onPercent(Math.min(100, Math.floor((received * 100) / total)));
    }
    await new Promise<void>((resolve, reject) => {
      file.once("error", reject);
      file.end(resolve);
    });
  } catch (error) {
    file.destroy();
    rmSync(dest, { force: true });
    throw error;
  }
};

/** Unpacks the zip with ditto (keeps the app's files, links and signatures intact) and returns the app's path. */
export const extractZip = (zipPath: string, dir: string): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile("/usr/bin/ditto", ["-x", "-k", zipPath, dir], (error) => {
      if (error) return reject(new Error(`could not unpack the update: ${error.message.split("\n")[0]}`));
      const app = join(dir, APP_BUNDLE_NAME);
      if (!existsSync(app)) return reject(new Error(`the update does not contain ${APP_BUNDLE_NAME}`));
      resolve(app);
    });
  });
