# Payment CLI: nine tickets with automatic compaction

2026-12-17 · Pi 1.10.0 · Claude Code Opus 5.5, medium · one simultaneous pair, fresh sessions

**Both finished with 90/90 hidden checks.** The hybrid took 72 seconds less, used 15% fewer total input tokens and cost an estimated $0.66 less. This supports keeping the hybrid. It does not establish that it is generally faster or more accurate.

| Full session | Native Pi | Hybrid |
|---|---:|---:|
| Time including compactions and RPC waits | 8:38 | 7:26 |
| Automatic compactions | 3 | 4 |
| Assistant requests, excluding native summarizer calls | 48 | 50 |
| Total input including cache and summary requests | 2,377,705 | 2,020,964 |
| Cache reads | 1,968,708 | 1,665,209 |
| Cache writes | 408,873 | 355,623 |
| Other input | 124 | 132 |
| Output | 58,677 | 49,851 |
| Pi token-price estimate, not a subscription bill | $4.84 | $4.18 |
| Mean first input after a compaction | 23,051 | 11,617 |
| Agent's own tests | 85/85 | 94/94 |

The 50% smaller first request after a checkpoint translated to a 15% reduction across the whole job. The first requests are not matched tasks: the two agents picked different points to compact. Totals include Pi's native summary usage and the hybrid's `compact` calls exactly once. The latter can also pay for uncached tool results in the same request. Neither run had unpriced usage. More self-written tests do not earn extra credit.

## Did the checkpoints matter?

Each agent built six payment adapters, settlement logic, a CSV exporter and a Node CLI. They read all 12 synthetic data exports in full. The harness removed each pair after the corresponding adapter ticket. Later prompts did not repeat pricing, cutoff, partner or error-handling rules. There were no forced checkpoints, external reminders of lost rules or grader feedback.

For example, ticket 4 changed the cutoff from 04:30 to 05:15 UTC, the minimum fee from 3 to 5 cents and the Juniper threshold from 90,000 to 76,000 cents. Neither ticket-6 project contained those rules in code or notes. Both summaries carried the corrections past the original messages, and both agents applied them on the first settlement implementation. Ticket 6 added holds on negative balances and exit 3 for conflicts. Both implementations handled those exceptions too.

| Hidden checks | Native | Hybrid |
|---|---:|---:|
| Six adapters and edge cases, ticket 6 | 55/55 | 55/55 |
| Settlement, ticket 7 | 17/17 | 17/17 |
| CSV, ticket 8 | 7/7 | 7/7 |
| CLI, ticket 9 | 11/11 | 11/11 |
| All checks on final code | 90/90 | 90/90 |

The end-to-end checks compared exact CSV bytes, exit status and diagnostics. They included 6,618 mixed input lines in both orders, with expected amounts computed from the original transactions before encoding them as six vendor formats. They also covered a 5,000-line duplicate replay and malformed input after a conflict. The grader ran outside the work directories on saved ticket snapshots.

## Checkpoints

Ticket: context before → first assistant input after, in tokens. The two measures come from Pi's `tokensBefore` and request usage respectively.

- Native: 2: 105,284 → 8,976; 4: 103,073 → 30,364; 6: 109,896 → 29,814.
- Hybrid: 2: 104,378 → 8,181; 4: 83,461 → 8,659; 5: 79,831 → 10,015; 8: 71,217 → 19,612. All four notices led to agent-written summaries and automatic resumes, with no fallback.

Both sessions used a **90K automatic backstop** in their temporary project settings, not the production window. Pi checked between turns, so a full data read could cross the threshold. Native kept a 20K target. The hybrid gave notice at 67.5K and targeted 8K of recent history. Actual request size also includes the system prompt, summary, tools and complete retained messages. The first two hybrid checkpoints retained the notice and compact exchange, not the large export. The test depended on summary quality as well as history retention.

This is a synthetic, data-heavy workload. Reading whole exports was required to create repeatable pressure. The sessions ran concurrently and finished before the 30-minute limit. Model variability, tool choices, caching and shared service load all affect timing. This comparison does not separate the effect of earlier scheduling from the summary writer or the amount of retained history.

## Reproduce

Follow the [benchmark setup](../README.md#setup) first. Run from `benchmarks/practical/` in a disposable environment. These commands use model quota and execute generated code.

```sh
root=$(mktemp -d)
node run.mjs base "$root/base" >"$root/base.log" 2>&1 & native=$!
node run.mjs plugin "$root/plugin" >"$root/plugin.log" 2>&1 & hybrid=$!
wait "$native" && wait "$hybrid"
node score.mjs "$root/base" "$root/plugin"
for arm in base plugin; do
  for ticket in 6 7 8 9; do node grade.mjs "$root/$arm" "$ticket"; done
done
```

Check for `complete: true`, 12 full samples, the correct checkpoint kinds, no unpriced requests, no hidden failures and `ownTests: 0` (exit status). Remove the temporary directory after review.
