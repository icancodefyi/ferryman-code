import { expect, test } from "vitest";
import { githubPageFor, listGithubNotifications, markGithubNotificationRead, nextPage } from "./githubNotifications.ts";

const raw = (id: string, title: string, subjectUrl: string | null = `https://api.github.com/repos/acme/app/pulls/${id}`) => ({
  id,
  reason: "review_requested",
  unread: true,
  updated_at: "2026-12-10T10:00:00Z",
  subject: { title, type: "PullRequest", url: subjectUrl },
  repository: { full_name: "acme/app", html_url: "https://github.com/acme/app" },
});

const json = (body: unknown, headers: Record<string, string> = {}, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

test("a subject's API address becomes the GitHub page a person opens", () => {
  expect(githubPageFor("https://api.github.com/repos/acme/app/pulls/12", "https://github.com/acme/app")).toBe("https://github.com/acme/app/pull/12");
  expect(githubPageFor("https://api.github.com/repos/acme/app/issues/7", "https://github.com/acme/app")).toBe("https://github.com/acme/app/issues/7");
  expect(githubPageFor("https://api.github.com/repos/acme/app/commits/abc", "https://github.com/acme/app")).toBe("https://github.com/acme/app/commit/abc");
  expect(githubPageFor("https://api.github.com/repos/acme/app/releases/9", "https://github.com/acme/app")).toBe("https://github.com/acme/app");
  expect(githubPageFor(null, "https://github.com/acme/app")).toBe("https://github.com/acme/app");
});

test("the Link header's next page is followed; no next page ends the list", () => {
  expect(nextPage('<https://api.github.com/notifications?page=2>; rel="next", <https://api.github.com/notifications?page=5>; rel="last"')).toBe(
    "https://api.github.com/notifications?page=2",
  );
  expect(nextPage('<https://api.github.com/notifications?page=1>; rel="prev"')).toBeUndefined();
  expect(nextPage(null)).toBeUndefined();
});

test("lists notifications across pages, sends the token only to GitHub, and maps each to its page", async () => {
  const calls: Array<{ url: string; auth: string | null }> = [];
  const fetch = async (url: string, init: RequestInit) => {
    calls.push({ url, auth: new Headers(init.headers).get("authorization") });
    if (url.includes("page=2")) return json([raw("2", "Second")]);
    return json([raw("1", "First")], { link: '<https://api.github.com/notifications?all=true&per_page=50&page=2>; rel="next"' });
  };
  const result = await listGithubNotifications({ token: "tok", all: true, fetch });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.items.map((i) => [i.id, i.title, i.url])).toEqual([
    ["1", "First", "https://github.com/acme/app/pull/1"],
    ["2", "Second", "https://github.com/acme/app/pull/2"],
  ]);
  expect(calls.every((c) => c.auth === "Bearer tok")).toBe(true);
  expect(calls[0]!.url).toContain("all=true");
});

test("a rejected token says the sign-in ended; a token without the notifications scope asks for a new sign-in", async () => {
  const expired = await listGithubNotifications({ token: "old", all: false, fetch: async () => new Response("", { status: 401 }) });
  expect(expired).toMatchObject({ ok: false, problem: "signed_out" });
  const noScope = await listGithubNotifications({
    token: "old",
    all: false,
    fetch: async () => new Response("", { status: 403, headers: { "x-oauth-scopes": "read:user, user:email" } }),
  });
  expect(noScope).toMatchObject({ ok: false, problem: "scope" });
});

test("a 403 without a scope list is a failure to retry (a rate limit), not a missing permission", async () => {
  const limited = await listGithubNotifications({ token: "t", all: false, fetch: async () => new Response("", { status: 403 }) });
  expect(limited).toMatchObject({ ok: false, problem: "failed", status: 403 });
});

test("GitHub unreachable or failing is a retryable failure, not a crash", async () => {
  const down = await listGithubNotifications({
    token: "t",
    all: false,
    fetch: async () => {
      throw new TypeError("fetch failed");
    },
  });
  expect(down).toMatchObject({ ok: false, problem: "failed" });
  const broken = await listGithubNotifications({ token: "t", all: false, fetch: async () => new Response("", { status: 500 }) });
  expect(broken).toMatchObject({ ok: false, problem: "failed" });
});

test("marking read sends a PATCH for that thread and reports GitHub's 205", async () => {
  let seen = "";
  const ok = await markGithubNotificationRead({
    token: "t",
    id: "42",
    fetch: async (url, init) => {
      seen = `${init.method} ${url}`;
      return new Response(null, { status: 205 });
    },
  });
  expect(ok).toBe(true);
  expect(seen).toBe("PATCH https://api.github.com/notifications/threads/42");
});
