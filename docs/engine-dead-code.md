# The Ferryman engine: dead code until the post-launch clean-up

The Ferryman engine (Caveman's built-in engine, with its router, credits and web tools) is not part of the launch. Its code
is still in the repo, and it is dead for the Mac app:

- It is not registered as a driver (`packages/runtime/src/provider/builtInDrivers.ts`), so no engine list or picker offers it.
- It is not loaded at startup (`ferrymanEngineLoad` is removed from `server.ts`).
- The packaged app does not download its binaries, and the packaging checks do not run its proxy.
- Nothing in the UI reaches it (see `docs/ui-hidden-for-launch.md`).

What is left, to delete after launch:

- `packages/provider-ferryman` and `packages/provider-caveman`, and the `@caveman-ai/*` dependencies.
- `packages/runtime/src/router`, the credits and web keys (`web/`, `session-protocol/webKeys.ts`), `session-protocol/engineAccounts.ts`,
  `session-protocol/ferrymanSpend`, and the engine's MCP tools (`mcp/ferrymanRuntimeTools.ts`).
- The session handlers that use them. These are most of `session-protocol/handlers.ts`, so the deletion is a rewrite of that file.

A first attempt at deleting these modules gave 346 type errors (the baseline is 20), so it was reverted. Do it as its own
project, with a type check and tests after each cut.

The checkpoint `engine-step-1` marks the state where the engine stopped loading.
