// Ferryman: Claude Code writes its own slash commands into the session file as user messages ("/model", "Set model to X",
// "/clear" and their output). They are the CLI talking about itself, not part of the conversation, so imports and syncs
// leave them out.
const WRAPPERS = ["<command-name>", "<command-message>", "<command-args>", "<local-command-stdout>", "<local-command-stderr>", "<local-command-caveat>"];

/** Whether a user message is one of Claude Code's slash-command records and not something the person wrote. */
export function isClaudeLocalCommandText(text: string): boolean {
  const start = text.trimStart();
  return WRAPPERS.some((tag) => start.startsWith(tag));
}
