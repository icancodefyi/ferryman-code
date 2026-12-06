# Relay: measurements, evals and status

Written 6 December 2026. Every number below was measured on one Mac, on the author's own logins, in the development app.
Samples are small (1 to 4 runs per row), so they show the order of magnitude and catch bugs. They are not statistics. Where
nothing was measured, this file says so.

## 1. What has been measured so far

### Switching (scripts/evals/switchtime.mts), tiny "reply ok" turns in a scratch repo

| Switch | Time to first word | Time to finish | Runs |
|---|---|---|---|
| Claude Haiku, first turn of a chat | 1.9 to 2.6 s | 2.0 to 2.9 s | 4 |
| Claude Haiku again, same model | 1.0 s | 1.3 s | 1 |
| Haiku to Sonnet, or Sonnet to Haiku (same provider) | 1.8 to 2.2 s | 2.0 to 2.4 s | 8 |
| OpenCode iceman back to Claude Haiku | 0.85 to 0.86 s | 1.1 to 1.2 s | 2 |
| Claude to OpenCode | refused, bug (fixed 586d52a) | | 3 |

A model change inside Claude costs about one second more than staying on the same model.

### Switching with real answers (scripts/evals/recall.mts), scratch chat, 9 earlier turns

| Switch | Time to a correct answer | Notes |
|---|---|---|
| Claude to OpenCode iceman, fact inside the handoff window | 5.1 s | answered from what it was given |
| Claude to OpenCode iceman, fact outside the window | 25.2 s | ran a tool to look it up, found it |
| back to Claude Haiku | 4.2 to 5.2 s | Claude's own session kept everything |

### Decisions across a switch (scripts/evals/decisions.mts, 6 December 2026, scratch chat, real app)

Two decisions recorded with the control and never typed into the chat; 7 filler turns of about 4,000 characters; then
Claude Haiku to OpenCode iceman and back. OpenCode answered both correctly in 5.1 s with no tool call (a fact outside
the window and not recorded took 25 s and a lookup). Claude Haiku, back, 5.5 s. One run each.

### Imported chat handed to another agent (scripts/evals/imported-handoff.mts, 6 December 2026, real app)

A not-yet-imported OpenCode session (200 messages, the cap) imported into a new chat, then switched to Antigravity
(Gemini 4 Hydrogen) and asked what the chat was about. Before the fix: 42.4 s, four tool calls hunting through thread
tools, and "there was no prior conversation". After: 11.6 s, no tool calls, an answer drawn from the chat's last messages
(checked against the session). The cause was that imported messages live in the chat's record, not in the thread a handoff
is built from, and an imported chat has no runs, so it has no handoff at all. Now the earlier conversation (latest up to
about 16,000 characters) and the decisions ride in the handoff, or, with no handoff, on the first turn the new agent takes.
One run.

### Repo map (scripts/evals/repo-map.mts, 6 December 2026, real app, one run each)

Build time: 3.4 s for the Relay repo (2,571 source files, 39 listed, about 1,520 tokens); 0.34 s for the UPSC site (407
files, 100 listed, about 1,535 tokens). Delivery: a scratch chat switched from Claude Haiku to OpenCode iceman quoted the
map's heading and first two files exactly, with no tool calls, 6.9 s. Whether the map saves tokens is not measured yet.

### Benchmark pilot: does the project map help? (scripts/evals/benchmark.mts, 6 December 2026, docs/evals/pilot-2026-12-06.json)

24 runs: six "which file defines X?" tasks on the UPSC site (405 source files; each name has one definition, checked with
git grep; three files are in the map's list, three are not), each with the map and without it, two repeats, conditions
alternating. Each run is a scratch chat: Claude Haiku answers a greeting, then OpenCode iceman is asked. Medians:

| | Correct | Input tokens (all requests) | Tool calls | Seconds |
|---|---|---|---|---|
| With the map | 12 of 12 | 49,932 | 2 | 8.0 |
| Without | 12 of 12 | 46,688 | 3 | 8.8 |
| Map, file in its list | 6 of 6 | 49,932 | 1 | 8.4 |
| No map, same tasks | 6 of 6 | 46,630 | 3 | 8.6 |
| Map, file not in its list | 6 of 6 | 49,909 | 2 | 7.7 |
| No map, same tasks | 6 of 6 | 46,694 | 2 | 9.2 |

Means: tool calls 1.67 with the map against 2.42 without; seconds 8.3 against 9.1; input tokens 47,768 against 45,929.

Reading: the map did not change correctness (every run was right) and trimmed tool calls and time a little, but it did
not save tokens: it added about 3,200 input tokens, because the map rides on every request of the turn (about 1,600
tokens a request, two requests). Finding a named symbol in a 400-file project is too easy to show a saving: the agent
searches once, in parallel. The pilot's runs are few (two per cell) and one model pair, so it shows direction only. What it
rules out is the claim that the map saves tokens on lookups like these. What is still open is bigger projects and tasks
that need several files read, where the map might save whole steps. One run in the map condition (LeadPack) answered
with no tool call at all, in 5.1 s and about half the tokens, so the best case is real.

### Benchmark 2: the map on a big project (scripts/evals/benchmark.mts, SUITE=relay, 6 December 2026, docs/evals/bench-relay-2026-12-06.json)

The Relay repo (2,577 source files), six questions that describe what code does and ask for its file and function (three
about code written lately, three about older upstream code; each has one definition, checked with git grep), three
conditions rotated run by run: no map, a small map (about 600 tokens), the full map (about 1,500). Claude Haiku, then
OpenCode iceman. The run stopped at 23 of 54 planned runs because OpenCode's free usage limit was reached, so the conditions
are uneven (8, 7 and 8 runs) and one task has no small-map run.

| | Runs | Correct | Median input tokens | Mean tool calls | Mean seconds |
|---|---|---|---|---|---|
| No map | 8 | 8 of 8 | 84,171 | 4.9 | 20.1 |
| Small map | 7 | 6 of 7 | 93,214 | 5.9 | 29.3 |
| Full map | 8 | 6 of 8 | 146,731 | 7.8 | 33.9 |

Older code only (3 runs each): median tokens 143,088 with no map, 167,795 small, 242,934 full; mean tool calls 7.0, 9.3, 13.3.

**Conclusion (6 December 2026): the project map does not pay and is off by default.** Across both benchmarks it never saved
tokens. On the 405-file project it cut tool calls a little (1.67 against 2.42) at about 3,200 more tokens; on the 2,577-file
project it made agents use more tokens (+75% median with the full map), more tool calls, more time, and answer wrong twice
where no-map answered right every time. The probable cause is that the map's top 39 files of a large monorepo are mostly
unrelated to the question, so it steers agents to the wrong files, and its text rides on every request of the turn. The
evidence is thin (23 runs, one model pair, one repository per size, uneven cells), enough to stop sending it by default but not
to say a better map could never help. What would change the decision: a ranking that follows the task (files near what the
person is working on, not the repository's busiest files), measured with at least 5 runs per cell. The map stays built and
visible in the Memory view, and `MODE` (off, small, full) in the maps folder turns it back on for measuring.

### Context across a switch

- Fact outside the handoff window: found, at the cost of a lookup (about 20 s extra, OpenCode).
- Fact from a session Claude itself had compacted (real chat, "Open-source coding agents landscape"): not recovered by any
  agent. That test also told the agent not to search, so it proves little. Not repeated.
- The handoff carries: first ask, latest ask, the previous agent's last reply, and the latest messages up to about 24,000
  characters (never fewer than 6). Older ones are omitted but stay in Relay's record.

### Other timings

| What | Result |
|---|---|
| Import scan, busy folder (13 Claude, 8 OpenCode sessions) | 0.5 to 0.7 s |
| Import scan including Antigravity (starts `agy acp`) | about 4 s |
| Resume-point check on a 19 MB Claude session | 49 ms |
| Claude and Codex read cap in a scan | 25 s, then the other agents still list |

### Tests

Protocol 249, scanner 99, relay and handoff 83, sidebar and shell 103 (all passing). 8 web tests fail the same way on
untouched upstream (tree, work-card, grill, testcloud, notes), and some runtime test files cannot load because the upstream
engine package is incomplete. Neither was caused by Relay.

Chromium tests (`*.browser.test.tsx`, `pnpm --filter @caveman-app/web test:browser`) run the whole app against a scripted
runtime and save screenshots to `$TMPDIR/caveman-browser-proof/`. On this Mac the Playwright version wants Chromium build
1223, which is not installed; a temporary folder holding a link named `chromium_headless_shell-1223` to a newer cached
build, passed as `PLAYWRIGHT_BROWSERS_PATH`, makes them run without downloading anything. Relay's own: Decisions (2 tests)
and the limit notice (1 test), all passing.

### Bugs that measurement found

1. A chat that had changed model could not move to another provider (the "Set model to" echo counted as running work).
2. A chat whose Claude session was compacted could not go back to Claude ("No message found with message.uuid").
3. Imports showed Claude's slash-command lines as messages.
4. My own mistake, not a product bug: a test used an OpenCode model with an expired key.

## 2. What we still need to measure

Each row names the number, how, and what it decides.

| Metric | How | Decides |
|---|---|---|
| Switch latency, p50 and p95, by kind (same provider, cross provider, cold, warm) | switchtime, 10+ runs per cell | whether the "instant" promise holds; whether to prewarm (step 3) |
| Tokens in the first turn after a switch | the `usage` event on the first turn | handoff size, cost of the note and window |
| Recall at distance: a planted fact at 5, 15, 30, 60, 150 messages back, with and without decisions or recall | recall.mts, varied depth, 5 runs each | how big the window must be; whether decisions pay off |
| Switch refusal and failure rate | count of refused or failed first turns over 100 switches | reliability of switching |
| Repo map saving: tokens, time and success for the same 30 tasks with and without the map and card | benchmark (step 7), at least 5 runs per task and condition | whether the map ships |
| Task success rate per agent and model, for the router | same benchmark, graded by tests passing | Relay Auto |
| Quota burn per agent for a fixed task set | usage events and each agent's own limit readings | accuracy of limit forecasts |
| Limit display accuracy: what Relay shows against what the agent reports | spot checks over a week | trust in the limits bar |
| Import fidelity: messages in the source against messages ingested; duplicates; order | fixture sessions per agent plus real ones | idempotency claims |
| Sync correctness: a turn taken in the CLI appears once, in order | scripted CLI turns | the "one record" promise |
| Reliability: chats lost or corrupted when the app is quit mid-turn; crash-free sessions | kill tests, 7-day soak | launch gate |
| Startup time, idle memory and CPU | app measurement on a clean machine | launch gate |
| First-run success: a new user reaches a working chat with no manual step | 3 or more other Macs (step 17) | launch gate |

### Rules for every eval

- Fix and record the environment: machine, app commit, agent versions, models, account.
- At least 5 runs per cell; report median and p95, never a single run.
- Keep conditions identical except the one being tested.
- Never test on a person's real chat; use a scratch chat or fork and archive it.
- Keep the scripts in scripts/evals/ and the results in this file, with the date and commit.

## 3. Where we are against the roadmap (docs/roadmap.md)

Counting honestly: 3 of 18 steps done (one of them by decision), 2 part done, 13 not started.

| Step | State |
|---|---|
| 1 Time the switches | Done |
| 2 Never interrupt a chat | Built, not yet seen on screen: a turn stopped by a usage limit offers "Send your message again on <agent>" for each other signed-in agent that is not used up, with its own limit used; nothing switches automatically. Three bugs that interrupted switching were fixed first |
| 3 Prewarm the target session | Decided against: the gain is at most about 1 s (cold 1.9 s against warm 1.0 s to the first word) and it needs new-thread creation before a send |
| 4 Check on screen | Not started. Restarted and tested through scripts, not yet looked at by eye |
| 5 Decisions | Done: built, seen in Chromium, checked in the real app (one run) |
| 6 Repo map | Built, then measured twice and switched off by default (see the two benchmarks); kept in the Memory view for reference |
| 6b Memory view | Built, tested and seen in Chromium (card and view; 2 Chromium tests, 4 unit tests, 3 relay tests); not yet seen in the running app |
| 7 Benchmark | Two benchmarks done on small models (24 and 23 runs); concluded: no map by default. The earlier-conversation, decisions and note parts of a handoff are not covered by these runs |
| 8 First-run setup | Not started |
| 9 Limits for every agent | Part: Claude is real; Codex untestable here (no subscription); OpenCode only history; Antigravity unreliable |
| 10 Reliability | Not started |
| 11 Caveman cleanup | Part: Chief, call and cloud are gone from the screen, the code is not deleted |
| 12 Privacy | Not started |
| 13 to 18 Launch prep | Not started. Step 14 is macOS only; the update feed and release workflows still point at Caveman |

Built before the roadmap: unified chat system (adapters for Claude Code, Codex, OpenCode and Antigravity, idempotent
ingestion, sync, past chats in the sidebar), per-chat state card, handoff note plus a text-sized window, import scan with a
time limit.

Not pushed: local commits from 49bee33 onward.

## 4. Next, in order

1. Step 2: on a limit, show what is left on each agent and ask; never switch automatically; never block typing.
2. Step 3: start the target agent's session when a model from another provider is picked.
3. Step 4: look at both on screen with the user.
4. Step 5: decisions the user records, carried in every handoff.
5. Steps 6 and 7: repo map, then the benchmark that decides whether it stays.

Decided 6 December 2026: launch is macOS only; Windows and Linux are out of scope until after launch. Commits are pushed to origin/relay when the user asks.
