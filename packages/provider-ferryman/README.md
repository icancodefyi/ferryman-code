# @ferryman/provider-ferryman

The Ferryman provider catalog: the provider list in Settings > Models & keys, the keys and local model endpoints
the person adds, and their key checks and sign-in helpers. The runtime imports two entries:

| Entry | What |
|---|---|
| `./catalog` | Providers, keys, local servers, sign-in helpers, key checks and the auto-model helpers |
| `./levers` | `HARNESS_LEVERS`: what the harness does, in words, for the automations' settings |

## What was removed

The Ferryman coding engine (its agent loop, tools and sandbox) and its `@caveman-ai` packages are gone. Nothing in the
app runs a Ferryman engine, so the package no longer exports a server, exec, testing or client entry.

## Hidden, not deleted

The hosted Ferryman credits and gateway code (`src/server/credits.ts`, `src/server/autoModel.ts`) stays in the catalog
but is not offered at launch. The Ferryman engine and Ferryman Cloud flags in `apps/web/src/launch/features.ts` are off.

## Checks

```sh
pnpm --filter @ferryman/provider-ferryman exec tsc --noEmit -p .
```
