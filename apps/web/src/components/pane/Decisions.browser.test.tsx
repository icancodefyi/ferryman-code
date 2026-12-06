// Relay: the decisions control in a chat's header, in Chromium against the scripted runtime. A person records what they
// settled, sees it listed, and removes it; every call goes to the runtime's decisions methods.
import type { ChatDecision } from "@caveman-app/session-protocol";
import { expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { mountApp } from "../../../test/app.tsx";
import { exchange, runtimeFixture, workspace } from "../../../test/fixtures.ts";
import { PeerError } from "../../../test/session-peer.ts";

const fixture = () =>
  runtimeFixture({
    workspaces: [workspace("ws-1", { title: "Fix the login redirect" })],
    events: { "ws-1": exchange("t1", "Why does login redirect twice?", "Because the guard runs on both routes.") },
  });

test("a person records a decision, sees it, and removes it", async () => {
  const held: ChatDecision[] = [];
  const { peer } = await mountApp("/w/ws-1", fixture(), {}, {
    setup: (p) => {
      p.on("workspace.decisions", () => ({ decisions: [...held] }));
      p.on("workspace.decision_add", (params) => {
        held.push({ id: `d${held.length + 1}`, text: params.text.trim(), at: "2026-12-06T10:00:00.000Z" });
        return { decisions: [...held], added: true };
      });
      p.on("workspace.decision_remove", (params) => {
        const at = held.findIndex((d) => d.id === params.decision_id);
        if (at >= 0) held.splice(at, 1);
        return { decisions: [...held] };
      });
    },
  });
  await expect.element(page.getByText("Because the guard runs on both routes.")).toBeVisible();

  await userEvent.click(page.getByRole("button", { name: "Decisions", exact: true }));
  await expect.element(page.getByText("Decisions in this chat")).toBeVisible();
  await expect.element(page.getByText(/None yet/)).toBeVisible();
  await commands.saveProof("relay-decisions-empty");

  await userEvent.fill(page.getByRole("textbox", { name: "New decision" }), "We use Postgres, not MySQL, for JSONB.");
  await userEvent.click(page.getByRole("button", { name: "Add", exact: true }));
  await expect.element(page.getByText("We use Postgres, not MySQL, for JSONB.")).toBeVisible();
  expect(peer.callsOf("workspace.decision_add").map((c) => c.params.text)).toEqual(["We use Postgres, not MySQL, for JSONB."]);
  await commands.saveProof("relay-decisions-one");

  await userEvent.click(page.getByRole("button", { name: "Remove: We use Postgres, not MySQL, for JSONB." }));
  await expect.element(page.getByText(/None yet/)).toBeVisible();
  expect(peer.callsOf("workspace.decision_remove")).toHaveLength(1);
});

test("a refusal from the runtime is said in the popover and nothing is listed", async () => {
  await mountApp("/w/ws-1", fixture(), {}, {
    setup: (p) => {
      p.on("workspace.decisions", () => ({ decisions: [] }));
      p.on("workspace.decision_add", () => {
        throw new PeerError("invalid_params", "Keep a decision to 400 characters; this one is 401.");
      });
    },
  });
  await expect.element(page.getByText("Because the guard runs on both routes.")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Decisions", exact: true }));
  await userEvent.fill(page.getByRole("textbox", { name: "New decision" }), "too long");
  await userEvent.click(page.getByRole("button", { name: "Add", exact: true }));
  await expect.element(page.getByText("Keep a decision to 400 characters; this one is 401.")).toBeVisible();
});
