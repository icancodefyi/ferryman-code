import { expect, test } from "vitest";
import { isLocalCommandEcho } from "./claudeLocalCommandEcho.ts";

const echo = {
  type: "user",
  message: { role: "user", content: "<local-command-stdout>Set model to `claude-haiku-5-5`</local-command-stdout>" },
  parent_tool_use_id: null,
  isReplay: true,
  local_command_run: { command: "model", args: "claude-haiku-5-5" },
};

test("the CLI's 'Set model to' echo is recognised", () => {
  expect(isLocalCommandEcho(echo as never)).toBe(true);
});

test("a real user message, a replay without a command, and other frames are not echoes", () => {
  expect(isLocalCommandEcho({ type: "user", message: { role: "user", content: "hi" }, parent_tool_use_id: null } as never)).toBe(false);
  expect(isLocalCommandEcho({ type: "user", isReplay: true, message: { role: "user", content: "old" } } as never)).toBe(false);
  expect(isLocalCommandEcho({ type: "assistant", isReplay: true, local_command_run: {} } as never)).toBe(false);
});
