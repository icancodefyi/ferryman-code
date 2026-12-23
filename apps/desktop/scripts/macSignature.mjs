// What a Mac app is signed with, read from codesign's own output, for scripts/package.mjs (the self-signed build's
// check) and scripts/release.mjs (the printed verdict). A self-signed build keeps one code identity across releases:
// its designated requirement names the certificate (`certificate leaf = H"..."`) and the app's identifier, not the
// build's cdhash, which changes with every build. The pure parts are tested in test/macSignature.test.ts.
import { spawnSync } from "node:child_process";

/** The certificate's name in the login keychain, the one FERRYMAN_MAC_SIGN_IDENTITY is set to. */
export const SELF_SIGNED_IDENTITY = "Ferryman Code Self-Signed";
export const APP_IDENTIFIER = "in.impiclabs.ferrymancode";

/**
 * Parses `codesign -dvv` (the level that lists the Authority lines) and `codesign -dr -` output (either or both streams, concatenated). `kind` is 'adhoc',
 * 'self-signed' (the authority is SELF_SIGNED_IDENTITY), 'developer-id', 'other' (another certificate) or 'unknown'
 * (no signature output at all). `authority` is the leaf certificate's name; `requirement` the designated requirement.
 */
export function parseMacSignature(text) {
  const authorities = [...text.matchAll(/^Authority=(.+)$/gm)].map((match) => match[1].trim());
  const requirement = /^designated\s*=>\s*(.+)$/m.exec(text)?.[1].trim() ?? null;
  const authority = authorities[0] ?? null;
  let kind = "unknown";
  if (/^Signature=adhoc$/m.test(text) || (authority === null && requirement !== null && /\bcdhash\b/.test(requirement))) kind = "adhoc";
  else if (authority === SELF_SIGNED_IDENTITY) kind = "self-signed";
  else if (authority?.startsWith("Developer ID Application:")) kind = "developer-id";
  else if (authority !== null) kind = "other";
  return { kind, authority, requirement };
}

/**
 * Problems with a self-signed build's signature: the identifier and the certificate leaf must be in the designated
 * requirement, a cdhash must not be, and the leaf must be SELF_SIGNED_IDENTITY. Empty when it is the stable identity.
 */
export function selfSignedProblems(signature) {
  const problems = [];
  const { requirement, authority } = signature;
  if (requirement === null) problems.push("codesign printed no designated requirement");
  else {
    if (!requirement.includes(`identifier "${APP_IDENTIFIER}"`)) problems.push(`the designated requirement does not name the identifier ${APP_IDENTIFIER}`);
    if (!requirement.includes("certificate leaf")) problems.push("the designated requirement does not pin a certificate leaf");
    if (requirement.includes("cdhash")) problems.push("the designated requirement pins the build's cdhash, which changes with every build");
  }
  if (authority !== SELF_SIGNED_IDENTITY) problems.push(`the signing authority is ${authority ?? "none"}, not ${SELF_SIGNED_IDENTITY}`);
  return problems;
}

/**
 * True when `security find-identity -v -p codesigning` lists `name` as a valid identity. A self-signed certificate that
 * is not trusted for Code Signing is absent from that list, which is what electron-builder itself looks at.
 */
export function hasTrustedIdentity(findIdentityOutput, name) {
  return findIdentityOutput
    .split("\n")
    .some((line) => /^\s*\d+\)\s+[0-9A-F]{40}\s/.test(line) && line.includes(`"${name}"`));
}

/** The signature of a built .app, from codesign (read-only). */
export function readMacSignature(appPath) {
  const details = spawnSync("codesign", ["-dvv", appPath], { encoding: "utf8" });
  const requirement = spawnSync("codesign", ["-d", "-r", "-", appPath], { encoding: "utf8" });
  return parseMacSignature(`${details.stdout ?? ""}${details.stderr ?? ""}\n${requirement.stdout ?? ""}${requirement.stderr ?? ""}`);
}

/** The line release.mjs prints for a Mac build, from its signature. Never refuses: an ad-hoc build is still published. */
export function describeMacSignature(signature) {
  switch (signature.kind) {
    case "self-signed":
      return `self-signed: ${signature.authority} (stable identity: macOS keeps permissions granted by identity across updates; the keychain still asks once per update without a Developer ID)`;
    case "developer-id":
      return `Developer ID: ${signature.authority}`;
    case "adhoc":
      return "ad-hoc: WARNING: every update has a new code identity, so macOS forgets permissions it granted (Files and Folders, Accessibility). Use FERRYMAN_MAC_SIGN_IDENTITY for a stable identity.";
    default:
      return `${signature.kind}${signature.authority ? `: ${signature.authority}` : ""}`;
  }
}
