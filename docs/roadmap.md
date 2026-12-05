# Relay roadmap to launch

Approved December 2026. Work follows this order. Each step is built, tested and checked on its own before the next
starts. The user's running app is restarted only with their approval. Nothing is pushed unless they ask. Commits carry
no Claude credit.

Status key: [ ] not started, [~] in progress, [x] done.

## Phase 1: Switching feels instant

- [x] 1. Time both kinds of switch on real chats: within a provider (Sonnet to Haiku) and across providers (Claude to Codex). Record the delay before the first word and the tokens the handoff used.
- [~] 2. Never interrupt a chat. On a limit, show what is left on each agent and ask. No automatic switching; typing is never blocked.
- [ ] 3. Start the target session in the background when a model from another provider is picked.
- [ ] 4. Restart Relay and check 1 to 3 on screen together (uses a little quota).

Done when: a switch within a provider adds no wait, and one across providers is under a delay set from step 1's numbers.

## Phase 2: Memory

- [ ] 5. Explicit decisions: a "record this decision" action stored on the chat and sent in the handoff. Never guessed.
- [ ] 6. Repo map: tree-sitter symbols, ranked and cut to a token budget, cached per commit.
- [ ] 7. Benchmark: about 30 tasks with and without the map and card. Keep the map only if it saves tokens.

Done when: a new agent continues a chat without re-reading the repo, and the benchmark shows the saving or the map is dropped.

## Phase 3: Make it solid

- [ ] 8. First-run setup: detect each agent, show whether it is signed in, say what to do if not.
- [ ] 9. Limits for every agent, with a clear "unknown" for OpenCode and Antigravity.
- [ ] 10. Reliability: no lost chats if the app closes mid-turn; a check that the agents' own files are never modified.
- [ ] 11. Caveman cleanup: delete unused Chief, call and cloud code and cloud settings pages; fix Settings > Usage.
- [ ] 12. Privacy: confirm telemetry and cloud calls are off.

Done when: a fresh install on a clean machine works with no manual steps.

## Phase 4: Launch prep

- [ ] 13a. Windows and Linux pass (before step 17): every place Relay finds an agent, a session file or a login must work on all three systems (for example `agy` is `agy.exe` or `agy.cmd` on Windows, session folders and home folders differ), with tests that run on Windows and Linux CI, not only on this Mac.
- [ ] 13. Final name and assets.
- [ ] 14. Builds for macOS, Windows and Linux (all three are in scope for launch, decided 6 December 2026): add a Linux target (the packager has macOS and Windows x64 only), point the update feed and release workflows away from the Caveman servers, sign each platform, auto-update on all three.
- [ ] 15. Apache-2.0 notices for the fork; a pass on vendor-terms wording.
- [ ] 16. README, install steps, short demo.
- [ ] 17. Try it on two or three other machines.
- [ ] 18. Make the repo public.

## After launch

Relay Auto (the recommender), using the benchmark data from step 7.

## Already built

Unified chat system (docs/chat-system.md): adapters for Claude Code, Codex, OpenCode and Antigravity, idempotent
ingestion, sync of linked chats, past chats in the sidebar, per-chat state card, handoff note plus the last 6 messages.
