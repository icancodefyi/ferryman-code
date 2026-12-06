# Ferryman Code Runtime (`packages/runtime`)

Per-computer local daemon shared by Desktop, CLI, Web, and Mobile clients.
Owns the session event log, projections, git worktree management, hidden-ref
checkpoints, engine adapter orchestration, MCP host, and Cloud sync.

## Commands

```bash
pnpm --filter @ferryman/runtime test
pnpm --filter @ferryman/runtime typecheck
```

Wire contract with clients: [`packages/session-protocol/README.md`](../session-protocol/README.md).
