// Ferryman: an OpenCode session whose stored history OpenCode can no longer replay to its model. Every later turn on it
// fails before the model is called, with an error like "messages[2].reasoning_details: cannot preserve this message
// field across protocols; stateful assistant history requires matching provider_metadata": the session's earlier
// assistant messages hold reasoning the model's protocol now wants provider metadata for. Resuming such a session only
// repeats the failure, so the adapter fails the resume instead, and the runtime starts a fresh OpenCode session and
// hands the chat's context over as text (ProviderTurnStartService: "Recovering provider context in a fresh native
// session").

const UNREPLAYABLE = /cannot preserve this message field across protocols|stateful assistant history requires matching provider_metadata/iu;

/** Whether an error message says OpenCode cannot replay the session's history. */
export const isUnreplayableMessage = (message: unknown): boolean => typeof message === "string" && UNREPLAYABLE.test(message);

/**
 * Whether the session's latest assistant message, from `messagesNewestFirst`, failed for that reason. A newer assistant
 * message that worked means the session replays fine, whatever failed before it.
 */
export function sessionIsUnreplayable(
  messagesNewestFirst: ReadonlyArray<{ readonly type: string; readonly error?: { readonly message?: unknown } | undefined }>,
): boolean {
  const latest = messagesNewestFirst.find((message) => message.type === "assistant");
  return latest !== undefined && isUnreplayableMessage(latest.error?.message);
}
