// Publishes a build from apps/desktop/release (made by scripts/package.mjs) to the update feed on the VPS, then checks
// the public feed serves it (docs/updates.md, "Release procedure"):
//   node scripts/release.mjs --version 0.1.1 [--channel stable|nightly] [--platform mac|win] [--dry-run]
//
// It refuses when a file is missing, when latest*.yml does not describe the files (version, sha512, size), when a
// or when the VPS already
// has a versioned file. It never removes anything. The VPS password is read from SSHPASS (sshpass -e); nothing here
// writes it down. --dry-run checks the files and prints the uploads without making them. For a Mac build it also prints
// which signature the app carries (self-signed, ad-hoc or Developer ID), read with codesign; it never refuses for that.
// Layout: updates/code/[nightly/]<platform>/ gets the feed yml, the updater's zip or exe and its blockmap; a stable
// release's download (the .dmg, or the installer) also goes to releases/.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  VPS_HOST,
  VPS_ROOT,
  digestFile,
  expectedFiles,
  feedPath,
  feedProblems,
  feedUrl,
  parseReleaseArgs,
  parseUpdateYml,
} from "./releaseFeed.mjs";
import { describeMacSignature, readMacSignature } from "./macSignature.mjs";

const desktopDir = fileURLToPath(new URL("..", import.meta.url));
const releaseDir = join(desktopDir, "release");
const USAGE = "usage: node scripts/release.mjs --version 0.1.1 [--channel stable|nightly] [--platform mac|win] [--dry-run]";

const fail = (message) => {
  console.error(`release: ${message}`);
  process.exit(1);
};

let options;
try {
  options = parseReleaseArgs(process.argv.slice(2));
} catch (error) {
  fail(`${error.message}\n${USAGE}`);
}
const { version, channel, platform, dryRun } = options;
const names = expectedFiles(platform, version);
const isMac = platform === "mac";
const remoteDir = `${VPS_ROOT}/${feedPath(channel, platform)}`;
// Downloads sit at the top of VPS_ROOT: Caddy serves that folder at https://tryferryman.com/releases/<file>.
const releasesDir = VPS_ROOT;
const publicYmlUrl = `${feedUrl(channel, platform)}/${names.yml}`;

console.log(`${dryRun ? "dry run: " : ""}release ${version} (${channel}, ${platform}) from ${releaseDir}`);

// a. Every file the release needs is there.
const needed = [...new Set([names.yml, names.artifact, names.blockmap, names.download])];
const missing = needed.filter((name) => !existsSync(join(releaseDir, name)));
if (missing.length > 0) fail(`missing in ${releaseDir}: ${missing.join(", ")}. Build it first (node scripts/package.mjs).`);

// b. latest*.yml describes these files: version, sha512 and size.
const feed = parseUpdateYml(readFileSync(join(releaseDir, names.yml), "utf8"));
const digests = {};
for (const name of [...new Set([names.artifact, names.download])]) {
  digests[name] = await digestFile(join(releaseDir, name));
}
const problems = feedProblems({ feed, version, artifact: names.artifact, local: digests });
if (problems.length > 0) fail(`${names.yml} does not match the build:\n  ${problems.join("\n  ")}`);
console.log(`ok: ${names.yml} matches ${needed.filter((name) => name !== names.yml).join(", ")}`);

// c. A Mac build needs no Developer ID: the app installs its own Mac updates (macUpdate.ts) and checks the
// SHA-512 in latest-mac.yml first. It is noted here so the release is not mistaken for a signed one.
// The signature, from codesign: a self-signed build keeps one code identity across releases (macOS keeps permissions it
// granted by identity); an ad-hoc one changes identity every build. Either way, without a Developer ID the keychain asks
// once after each update. Both are published; only noted here.
if (isMac) {
  const app = ["mac-arm64", "mac"].map((dir) => join(releaseDir, dir, "Ferryman Code.app")).find((path) => existsSync(path));
  console.log(app === undefined ? "signing: no Ferryman Code.app in release/ to read the signature of" : `signing: ${describeMacSignature(readMacSignature(app))}`);
  console.log("note: this Mac build's updates are installed by the app itself (Update now), with or without a Developer ID.");
}
// A test build (made without --public or --release) takes the test overrides and reports itself as "test": never one
// to publish.
{
  const marker = isMac
    ? join(releaseDir, "mac-arm64", "Ferryman Code.app", "Contents", "Resources", "test-build")
    : join(releaseDir, "win-unpacked", "resources", "test-build");
  if (existsSync(marker)) fail(`this is a test build (${marker} exists). Build it with: node scripts/package.mjs --public`);
}

// The uploads, the feed yml last so a half-done upload is never the one the feed names.
const uploads = [
  { file: names.artifact, dir: remoteDir },
  { file: names.blockmap, dir: remoteDir },
];
if (channel === "stable") uploads.push({ file: names.download, dir: releasesDir });
uploads.push({ file: names.yml, dir: remoteDir });
// The versioned files must not exist on the VPS yet; latest*.yml is replaced on purpose.
const versioned = uploads.filter(({ file }) => file !== names.yml);

const sshpass = (args, options = {}) => spawnSync("sshpass", ["-e", ...args], { encoding: "utf8", ...options });

if (dryRun) {
  console.log(`would ssh ${VPS_HOST} (password from SSHPASS, not shown): check that no file exists, then:`);
  for (const dir of [...new Set(uploads.map(({ dir }) => dir))]) console.log(`  ssh ${VPS_HOST} mkdir -p ${dir}`);
  for (const { file, dir } of uploads) console.log(`  sshpass -e scp ${join(releaseDir, file)} ${VPS_HOST}:${dir}/`);
  console.log(`would then fetch ${publicYmlUrl} and compare its sha512 for ${names.artifact} with the local file`);
  console.log("dry run: nothing was uploaded.");
  process.exit(0);
}

// Real run from here on.
if (!process.env.SSHPASS) fail("SSHPASS is not set: export the VPS password in the environment (it is never stored).");
if (spawnSync("sshpass", ["-V"]).error) fail("sshpass is not installed (brew install hudochenkov/sshpass/sshpass).");

const paths = versioned.map(({ file, dir }) => `${dir}/${file}`);
const existing = sshpass([
  "ssh",
  VPS_HOST,
  paths.map((path) => `if [ -e '${path}' ]; then echo "EXISTS ${path}"; fi`).join("; "),
]);
if (existing.status !== 0) fail(`could not check the VPS: ${existing.stderr.trim()}`);
if (existing.stdout.trim() !== "") fail(`the VPS already has these, and releases are never overwritten:\n  ${existing.stdout.trim().replace(/^EXISTS /gm, "")}`);

const helper = sshpass(["ssh", VPS_HOST, "test -x /root/ferryman-publish-feed.sh && echo yes || echo no"]);
if (helper.stdout.trim() === "yes")
  console.log("note: the VPS has /root/ferryman-publish-feed.sh; this script uploads with scp directly (its arguments are not documented here)");

const mkdirs = [...new Set(uploads.map(({ dir }) => dir))];
const made = sshpass(["ssh", VPS_HOST, `mkdir -p ${mkdirs.join(" ")}`], { stdio: "inherit" });
if (made.status !== 0) fail("could not create the directories on the VPS");

for (const { file, dir } of uploads) {
  console.log(`upload ${file} -> ${dir}/`);
  const sent = sshpass(["scp", join(releaseDir, file), `${VPS_HOST}:${dir}/`], { stdio: "inherit" });
  if (sent.status !== 0) fail(`scp of ${file} failed; the feed yml was not replaced`);
}

// e. The public feed serves the new yml, and its sha512 is the local one. Caddy may take a moment after the upload.
let served;
for (let attempt = 1; attempt <= 6 && served === undefined; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, attempt === 1 ? 0 : 5000));
  try {
    const response = await fetch(publicYmlUrl, { cache: "no-store", headers: { "cache-control": "no-cache" } });
    if (response.ok) served = parseUpdateYml(await response.text());
    else console.warn(`attempt ${attempt}: ${publicYmlUrl} answered ${response.status}`);
  } catch (error) {
    console.warn(`attempt ${attempt}: could not fetch ${publicYmlUrl}: ${error.message}`);
  }
}
if (served === undefined) fail(`${publicYmlUrl} did not answer after the upload`);
const servedProblems = feedProblems({ feed: served, version, artifact: names.artifact, local: { [names.artifact]: digests[names.artifact] } });
if (servedProblems.length > 0) fail(`${publicYmlUrl} does not serve this build:\n  ${servedProblems.join("\n  ")}`);
console.log(`ok: ${publicYmlUrl} serves ${version} with the local sha512 of ${names.artifact}`);
