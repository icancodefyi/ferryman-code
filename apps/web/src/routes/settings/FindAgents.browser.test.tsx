// Ferryman: Settings > Models & keys, in Chromium against the scripted runtime. One button looks for every agent on the
// computer (the ones with a driver of their own and the ones that speak the Agent Client Protocol), says what it found,
// and turns on what is there. For an agent it does not know, Add by command takes the command that starts it. A bad
// command says what went wrong. An agent added this way is removed from its own row.
import type { EngineDescriptor } from "@ferryman/session-protocol";
import { expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { mountApp } from "../../../test/app.tsx";
import { ENGINE, runtimeFixture } from "../../../test/fixtures.ts";
import { PeerError } from "../../../test/session-peer.ts";

const agent = (id: string, label: string, state: EngineDescriptor["auth"]["state"] = "signed_in"): EngineDescriptor => ({
  ...ENGINE,
  id: id as EngineDescriptor["id"],
  label,
  default_model: "default",
  models: [{ id: "default", label: "Default", efforts: [] }],
  auth: { state, accounts: [] },
});

const CLINE = agent("acp:cline", "Cline");

test("Find agents turns on Cline, says what else it looked for, and Remove takes it away again", async () => {
  const engines: EngineDescriptor[] = [ENGINE, agent("claude-agent", "Claude Agent"), agent("codex", "Codex")];
  const { peer } = await mountApp("/settings/models", runtimeFixture({ engines }), {}, {
    setup: (p) => {
      p.on("engine.list", () => ({ engines: [...engines] }));
      p.on("engine.scan", () => {
        if (!engines.some((e) => e.id === "acp:cline")) engines.push(CLINE);
        return {
          engines: [
            { engine: "claude-agent", found: "ready" },
            { engine: "codex", found: "ready" },
            { engine: "acp:cline", found: "ready", label: "Cline" },
            { engine: "acp:gemini", found: "not_found", label: "Gemini CLI" },
            { engine: "acp:goose", found: "not_found", label: "Goose" },
          ],
        };
      });
      p.on("agent.remove", (params) => {
        const at = engines.findIndex((e) => e.id === params.engine);
        if (at >= 0) engines.splice(at, 1);
        return { removed: at >= 0 };
      });
    },
  });

  // One button, with what it does said beside it.
  await expect.element(page.getByRole("button", { name: "Find agents" })).toBeVisible();
  await expect.element(page.getByText(/for the agents you already use/)).toBeVisible();
  await commands.saveProof("relay-find-agents-before");

  await userEvent.click(page.getByRole("button", { name: "Find agents" }));
  await expect.element(page.getByText(/In use: Claude Agent, Codex and Cline\./)).toBeVisible();
  await expect.element(page.getByText(/Also looked for Gemini CLI and Goose: not installed\./)).toBeVisible();
  expect(peer.callsOf("engine.scan")).toHaveLength(1);
  // Cline is a row of its own now.
  await expect.element(page.getByRole("button", { name: "Cline", exact: true })).toBeVisible();
  await commands.saveProof("relay-find-agents-after");

  // Its row opens onto Remove.
  await userEvent.click(page.getByRole("button", { name: "Cline", exact: true }));
  await expect.element(page.getByText("Remove this agent")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Remove", exact: true }));
  await expect.element(page.getByRole("button", { name: "Cline", exact: true })).not.toBeInTheDocument();
  expect(peer.callsOf("agent.remove").map((c) => c.params.engine)).toEqual(["acp:cline"]);
});

test("Add by command is folded away, adds an agent from its command, and a bad command says why", async () => {
  const engines: EngineDescriptor[] = [ENGINE, agent("claude-agent", "Claude Agent")];
  const { peer } = await mountApp("/settings/models", runtimeFixture({ engines }), {}, {
    setup: (p) => {
      p.on("engine.list", () => ({ engines: [...engines] }));
      p.on("agent.add", (params) => {
        if (params.command.trim() === "ls") {
          throw new PeerError("invalid_params", "It stopped without answering. Check that `ls` starts an Agent Client Protocol (ACP) agent.");
        }
        engines.push(CLINE);
        return { engine: "acp:cline", label: "Cline", found: "ready" };
      });
    },
  });

  // Folded: the page has one button for the common case.
  await expect.element(page.getByRole("button", { name: "Add by command" })).toBeVisible();
  await expect.element(page.getByRole("textbox")).not.toBeInTheDocument();

  await userEvent.click(page.getByRole("button", { name: "Add by command" }));
  const box = page.getByRole("textbox", { name: /The command that starts the agent/ });
  await expect.element(box).toBeVisible();
  // Nothing to send until something is typed.
  await expect.element(page.getByRole("button", { name: "Add", exact: true })).toBeDisabled();

  await userEvent.fill(box, "ls");
  await userEvent.click(page.getByRole("button", { name: "Add", exact: true }));
  await expect.element(page.getByText(/Check that `ls` starts an Agent Client Protocol \(ACP\) agent\./)).toBeVisible();
  await commands.saveProof("relay-add-by-command-refused");

  await userEvent.fill(box, "cline --acp");
  await userEvent.click(page.getByRole("button", { name: "Add", exact: true }));
  await expect.element(page.getByText("Cline is added and ready.")).toBeVisible();
  expect(peer.callsOf("agent.add").map((c) => c.params.command)).toEqual(["ls", "cline --acp"]);
  await expect.element(page.getByRole("button", { name: "Cline", exact: true })).toBeVisible();
  await commands.saveProof("relay-add-by-command-added");
});
