import { expect, test } from "vitest";
import { renderHistory } from "@ferryman/engine-core/server/handoffBudget";

// The text a handoff gives an agent with no native history (an ACP agent such as Cline) must say who spoke, in words a
// model reads as the speaker, and must not carry the record's metadata as if it were the message.
const message = (role: "user" | "assistant", text: string) =>
  ({
    role,
    text,
    threadId: "thread-1",
    runId: "run-1",
    itemId: `item-${role}`,
    providerThreadId: "provider-thread-1",
    status: "completed",
    kind: role === "user" ? "user_message" : "assistant_message",
  }) as never;

test("each earlier message is labelled with who said it, in the order it was said", () => {
  const text = renderHistory(
    [message("user", "Reply with the single word: ok."), message("assistant", "ok")],
    "Where this chat is.",
  );
  expect(text).toContain("Person: Reply with the single word: ok.");
  expect(text).toContain("Agent: ok");
  expect(text.indexOf("Person: Reply")).toBeLessThan(text.indexOf("Agent: ok"));
});

test("the record's metadata is not rendered as the message's words", () => {
  const text = renderHistory([message("user", "Hello there")], "");
  expect(text).not.toContain("[Historical");
  expect(text).not.toContain("item-user");
  expect(text).not.toContain("thread=");
});

test("with no earlier messages the context alone is returned", () => {
  expect(renderHistory([], "Only the context.")).toBe("Only the context.");
});
