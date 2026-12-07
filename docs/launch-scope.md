# Launch scope

Ferryman Code launches on **macOS only**. The launch version has one job: let a solo developer switch between the coding
agents they already pay for without losing what they were doing. Everything else waits for updates after launch.

## In the launch version

**The promise (the USP)**
- Switch an open chat to another agent or model and the next agent knows what was decided, what was done and what is next
  (handoff, decisions, imported history). Measured in docs/metrics-and-status.md.
- Record decisions on a chat, so they carry across a switch (the Decisions control).

**Agents**
- Claude Code, Codex, OpenCode and Antigravity, each with its own driver.
- Cline, and any agent that speaks the Agent Client Protocol: Find agents, and Add by command for one not on the list.
- Find agents is the one way to add agents; each agent runs on its own login. Ferryman never reads a credential.
- Limits shown per agent where the agent reports them; "unknown" where it does not (roadmap step 9).

**The app**
- Sign in with Google or GitHub before the app opens (docs/login.md), with Sign out in Settings.
- First run: find the agents on this Mac, choose which ones Ferryman uses, open a project, start a chat (roadmap step 8).
- Projects, chats, past chats imported from Claude Code, Codex, OpenCode, Antigravity and Cline, search, and archive.
- Settings: Models & keys, General, Appearance, Keyboard, Usage, Projects, Import chats, Archived chats, Problem reports.
- The app icon, the wallpapers and their credits (NOTICE, ATTRIBUTION.md).

**Reliability and legal (roadmap steps 10, 12, 14, 15)**
- No lost chats if the app closes mid-turn; agents' own files are never changed.
- No telemetry or cloud calls that send data anywhere, unless the launch decides on them.
- Signed and notarized macOS build with auto-update. Apache-2.0 notices for the fork.

## After launch (not in the launch version)

- **Chief**: the Chiefs (board, queue, capture, sidebar section, messenger view, Smart View) and the routines that report to them.
- **Voice**: calls and dictation.
- **Telemetry**: usage counts and crash reports to a Ferryman receiver. The launch sends nothing (packaged builds are a dry run).
- **Ferryman Cloud features**: sync of chats to other computers, plans, billing, offers and gifts, Cloud environments and builds.
- **Other agents with their own driver**: Cursor, Grok, Muse Code and Pi (kept in the code until decided; not in the launch list).
- **Ferryman's own engine and router** (`provider-ferryman`, `router/`): the built-in model routing, credits and keys.
- **Memory, automations, mobile and web clients, Computer use.**
- **Windows and Linux**, and **Ferryman Code Auto** (the recommender).
- **Removing the Caveman code** is still required before the public repo (roadmap step 11), but it does not block launch
  if what remains is out of the launch UI and tested out.

## How this is decided

A feature goes in the launch if the USP needs it, or a person must have it to start working. Anything else goes after launch,
even if it is built.
