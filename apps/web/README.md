# Ferryman Code Web (`apps/web`)

Vite React single-page web client for Ferryman Code. Talks to `packages/runtime`
over the Session Protocol (`packages/session-protocol`) and is bundled into
`apps/desktop` for local Electron distribution.

## Commands

```bash
pnpm --filter @ferryman/web dev
pnpm --filter @ferryman/web build
pnpm --filter @ferryman/web test
```
