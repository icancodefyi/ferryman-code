// Models & keys, "Find agents": the one button that looks for every agent on this computer, what it says it found, and
// "Add by command", folded away under it for the agent the runtime does not know.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

import { RuntimeContext, type RuntimeContextValue } from "../../state/runtime.tsx";
import { addedMessage, AddByCommand } from "./AddByCommand.tsx";
import { scanLine } from "./ModelsAndKeys.tsx";
import { scanSummary, type ScanEntry } from "./local-agents.ts";

// ModelsAndKeys.tsx reaches the composer, whose drag engine reads `window` on load; nothing here drags.
vi.mock("../../panes/drag.ts", () => ({}));

const labelOf = (id: string) => ({ "claude-agent": "Claude Agent", codex: "Codex" })[id] ?? id;
const line = (entries: ReadonlyArray<unknown>) => scanLine(scanSummary(entries as ReadonlyArray<ScanEntry>, labelOf), "this Mac");

test("says what is in use, how to sign in to an agent that needs it, and what it looked for in vain", () => {
  expect(
    line([
      { engine: "claude-agent", found: "ready" },
      { engine: "codex", found: "ready" },
      { engine: "acp:cline", found: "signed_out", label: "Cline", message: "Run `cline auth` in a terminal and sign in there." },
      { engine: "acp:gemini", found: "not_found", label: "Gemini CLI" },
      { engine: "acp:goose", found: "not_found", label: "Goose" },
    ]),
  ).toBe("In use: Claude Agent and Codex. Sign in to use Cline: Run `cline auth` in a terminal and sign in there. Also looked for Gemini CLI and Goose: not installed.");
});

test("says so when nothing is signed in, and keeps quiet about what it did not look for", () => {
  expect(line([{ engine: "cursor", found: "not_found" }])).toBe("Nothing signed in on this Mac yet.");
  expect(line([])).toBe("Nothing signed in on this Mac yet.");
});

test("an agent that needs a sign-in without a line of its own just says to sign in", () => {
  expect(line([{ engine: "acp:kimi", found: "signed_out", label: "Kimi CLI" }])).toBe("Sign in to use Kimi CLI.");
});

test("says what adding an agent by command did", () => {
  expect(addedMessage("Cline", "ready")).toBe("Cline is added and ready.");
  expect(addedMessage("Cline", "signed_out")).toContain("needs a sign-in");
});

const context = { client: null } as unknown as RuntimeContextValue;

test("Add by command stays folded until asked for: one button on the page, the command box behind it", () => {
  const html = renderToStaticMarkup(createElement(RuntimeContext.Provider, { value: context }, createElement(AddByCommand)));
  expect(html).toContain("Add by command");
  expect(html).toContain('aria-expanded="false"');
  expect(html).not.toContain("<input");
  expect(html).not.toContain("my-agent --acp");
});
