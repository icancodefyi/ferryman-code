// Ported from T3 Code (MIT), packages/shared/src/t3McpToolPresentation.test.ts @ ab3a3cd1.
import { describe, expect, it } from "vitest";

import {
  FERRYMAN_CODE_MCP_TOOL_NAMES,
  resolveFerrymanMcpSummaryAction,
  resolveFerrymanMcpToolId,
  resolveFerrymanMcpToolDefinition,
  resolveFerrymanMcpToolPresentation,
} from "./ferrymanMcpToolPresentation.ts";

describe("resolveFerrymanMcpToolPresentation", () => {
  it("recognizes every Ferryman Code tool across provider prefixes and completion suffixes", () => {
    for (const tool of FERRYMAN_CODE_MCP_TOOL_NAMES) {
      const presentation = resolveFerrymanMcpToolPresentation(tool);
      for (const prefix of [
        "mcp__ferryman-code__",
        "mcp__caveman_code__",
        "mcp__ferrymancode__",
        "Ferryman-code.",
        "ferrymancode.",
        "ferryman-code-direct.",
        "mcp__caveman_code_direct__",
        "t3-code-direct.",
        "mcp__t3_code_direct__",
        "caveman_code/",
        "ferrymancode:",
        "mcp_ferryman-code_",
        "Ferryman Code ",
        "ferryman-code · ",
      ]) {
        expect(resolveFerrymanMcpToolPresentation(`${prefix}${tool} completed`), tool).toEqual(
          presentation,
        );
      }
      expect(resolveFerrymanMcpToolPresentation(`mcp__another-server__${tool}`), tool).toBeNull();
    }
  });
  it("pretty prints Claude and Cursor Ferryman Code MCP tool names", () => {
    expect(resolveFerrymanMcpToolPresentation("mcp__ferryman-code__thread_read")).toEqual({
      displayName: "Read a thread",
      logo: "ferryman-code",
    });
  });

  it("pretty prints Codex Ferryman Code MCP tool names", () => {
    expect(resolveFerrymanMcpToolPresentation("ferryman-code.create_threads")).toEqual({
      displayName: "Create threads",
      logo: "ferryman-code",
    });
  });

  it("pretty prints thread metadata updates", () => {
    expect(resolveFerrymanMcpToolPresentation("mcp__ferryman-code__thread_update")).toEqual({
      displayName: "Update thread metadata",
      logo: "ferryman-code",
    });
  });

  it("pretty prints bare Ferryman Code MCP toolkit names", () => {
    expect(resolveFerrymanMcpToolPresentation("list_scheduled_tasks")).toEqual({
      displayName: "List scheduled tasks",
      logo: "ferryman-code",
    });
  });

  it("pretty prints worktree Ferryman Code MCP tool names", () => {
    expect(resolveFerrymanMcpToolPresentation("mcp__ferryman-code__worktree_handoff")).toEqual({
      displayName: "Hand off thread to a git worktree",
      logo: "ferryman-code",
    });
    expect(resolveFerrymanMcpToolPresentation("ferryman-code.worktree_status")).toEqual({
      displayName: "Get thread worktree status",
      logo: "ferryman-code",
    });
  });

  it("pretty prints preview Ferryman Code MCP tool names", () => {
    expect(resolveFerrymanMcpToolPresentation("Ferryman-code.preview_open")).toEqual({
      displayName: "Open a page in the preview browser",
      logo: "ferryman-code",
    });
    expect(resolveFerrymanMcpToolPresentation("mcp__ferryman-code__preview_status")).toEqual({
      displayName: "Get preview browser status",
      logo: "ferryman-code",
    });
  });

  it("matches the separator variants ACP registry agents emit", () => {
    for (const name of [
      "mcp_ferryman-code_delegate_task",
      "caveman_code:delegate_task",
      "ferrymancode/delegate_task",
      "ferryman-code delegate_task",
      "Ferryman Code delegate_task",
      "ferryman-code__delegate_task",
    ]) {
      expect(resolveFerrymanMcpToolPresentation(name)?.displayName).toBe("Delegate a child task");
    }
  });

  it("matches OpenCode 2's per-thread server names, whose thread ids hold underscores", () => {
    expect(
      resolveFerrymanMcpToolPresentation("ferryman-code-thread_opencode2-adapter_delegate_task")
        ?.displayName,
    ).toBe("Delegate a child task");
    expect(
      resolveFerrymanMcpToolPresentation("ferryman-code-thread_opencode2-adapter_not_a_tool"),
    ).toBeNull();
  });

  it("keeps unknown MCP tools on the generic renderer path", () => {
    expect(resolveFerrymanMcpToolPresentation("mcp__github__search_issues")).toBeNull();
    expect(resolveFerrymanMcpToolPresentation("ferryman-code.not_a_real_tool")).toBeNull();
  });
});

describe("resolveFerrymanMcpToolDefinition", () => {
  it("labels an action tool call as the action it ran", () => {
    expect(
      resolveFerrymanMcpToolDefinition("mcp__ferryman-code__preview_act", { action: "type" })?.labels,
    ).toEqual(resolveFerrymanMcpToolDefinition("preview_type")?.labels);
    expect(
      resolveFerrymanMcpToolDefinition("thread_transfer", { action: "fork" })?.displayName,
    ).toBe(resolveFerrymanMcpToolDefinition("thread_fork")?.displayName);
    expect(resolveFerrymanMcpToolDefinition("preview_act", { action: "unknown" })?.labels[2]).toBe(
      "Used",
    );
  });
});

describe("tools on other threads", () => {
  it("say a question, an answer and a plain send apart, each with the verbs it names a thread with", () => {
    const send = (input: object) =>
      resolveFerrymanMcpToolDefinition("mcp__ferryman-code__thread_send", input);
    expect(send({ threadId: "t", message: "Hi" })?.named).toEqual([
      "Send to",
      "Sending to",
      "Sent to",
    ]);
    expect(send({ threadId: "t", message: "Which?", expectReply: true })?.named).toEqual([
      "Ask",
      "Asking",
      "Asked",
    ]);
    expect(
      send({ threadId: "t", message: "This", inReplyTo: "m1", expectReply: true })?.named,
    ).toEqual(["Reply to", "Replying to", "Replied to"]);
    expect(send({})?.labels).toEqual(["Send", "Sending", "Sent", "to a thread"]);
    expect(resolveFerrymanMcpToolDefinition("ferryman-code.thread_wait")?.named).toEqual([
      "Wait for",
      "Waiting for",
      "Waited for",
    ]);
    // An interrupt is a request; thread_configure without a model only reads.
    expect(resolveFerrymanMcpToolDefinition("ferryman-code.thread_interrupt")?.named?.[2]).toBe(
      "Requested an interrupt of",
    );
    expect(
      resolveFerrymanMcpToolDefinition("ferryman-code.thread_configure", { threadId: "t" })
        ?.named?.[2],
    ).toBe("Read the settings of");
    expect(
      resolveFerrymanMcpToolDefinition("ferryman-code.thread_configure", {
        threadId: "t",
        modelSelection: { model: "m" },
      })?.named?.[2],
    ).toBe("Configured");
    // A tool on no thread has none.
    expect(
      resolveFerrymanMcpToolDefinition("ferryman-code.list_scheduled_tasks")?.named,
    ).toBeUndefined();
  });

  it("knows the runtime's other own tools, so none reads as a connector", () => {
    for (const name of ["register_preview", "propose_setup_change", "memory_sql"]) {
      expect(resolveFerrymanMcpToolDefinition(`mcp__ferryman-code__${name}`), name).not.toBeNull();
    }
  });
});

describe("resolveFerrymanMcpSummaryAction", () => {
  it("summarizes an action tool by the action each call ran", () => {
    expect(resolveFerrymanMcpSummaryAction("mcp__ferryman-code__queue", { action: "list" })).toBe(
      "queue-list",
    );
    expect(resolveFerrymanMcpSummaryAction("queue", { action: "edit" })).toBe("queue-edit");
    expect(resolveFerrymanMcpSummaryAction("thread_transfer", { action: "status" })).toBe(
      "thread-transfers",
    );
    expect(resolveFerrymanMcpSummaryAction("thread_configure", {})).toBe("thread-configuration");
    expect(resolveFerrymanMcpSummaryAction("schedule_task", { scheduledTaskId: "task-1" })).toBe(
      "schedule-update",
    );
    expect(resolveFerrymanMcpSummaryAction("delegate_task", { task: "x" })).toBe("delegate");
  });
});

// Stored transcripts must keep working without rewriting their wire names.
describe("legacy Ferryman Code MCP transcript names", () => {
  it.each([
    ["mcp__t3-code__t3_thread_send", "thread_send"],
    ["mcp__t3_code__t3_thread_read", "thread_read"],
    ["t3-code.t3_thread_read", "thread_read"],
    ["t3-code__t3_background_wait", "background_wait"],
    ["t3-code-thread_with_underscores_t3_thread_send", "thread_send"],
    ["t3-code-thread_t3_thread_send_attachments", "thread_send_attachments"],
    ["t3-code-thread_delegate_task", "delegate_task"],
    ["t3-code-thread_task_status", "task_status"],
    ["t3_thread_wait", "thread_wait"],
    ["mcp__t3code__t3_thread_read", "thread_read"],
    ["t3_code/t3_thread_read", "thread_read"],
    ["upstream t3_thread_read completed", "thread_read"],
    ["ferryman-code.thread_read", "thread_read"],
    ["ferryman-code-thread_with_underscores_thread_send", "thread_send"],
  ])("maps %s to %s", (legacy, canonical) => {
    expect(resolveFerrymanMcpToolId(legacy)).toBe(canonical);
    expect(resolveFerrymanMcpToolDefinition(legacy)).toEqual(
      resolveFerrymanMcpToolDefinition(canonical),
    );
    expect(resolveFerrymanMcpToolPresentation(legacy)?.logo).toBe("ferryman-code");
  });

  it("maps legacy action IDs before resolving action summaries", () => {
    expect(resolveFerrymanMcpSummaryAction("mcp__t3-code__t3_queue", { action: "list" })).toBe(
      "queue-list",
    );
    expect(resolveFerrymanMcpSummaryAction("t3-code.t3_thread_transfer", { action: "status" })).toBe(
      "thread-transfers",
    );
    expect(resolveFerrymanMcpSummaryAction("t3_thread_configure", {})).toBe("thread-configuration");
    expect(resolveFerrymanMcpToolId("mcp__other__t3_thread_send")).toBeNull();
    expect(resolveFerrymanMcpToolId("t3-code.not_a_tool")).toBeNull();
  });

  it("names a schedule set on Cloud as one, and its later changes as any schedule's", () => {
    expect(
      resolveFerrymanMcpToolDefinition("mcp__ferryman-code__schedule_task", {
        where: "cloud",
        prompt: "x",
      })?.labels[2],
    ).toBe("Scheduled");
    expect(
      resolveFerrymanMcpToolDefinition("schedule_task", { where: "cloud", prompt: "x" })?.labels[3],
    ).toBe("a task on Cloud");
    expect(
      resolveFerrymanMcpToolDefinition("schedule_task", {
        where: "cloud",
        scheduledTaskId: "cloud-schedule:1",
      })?.labels[3],
    ).toBe("a task");
    expect(resolveFerrymanMcpToolDefinition("schedule_task", { prompt: "x" })?.labels[3]).toBe(
      "a task",
    );
  });
});
