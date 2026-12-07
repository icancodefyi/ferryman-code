import { expect, test } from "vitest";
import type { AppAuthStatus } from "../../state/app-auth.ts";
import { accountLine, loginView, loginWords, problemLine } from "./login-model.ts";

const status = (over: Partial<AppAuthStatus> = {}): AppAuthStatus => ({ configured: true, required: true, providers: ["github", "google"], signed_in: false, ...over });

test("the screen starts while the runtime has not answered, waits while the browser works, and otherwise offers the ways in", () => {
  expect(loginView(null)).toBe("starting");
  expect(loginView(status())).toBe("ways");
  expect(loginView(status({ pending: { provider: "github", url: "https://a.test/x", expires_at: "2026-12-07T00:00:00Z" } }))).toBe("waiting");
});

test("the words name the provider a waiting sign-in is with, and say what Ferryman Code is for", () => {
  expect(loginWords("ways").title).toBe("Sign in to Ferryman Code");
  expect(loginWords("ways").desc).toContain("without losing your place");
  expect(loginWords("waiting", "github").desc).toContain("sign in with GitHub");
  expect(loginWords("waiting", "google").desc).toContain("sign in with Google");
  expect(loginWords("waiting").title).toBe("Finish signing in in your browser");
});

test("a problem the person's own action met comes before one the runtime remembers", () => {
  expect(problemLine("Could not start the sign-in.", status({ error: "Your sign-in ended. Sign in again." }))).toBe("Could not start the sign-in.");
  expect(problemLine(null, status({ error: "Your sign-in ended. Sign in again." }))).toBe("Your sign-in ended. Sign in again.");
  expect(problemLine(null, status())).toBeNull();
});

test("the account row names who is signed in, and nothing while nobody is", () => {
  expect(accountLine(status({ signed_in: true, user: { id: "1", name: "Ada Lovelace", email: "ada@example.com" } }))).toEqual({ name: "Ada Lovelace", email: "ada@example.com" });
  expect(accountLine(status())).toBeNull();
  expect(accountLine(null)).toBeNull();
});
