<p align="center">
  <img src="design/logo/ferryman-logo-1024.png" width="128" alt="Ferryman Code" />
</p>

<h1 align="center">Ferryman Code</h1>

<p align="center">
  One chat for the coding agents you already use. Switch agents when one runs out, and keep going in the same window.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-blue.svg" /></a>
  <img alt="Platform: macOS" src="https://img.shields.io/badge/platform-macOS-lightgrey.svg" />
</p>

---

Ferryman Code is a free, open-source desktop app for working with coding agents in one place. It runs the agents already
installed on your computer, under the logins you already have, so you pay each provider directly and Ferryman never
resells tokens.

## What it does

- **One chat, many agents.** Claude Code, Codex CLI, OpenCode, Antigravity and Cline run in the same chat. Switch the
  agent behind a chat at any time. The new agent gets the conversation so far, so you don't start over.
- **Projects and chats.** Each project is a folder on your Mac. Chats run in it.
- **Pull requests from the chat.** Work happens on its own branch. Review the changes as the agent works, and open the
  pull request from the same window.
- **Memory, plugins and MCP servers.** Notes carry across chats, and plugins and MCP servers extend what agents can do.
- **Your data stays on your Mac.** Chats, projects and sign-ins are stored on your computer. Ferryman has no account
  server.

Status: macOS first. Windows and Linux are planned.

## Install

Paste this in Terminal, on an Apple silicon Mac with macOS 13.5 or later:

```sh
curl -fsSL https://tryferryman.com/install.sh | bash
```

It downloads the app, checks it against its checksum, puts it in Applications and opens it. There is also a disk image on
the [download page](https://tryferryman.com/download). The app isn't signed by Apple yet, so macOS blocks that copy until you
choose **Open Anyway** in System Settings > Privacy & Security.

You need at least one coding agent installed and signed in on your Mac, for example Claude Code or Codex.

## Run it from source

You need Node.js 24.15 or newer and pnpm 10.

```bash
pnpm install
pnpm --filter @ferryman/desktop dev
```

The desktop app starts a local runtime alongside it. Development data lives in `~/Library/Application Support/Ferryman Code (Dev)`,
separate from an installed copy.

## Repository layout

| Path | What is in it |
|---|---|
| `apps/desktop` | The Electron app: windows, menus, updates, packaging scripts |
| `apps/web` | The app's user interface (React) |
| `packages/runtime` | The local runtime: projects, chats, agents, handoffs, plugins, git |
| `packages/engine-core`, `packages/protocol`, `packages/shared` | Shared contracts between the runtime and the interface |
| `packages/provider-*` | One package per agent integration |
| `catalog/` | The plugin catalog shipped with the app |
| `design/` | Logos and design assets |

## Releases

Version 0.1.0 is the first release. See [CHANGELOG.md](CHANGELOG.md) and the notes in [releases/](releases).

## Contributing

We welcome contributions. Please read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks and how to open a pull request,
and the [Code of Conduct](CODE_OF_CONDUCT.md). To report a security issue, follow [SECURITY.md](SECURITY.md); please do
not open a public issue for it.

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party code keeps its own licenses, listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
