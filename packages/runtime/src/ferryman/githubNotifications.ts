// Ferryman: the person's GitHub notifications (github.com/notifications), read with their own GitHub sign-in. The token
// is used only for api.github.com, and is never returned to the app or put in a URL.

export interface GithubNotice {
  readonly id: string;
  readonly reason: string;
  readonly unread: boolean;
  readonly updated_at: string;
  readonly title: string;
  readonly type: string;
  readonly repo: string;
  /** The GitHub page for the thread, as a person opens it in the browser. */
  readonly url: string;
}

export type GithubNoticesResult =
  | { readonly ok: true; readonly items: ReadonlyArray<GithubNotice> }
  | {
      readonly ok: false;
      readonly problem: "signed_out" | "scope" | "failed";
      readonly message: string;
      /** For the log only, never shown: GitHub's status and the scopes its token has (no credential). */
      readonly status?: number;
      readonly scopes?: string | null;
    };

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const API = "https://api.github.com";
const PAGES = 10;
const PER_PAGE = 50;

const headers = (token: string): Record<string, string> => ({
  authorization: `Bearer ${token}`,
  accept: "application/vnd.github+json",
  "x-github-api-version": "2022-11-28",
});

/**
 * The GitHub page for a notification's subject, from its API address (`/repos/o/r/pulls/12` becomes
 * `https://github.com/o/r/pull/12`). Where there is no page for it, the repository's own page.
 */
export function githubPageFor(subjectUrl: string | null | undefined, repoPage: string): string {
  const match = subjectUrl?.match(/^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)\/(issues|pulls|commits|discussions)\/([^/?#]+)$/u);
  if (!match) return repoPage;
  const [, repo, kind, number] = match;
  const path = kind === "pulls" ? "pull" : kind === "commits" ? "commit" : kind;
  return `https://github.com/${repo}/${path}/${number}`;
}

interface RawNotification {
  readonly id: string;
  readonly reason: string;
  readonly unread: boolean;
  readonly updated_at: string;
  readonly subject: { readonly title: string; readonly type: string; readonly url?: string | null };
  readonly repository: { readonly full_name: string; readonly html_url: string };
}

export function noticeFrom(raw: RawNotification): GithubNotice {
  return {
    id: raw.id,
    reason: raw.reason,
    unread: raw.unread,
    updated_at: raw.updated_at,
    title: raw.subject.title,
    type: raw.subject.type,
    repo: raw.repository.full_name,
    url: githubPageFor(raw.subject.url, raw.repository.html_url),
  };
}

/** The next page's address from GitHub's Link header, or undefined when there is none. */
export function nextPage(link: string | null): string | undefined {
  return link?.split(",").map((part) => part.trim()).find((part) => /rel="next"/u.test(part))?.match(/<([^>]+)>/u)?.[1];
}

/** Every notification the person has (`all`: read ones too), newest first, from up to PAGES pages. */
export async function listGithubNotifications(input: { readonly token: string; readonly all: boolean; readonly fetch?: Fetch }): Promise<GithubNoticesResult> {
  const fetchImpl = input.fetch ?? fetch;
  const items: GithubNotice[] = [];
  let url: string | undefined = `${API}/notifications?all=${input.all ? "true" : "false"}&per_page=${PER_PAGE}`;
  for (let page = 0; url !== undefined && page < PAGES; page += 1) {
    let response: Response;
    try {
      response = await fetchImpl(url, { headers: headers(input.token), signal: AbortSignal.timeout(15_000) });
    } catch {
      return { ok: false, problem: "failed", message: "GitHub could not be reached. Try again in a moment." };
    }
    const scopes = response.headers.get("x-oauth-scopes");
    const diagnostic = { status: response.status, scopes };
    if (response.status === 401) {
      return { ok: false, problem: "signed_out", message: "Your GitHub sign-in ended. Sign in with GitHub again.", ...diagnostic };
    }
    // A 403 names a missing permission only when GitHub lists the token's scopes and `notifications` is not among them.
    // Any other 403 (a rate limit, say) is a failure to retry, not a permission to ask for again.
    if (response.status === 403 && scopes !== null && !scopes.split(",").map((s) => s.trim()).includes("notifications")) {
      return { ok: false, problem: "scope", message: "Sign in with GitHub again to let Ferryman Code read your notifications.", ...diagnostic };
    }
    if (!response.ok) {
      return { ok: false, problem: "failed", message: `GitHub answered ${response.status}. Try again in a moment.`, ...diagnostic };
    }
    const batch = (await response.json()) as ReadonlyArray<RawNotification>;
    items.push(...batch.map(noticeFrom));
    url = nextPage(response.headers.get("link"));
  }
  return { ok: true, items };
}

/** Marks one of the person's GitHub notifications read (GitHub answers 205). */
export async function markGithubNotificationRead(input: { readonly token: string; readonly id: string; readonly fetch?: Fetch }): Promise<boolean> {
  const fetchImpl = input.fetch ?? fetch;
  try {
    const response = await fetchImpl(`${API}/notifications/threads/${encodeURIComponent(input.id)}`, {
      method: "PATCH",
      headers: headers(input.token),
      signal: AbortSignal.timeout(15_000),
    });
    return response.status === 205 || response.ok;
  } catch {
    return false;
  }
}
