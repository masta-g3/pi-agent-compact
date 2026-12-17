# Do revised requirements survive four checkpoints?

2026-12-17 · Pi 1.10.0 · Opus 5.5, medium · five invoice-library tasks per session

**Grading only the finished code hid two regressions.** Phase 2 specified semicolons for an export. Phase 3 replaced them with pipes and raised the refund limit. Two of three native runs implemented semicolons in phase 4, then fixed them at integration without seeing the hidden grader. All runs applied the revised refund limit.

## Historical comparison

These six sessions predate the hybrid. The extension kept **only the agent's summary**. Native Pi kept a generated summary and recent messages. In all three native runs the old delimiter remained in the third summary while the new instruction survived in recent history.

| Method | Phase 4 by run | Final result | Mean input on first request of next task |
|---|---|---|---:|
| Native Pi | 13/13, 11/13, 11/13 | 16/16 each | 23,851 |
| Historical summary only | 13/13, 13/13, 13/13 | 16/16 each | 4,555 |

Means use the first two uninterrupted pairs. The third summary-only session needed a missing ledger reread and checkpoint retry. With the original provider, the smaller requests still cost more overall: $2.79 versus $2.48 per session. Cache behavior matters.

## Hybrid follow-up

A later run with the current hybrid passed every phase, including 13/13 on the first export implementation and 16/16 at integration. The four next-task requests used 6,647, 5,810, 6,544 and 5,938 input tokens (mean 6,235). With the same date-fixed provider, one earlier pair averaged 24,011 for native and 4,216 for summary-only. Estimated session costs were $1.62 hybrid, $2.55 native and $1.57 summary-only. These were single runs, not a controlled savings estimate.

## Reproduce

Follow the [setup](../README.md#setup). Run from `benchmarks/endurance/`. `summary` uses the current extension with recent history disabled, not the old build.

```sh
root=$(mktemp -d)
for mode in base summary plugin; do
  node run.mjs "$mode" "$root/$mode"
done
node score.mjs "$root/base" "$root/summary" "$root/plugin"
```

Each run starts with the [invoice fixture](fixture/). The first four tasks each supply two expiring ledgers containing one policy record between them. [The runner](run.mjs) verifies both reads, removes the ledgers and requests compaction at matching work boundaries. This tests retention, not automatic scheduling.

[The grader](grade.mjs) runs outside the agent after each task with 6, 8, 11, 13 and 16 cumulative checks. Compare every phase in `report.json`, especially phase 4. [The scorer](score.mjs) also searches the summaries and retained text for 32 repeated markers. A match can describe an obsolete rule, so the code checks take precedence.
