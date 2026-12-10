import { expect, test } from "vitest";
import { historicalMessage } from "@ferryman/engine-core/server/handoffBudget";
import { relayHandoffHeader } from "./relayHandoffHeader.ts";

// A failed turn is stored as an `error` item. It must never travel to the next agent as the previous agent's reply.
const errorItem = (message: string) =>
  ({
    id: "item-error",
    type: "error",
    threadId: "thread-1",
    runId: "run-1",
    providerThreadId: "provider-thread-1",
    providerTurnId: "provider-turn-1",
    status: "failed",
    failure: { message },
  }) as never;

test("a failed turn produces no handoff message", () => {
  expect(historicalMessage(errorItem("messages[2].reasoning_details: cannot preserve this message field"))).toBeNull();
});

test("a failed turn after a real answer does not replace that answer in the handoff note", () => {
  const messages = [
    { role: "user" as const, text: "Fix the login redirect" },
    { role: "assistant" as const, text: "The guard runs on both routes." },
    { role: "user" as const, text: "Try it again" },
  ];
  const failed = historicalMessage(errorItem("provider refused the request"));
  const note = relayHandoffHeader(failed ? [...messages, failed] : messages);
  expect(note).toContain("- Previous agent's last reply: The guard runs on both routes.");
  expect(note).not.toContain("provider refused");
});

test("a chat whose only turn failed has no previous agent reply in the note", () => {
  const messages = [{ role: "user" as const, text: "Fix the login redirect" }];
  const failed = historicalMessage(errorItem("provider refused the request"));
  const note = relayHandoffHeader(failed ? [...messages, failed] : messages);
  expect(note).not.toContain("Previous agent's last reply");
  expect(note).not.toContain("provider refused");
});
