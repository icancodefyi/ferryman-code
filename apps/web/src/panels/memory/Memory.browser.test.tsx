// Relay: the Memory card in the Overview and the Memory view, in Chromium against the scripted runtime. A person sees what
// a chat keeps, opens the view, reads what a new agent would be told, and records and removes a decision there.
import type { ChatDecision } from "@caveman-app/session-protocol";
import { expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { mountApp } from "../../../test/app.tsx";
import { exchange, runtimeFixture, workspace } from "../../../test/fixtures.ts";
import type { SessionPeer } from "../../../test/session-peer.ts";
import { openSurface } from "../store.ts";
import "../surfaces.tsx";

const MAP = "Repository map (commit 1f3f5448; 100 of 407 source files, those other files import most or that changed lately; read a file before editing it):\ndata/content/index.ts: ContentSection, RelatedPage\nlib/store-products.ts: PRODUCTS, StoreProduct";

function runtime(peer: SessionPeer, held: ChatDecision[], map: "ready" | "building" = "ready") {
  peer.on("workspace.decisions", () => ({ decisions: [...held] }));
  peer.on("workspace.decision_add", (p) => {
    held.push({ id: `d${held.length + 1}`, text: p.text.trim(), at: "2026-12-06T10:00:00.000Z" });
    return { decisions: [...held], added: true };
  });
  peer.on("workspace.decision_remove", (p) => {
    const at = held.findIndex((d) => d.id === p.decision_id);
    if (at >= 0) held.splice(at, 1);
    return { decisions: [...held] };
  });
  peer.on("workspace.memory", () => {
    const decisions = held.length === 0 ? "" : `Decisions already made in this chat (keep to them unless the person says otherwise):\n${held.map((d) => `- ${d.text}`).join("\n")}\n\n`;
    const text = `${decisions}${map === "ready" ? MAP : ""}`;
    return {
      decisions: [...held],
      card: "Chat state (Relay card):\n- Asked so far: 1. All of them, oldest first:\n  - Why does login redirect twice?\n- Last answer: Because the guard runs on both routes.",
      earlier: { count: 142 },
      map: map === "ready" ? { state: "ready" as const, head: "1f3f5448aa", files: 407, shown: 100, text: MAP, sent: true } : { state: "building" as const },
      preview: { text, tokens: Math.ceil(text.length / 4), included: { note: false, decisions: held.length > 0, prior: false, map: map === "ready" } },
    };
  });
}

const fixture = () =>
  runtimeFixture({
    workspaces: [workspace("ws-1", { title: "Fix the login redirect" })],
    events: { "ws-1": exchange("t1", "Why does login redirect twice?", "Because the guard runs on both routes.") },
  });

test("the Overview's Memory card shows what the chat keeps and opens the Memory view, where decisions are recorded and removed", async () => {
  const held: ChatDecision[] = [{ id: "d0", text: "We use Postgres, not MySQL, for JSONB.", at: "2026-12-06T09:00:00.000Z" }];
  const { peer } = await mountApp("/w/ws-1", fixture(), {}, { setup: (p) => runtime(p, held) });
  await expect.element(page.getByText("Because the guard runs on both routes.")).toBeVisible();
  openSurface("ws-1", "overview", {});

  const card = page.getByRole("button", { name: /^Memory/ });
  await expect.element(card).toBeVisible();
  await expect.element(page.getByText("1 decision · 142 earlier · map")).toBeVisible();
  await userEvent.click(card);
  await expect.element(page.getByText("We use Postgres, not MySQL, for JSONB.", { exact: true })).toBeVisible();
  await expect.element(page.getByText("100 of 407 files")).toBeVisible();
  await commands.saveProof("relay-memory-card");

  await userEvent.click(page.getByRole("button", { name: /Open the Memory view/ }));
  await expect.element(page.getByText("What the next agent is told")).toBeVisible();
  await expect.element(page.getByLabelText("What an agent would be sent")).toBeVisible();
  await expect.element(page.getByText(/Includes decisions, project map\./)).toBeVisible();
  await commands.saveProof("relay-memory-view");

  const field = page.getByRole("textbox", { name: "New decision" }).last();
  await userEvent.fill(field, "The codename is PELICAN-7.");
  await userEvent.click(page.getByRole("button", { name: "Add", exact: true }).last());
  await expect.poll(() => peer.callsOf("workspace.decision_add").map((c) => c.params.text)).toEqual(["The codename is PELICAN-7."]);
  await expect.poll(() => page.getByLabelText("What an agent would be sent").element().textContent).toContain("The codename is PELICAN-7.");

  await userEvent.click(page.getByRole("button", { name: "Remove: The codename is PELICAN-7." }));
  await expect.poll(() => peer.callsOf("workspace.decision_remove")).toHaveLength(1);
});

test("while the map is being built the view says so, and does not offer to rebuild it", async () => {
  const held: ChatDecision[] = [];
  await mountApp("/w/ws-1", fixture(), {}, { setup: (p) => runtime(p, held, "building") });
  await expect.element(page.getByText("Because the guard runs on both routes.")).toBeVisible();
  openSurface("ws-1", "memory", {});
  await expect.element(page.getByText("Reading the project's files. This takes a few seconds.")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Rebuild the map" })).toBeDisabled();
});

test("a map that handoffs leave out is shown as off, with the reason, and cannot be rebuilt", async () => {
  await mountApp("/w/ws-1", fixture(), {}, {
    setup: (peer) => {
      peer.on("workspace.memory", () => ({
        decisions: [],
        card: null,
        earlier: { count: 0 },
        map: { state: "ready" as const, head: "1f3f5448aa", files: 407, shown: 100, text: MAP, sent: false, off: true },
        preview: { text: "", tokens: 0, included: { note: false, decisions: false, prior: false, map: false } },
      }));
    },
  });
  await expect.element(page.getByText("Because the guard runs on both routes.")).toBeVisible();
  openSurface("ws-1", "memory", {});
  await expect.element(page.getByText(/Not sent\. Relay measured a project map/)).toBeVisible();
  await expect.element(page.getByText("Off", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Rebuild the map" })).toBeDisabled();
});
