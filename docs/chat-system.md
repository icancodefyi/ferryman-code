# Relay chat system: one record, many agents

Status: spec, December 2026. Everything here was checked against the code in this repository unless marked **unverified**.

## 1. Problem

A person using Relay has chats in several places that do not know about each other:

| Where | What it holds | Owner |
|---|---|---|
| Relay's store (`caveman_sp_workspaces`, `caveman_sp_events`) | Chats started in Relay, and imported copies | Relay |
| `~/.claude/projects/<folder>/<session>.jsonl` | Claude Code sessions. This session, run from Claude Desktop's Code tab, is stored here too, so Desktop and the CLI share it | Claude Code |
| `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | Codex sessions | Codex |
| OpenCode's store, read through `opencode session list` and `export` | OpenCode sessions | OpenCode |
| Antigravity sessions, listed by `agy acp` (`session/list`, all folders, filtered by Relay) | Verified Dec 2026: listing works; `session/load` replays no history, so imports carry an empty transcript and continue in agy | Antigravity |
| `<state dir>/chat-cards/<chat id>.json` | Relay's state card per chat | Relay |

Today an import copies a session once. After that the two copies drift: a turn taken in the Claude CLI never reaches Relay,
and external chats show only on the Import page, not in the sidebar. Memory sits in a separate folder.

## 2. Principle

**Relay's store is the one record. The agents' files are sources, never storage.** Relay never edits an agent's files, and
it does not depend on them for anything it has already ingested.

## 3. Canonical chat

A chat is what `WorkspaceRecord` already is, plus an explicit list of links:

- `id`: Relay's chat id (the workspace id). Everything about a chat is keyed by it: its journal, its card, later its decisions.
- `project`, `folder`: where it works.
- `journal`: append-only events (`caveman_sp_events`), keyed by `(session_id, cursor)`.
- `links`: zero or more `{ engine, nativeId, source }`. Today this is the single `internal.imported`; it becomes a list, so
  one chat can be continued in several agents (a handoff) and each is known.

A link needs no stored cursor: the journal itself says how far Relay has ingested (section 4). A byte or message cursor is
an optimisation for very large sessions, added only if reading a whole session per check proves too slow.

## 4. Adapters

One adapter per agent, behind one interface:

```
interface ChatSourceAdapter {
  engine: string
  list(folder): Session[]                       // sessions that ran in a folder: id, title, times
  listAll(): FolderSessions[]                   // every folder with sessions on this computer
  read(sessionId, from: Cursor): { messages: SourceMessage[]; next: Cursor }
}
```

`SourceMessage` is `{ role, text, at }`. Sources do not give stable message ids across all agents, and a chat Relay
continues natively in the agent's own session writes its own turns into the agent's file too, so ids would add those turns
twice. Newness is decided against the chat's journal instead (`relay/chatIngest.ts`): the source's messages are matched to
the journal's by role and whitespace-normalised text, counting repeats, and only unmatched messages after the last matched
one are new. A source that shares no message with a non-empty chat has diverged and adds nothing.

Rules:
1. **Idempotent.** Reading the same session twice adds nothing the second time; a turn already in the journal is never added again.
2. **Append-only.** Ingested messages are never edited or removed. If a source later changes a message, Relay keeps the first.
3. **Read-only on the source.** Adapters open files for reading and call only the agents' read commands.
4. **Failure-isolated.** A broken or unreadable source returns a problem string for that source and never fails the others.
5. **No credentials.** Adapters read transcripts and run list/export commands; they never read login tokens.

## 5. One list

The sidebar's project folder lists every chat in it: Relay chats, and sessions that exist in an agent's files but not yet in
Relay, marked "not imported". Opening one imports it on the spot. Browsing never adds a project; importing does. The
Settings page stays as the place to import in bulk.

## 6. Sync for linked chats

For each linked chat Relay re-reads the source and appends what is new, when the chat is opened, when the app regains focus,
and on a timer while the chat is on screen (not a background watcher in v1). New messages are appended to the journal in one transaction. If someone continues the chat in the Claude CLI, the next check shows those turns.

Conflict rule: a chat continued in Relay and in the source at the same time keeps both sets of messages in time order,
each marked with where it came from. Relay never tries to merge text.

## 7. Memory

All memory is keyed by chat id and stored by Relay:
- **State card** (built): first ask, latest three asks, last answer, files git reports changed. Refreshed when a turn ends.
- **Decisions** (not built): only ever recorded explicitly (a "record this decision" action or tool), never guessed.
- **Repo map** (not built): keyed by project and commit, rebuilt when the commit changes.
- A switch to another agent sends the card plus the last few messages, not the history.

Ingested messages change the card the same way new ones do: the card is rebuilt from the journal.

## 8. Build order

1. **Adapter interface and a canonical link list**, with the Claude, Codex and OpenCode readers moved behind it. No behaviour change; tests pin the current import results.
2. **Ingestion by comparison with the journal.** Done: `relay/chatIngest.ts`, tested for idempotency, native echoes, repeats and gaps.
3. **Sync of linked chats** on open and focus. Tested with a source file that grows between reads.
4. **One list in the sidebar** with not-imported sessions inline.
5. **Antigravity adapter.** Done: `relay/agySessions.ts` lists sessions read-only through `agy acp`.
6. **Decisions and the repo map**, using the same chat id and project key.

Each step is built, tested and checked on its own before the next starts.

## 9. Tests

- Adapters: fixture files per agent (redacted real samples), parse results compared to expected messages.
- Idempotency: ingest the same session twice; the journal is identical.
- Append-only: a source that rewrites an earlier message leaves Relay's copy unchanged.
- Failure isolation: one corrupt source does not change the others' results.
- Sync: a fixture that grows between two reads adds only the new messages.
- Card: rebuilt after ingestion equals the card built from the full journal.

## 10. Risks

- **Source formats change** (Claude, Codex and OpenCode files are not stable APIs). Mitigation: version-guarded parsers and fixtures that fail loudly.
- **Large sessions** (OpenCode exports reached 10 MB). Mitigation: read from the cursor, cap messages per ingest, and ingest in chunks.
- **Duplicate identity** when a chat was imported before keys existed. Mitigation: a one-time pass that backfills keys, never re-adding messages.
- **Two writers**: a source and Relay both continue a chat. Handled by section 6; the order shown is by time, not by who wrote.

## 11. Not in this spec

Cloud sync, accounts, mobile, and any write to an agent's own files.
