# Relay roadmap to launch

Approved December 2026. Work follows this order. Each step is built, tested and checked on its own before the next
starts. The user's running app is restarted only with their approval. Nothing is pushed unless they ask. Commits carry
no Claude credit.

Status key: [ ] not started, [~] in progress, [x] done.

## Phase 1: Switching feels instant

- [x] 1. Time both kinds of switch on real chats: within a provider (Sonnet to Haiku) and across providers (Claude to OpenCode). Record the delay before the first word and the tokens the handoff used.
- [~] 2. Never interrupt a chat. On a limit, show what is left on each agent and ask. No automatic switching; typing is never blocked. Built (limit notice with "Send your message again on <agent>" choices, no automatic switching exists); waits for the on-screen check in step 4.
- [x] 3. Start the target session in the background when a model from another provider is picked. Decided against, 6 December 2026: the measured gain is at most about 1 s (a cold Claude start took 1.9 s to the first word against 1.0 s warm), and the existing prewarm only covers the chat's own agent; warming another provider means creating its native thread and handoff before anything is sent. Revisit only if the p95 switch times in the benchmark are bad.
- [ ] 4. Restart Relay and check 1 to 3 on screen together (uses a little quota).

Done when: a switch within a provider adds no wait, and one across providers is under a delay set from step 1's numbers.

## Phase 2: Memory

- [x] 5. Explicit decisions: a "record this decision" action stored on the chat and sent in the handoff. Never guessed. Built, seen in Chromium, and checked in the real app on 6 December 2026: a decision recorded only through the control, with the chat buried under about 30,000 characters, reached OpenCode iceman in 5.1 s with no lookup (a fact outside the window took 25 s and a tool call before).
- [x] 6. Repo map (switched off by default after step 7): tree-sitter symbols, ranked and cut to a token budget, cached per commit. Built and checked in the real app on 6 December 2026 (a new agent quoted the map's heading and first two files with no tools, 6.9 s; 3.4 s to build for 2,571 source files, 0.34 s for 407). Whether it saves tokens is step 7's question; it stays only if the benchmark says so.
- [x] 6b. Memory view (added 6 December 2026 at the user's request): a Memory card in the Overview (decisions, earlier conversation, project map, size of what the next agent is told) and a Memory tab that shows exactly what a new agent would be told, built by the same code as the real handoff (relay/handoffContext.ts), with decisions added and removed there and a Rebuild button for the map. Seen in Chromium; waits for a look in the real app.
- [x] 7. Benchmark: about 30 tasks with and without the map and card. Keep the map only if it saves tokens. Done on 6 December 2026 in two runs (24 runs on a 405-file project, 23 of a planned 54 on a 2,577-file project, which stopped at OpenCode's free limit): the map saved no tokens and on the big project made agents slower and less accurate. Decision: no map in handoffs by default; the map stays built and shown in the Memory view, switchable with a MODE file for measuring. The handoff note, decisions and earlier conversation were not benchmarked and stay.

Done when: a new agent continues a chat without re-reading the repo, and the benchmark shows the saving or the map is dropped.

## Phase 3: Make it solid

- [ ] 8. First-run setup: detect each agent, show whether it is signed in, say what to do if not.
- [ ] 9. Limits for every agent, with a clear "unknown" for OpenCode and Antigravity.
- [ ] 10. Reliability: no lost chats if the app closes mid-turn; a check that the agents' own files are never modified.
- [ ] 11. Caveman cleanup: delete unused Chief, call and cloud code and cloud settings pages; fix Settings > Usage.
- [ ] 12. Privacy: confirm telemetry and cloud calls are off.

Done when: a fresh install on a clean machine works with no manual steps.

## Phase 4: Launch prep

- [ ] 13. Final name and assets.
- [ ] 14. Signed and notarized macOS build with auto-update; point the update feed and release workflows away from the Caveman servers. macOS only at launch (decided 6 December 2026); Windows and Linux are out of scope until after launch.
- [ ] 15. Apache-2.0 notices for the fork; a pass on vendor-terms wording.
- [ ] 16. README, install steps, short demo.
- [ ] 17. Try it on two or three other Macs.
- [ ] 18. Make the repo public.

## After launch

Windows and Linux builds (the packager has Windows x64 only; every place Relay finds an agent, session file or login needs a portability pass first), and Relay Auto (the recommender), using the benchmark data from step 7.

## Already built

Unified chat system (docs/chat-system.md): adapters for Claude Code, Codex, OpenCode and Antigravity, idempotent
ingestion, sync of linked chats, past chats in the sidebar, per-chat state card, handoff note plus the latest messages up to about 24,000 characters (at least 6), and the decisions the person recorded.
