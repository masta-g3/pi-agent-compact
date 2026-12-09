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
4. When the run settles, the extension starts a compaction. It saves the agent's summary in place of Pi's generated one, keeps no messages verbatim, and appends read and modified file lists. No summarizer model call is made.
5. A visible `agent-compact-resume` message tells the agent to continue from its Next Steps.

The agent can call `compact` before the notice. When it does not cooperate, Pi's own auto-compaction still runs at its usual point, with its usual summary. `/compact` is unchanged.

A test checks that the format's section headings match Pi's compaction prompt.

## Benchmark

`agent-work/bench/` compares this extension with Pi's own compaction on an Opus 5.5 coding task. The task depends on a long spec. Both methods produced correct code, but only the agent-written summaries kept the spec rules. See [RESULTS.md](agent-work/bench/RESULTS.md).

## Limits

- Nothing is kept verbatim. The summary must carry anything the next turn needs, including the user's latest instructions.
- List `pi-compact-files` before this package in `settings.json`, so its cleanup of Pi's file lists runs first. Paths this extension adds from the dropped tail are not filtered.
