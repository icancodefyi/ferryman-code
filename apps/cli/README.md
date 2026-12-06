# Ferryman Code CLI (`@caveman-ai/code`)

Terminal interface (`ferryman-code`) that drives the same local daemon
(`packages/runtime`), workspaces, git worktrees, MCP servers, and session
journal as the Ferryman Code desktop app.

## Install & run

```bash
npm install -g @caveman-ai/code
ferryman-code --help
ferryman-code chat
```

Entrypoint: `bin/ferryman-code.mjs`. Ships `LICENSE`, `NOTICE`, and
`THIRD_PARTY_NOTICES.md` inside the published npm package.
