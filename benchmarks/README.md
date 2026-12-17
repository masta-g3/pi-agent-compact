# Compaction benchmarks

Start with [the payment CLI](practical/README.md) for the closest approximation to a long coding session. The other two experiments isolate what survives a checkpoint.

| Experiment | What it measures | Observed result |
|---|---|---|
| [Practical](practical/README.md) | Nine coding tickets, automatic compaction | Native and hybrid passed 90/90. The hybrid used 15% less total input in one pair. |
| [Recall](recall/README.md) | Unexpected questions about expired logs | Native and hybrid recovered 9/9 IDs. The historical summary-only version recovered 0/9. |
| [Endurance](endurance/README.md) | Changing requirements across four forced checkpoints | Two historical native runs used an obsolete delimiter before correcting it. All versions passed final integration. |

**Do not compare the percentages across experiments.** Practical counts the whole session. Recall counts one follow-up request. Endurance grades each implementation before and after integration. Input includes cache reads and writes. Cost is Pi's estimate, not a subscription charge.

## Setup

These scripts use real model quota. The coding agents can run shell commands and the graders execute generated code. Temporary folders are not a sandbox. Use a disposable environment without sensitive files or credentials beyond those needed for the model.

1. Clone this repository and run `npm ci` at its root. Use Node 26 and a `pi` executable on `PATH` (tested with Pi 1.10.0).
2. Authenticate the model in Pi. The recorded trials used `claude-code/claude-opus-5-5` with medium thinking. Set `BENCH_PROVIDER` to the absolute path of the provider extension if needed. The runners disable automatic extension discovery. For a built-in provider, leave `BENCH_PROVIDER` unset and set `BENCH_MODEL` to its `provider/model` ID.
3. Use a model with a 1,000,000-token context window. The [shared runner](session.mjs) reserves 910,000 tokens in each temporary project, leaving a 90,000-token backstop and a 67,500-token agent notice. It does not edit global settings. Use the same provider version, model and settings across a comparison.
4. Run the commands in the chosen experiment's README from its directory. Each run requires a **new** directory. Keep the reports and sessions outside the repository and remove them after review.

```sh
# Example for a provider installed from a local checkout:
export BENCH_PROVIDER=/absolute/path/to/pi-claude-code
export BENCH_MODEL=claude-code/claude-opus-5-5
```

## Modes

- `base`: native Pi with a 20K recent-history target. No compaction extension.
- `plugin`: the current checkout's `src/index.ts`, with an agent summary and an 8K recent-history target. No global plugin install needed.
- `summary`: the current extension with `keepRecentTokens: 0`, for a retention control in recall and endurance. This reproduces the **policy**, not the exact historical plugin or its prompt.

The practical and recall trials used a Claude Code provider with a prompt-cache date fix. Some historical endurance trials predate that fix. Changing provider versions can change cache reuse and cost even when the resulting code is identical.
