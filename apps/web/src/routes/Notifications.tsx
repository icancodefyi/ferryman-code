// Notifications (/notifications), like GitHub's: the person's GitHub notifications on top (read with their own GitHub
// sign-in, through the runtime), and what changed in their chats below. Built from the app's own parts, as Review is: a
// page bar, the row of a list, the amber dot of what waits on you. An unread entry has the dot; opening one marks it
// read and goes to its page. The sidebar's count is the unread ones in the chats and on GitHub together.
import type { Result } from "@ferryman/session-protocol";
import { Button } from "@ferryman/ui/components/button";
import { Icon, RefreshCwIcon } from "@ferryman/ui/icons/huge";
import { Glyph } from "@ferryman/ui/icons/Glyph";
import type { PixelIconName } from "@ferryman/ui/icons/names";
import { cn } from "@ferryman/ui/lib/cn";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { openExternal } from "../panels/browser/BrowserBar.tsx";
import { SectionHeader, SurfaceEmpty } from "../panels/chrome.tsx";
import { PageBar } from "../shell/PageBar.tsx";
import { publishGithubUnread } from "../state/github-unread.ts";
import { markAllRead, markRead, useFeed, useUnreadCount, type FeedItem } from "../state/notification-feed.ts";
import { rowAge } from "../state/model.ts";
import { requestId, useRuntimeClient, useRuntimeSelector } from "../state/runtime.tsx";
import { inAppPath } from "./notifications-model.ts";

type GithubNotices = Result<"github.notifications">;
type GithubItem = GithubNotices["items"][number];
type GithubGrant = Result<"github.notifications.grant">;

/** How many GitHub notifications show at first, and how many more each "Show more" adds: the list can run to hundreds. */
const PAGE = 50;

/** Why GitHub told the person about it, in a few words. */
const REASON: Record<string, string> = {
  review_requested: "Review requested",
  mention: "Mentioned you",
  team_mention: "Team mentioned",
  assign: "Assigned to you",
  author: "You authored this",
  comment: "New comment",
  ci_activity: "CI",
  state_change: "Closed or merged",
  security_alert: "Security alert",
  subscribed: "Watching",
  manual: "Watching",
};

/** The mark a kind of notification wears in its row (the same marks the sidebar uses for these places). */
const KIND_ICON: Record<string, PixelIconName> = {
  PullRequest: "review",
  CheckSuite: "actions",
  WorkflowRun: "actions",
  Commit: "branch",
  Release: "outputs",
};

/** One row of a list, as Review's: the mark, the title with what it is under it, the amber dot when unread, and its age. */
function Row({ icon, unread, title, meta, age, onClick }: { icon: PixelIconName; unread: boolean; title: string; meta: ReactNode; age: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex min-h-[54px] w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left outline-none transition-colors duration-75 animate-row-in motion-reduce:animate-none max-md:gap-2.5 max-md:px-2",
        "hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      <Glyph name={icon} className="shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-[14px] font-medium", unread ? "text-foreground" : "text-muted-foreground")}>{title}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted-foreground">{meta}</span>
      </span>
      {unread ? <span role="img" aria-label="Unread" className="size-1.5 shrink-0 rounded-full bg-warning" /> : null}
      <span className="w-9 shrink-0 text-right text-[12.5px] tabular-nums text-[hsl(var(--subtle-foreground))]">{age}</span>
    </button>
  );
}

/** The person's GitHub notifications: what the runtime lists, asking for the notifications permission the first time. */
function useGithubNotices() {
  const { client } = useRuntimeClient();
  const [all, setAll] = useState(false);
  const [result, setResult] = useState<GithubNotices | null>(null);
  const [loading, setLoading] = useState(false);
  const [grant, setGrant] = useState<GithubGrant | null>(null);

  const load = useCallback(async () => {
    if (client === null) return;
    setLoading(true);
    try {
      setResult(await client.call("github.notifications", { request_id: requestId(), all } as never));
    } catch (error) {
      setResult({ signed_in: true, items: [], problem: "failed", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setLoading(false);
    }
  }, [client, all]);

  useEffect(() => void load(), [load]);

  // The sidebar's count follows what this page shows: a list read, a notification opened, all of them marked read.
  useEffect(() => {
    if (result !== null) publishGithubUnread(result);
  }, [result]);

  // Asking for the permission: the first call shows a code to enter on GitHub; the page then checks until it is entered.
  const askPermission = async () => {
    if (client === null) return;
    const next = (await client.call("github.notifications.grant", { request_id: requestId() } as never)) as GithubGrant;
    setGrant(next);
    if (next.granted) void load();
  };

  useEffect(() => {
    if (client === null || grant === null || grant.granted || grant.pending === undefined) return;
    const timer = setInterval(() => {
      void client
        .call("github.notifications.grant", { request_id: requestId() } as never)
        .then((next) => {
          const answer = next as GithubGrant;
          setGrant(answer);
          if (answer.granted) void load();
        })
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(timer);
  }, [client, grant, load]);

  const items: ReadonlyArray<GithubItem> = result?.items ?? [];

  const markOneRead = (id: string) => {
    setResult((current) => (current ? { ...current, items: current.items.map((i) => (i.id === id ? { ...i, unread: false } : i)) } : current));
    if (client !== null) void client.call("github.notification.read", { request_id: requestId(), id } as never).catch(() => undefined);
  };

  const markEveryRead = async () => {
    if (client === null) return;
    const unreadItems = items.filter((item) => item.unread);
    setResult((current) => (current ? { ...current, items: current.items.map((i) => ({ ...i, unread: false })) } : current));
    await Promise.all(unreadItems.map((item) => client.call("github.notification.read", { request_id: requestId(), id: item.id } as never).catch(() => undefined)));
  };

  return { all, setAll, result, loading, load, grant, askPermission, items, unread: items.filter((i) => i.unread).length, markOneRead, markEveryRead };
}

function GithubSection({ github }: { github: ReturnType<typeof useGithubNotices> }) {
  const { result, items, unread, loading, grant, load, askPermission, markOneRead } = github;
  const now = Date.now();
  const navigate = useNavigate();
  const projects = useRuntimeSelector((v) => v.projects);
  const [limit, setLimit] = useState(PAGE);

  // A pull request of one of the person's projects opens in Review, inside the app; the rest opens on GitHub.
  const openItem = (item: GithubItem) => {
    markOneRead(item.id);
    const inApp = inAppPath(item, projects);
    if (inApp !== null) navigate(inApp);
    else openExternal(item.url);
  };

  let body: ReactNode;
  if (result === null) {
    body = <p className="px-3 py-6 text-[12.5px] text-[hsl(var(--subtle-foreground))]">Loading…</p>;
  } else if (result.problem === "needs_permission") {
    body = grant?.pending ? (
      <SurfaceEmpty
        title="Enter this code on GitHub"
        action={
          <Button size="sm" variant="secondary" onClick={() => openExternal(grant.pending!.url)}>
            Open GitHub
          </Button>
        }
      >
        <span className="font-mono text-[15px] tracking-[0.18em] text-foreground">{grant.pending.code}</span>
        {grant.error ? <span className="mt-2 block text-destructive">{grant.error}</span> : null}
      </SurfaceEmpty>
    ) : (
      <SurfaceEmpty
        title="Allow GitHub notifications"
        action={
          <Button size="sm" variant="secondary" onClick={() => void askPermission()}>
            Allow
          </Button>
        }
      >
        {result.message ?? "Ferryman Code needs your permission to read your GitHub notifications."}
        {grant?.error ? <span className="mt-2 block text-destructive">{grant.error}</span> : null}
      </SurfaceEmpty>
    );
  } else if (result.problem) {
    body = (
      <SurfaceEmpty
        title="Can't load GitHub notifications"
        action={
          <Button size="sm" variant="secondary" onClick={() => void load()}>
            Try again
          </Button>
        }
      >
        {result.message}
      </SurfaceEmpty>
    );
  } else if (items.length === 0) {
    body = (
      <SurfaceEmpty title="No notifications" >
        You're all caught up on GitHub.
      </SurfaceEmpty>
    );
  } else {
    body = (
      <>
      <ul className={cn("transition-opacity", loading && "opacity-60")}>
        {items.slice(0, limit).map((item) => (
          <li key={item.id}>
            <Row
              icon={KIND_ICON[item.type] ?? "inbox"}
              unread={item.unread}
              title={item.title}
              age={rowAge(item.updated_at, now)}
              meta={
                <>
                  <span className="shrink-0">{REASON[item.reason] ?? item.reason}</span>
                  <span aria-hidden>·</span>
                  <span className="min-w-0 truncate">{item.repo}</span>
                </>
              }
              onClick={() => openItem(item)}
            />
          </li>
        ))}
      </ul>
      {items.length > limit ? (
        <div className="flex items-center gap-3 px-3 py-3 text-[12.5px] text-[hsl(var(--subtle-foreground))]">
          <span>
            Showing {limit} of {items.length}
          </span>
          <Button variant="ghost" size="sm" onClick={() => setLimit((current) => current + PAGE)}>
            Show more
          </Button>
        </div>
      ) : null}
      </>
    );
  }

  return (
    <section aria-labelledby="github-notifications">
      <SectionHeader as="h2" {...(items.length > 0 ? { count: unread } : {})} className="px-3">
        <span id="github-notifications">GitHub</span>
      </SectionHeader>
      {body}
    </section>
  );
}

function ChatsSection() {
  const items = useFeed();
  const unread = useUnreadCount();
  const navigate = useNavigate();
  const now = Date.now();

  const open = (item: FeedItem) => {
    markRead(item.id);
    navigate(item.path);
  };

  return (
    <section aria-labelledby="chat-notifications" className="mt-8">
      <div className="flex items-center justify-between pr-1">
        <SectionHeader as="h2" {...(items.length > 0 ? { count: unread } : {})} className="px-3">
          <span id="chat-notifications">Chats</span>
        </SectionHeader>
        {unread > 0 ? (
          <Button variant="ghost" size="sm" onClick={markAllRead}>
            Mark all as read
          </Button>
        ) : null}
      </div>
      {items.length === 0 ? (
        <SurfaceEmpty title="Nothing yet">When a chat needs you or finishes, it will show up here.</SurfaceEmpty>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <Row
                icon="state-finished"
                unread={!item.read}
                title={item.title}
                age={rowAge(new Date(item.at).toISOString(), now)}
                meta={<span className="min-w-0 truncate">{item.body}</span>}
                onClick={() => open(item)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function NotificationsRoute() {
  const github = useGithubNotices();
  const canMark = github.unread > 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageBar icon="inbox" title="Notifications">
        {github.unread > 0 ? <span className="whitespace-nowrap text-[13px] text-muted-foreground max-md:hidden">{github.unread} unread on GitHub</span> : null}
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => github.setAll((value) => !value)}>
            {github.all ? "Unread only" : "Show all"}
          </Button>
          {canMark ? (
            <Button variant="ghost" size="sm" onClick={() => void github.markEveryRead()}>
              Mark all as read
            </Button>
          ) : null}
          <Button variant="ghost" size="icon-sm" aria-label="Refresh" title="Refresh" onClick={() => void github.load()}>
            <Icon icon={RefreshCwIcon} className={cn("size-3.5", github.loading && "animate-spin")} />
          </Button>
        </div>
      </PageBar>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 [scrollbar-gutter:stable]">
        <div className="mx-auto max-w-[1080px]">
          <GithubSection github={github} />
          <ChatsSection />
        </div>
      </div>
    </div>
  );
}
