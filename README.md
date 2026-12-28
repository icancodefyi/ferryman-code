<p align="center">
  <img src="design/logo/ferryman-logo-1024.png" width="128" alt="Ferryman Code" />
</p>

<h1 align="center">Ferryman Code</h1>

<p align="center">
  One chat for the coding agents you already use. Switch agents when one runs out, and keep going in the same window.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-blue.svg" /></a>
  <img alt="Platforms: macOS and Windows" src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey.svg" />
</p>

---

Ferryman Code is a free, open-source desktop app for working with coding agents in one place. It runs the agents already
installed on your computer, under the logins you already have, so you pay each provider directly and Ferryman never
resells tokens.

## What it does

- **One chat, many agents.** Claude Code, Codex CLI, OpenCode, Antigravity and Cline run in the same chat. Switch the
  agent behind a chat at any time. The new agent gets the conversation so far, so you don't start over.
- **Projects and chats.** Each project is a folder on your computer. Chats run in it.
- **Pull requests from the chat.** Work happens on its own branch. Review the changes as the agent works, and open the
  pull request from the same window.
- **Memory, plugins and MCP servers.** Notes carry across chats, and plugins and MCP servers extend what agents can do.
- **Your code and chats stay on your computer.** They go only to the agents you use, under your own logins. Ferryman
  doesn't upload them.

It runs on Apple silicon Macs and on 64-bit Windows PCs. Linux and Intel Macs are not supported yet.

## Signing in, and what we save

You need to sign in with Google or GitHub to use the app. When you do, Ferryman's server saves:

- your name, email address, profile picture and account ID, and your username if you use GitHub
- the app version, and your system (Mac or Windows) and chip type
- when you first and last signed in, and how many times
- a one-way hash of your IP address, used to stop abuse; the address itself is not stored

We use this to know who uses Ferryman Code. The sign-in token is checked with Google or GitHub and is not stored on our
server. The [privacy page](https://tryferryman.com/privacy#signing-in) has the details, and how to have your record deleted.

## Install

**On a Mac** (Apple silicon, macOS 13.5 or later), paste this in Terminal:

```sh
curl -fsSL https://tryferryman.com/install.sh | bash
```

It downloads the app, checks it against its checksum, puts it in Applications and opens it. There is also a disk image on
the [download page](https://tryferryman.com/download). The app isn't signed by Apple yet, so macOS blocks that copy until you
choose **Open Anyway** in System Settings > Privacy & Security.

**On Windows** (64-bit Windows 10 version 1809 or later), paste this in PowerShell:

```powershell
irm https://tryferryman.com/install.ps1 | iex
```

It downloads the app, checks it, puts it in your user folder, adds it to the Start menu and opens it. To update, quit the
app and run the command again. The app isn't signed by Microsoft yet, so Smart App Control may block it.

You also need at least one coding agent installed on your computer, for example Claude Code or Codex.

## Run it from source

You need Node.js 24.15 or newer and pnpm 10.

```bash
pnpm install
pnpm --filter @ferryman/desktop dev
```

The desktop app starts a local runtime alongside it. Development data lives in `~/Library/Application Support/Ferryman Code (Dev)`,
separate from an installed copy. That path is for a Mac.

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
