# Adding a coding agent

Ferryman Code connects the coding agents a person already has, and lets them switch between them without losing what they
were doing. This page is for the two people who add one: the person using the app (no code), and a developer who wants an
agent found automatically.

## What an agent gets

There are two levels of support. An agent gets the first if Ferryman Code has a driver for it, the second if it speaks the
[Agent Client Protocol](https://agentclientprotocol.com) (ACP) and nothing more is built for it.

| | Driver of its own | ACP (added by command or found) |
|---|---|---|
| Agents | Claude Code, Codex, OpenCode, Antigravity (and Cursor, Grok, Muse Code and Pi, not decided for launch) | Cline, and any agent that speaks ACP |
| Run a chat, pick a model, approvals | yes | yes |
| Show its past chats | yes | only where a reader exists (Cline: yes) |
| Bring a past chat in | yes | yes, when the agent can replay a session (`session/load`) |
| Switch to another agent keeping the context | yes | yes: every chat lives in Ferryman's own record, so a switch never depends on the agent |
| Plan limits | where the agent reports them | none: Ferryman shows the agent as ready or signed out, nothing more |

A chat that started on any agent can move to any other. That part does not depend on the level.

## For a person using the app

Settings > Models & keys has one button, **Find agents**. It looks on this computer for the agents you already use and turns
them on: the ones with a driver, and the ones on the list in `acpAgents.ts` (Cline, Gemini CLI, Goose, Qwen Code, Kimi CLI,
Auggie, GitHub Copilot and Mistral Vibe). An agent is offered only after it answers, so nothing that is merely installed
shows as a broken row. The first run does the same on its own.

For an agent that is not on the list, **Add by command** (folded under the button) takes the command that starts it, for
example `my-agent --acp`. The command is found on this computer and asked ACP's `initialize` first. One that does not
answer adds nothing and says what it said.

Both ways run the agent on **its own login**, as it would run in a terminal. Ferryman Code never reads that login. When an
agent is on this computer but signed out, the page says how to sign in in the agent's own words (`cline auth`). Remove
an agent from its own row; its login and chats stay as they are.

## For a developer: find an agent automatically

Add one entry to `KNOWN_ACP_AGENTS` in `packages/runtime/src/ferryman/acpAgents.ts`:

```ts
{ id: "cline", label: "Cline", command: "cline", modes: [["--acp"]], signIn: "Run `cline auth` in a terminal and sign in there.", verified: true },
```

- `id` is the settings key and the engine id (`acp:cline`). `command` is looked for in `PATH` and the usual folders
  (Homebrew, nvm, volta, bun, cargo).
- `modes` are the ways to start its ACP mode, tried in order: agents have renamed this flag between releases.
- `verified` is `true` only for an agent tested against a real install. The others are listed from their documentation. A
  wrong flag costs nothing: the agent is offered only once it answers `initialize`.

Check the agent before you add it:

```
pnpm acp:check cline --acp
```

It starts the agent, asks `initialize`, opens a session and asks for the session list, then stops it. It sends no prompt, so
it uses no quota. It prints what the agent supports and what Ferryman Code can do with it, for example:

```
initialize:        ok: cline 3.0.76
session/new:       ok
models:            308 (default cline-free/nemotron-3.5-super-vl)
session/list:      no
session/load:      yes (replays a saved session)
```

Put that output in the pull request. `acpAgents.test.ts` checks that ids and commands are unique and that none of the agents
with a driver of their own are listed twice.

## For a developer: show and bring in an agent's past chats

Past chats need two things from an agent: list its sessions in a folder, and replay one.

- **Replay** is ACP's `session/load`, which the agent advertises as `loadSession`. `acpSessions.ts` does it for any agent:
  it starts the agent, sends `initialize` and `session/load`, folds the `session/update` chunks into messages, and stops it.
  No prompt is sent. An agent that cannot replay (Antigravity's `agy`) gives an empty chat that carries on in its own session.
- **Listing** is ACP's `session/list`, but an agent may not have it (Cline does not). Then it needs a lister of its own that reads
  the agent's own history folder: see `clineSessions.ts`, about sixty lines.

To make an agent a chat source, the five places that name sources today are: `ChatImportSourceId` in
`packages/session-protocol/src/protocol.ts`, `CHAT_SOURCES` in `ferryman/chatSources.ts`, the adapter and `CHAT_IMPORT_DRIVER` in
`session-protocol/handlers.ts` (see `clineAdapter`), and the two label tables in the web app (`PastChats.tsx`,
`ImportChats.tsx`). Making that list data-driven, so a new agent is one entry, is not done.

## How an agent's sign-in is treated

A downloaded registry agent gets a home of its own and counts as signed in only after an explicit sign-in. A local agent you
added gets your home and the host's environment, minus the runtime's own variables (`ownLogin` in
`provider-acp-registry/src/settings.ts`), so it finds the login it keeps. When it opens a session, it is ready.

A session opening does not prove the login still works: Cline opens a session and answers every prompt with an empty success
when its login has expired. So when an agent ends a turn normally and sent nothing, the chat says so ("The agent finished
without a reply. If it should have answered, check that it is still signed in") instead of showing a blank turn.

## When it does not work

- The agent is not found: it is not in `PATH` or the usual folders. Give its full path to Add by command.
- It is found but never offered: run `pnpm acp:check <command> <flags>`. If `initialize` fails, the flag is wrong.
- It is added but shows signed out or has one model: the runtime logs `ACP agent probe failed` with the agent's own reason.
- It answers nothing: check its own log (Cline: `~/.cline/data/logs/cline.log`) and its own sign-in.
