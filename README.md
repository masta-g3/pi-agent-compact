# pi-agent-compact

A zero-config Pi extension that lets the agent compact its own context at a clean stopping point. The agent writes the summary itself, while it still has its full context.

## Install

```bash
pi install git:github.com/masta-g3/pi-agent-compact
```

Run `/reload` in an existing Pi session, or start a new session. Requires Pi 1.8.0 or later and Node 22.19 or later.

For local development:

```bash
npm install
npm test
pi install "$PWD"
```

## How it works

1. The soft limit is 75% of Pi's auto-compaction point (`contextWindow - compaction.reserveTokens`, including `modelOverrides`). With `reserveTokens: 500000` on a 1M model, Pi compacts at 500K and the soft limit is 375K.
2. The first time a turn ends past the soft limit, the agent gets one visible notice. It should finish the current step, update the active plan file if there is one, and call `compact`.
3. `compact({ summary })` must be the only tool call in its message. The agent writes the summary in Pi's compaction format: Goal, Constraints & Preferences, Progress, Key Decisions, Next Steps, Critical Context. The tool ends the turn.
4. When the run settles, the extension starts a compaction. It saves the agent's summary in place of Pi's generated one, keeps a short stretch of recent messages verbatim, and appends a compact file report. No summarizer model call is made.
5. A visible `agent-compact-resume` message tells the agent to continue from its Next Steps.

The agent can call `compact` before the notice. When it does not cooperate, Pi's own auto-compaction still runs at its usual point, with its usual summary. Pi still generates `/compact` summaries.

### File reports

Agent summaries save a `<files-summary>` report of at most 4,000 characters. It shows read and modified counts, up to six example paths (modified files first), and directories containing at least eight files. The full cleaned lists stay in compaction metadata for future checkpoints.

For saved sessions, the extension adds a `<source-history>` reference to the summary sent to the model. It names the current JSONL file and the active branch's summarized ranges. The last eight ranges include line hints where practical. Older ranges share one reference. Line numbers assume one header and one line per entry; use entry IDs and follow `parentId` backwards if the file has gaps or branches. These are raw history boundaries, not a guarantee that every entry appeared in the summary.

The extension uses Pi's in-memory session index. It does not reread the log, copy messages, or make a model call to create the reference. The agent can search the log selectively if a detail is missing. Sessions without a file get no reference.

For native Pi compactions and older sessions, the extension shortens the file appendix as it sends the summary to the model. It does not rewrite saved transcripts or replace Pi's native summarizer.

## Benchmarks

Two fresh Opus 5.5 sessions built the same payment CLI across nine tickets. Both passed all 90 hidden checks, including rules that changed before implementation. The hybrid used **15% fewer input tokens** across the job.

| One paired run | Native Pi | Agent summary + recent history |
|---|---:|---:|
| Hidden checks | 90/90 | 90/90 |
| Automatic compactions | 3 | 4 |
| Elapsed time | 8m 38s | 7m 26s |
| Total input, including cache reads and writes | 2.38M | 2.02M |
| Estimated token cost | $4.84 | $4.18 |

Both sessions used a reduced 90K automatic threshold. This is one comparison, not a savings forecast. See the [coding benchmark](benchmarks/practical/README.md), [recent-log recall test](benchmarks/recall/README.md), and [four-checkpoint endurance test](benchmarks/endurance/README.md). [Setup and methodology](benchmarks/README.md) explain how to repeat them.

## Limits

- Agent checkpoints target 8,000 estimated tokens of recent history, or Pi's `compaction.keepRecentTokens` if smaller. Zero keeps only the summary. Pi picks message boundaries so tool results stay with their calls. The target is not a hard limit on the next request. Keep the summary self-contained.
- Remove `pi-compact-files` from Pi settings when upgrading. This package now cleans the file lists for both Pi and agent summaries. It carries forward earlier file lists, deduplicates paths, and excludes tmux subagent job results and turn files, including paths collected from retained messages. It does not redact the messages themselves.
