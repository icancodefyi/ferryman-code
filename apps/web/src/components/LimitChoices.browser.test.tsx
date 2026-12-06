// Ferryman: a turn stopped by a usage limit, in Chromium against the scripted runtime. The error offers the other signed-in
// agents that are not used up, with how much of their own limit is used, and pressing one sends the person's last
// message again there. Nothing is switched or sent before they press.
import type { EngineDescriptor } from "@ferryman/session-protocol";
import { expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { mountApp } from "../../test/app.tsx";
import { ENGINE, runtimeFixture, workspace } from "../../test/fixtures.ts";

const window = (used: number) => ({ id: "five_hour", label: "5h", kind: "session" as const, used_percent: used, resets_at: new Date(Date.now() + 3 * 3_600_000).toISOString() });
const engine = (id: string, label: string, model: string, used: number | null): EngineDescriptor =>
  ({
    ...ENGINE,
    id,
    label,
    models: [{ id: model, label: model, efforts: ["medium"], default_effort: "medium" }],
    default_model: model,
    auth: { state: "signed_in", accounts: [{ id: `${id}-login`, label, kind: "login", active: true }] },
    ...(used === null ? {} : { usage_limits: [window(used)] }),
  }) as unknown as EngineDescriptor;

const stopped = () =>
  runtimeFixture({
    workspaces: [workspace("ws-1", { title: "Fix the login redirect", engine: "claude-agent" })],
    engines: [engine("claude-agent", "Claude", "claude-haiku-5-5", 100), engine("codex", "Codex", "gpt-6.1-luna", 30), engine("opencode", "OpenCode", "iceman-free", null), engine("antigravity", "Antigravity", "gemini", 100)],
    events: {
      "ws-1": [
        { type: "message.done", turn_id: "t1", item_id: "t1-ask", payload: { role: "user", text: "fix the login redirect bug" } },
        { type: "turn.started", turn_id: "t1", payload: { engine: "claude-agent", model: "claude-haiku-5-5" } },
        { type: "turn.done", turn_id: "t1", payload: { status: "failed", error: "You've hit your limit. Resets 3pm.", failure: { class: "usage_limit", code: "usage_limit" } } },
      ],
    },
  });

test("a limit-stopped turn offers the agents with room, most room first, and sends nothing until one is pressed", async () => {
  const { peer } = await mountApp("/w/ws-1", stopped());
  await expect.element(page.getByText("You've hit your limit. Resets 3pm.")).toBeVisible();
  await expect.element(page.getByText("Send your message again on")).toBeVisible();
  await commands.saveProof("relay-limit-choices");
  await expect.element(page.getByRole("button", { name: "Codex · 30% used" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "OpenCode", exact: true })).toBeVisible();
  // Used up, or the agent that stopped: not offered. Only the notice's own buttons count (the sidebar has others).
  const row = page.getByText("Send your message again on").element().parentElement!;
  expect([...row.querySelectorAll("button")].map((b) => b.textContent?.trim())).toEqual(["Codex · 30% used", "OpenCode"]);
  expect(peer.callsOf("turn.submit")).toHaveLength(0);

  await userEvent.click(page.getByRole("button", { name: "Codex · 30% used" }));
  await expect.poll(() => peer.callsOf("turn.submit").map((c) => ({ text: c.params.input.text, engine: c.params.options?.engine, model: c.params.options?.model }))).toEqual([
    { text: "fix the login redirect bug", engine: "codex", model: "gpt-6.1-luna" },
  ]);
});
