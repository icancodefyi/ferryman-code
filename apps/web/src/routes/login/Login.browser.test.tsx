// Ferryman: the login, in Chromium against the scripted runtime. With a sign-in server set and nobody signed in, nothing
// of the app shows: the login does, with GitHub and Google. Choosing one asks the runtime to start the sign-in and waits
// for the browser; when the runtime says the sign-in finished, the app opens. Settings > General signs out, and the login
// is back. With no sign-in server set, none of it shows.
import type { Result } from "@ferryman/session-protocol";
import { expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { mountApp } from "../../../test/app.tsx";
import { exchange, runtimeFixture, workspace } from "../../../test/fixtures.ts";
import { PeerError } from "../../../test/session-peer.ts";

type Status = Result<"auth.status">;
const ADA = { id: "u1", name: "Ada Lovelace", email: "ada@example.com" };

const fixture = () =>
  runtimeFixture({
    workspaces: [workspace("ws-1", { title: "Fix the login redirect" })],
    events: { "ws-1": exchange("t1", "Why does login redirect twice?", "Because the guard runs on both routes.") },
  });

/** A runtime whose sign-in the test steps by hand: the test flips `status` where the provider would answer. */
function scripted(initial: Status) {
  const held = { status: initial };
  return {
    held,
    setup: (p: { on: (method: string, handler: (params: never) => unknown) => void }) => {
      p.on("auth.status", () => held.status);
      p.on("auth.begin", (params: { provider: "github" | "google" }) => {
        held.status = { configured: true, required: true, providers: ["github", "google"], signed_in: false, pending: { provider: params.provider, url: `https://github.com/login/device`, expires_at: "2026-12-07T12:00:00.000Z" } };
        return held.status;
      });
      p.on("auth.cancel", () => (held.status = { configured: true, required: true, providers: ["github", "google"], signed_in: false }));
      p.on("auth.sign_out", () => (held.status = { configured: true, required: true, providers: ["github", "google"], signed_in: false }));
    },
  };
}

test("with nobody signed in the login shows, not the app; GitHub starts a sign-in and the app opens when it finishes", async () => {
  const run = scripted({ configured: true, required: true, providers: ["github", "google"], signed_in: false });
  const { peer } = await mountApp("/w/ws-1", fixture(), {}, { setup: run.setup as never });
  await expect.element(page.getByRole("heading", { name: "Sign in to Ferryman Code" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Continue with GitHub" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  // Nothing of the app behind it.
  await expect.element(page.getByText("Because the guard runs on both routes.")).not.toBeInTheDocument();
  await commands.saveProof("relay-login-ways");

  await userEvent.click(page.getByRole("button", { name: "Continue with GitHub" }));
  await expect.element(page.getByRole("heading", { name: "Finish signing in in your browser" })).toBeVisible();
  await expect.element(page.getByText(/sign in with GitHub/)).toBeVisible();
  expect(peer.callsOf("auth.begin").map((c) => c.params.provider)).toEqual(["github"]);
  await commands.saveProof("relay-login-waiting");

  // The browser finishes: the runtime now says so, and the page, polling, moves on by itself.
  run.held.status = { configured: true, required: true, providers: ["github", "google"], signed_in: true, user: ADA };
  await expect.element(page.getByText("Because the guard runs on both routes.")).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Sign in to Ferryman Code" })).not.toBeInTheDocument();
});

test("Google is the other way in, and Use another way goes back to both", async () => {
  const run = scripted({ configured: true, required: true, providers: ["github", "google"], signed_in: false });
  const { peer } = await mountApp("/w/ws-1", fixture(), {}, { setup: run.setup as never });
  await userEvent.click(page.getByRole("button", { name: "Continue with Google" }));
  await expect.element(page.getByText(/sign in with Google/)).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Use another way" }));
  await expect.element(page.getByRole("button", { name: "Continue with GitHub" })).toBeVisible();
  expect(peer.callsOf("auth.begin").map((c) => c.params.provider)).toEqual(["google"]);
  expect(peer.callsOf("auth.cancel")).toHaveLength(1);
});

test("a sign-in the server refused says why, and the ways in stay", async () => {
  const run = scripted({ configured: true, required: true, providers: ["github", "google"], signed_in: false, error: "Your sign-in ended. Sign in again." });
  const { peer } = await mountApp("/w/ws-1", fixture(), {}, {
    setup: (p) => {
      run.setup(p as never);
      p.on("auth.begin", () => {
        throw new PeerError("unsupported", "Sign-in isn't set up in this build of Ferryman Code.");
      });
    },
  });
  await expect.element(page.getByText("Your sign-in ended. Sign in again.")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Continue with GitHub" }));
  await expect.element(page.getByText("Sign-in isn't set up in this build of Ferryman Code.")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  expect(peer.callsOf("auth.begin")).toHaveLength(1);
});

test("signed in, the app shows, and Settings > General signs out and brings the login back", async () => {
  const run = scripted({ configured: true, required: true, providers: ["github", "google"], signed_in: true, user: ADA });
  await mountApp("/settings/general", fixture(), {}, { setup: run.setup as never });
  await expect.element(page.getByText("Signed in as Ada Lovelace")).toBeVisible();
  await expect.element(page.getByText("ada@example.com")).toBeVisible();
  await commands.saveProof("relay-login-account");
  await userEvent.click(page.getByRole("button", { name: "Sign out" }));
  await expect.element(page.getByRole("heading", { name: "Sign in to Ferryman Code" })).toBeVisible();
});

test("with no sign-in server set the app opens and no login is anywhere", async () => {
  const run = scripted({ configured: false, required: false, providers: [], signed_in: false });
  await mountApp("/w/ws-1", fixture(), {}, { setup: run.setup as never });
  await expect.element(page.getByText("Because the guard runs on both routes.")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Continue with GitHub" })).not.toBeInTheDocument();
});
