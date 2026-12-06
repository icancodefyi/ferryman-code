/**
 * The runtime's text in the Ferryman engine's prompt: T3's orchestration, pull request and browser instructions, only
 * for the tools this session actually has, chosen once per session.
 *
 * Why once: the prompt is the cache prefix. A credential that later gains or loses browser access must not add or
 * drop text mid-session: that rewrites every cached token after it and, on preserved-thinking Claude models,
 * invalidates every later thinking block. A tool that went away answers its call with an error; one that arrived
 * later is still found in the code tool (searchTools).
 *
 * Why trimmed: T3's text serves every harness. One paragraph is about a transport this engine never has (an MCP
 * server attached lazily, after the first tool-catalog scan): the Ferryman engine attaches the runtime's server
 * before the first request and lists it in its own prompt. (The ACP terminal fallback goes to ACP agents only.)
 *
 * @module provider-ferryman/server/runtimeText
 */
import type { McpProviderSessionConfig } from "@ferryman/engine-core/server/mcpSession";
import { PULL_REQUEST_LINKING_INSTRUCTIONS } from "@ferryman/engine-core/server/runtimeInstructions";
import {
  FERRYMAN_CODE_BROWSER_TOOL_INSTRUCTIONS,
  FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS,
} from "@ferryman/engine-core/server/orchestrationInstructions";

/** Which runtime instruction blocks a session's prompt carries. */
export interface RuntimeTextChoice {
  /** The ferryman-code orchestration tools (delegate_task, threads, scheduling, secrets, html). */
  readonly orchestration: boolean;
  /** The pull request tools (link, watch). */
  readonly pullRequests: boolean;
  /** The shared browser (preview_*). */
  readonly browser: boolean;
}

/** The blocks for the tools this credential actually grants. No credential: none. */
export function runtimeTextChoice(runtimeMcp: Pick<McpProviderSessionConfig, "browserToolsAvailable" | "capabilities"> | undefined): RuntimeTextChoice {
  if (runtimeMcp === undefined) return { orchestration: false, pullRequests: false, browser: false };
  // A credential without a capability list predates them and grants orchestration and pull requests (McpSessionRegistry).
  return {
    orchestration: runtimeMcp.capabilities === undefined || runtimeMcp.capabilities.has("orchestration"),
    pullRequests: runtimeMcp.capabilities === undefined || runtimeMcp.capabilities.has("pull-requests"),
    browser: runtimeMcp.browserToolsAvailable,
  };
}

/** Paragraphs of T3's orchestration text that describe other harnesses' transports, matched by their opening words. */
const OTHER_HARNESS_PARAGRAPHS = ["Ferryman Code tools may load late"] as const;

/**
 * T3's orchestration text without the paragraphs about other harnesses. Throws when T3's text no longer has them,
 * so a re-port that rewords them fails a test instead of silently shipping them again.
 */
export function ferrymanOrchestrationInstructions(text: string = FERRYMAN_CODE_ORCHESTRATION_INSTRUCTIONS): string {
  const paragraphs = text.split("\n\n");
  for (const opening of OTHER_HARNESS_PARAGRAPHS) {
    if (!paragraphs.some((paragraph) => paragraph.startsWith(opening))) {
      throw new Error(`ferryman runtime text: Ferryman Code orchestration paragraph not found: ${opening}`);
    }
  }
  return paragraphs.filter((paragraph) => !OTHER_HARNESS_PARAGRAPHS.some((opening) => paragraph.startsWith(opening))).join("\n\n");
}

const FERRYMAN_ORCHESTRATION_INSTRUCTIONS = ferrymanOrchestrationInstructions();

/** The runtime blocks for a choice, in a fixed order. */
export function runtimeInstructionBlocks(choice: RuntimeTextChoice): string[] {
  return [
    ...(choice.orchestration ? [FERRYMAN_ORCHESTRATION_INSTRUCTIONS] : []),
    ...(choice.pullRequests ? [PULL_REQUEST_LINKING_INSTRUCTIONS] : []),
    ...(choice.browser ? [FERRYMAN_CODE_BROWSER_TOOL_INSTRUCTIONS] : []),
  ];
}

/** A note the engine appends after tool results (runawayStop): engine text, not something the person said. */
export const HARNESS_NOTE_PREFIX = "[harness note]";

export function isHarnessNote(text: string): boolean {
  return text.startsWith(HARNESS_NOTE_PREFIX);
}
