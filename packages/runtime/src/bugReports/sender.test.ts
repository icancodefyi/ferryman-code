import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  BugReportOutbox,
  finalizeReport,
  prepareReport,
  type ReportEnvironment,
} from "@ferryman/bug-report/node";

import {
  backoffMs,
  feedbackBody,
  FEEDBACK_URL,
  GIVE_UP_AFTER_MS,
  makeBugReportSender,
  MAX_BACKOFF_MS,
  MIN_BACKOFF_MS,
  secureCloudUrl,
} from "./sender.ts";

const env: ReportEnvironment = {
  appVersion: "1.0.0",
  buildChannel: "stable",
  platform: "darwin",
  osVersion: "25",
  arch: "arm64",
  homeDir: "/Users/ada",
  userName: "ada",
};

function setup(opts: { fetch?: typeof fetch; clock?: { t: number } } = {}) {
  const outbox = new BugReportOutbox(join(mkdtempSync(join(tmpdir(), "outbox-")), "bug-reports"));
  const clock = opts.clock ?? { t: Date.parse("2026-11-08T12:00:00Z") };
  const sender = makeBugReportSender({ outbox, now: () => clock.t, random: () => 0.5, ...(opts.fetch ? { fetch: opts.fetch } : {}) });
  const enqueue = (opts2: { logs?: boolean; screenshot?: boolean; message?: string } = {}) => {
    const prepared = {
      ...prepareReport(
        {
          surface: "chat",
          error: { name: "Error", message: opts2.message ?? "boom" },
          screenshot: new Uint8Array([1, 2, 3]),
        },
        [],
        env,
        clock.t,
      ),
    };
    const withExcerpt = {
      ...prepared,
      excerpt: {
        plain: { text: "x", counts: {}, rules: [] },
        withCode: { text: "x", counts: {}, rules: [] },
      },
    };
    const parts = finalizeReport(withExcerpt, {
      title: "t",
      summary: "s",
      include: {
        logs: opts2.logs ?? true,
        screenshot: opts2.screenshot ?? true,
        threadExcerpt: opts2.logs ?? true,
        code: false,
      },
    });
    return outbox.enqueue(parts);
  };
  return { outbox, clock, sender, enqueue };
}


/** A fake intake: records each request and answers with the given status. */
function fakeIntake(...statuses: number[]) {
  const requests: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), init: init ?? {} });
    const status = statuses.length > 1 ? statuses.shift()! : statuses[0] ?? 201;
    return new Response(JSON.stringify({ id: "fb-1", received: true }), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { requests, fetchImpl };
}

describe("feedbackBody", () => {
  const payload = {
    title: "Chat stops",
    agentSummary: "The reply never finished.",
    userNote: "It happened after I switched agents.",
    appVersion: "1.0.0",
    platform: "darwin",
    osVersion: "25",
    arch: "arm64",
    errorSignature: "turn.timeout",
    buildChannel: "stable",
    reportId: "r-123",
    context: { surface: "chat", providerId: "claudeAgent" },
  };

  it("sends a bug report from the desktop with the person's words and the diagnostics, and no token", () => {
    const body = feedbackBody(payload);
    expect(body).toMatchObject({ type: "bug", source: "desktop", title: "Chat stops", agent: "claudeAgent", page: "chat", website: "" });
    expect(body.details).toContain("The reply never finished.");
    expect(body.details).toContain("It happened after I switched agents.");
    expect(body.details).toContain("report r-123");
    expect(body).not.toHaveProperty("authorization");
  });

  it("stays within the intake's limits: the title under 120, the details under 2000 characters", () => {
    const body = feedbackBody({ ...payload, title: "t".repeat(300), agentSummary: "x".repeat(5000) });
    expect(body.title.length).toBeLessThanOrEqual(120);
    expect(body.details.length).toBeLessThanOrEqual(2000);
  });

  it("gives an untitled report a title the intake accepts", () => {
    expect(feedbackBody({ ...payload, title: "  " }).title).toBe("Problem report");
  });
});

describe("the feedback send", () => {
  it("posts the report as JSON to the website intake, with no sign-in or token, and marks it sent", async () => {
    const { requests, fetchImpl } = fakeIntake(201);
    const { outbox, sender, enqueue } = setup({ fetch: fetchImpl });
    const record = enqueue();
    const sent = await sender.attempt(record.reportId);
    expect(sent?.state).toBe("sent");
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe(FEEDBACK_URL);
    expect(requests[0]!.init.method).toBe("POST");
    const headers = requests[0]!.init.headers as Record<string, string>;
    expect(headers["content-type"]).toBe("application/json");
    expect(headers.authorization).toBeUndefined();
    expect(JSON.parse(String(requests[0]!.init.body))).toMatchObject({ type: "bug", source: "desktop" });
    expect(outbox.parts(record.reportId)).toBeUndefined();
  });

  it("retries a server error and a rate limit later, and stops for good on a refusal, saying why", async () => {
    const retry = (await (async () => {
      const { fetchImpl } = fakeIntake(503);
      const { sender, enqueue } = setup({ fetch: fetchImpl });
      const record = enqueue();
      return sender.attempt(record.reportId);
    })())!;
    expect(retry.state).toBe("queued");
    expect(retry.nextAttemptAt).toBeDefined();

    const refused = (await (async () => {
      const { fetchImpl } = fakeIntake(400);
      const { sender, enqueue } = setup({ fetch: fetchImpl });
      const record = enqueue();
      return sender.attempt(record.reportId);
    })())!;
    expect(refused.state).toBe("failed");
    expect(refused.lastError).toBeTruthy();
  });

  it("keeps a report while offline and sends it once the intake answers", async () => {
    let online = false;
    const fetchImpl = (async () => {
      if (!online) throw new TypeError("fetch failed");
      return new Response("{}", { status: 201, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const { sender, enqueue } = setup({ fetch: fetchImpl });
    const record = enqueue();
    expect((await sender.attempt(record.reportId))?.state).toBe("queued");
    online = true;
    expect((await sender.attempt(record.reportId))?.state).toBe("sent");
  });

  it("sends a report once when attempts overlap", async () => {
    const { requests, fetchImpl } = fakeIntake(201);
    const { sender, enqueue } = setup({ fetch: fetchImpl });
    const record = enqueue();
    await Promise.all([sender.attempt(record.reportId), sender.attempt(record.reportId)]);
    expect(requests).toHaveLength(1);
  });

  it("refreshing a sent report leaves it as it is, and removing it clears it from this computer", async () => {
    const { fetchImpl } = fakeIntake(201);
    const { outbox, sender, enqueue } = setup({ fetch: fetchImpl });
    const record = enqueue();
    await sender.attempt(record.reportId);
    expect((await sender.refresh(record.reportId))?.state).toBe("sent");
    await sender.remove(record.reportId);
    expect(outbox.get(record.reportId)).toBeUndefined();
  });
});

describe("secureCloudUrl", () => {
  it("allows HTTPS and this computer only", () => {
    expect(secureCloudUrl("https://tryferryman.com/api/feedback")).toBe(true);
    expect(secureCloudUrl("http://localhost:3000/api/feedback")).toBe(true);
    expect(secureCloudUrl("http://tryferryman.com/api/feedback")).toBe(false);
    expect(secureCloudUrl("not a url")).toBe(false);
  });
});

describe("backoff", () => {
  it("grows per attempt up to the cap, with jitter", () => {
    expect(backoffMs(1, () => 0.5)).toBe(MIN_BACKOFF_MS);
    expect(backoffMs(2, () => 0.5)).toBe(MIN_BACKOFF_MS * 2);
    expect(backoffMs(30, () => 0.5)).toBe(MAX_BACKOFF_MS);
    expect(GIVE_UP_AFTER_MS).toBeGreaterThan(0);
  });
});
