# Ferryman Code roadmap to launch

Approved December 2026. Work follows this order. Each step is built, tested and checked on its own before the next
starts. The user's running app is restarted only with their approval. Nothing is pushed unless they ask. Commits carry
no Claude credit.

Status key: [ ] not started, [~] in progress, [x] done.

Scope for launch: macOS only, and the features in docs/launch-scope.md. Everything listed there under "After launch" waits for updates after the launch.

## Phase 1: Switching feels instant

- [x] 1. Time both kinds of switch on real chats: within a provider (Sonnet to Haiku) and across providers (Claude to OpenCode). Record the delay before the first word and the tokens the handoff used.
- [x] 2. Never interrupt a chat. On a limit, show what is left on each agent and ask. No automatic switching; typing is never blocked. Done and seen in the real app on 6 December 2026: the user hit OpenCode's free limit and the error offered "Send your message again on" Claude Agent (60% used) and Antigravity, and continuing on Gemini worked.
- [x] 3. Start the target session in the background when a model from another provider is picked. Decided against, 6 December 2026: the measured gain is at most about 1 s (a cold Claude start took 1.9 s to the first word against 1.0 s warm), and the existing prewarm only covers the chat's own agent; warming another provider means creating its native thread and handoff before anything is sent. Revisit only if the p95 switch times in the benchmark are bad.
- [x] 4. Check on screen: done through the user's own limit test and the Chromium screenshots.

Done when: a switch within a provider adds no wait, and one across providers is under a delay set from step 1's numbers.

## Phase 2: Memory

- [x] 5. Explicit decisions: a "record this decision" action stored on the chat and sent in the handoff. Never guessed. Built, seen in Chromium, and checked in the real app on 6 December 2026: a decision recorded only through the control, with the chat buried under about 30,000 characters, reached OpenCode iceman in 5.1 s with no lookup (a fact outside the window took 25 s and a tool call before).
- [x] 6. Repo map: built, measured in step 7 and removed (6 December 2026): it saved no tokens and on a 2,577-file project made agents slower and less accurate.
- [x] 6b. Memory view: built at the user's request, then removed (6 December 2026) with the state card, because none of it took part in a switch. Decisions and their header button stay.
- [x] 7. Benchmark: about 30 tasks with and without the map and card. Keep the map only if it saves tokens. Done on 6 December 2026 in two runs (24 runs on a 405-file project, 23 of a planned 54 on a 2,577-file project, which stopped at OpenCode's free limit): the map saved no tokens and on the big project made agents slower and less accurate. Decision: no map in handoffs by default; the map stays built and shown in the Memory view, switchable with a MODE file for measuring. The handoff note, decisions and earlier conversation were not benchmarked and stay.

Done when: a new agent continues a chat without re-reading the repo, and the benchmark shows the saving or the map is dropped.

## Phase 3: Make it solid

- [~] 8. First-run setup: detect each agent, show whether it is signed in, say what to do if not. Started 7 December 2026: one "Find agents" button (Settings > Models & keys) and the first run's own scan now find the agents with a driver and any that speak ACP (Cline, Gemini CLI, Goose and more, `docs/adding-agents.md`), with "Add by command" for the rest and the agent's own sign-in line when it is signed out. Cline is found, added, imported and switched from, tested in the real app. Left: the same flow for the agents with a driver that are not signed in (their own rows), and the page copy.
- [ ] 9. Limits for every agent, with a clear "unknown" for OpenCode and Antigravity.
- [ ] 10. Reliability: no lost chats if the app closes mid-turn; a check that the agents' own files are never modified.
- [~] 11. Remove the old Caveman code (started 6 December 2026). Done: the mobile app (f4e88e6, 327 files, 78,898 lines). Left, in this order, each one commit with the app kept working:
  1. Chiefs, the voice call and dictation: about 30 protocol methods and notifications, the chief/ folder (50 files, 13 import points in the runtime, dead screens in apps/web), workspace fields such as `soul` and `home`.
  2. The router and proxy (router/, 19 files, about 30 import points, including the Claude and Codex adapters and the egress code) and the downloaded proxy, MCP and engine binaries.
  3. The Caveman engine: packages/provider-ferryman (65 files), its `@caveman-ai/*` packages, the `ferryman` engine id and its labels, accounts and keys screens.
  4. The cloud code: cloudLink/ (232 files). Its `tools.ts` (MCP tools such as thread_read, 38 importers) and `identity.ts` (37 importers) are used by the core and must move into Ferryman's own code first; the rest (sync, accounts, plans, devices, credits, mail) goes.
  5. Plan, billing, offers and gifts screens and the installer links on Caveman's server; the plugin catalog entries that are Caveman's own.
  6. Stored names: the `caveman_*` SQL tables and the `caveman:` id prefix, migrated deliberately with a data backup.
  Protected until their code is gone: `@caveman-ai/*` and `tryferryman.com`. The original authors' credits stay for good. The wallpapers stay.
- [ ] 12. Privacy: confirm telemetry and cloud calls are off.

Done when: a fresh install on a clean machine works with no manual steps.

## Phase 4: Launch prep

- [~] 13. Final name and assets. Name decided on 6 December 2026: **Ferryman Code**. The rename is done in code (packages are @ferryman/*, the app, data folder, protocol scheme and wording); the app icon is done (The Doorway, built by apps/desktop/scripts/make-icon.py, 6 December 2026). Still to do: a simple outline glyph of the doorway for the favicon, menu bar and in-app marks.
- [ ] 14. Signed and notarized macOS build with auto-update; point the update feed and release workflows away from the Ferryman servers. macOS only at launch (decided 6 December 2026); Windows and Linux are out of scope until after launch.
- [ ] 15. Apache-2.0 notices for the fork; a pass on vendor-terms wording.
- [ ] 16. README, install steps, short demo.
- [ ] 17. Try it on two or three other Macs.
- [ ] 18. Make the repo public.

## After launch

Windows and Linux builds (the packager has Windows x64 only; every place Ferryman Code finds an agent, session file or login needs a portability pass first), and Ferryman Code Auto (the recommender), using the benchmark data from step 7.

## Already built

Unified chat system (docs/chat-system.md): adapters for Claude Code, Codex, OpenCode and Antigravity, idempotent
ingestion, sync of linked chats, past chats in the sidebar, and a handoff that carries a note, the latest messages up to about 24,000 characters (at least 6), the decisions the person recorded and the chat's earlier conversation from another agent.
