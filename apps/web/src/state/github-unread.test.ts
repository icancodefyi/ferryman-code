import { beforeEach, expect, test } from "vitest";
import { currentGithubUnread, publishGithubUnread, setGithubUnread, unreadIn } from "./github-unread.ts";

const item = (id: string, unread: boolean) => ({ id, reason: "mention", unread, updated_at: "2026-12-10T10:00:00Z", title: id, type: "Issue", repo: "acme/app", url: "https://github.com/acme/app/issues/1" });
const list = (...unread: boolean[]) => ({ signed_in: true, items: unread.map((u, i) => item(`n${i}`, u)) });

beforeEach(() => setGithubUnread(null));

test("the count is the unread notifications in a list", () => {
  expect(unreadIn(list(true, false, true))).toBe(2);
  expect(unreadIn(list())).toBe(0);
});

test("an answer that is a problem has no count", () => {
  expect(unreadIn({ signed_in: true, items: [], problem: "needs_permission", message: "Allow" })).toBeNull();
});

test("a list sets the count", () => {
  publishGithubUnread(list(true, true, false));
  expect(currentGithubUnread()).toBe(2);
});

test("no permission yet, or signed out, clears the count", () => {
  publishGithubUnread(list(true));
  publishGithubUnread({ signed_in: true, items: [], problem: "needs_permission", message: "Allow" });
  expect(currentGithubUnread()).toBeNull();
  publishGithubUnread(list(true, true));
  publishGithubUnread({ signed_in: false, items: [], problem: "signed_out", message: "Sign in" });
  expect(currentGithubUnread()).toBeNull();
});

test("GitHub failing for a moment keeps the last count", () => {
  publishGithubUnread(list(true, true, true));
  publishGithubUnread({ signed_in: true, items: [], problem: "failed", message: "GitHub answered 502" });
  expect(currentGithubUnread()).toBe(3);
  publishGithubUnread({ signed_in: true, items: [], problem: "scope", message: "Sign in again" });
  expect(currentGithubUnread()).toBe(3);
});
