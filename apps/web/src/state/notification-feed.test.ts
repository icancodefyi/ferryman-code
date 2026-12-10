import { beforeEach, expect, test } from "vitest";
import { currentFeed, markAllRead, markRead, recordNotices, resetFeedForTests } from "./notification-feed.ts";

beforeEach(() => resetFeedForTests());

const notice = (tag: string, title: string) => ({ tag, title, body: `body of ${title}`, path: `/w/${tag}` });

test("a newer notice for a chat replaces its older one and goes to the top", () => {
  recordNotices([notice("workspace:a", "First"), notice("workspace:b", "Other")], 1000);
  recordNotices([notice("workspace:a", "Second")], 2000);
  expect(currentFeed().map((i) => `${i.tag}:${i.title}`)).toEqual(["workspace:a:Second", "workspace:b:Other"]);
});

test("entries start unread, and opening one marks only that one read", () => {
  recordNotices([notice("workspace:a", "One"), notice("workspace:b", "Two")], 1000);
  const [first] = currentFeed();
  expect(first!.read).toBe(false);
  markRead(first!.id);
  expect(currentFeed().filter((i) => i.read).map((i) => i.id)).toEqual([first!.id]);
});

test("mark all as read clears every unread entry", () => {
  recordNotices([notice("workspace:a", "One"), notice("workspace:b", "Two")], 1000);
  markAllRead();
  expect(currentFeed().every((i) => i.read)).toBe(true);
});

test("the feed keeps at most 100 entries, newest first", () => {
  for (let n = 0; n < 120; n += 1) recordNotices([notice(`workspace:${n}`, `N${n}`)], n);
  expect(currentFeed()).toHaveLength(100);
  expect(currentFeed()[0]!.title).toBe("N119");
});

test("an empty batch records nothing", () => {
  recordNotices([], 1000);
  expect(currentFeed()).toHaveLength(0);
});
