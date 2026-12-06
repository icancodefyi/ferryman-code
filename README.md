# Ferryman

Get the most out of every AI coding subscription you already pay for.

Ferryman is a free, local, open-source desktop app for solo developers who use more than one coding agent. It runs
Claude Code, Codex, OpenCode, Antigravity and other agents through **your own CLIs and your own logins**, in one
window. Ferryman never holds your login tokens, never proxies your subscription traffic, and has no account.

## Where it's going

1. **Quota dashboard**: every subscription's usage and a "runs out at" forecast.
2. **Limit handoff**: when one subscription runs out, continue in another with a short handoff, and come back when it resets.
3. **Shared project memory**: decisions and project state as plain files in your repo, read by every agent.
4. **Ferryman Auto**: suggests which agent should run each stage (plan, build, check) with a visible reason, checked by your tests.

Plan and research: see the Ferryman reports this fork was planned from.

## Run it (development)

```bash
pnpm install
pnpm --filter @ferryman/desktop dev
```

Ferryman keeps its data in `~/.ferryman-code`, separate from any installed Ferryman Code.

## What changed from Ferryman Code

- No traffic proxy and no Ferryman Cloud routing (Anthropic's terms forbid routing requests through subscription credentials).
- No Ferryman account, plans, Chiefs, telemetry, crash reports or update feed.
- Ferryman's own engine is hidden; Ferryman lists only the agents you have.
- Ferryman name, icon and mark in place of Ferryman's identity.

## License

Apache-2.0, like the Ferryman Code it is built from. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
The upstream README is kept at [docs/UPSTREAM-README.md](docs/UPSTREAM-README.md).
