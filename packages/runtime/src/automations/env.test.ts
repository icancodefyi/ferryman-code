import { describe, expect, it } from "vitest";

import { HARNESS_LEVERS } from "@ferryman/provider-ferryman/levers";

import { envSnapshot, LEVER_EVIDENCE, offlineEnv } from "./env.ts";

const provider = (over: Record<string, unknown>) =>
  ({
    instanceId: "claudeAgent",
    enabled: true,
    installed: true,
    status: "ready",
    auth: { status: "authenticated", type: "apiKey" },
    models: [{ slug: "claude-opus-5-5" }, { slug: "claude-sonnet-5-5" }, { slug: "claude-haiku-5-5" }],
    ...over,
  }) as never;

describe("the environment explain and check see", () => {
  it("resolves each engine's classes from its own model, and says why an engine cannot run", () => {
    const env = envSnapshot({
      defaultEngine: "claude-agent",
      engines: [
        { id: "claude-agent", provider: provider({ auth: { status: "authenticated", type: "claudeAi" } }), defaultModel: "claude-opus-5-5" },
        { id: "codex", provider: provider({ instanceId: "codex", installed: false, models: [{ slug: "gpt-6-luna" }] }) },
        { id: "ferryman" },
      ],
    });
    expect(env.classes["claude-agent"]).toEqual({ fast: "claude-haiku-5-5", base: "claude-sonnet-5-5", frontier: "claude-opus-5-5", source: "Claude class table" });
    expect(env.engines).toEqual([
      { id: "claude-agent", available: true, subscription: true },
      { id: "codex", available: false, reason: "it is not installed" },
      { id: "ferryman", available: false, reason: "it is not set up in Ferryman Code" },
    ]);
    expect(env.servedTriggers).toEqual(["manual", "schedule", "github"]);
  });

  it("reads the class table beside a listed model when the default is Auto", () => {
    const env = envSnapshot({ defaultEngine: "ferryman", engines: [{ id: "ferryman", provider: provider({ instanceId: "ferryman" }), defaultModel: "auto" }] });
    expect(env.classes.ferryman?.base).toBe("claude-sonnet-5-5");
  });

  it("sums the Ferryman harness up in one measured row, then lists what it does, and says other engines get none of it", () => {
    const env = envSnapshot({ defaultEngine: "codex", engines: [{ id: "codex", provider: provider({ instanceId: "codex" }) }] });
    const ferryman = env.levers.filter((l) => l.engine === "ferryman");
    expect(ferryman[0]).toEqual({ engine: "ferryman", id: "all", label: "Ferryman harness", on: true, evidence: LEVER_EVIDENCE });
    // Measured against the classic engine it replaced, in the app's own runner.
    expect(LEVER_EVIDENCE).toMatch(/classic engine.*0\.47x.*48\/48.*44\/48/);
    // Everything provider-ferryman says the harness does, in its words, each always on.
    expect(ferryman.slice(1).map((l) => [l.id, l.label])).toEqual(Object.entries(HARNESS_LEVERS));
    for (const l of ferryman) expect(l.label, l.id).toMatch(/^[A-Z]/);
    expect(ferryman.every((l) => l.on)).toBe(true);
    expect(env.levers.find((l) => l.engine === "codex")).toMatchObject({ on: false, evidence: "they run on the ferryman engine only" });
  });

  it("names nothing of the classic engine: no compression, Keep, sidekick or engine binary", () => {
    const env = envSnapshot({ defaultEngine: "ferryman", engines: [] });
    expect(env.levers.filter((l) => !l.on)).toEqual([]);
    expect(env.levers.some((l) => ["compression", "keep", "fusion", "logDigest"].includes(l.id))).toBe(false);
    expect(JSON.stringify(env.levers)).not.toMatch(/sidekick|compress|ferryman-engine/i);
    expect(env.levers[0]!.evidence).toBe(LEVER_EVIDENCE);
  });

  it("offline, knows no engines and keeps the trigger home", () => {
    expect(offlineEnv("github-actions")).toMatchObject({ host: "this-mac", engines: [], classes: {}, triggerHome: "github-actions", offline: true });
  });
});
