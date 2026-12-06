// Ferryman: after a model change the Claude CLI echoes "Set model to ..." as a replayed `user` frame that carries
// `local_command_run`. It is the CLI talking about itself, not a turn and not background work, so it must neither start
// a wake turn nor count as pending work (it used to block switching to another provider).
export function isLocalCommandEcho(message: { readonly type: string }): boolean {
  if (message.type !== "user") return false;
  const { isReplay, local_command_run } = message as { isReplay?: unknown; local_command_run?: unknown };
  return isReplay === true && local_command_run != null;
}
