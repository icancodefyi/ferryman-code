import { expect, test } from "vitest";
import { relayHandoffHeader } from "./relayHandoffHeader.ts";

test("names the first ask, the latest ask and the previous agent's last reply, then says to check git first", () => {
  const note = relayHandoffHeader([
    { role: "user", text: "Add retry to the payment webhook" },
    { role: "assistant", text: "Added an idempotency key." },
    { role: "user", text: "Now fix the two failing tests" },
    { role: "assistant", text: "Running   the tests\n now." },
  ]);
  expect(note).toContain("- First ask: Add retry to the payment webhook");
  expect(note).toContain("- Latest ask: Now fix the two failing tests");
  expect(note).toContain("- Previous agent's last reply: Running the tests now.");
  expect(note).toContain("git status");
});

test("one ask has no separate latest ask; long text is clipped; an empty history has no note", () => {
  const note = relayHandoffHeader([{ role: "user", text: "x".repeat(2000) }]);
  expect(note).not.toContain("Latest ask");
  expect(note.split("\n")[1]!.length).toBeLessThan(620);
  expect(relayHandoffHeader([])).toBe("");
});
