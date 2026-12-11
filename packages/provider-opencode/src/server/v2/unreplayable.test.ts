import { expect, test } from "vitest";
import { isUnreplayableMessage, sessionIsUnreplayable } from "./unreplayable.ts";

const REFUSAL =
  "messages[2].reasoning_details: cannot preserve this message field across protocols; stateful assistant history requires matching provider_metadata";

test("recognises OpenCode's refusal to replay stored history", () => {
  expect(isUnreplayableMessage(REFUSAL)).toBe(true);
  expect(isUnreplayableMessage("stateful assistant history requires matching provider_metadata")).toBe(true);
  expect(isUnreplayableMessage("Free usage limit reached")).toBe(false);
  expect(isUnreplayableMessage(undefined)).toBe(false);
});

test("a session whose latest assistant message failed that way is unreplayable", () => {
  const newestFirst = [{ type: "idle" }, { type: "assistant", error: { message: REFUSAL } }, { type: "user" }, { type: "assistant" }];
  expect(sessionIsUnreplayable(newestFirst)).toBe(true);
});

test("a later assistant message that worked means the session replays fine", () => {
  const newestFirst = [{ type: "assistant" }, { type: "user" }, { type: "assistant", error: { message: REFUSAL } }];
  expect(sessionIsUnreplayable(newestFirst)).toBe(false);
});

test("another kind of failure does not make a session unreplayable", () => {
  expect(sessionIsUnreplayable([{ type: "assistant", error: { message: "Step interrupted" } }])).toBe(false);
});

test("a session with no assistant message, or none at all, is replayable", () => {
  expect(sessionIsUnreplayable([{ type: "user" }, { type: "idle" }])).toBe(false);
  expect(sessionIsUnreplayable([])).toBe(false);
});
