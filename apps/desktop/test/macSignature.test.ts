import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs scripts without type declarations
import * as macSignature from "../scripts/macSignature.mjs";

const { describeMacSignature, hasTrustedIdentity, parseMacSignature, selfSignedProblems } = macSignature;

// codesign -dv (stderr) and codesign -d -r - (stdout), as written by the tools on macOS.
const ADHOC_DV = `Executable=/x/Ferryman Code.app/Contents/MacOS/Ferryman Code
Identifier=in.impiclabs.ferrymancode
Format=app bundle with Mach-O thin (arm64)
CodeDirectory v=20500 size=412345 flags=0x2(adhoc) hashes=6400+7 location=embedded
Signature=adhoc
Info.plist entries=38
TeamIdentifier=not set
Sealed Resources version=2 rules=13 files=2211
`;
const ADHOC_DR = `designated => cdhash H"5c1a9e0f2b7d4c3a8e6f1b0d9c8a7e6f5d4c3b2a"\n`;

const SELF_DV = `Executable=/x/Ferryman Code.app/Contents/MacOS/Ferryman Code
Identifier=in.impiclabs.ferrymancode
Format=app bundle with Mach-O thin (arm64)
CodeDirectory v=20500 size=412345 flags=0x10000(runtime) hashes=6400+7 location=embedded
Authority=Ferryman Code Self-Signed
TeamIdentifier=not set
Sealed Resources version=2 rules=13 files=2211
`;
const SELF_DR = `designated => identifier "in.impiclabs.ferrymancode" and certificate leaf = H"9f8e7d6c5b4a39281706f5e4d3c2b1a098765432"\n`;

const DEVID_DV = `Executable=/x/Ferryman Code.app/Contents/MacOS/Ferryman Code
Identifier=in.impiclabs.ferrymancode
CodeDirectory v=20500 size=412345 flags=0x10000(runtime) hashes=6400+7 location=embedded
Authority=Developer ID Application: Impic Labs (ABCDE12345)
Authority=Developer ID Certification Authority
Authority=Apple Root CA
TeamIdentifier=ABCDE12345
`;
const DEVID_DR = `designated => identifier "in.impiclabs.ferrymancode" and anchor apple generic and certificate leaf[subject.OU] = "ABCDE12345" and certificate 1[field.1.2.840.113635.100.6.2.6] /* exists */\n`;

const FIND_IDENTITY = `  1) 0123456789ABCDEF0123456789ABCDEF01234567 "Ferryman Code Self-Signed"
     1 valid identities found
`;
const FIND_NONE = `     0 valid identities found
`;

describe("parseMacSignature", () => {
  it("reads an ad-hoc build: no authority, a cdhash requirement", () => {
    const signature = parseMacSignature(ADHOC_DV + ADHOC_DR);
    expect(signature.kind).toBe("adhoc");
    expect(signature.authority).toBeNull();
    expect(signature.requirement).toBe(`cdhash H"5c1a9e0f2b7d4c3a8e6f1b0d9c8a7e6f5d4c3b2a"`);
  });

  it("reads a self-signed build: the Ferryman Code Self-Signed authority, a certificate leaf requirement", () => {
    const signature = parseMacSignature(SELF_DV + SELF_DR);
    expect(signature.kind).toBe("self-signed");
    expect(signature.authority).toBe("Ferryman Code Self-Signed");
    expect(signature.requirement).toContain("certificate leaf = H");
    expect(signature.requirement).not.toContain("cdhash");
  });

  it("reads a Developer ID build by its leaf authority", () => {
    const signature = parseMacSignature(DEVID_DV + DEVID_DR);
    expect(signature.kind).toBe("developer-id");
    expect(signature.authority).toBe("Developer ID Application: Impic Labs (ABCDE12345)");
  });

  it("reads another certificate as other, and no output as unknown", () => {
    expect(parseMacSignature("Authority=Apple Development: someone (ABCDE)\nAuthority=Apple Root CA\n").kind).toBe("other");
    expect(parseMacSignature("").kind).toBe("unknown");
    expect(parseMacSignature("").requirement).toBeNull();
  });

  it("does not take a self-signed name for a similar one", () => {
    expect(parseMacSignature("Authority=Ferryman Code Self-Signed Old\n").kind).toBe("other");
  });
});

describe("selfSignedProblems", () => {
  it("accepts the stable identity: identifier and certificate leaf, no cdhash, the self-signed authority", () => {
    expect(selfSignedProblems(parseMacSignature(SELF_DV + SELF_DR))).toEqual([]);
  });

  it("rejects an ad-hoc build, whose requirement pins the cdhash", () => {
    const problems = selfSignedProblems(parseMacSignature(ADHOC_DV + ADHOC_DR));
    expect(problems.some((p: string) => p.includes("cdhash"))).toBe(true);
    expect(problems.some((p: string) => p.includes("certificate leaf"))).toBe(true);
    expect(problems.some((p: string) => p.includes("Ferryman Code Self-Signed"))).toBe(true);
  });

  it("rejects a Developer ID build (wrong authority)", () => {
    const problems = selfSignedProblems(parseMacSignature(DEVID_DV + DEVID_DR));
    expect(problems.some((p: string) => p.includes("not Ferryman Code Self-Signed"))).toBe(true);
  });

  it("rejects a requirement that names another identifier, and a missing requirement", () => {
    const other = SELF_DR.replace("in.impiclabs.ferrymancode", "in.example.other");
    expect(selfSignedProblems(parseMacSignature(SELF_DV + other)).some((p: string) => p.includes("in.impiclabs.ferrymancode"))).toBe(true);
    expect(selfSignedProblems(parseMacSignature(SELF_DV)).some((p: string) => p.includes("no designated requirement"))).toBe(true);
  });
});

describe("hasTrustedIdentity", () => {
  it("finds the named identity in security find-identity -v -p codesigning output", () => {
    expect(hasTrustedIdentity(FIND_IDENTITY, "Ferryman Code Self-Signed")).toBe(true);
  });

  it("is false when no identity is valid, or only a similar name is", () => {
    expect(hasTrustedIdentity(FIND_NONE, "Ferryman Code Self-Signed")).toBe(false);
    expect(hasTrustedIdentity("", "Ferryman Code Self-Signed")).toBe(false);
    expect(hasTrustedIdentity(FIND_IDENTITY.replace("Self-Signed", "Self-Signed Old"), "Ferryman Code Self-Signed")).toBe(false);
  });
});

describe("describeMacSignature", () => {
  it("says the self-signed identity is stable, and warns about ad-hoc builds without refusing them", () => {
    expect(describeMacSignature(parseMacSignature(SELF_DV + SELF_DR))).toContain("stable identity");
    const adhoc = describeMacSignature(parseMacSignature(ADHOC_DV + ADHOC_DR));
    expect(adhoc).toMatch(/^ad-hoc: WARNING/);
    expect(adhoc).toContain("forgets permissions");
    // Neither identity stops the keychain prompt: only a Developer ID does (tested on a real keychain).
    expect(describeMacSignature(parseMacSignature(SELF_DV + SELF_DR))).toContain("keychain still asks");
    expect(describeMacSignature(parseMacSignature(DEVID_DV + DEVID_DR))).toMatch(/^Developer ID: Developer ID Application/);
  });
});
