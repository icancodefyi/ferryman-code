// Sends what the outbox holds to the Ferryman website's feedback intake (src/app/api/feedback in the website repository):
// a JSON POST of the person's description and a short diagnostics summary, as a `bug` report. No sign-in is needed. A
// report waits through being offline or rate limited and is tried again with backoff; a report the intake refuses for
// good (too short, malformed) says why. Only over HTTPS, or to a local intake in development. Logs and screenshots do
// not leave this computer yet: the intake takes a few kilobytes, and the logs are up to 4 MB. A sent report is kept
// on the server until we remove it there, so the app cannot delete it; it says so when it is removed here.
import { BUG_REPORTS_UNAVAILABLE } from "@ferryman/bug-report";
import type { BugReportOutbox, OutboxRecord } from "@ferryman/bug-report/node";

/** The website's feedback intake (src/app/api/feedback). Set FERRYMAN_FEEDBACK_URL to point a development build elsewhere. */
export const FEEDBACK_URL = process.env.FERRYMAN_FEEDBACK_URL ?? "https://tryferryman.com/api/feedback";

const clip = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

/** The intake's body: the report as a `bug`. Its details hold the person's words and the diagnostics, within its limits. */
export function feedbackBody(payload: { title: string; agentSummary: string; userNote?: string; appVersion: string; platform: string; osVersion: string; arch: string; errorSignature: string; buildChannel: string; reportId: string; context: { surface: string; providerId?: string } }) {
  const diagnostics = `Diagnostics: ${payload.platform} ${payload.osVersion} ${payload.arch}; app ${payload.appVersion} (${payload.buildChannel}); signature ${payload.errorSignature}; report ${payload.reportId}`;
  const words = [payload.agentSummary, payload.userNote ?? ""].filter((part) => part.trim() !== "").join("\n\n");
  return {
    type: "bug",
    title: clip(payload.title.trim() || "Problem report", 120),
    details: clip(`${words}\n\n${diagnostics}`, 2000),
    agent: clip(payload.context.providerId ?? "", 80),
    email: "",
    page: clip(payload.context.surface, 300),
    source: "desktop",
    app_version: clip(payload.appVersion, 40),
    website: "",
  };
}

/** The first retry's wait; it doubles per attempt up to MAX_BACKOFF_MS. */
export const MIN_BACKOFF_MS = 30_000;
export const MAX_BACKOFF_MS = 60 * 60_000;
/** Signed out: look again this often (a sign-in sends it sooner, through the next tick). */
export const SIGNED_OUT_WAIT_MS = 5 * 60_000;
/** A Cloud that takes no reports yet (404): look again this often, within GIVE_UP_AFTER_MS. */
export const UNAVAILABLE_WAIT_MS = 24 * 60 * 60_000;
/** A report that could not go out for this long stops trying and says so. */
export const GIVE_UP_AFTER_MS = 7 * 24 * 60 * 60_000;

/** HTTPS, or a Cloud on this computer. Nothing is sent in the clear over a network. */
export function secureCloudUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:") return true;
    return (
      parsed.protocol === "http:" &&
      /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export function backoffMs(attempts: number, random: () => number = Math.random): number {
  const base = Math.min(MIN_BACKOFF_MS * 2 ** Math.max(0, attempts - 1), MAX_BACKOFF_MS);
  return Math.round(base * (0.8 + 0.4 * random()));
}

const SERVER_STATUSES = new Set(["received", "triaged", "fixed"]);

async function reason(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string; message?: string };
    return body.message ?? body.error ?? `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

export interface SenderDeps {
  readonly outbox: BugReportOutbox;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  readonly random?: () => number;
  readonly log?: (line: string) => void;
}

export type BugReportSender = ReturnType<typeof makeBugReportSender>;

export function makeBugReportSender(deps: SenderDeps) {
  const { outbox } = deps;
  const fetchImpl = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => undefined);
  /** One attempt per report at a time; a delete waits for one in flight. */
  const inflight = new Map<string, Promise<OutboxRecord | undefined>>();

  const iso = (ms: number) => new Date(ms).toISOString();

  const retryLater = (
    record: OutboxRecord,
    lastError: string,
    waitMs?: number,
  ): OutboxRecord | undefined => {
    const attempts = record.attempts + 1;
    if (now() - Date.parse(record.createdAt) > GIVE_UP_AFTER_MS) {
      return outbox.update(record.reportId, {
        state: "failed",
        attempts,
        lastError: `Not sent after a week of trying: ${lastError}`,
        nextAttemptAt: undefined,
      });
    }
    return outbox.update(record.reportId, {
      state: "queued",
      attempts,
      lastError,
      nextAttemptAt: iso(now() + (waitMs ?? backoffMs(attempts, deps.random))),
    });
  };

  const attemptOnce = async (id: string): Promise<OutboxRecord | undefined> => {
    const record = outbox.get(id);
    if (!record || record.state === "sent" || record.state === "failed") return record;
    const parts = outbox.parts(id);
    if (!parts)
      return outbox.update(id, {
        state: "failed",
        lastError: "The report's files are missing from this computer.",
        nextAttemptAt: undefined,
      });
    if (!secureCloudUrl(FEEDBACK_URL)) {
      return outbox.update(id, {
        state: "failed",
        lastError: "Not sent: the feedback address isn't on HTTPS.",
        nextAttemptAt: undefined,
      });
    }
    outbox.update(id, { state: "sending" });
    let response: Response;
    try {
      response = await fetchImpl(FEEDBACK_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(feedbackBody(parts.payload)),
      });
    } catch (error) {
      log(
        `bug report ${id}: not sent (${error instanceof Error ? error.message : String(error)}); will retry`,
      );
      return retryLater(record, "Couldn't reach Ferryman. It sends when you're back online.");
    }
    if (response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        status?: string;
        duplicateOf?: string;
      };
      outbox.dropParts(id);
      log(`bug report ${id}: sent`);
      return outbox.update(id, {
        state: "sent",
        attempts: record.attempts + 1,
        sentAt: iso(now()),
        serverStatus: SERVER_STATUSES.has(body.status ?? "")
          ? (body.status as OutboxRecord["serverStatus"])
          : "received",
        ...(body.duplicateOf ? { duplicateOf: body.duplicateOf } : {}),
        lastError: undefined,
        nextAttemptAt: undefined,
      });
    }
    const why = await reason(response);
    log(`bug report ${id}: Cloud answered ${response.status} (${why})`);
    if (response.status === 413)
      return outbox.update(id, {
        state: "failed",
        attempts: record.attempts + 1,
        lastError: "Too large for Ferryman to take. Send it again without the logs or screenshot.",
        nextAttemptAt: undefined,
      });
    if (response.status === 429) {
      const after = Number(response.headers.get("retry-after"));
      return retryLater(
        record,
        "Ferryman is taking no more reports from you today. It sends later.",
        Number.isFinite(after) && after > 0 ? after * 1000 : undefined,
      );
    }
    if (response.status >= 500 || response.status === 408)
      return retryLater(
        record,
        `Ferryman couldn't take it just now (${response.status}). It tries again.`,
      );
    // No report route on this Cloud (not deployed yet, or a company's own without it): the report stays here, its
    // parts kept, and is tried once a day until the week is up, so it goes once the route ships.
    if (response.status === 404)
      return retryLater(record, BUG_REPORTS_UNAVAILABLE, UNAVAILABLE_WAIT_MS);
    // 400, 403, 422: trying again would get the same answer.
    return outbox.update(id, {
      state: "failed",
      attempts: record.attempts + 1,
      lastError: `Ferryman refused it: ${why}`,
      nextAttemptAt: undefined,
    });
  };

  const attempt = (id: string): Promise<OutboxRecord | undefined> => {
    const running = inflight.get(id);
    if (running) return running;
    const flight = attemptOnce(id).finally(() => inflight.delete(id));
    inflight.set(id, flight);
    return flight;
  };

  return {
    attempt,

    /** Every waiting report that is due, one after another. */
    sendDue: async (): Promise<void> => {
      for (const record of outbox.list().reverse()) {
        if (record.state !== "queued") continue;
        if (record.nextAttemptAt && Date.parse(record.nextAttemptAt) > now()) continue;
        await attempt(record.reportId).catch((error) =>
          log(`bug report ${record.reportId}: ${String(error)}`),
        );
      }
    },

    /** At start: a report left mid-send by a crash goes back in the queue, and old records go. */
    recover: (): void => {
      outbox.prune(now());
      for (const record of outbox.list())
        if (record.state === "sending")
          outbox.update(record.reportId, { state: "queued", nextAttemptAt: undefined });
    },

    /** The intake keeps no status for a sent report, so a sent one stays as it is here. */
    refresh: async (id: string): Promise<OutboxRecord | undefined> => outbox.get(id),

    /**
     * Deletes a report from this computer. A sent report stays on the website's intake, which the app cannot reach to
     * delete it: a request to remove it there goes to the team.
     */
    remove: async (id: string): Promise<void> => {
      await inflight.get(id)?.catch(() => undefined);
      if (!outbox.get(id)) return;
      outbox.remove(id);
    },
  };
}
