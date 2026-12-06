// Ported from T3 Code (MIT), packages/provider-core/src/server/orchestrationInstructions.test.ts @ ab3a3cd1.
import { assert, describe, it } from "@effect/vitest";

import {
  FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS,
  ferrymanAcpPromptWithInstructions,
  ferrymanOrchestrationPromptForFirstRun,
  ferrymanOrchestrationSystemPrompt,
} from "./orchestrationInstructions.ts";

describe("T3 orchestration provider instructions", () => {
  it("distinguishes delegated subagents from ordinary top-level threads", () => {
    assert.include(FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "Subagents: `delegate_task` for another provider's model");
    assert.include(FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "make top-level threads, only when the user asks for a new thread");
    assert.include(FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS, '"subagent", "delegate" and "parallel" never mean one');
    assert.include(FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "is a new `delegate_task`");
    assert.include(FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "never a `thread_send`");
    assert.include(
      FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS,
      "any background agent (never a background `Agent`)",
    );
  });

  it("leaves the model to Auto unless the user names one, and never polls a delegate", () => {
    assert.include(FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "leave `target` out unless the user names a model");
    assert.include(FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "Follow a running delegate's `next`; never poll it");
    assert.include(FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "### Messaging between threads");
    assert.include(FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "`expectReply:true`, then end your turn");
    // Schedules, workspaces and examples live in the tools' own descriptions now.
    assert.notInclude(FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS, '"everyMs":3600000');
  });

  it("injects prompt fallback only for an MCP-enabled first run", () => {
    const prompt = "Inspect the repository.";
    const injected = ferrymanOrchestrationPromptForFirstRun({
      prompt,
      runOrdinal: 1,
      hasFerrymanMcp: true,
    });

    assert.include(injected, "<caveman_code_orchestration_instructions>");
    assert.include(injected, `<user_request>\n${prompt}\n</user_request>`);
    assert.equal(
      ferrymanOrchestrationPromptForFirstRun({ prompt, runOrdinal: 2, hasFerrymanMcp: true }),
      prompt,
    );
    assert.equal(
      ferrymanOrchestrationPromptForFirstRun({ prompt, runOrdinal: 1, hasFerrymanMcp: false }),
      prompt,
    );
  });

  it("only exposes the system prompt when the T3 MCP server is attached", () => {
    assert.equal(ferrymanOrchestrationSystemPrompt(false), undefined);
    assert.equal(ferrymanOrchestrationSystemPrompt(true), FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS);
  });

  it("gives ACP sessions provider-neutral mode, browser, and orchestration guidance", () => {
    const injected = ferrymanAcpPromptWithInstructions({
      prompt: "Inspect the repository.",
      state: { interactionMode: "default", hasFerrymanMcp: true },
    });

    assert.include(injected, "Ferryman Code interaction mode: Default");
    assert.include(injected, "Ferryman Code browser");
    assert.include(injected, "Ferryman Code orchestration");
    // Only ACP agents get the terminal transport for tools they fail to expose.
    assert.include(injected, "ACP fallback:");
    assert.notInclude(FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "ACP fallback");
    assert.include(injected, "<user_request>\nInspect the repository.\n</user_request>");
  });

  it("reinjects ACP guidance only when mode or tool availability changes", () => {
    const prompt = "Continue.";
    const defaultState = { interactionMode: "default", hasFerrymanMcp: true } as const;

    assert.equal(
      ferrymanAcpPromptWithInstructions({ prompt, state: defaultState, previousState: defaultState }),
      prompt,
    );
    assert.include(
      ferrymanAcpPromptWithInstructions({
        prompt,
        state: { ...defaultState, hasFerrymanMcp: false },
        previousState: defaultState,
      }),
      "Ferryman Code interaction mode: Default",
    );
    const withoutMcp = ferrymanAcpPromptWithInstructions({
      prompt,
      state: { interactionMode: "default", hasFerrymanMcp: false },
    });
    assert.include(withoutMcp, "Ferryman Code interaction mode: Default");
    assert.notInclude(withoutMcp, "Ferryman Code browser");
    assert.notInclude(withoutMcp, "Ferryman Code orchestration");
  });
});
