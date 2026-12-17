# Can the agent recover an unexpected trace ID?

2026-12-17 · Opus 5.5, medium · three seeds per method · one forced checkpoint per session

The hybrid matched native recall with **69% less input on the follow-up request**. It used about three times the input of the historical summary-only extension.

| Method | Unexpected IDs | Known failure | Mean follow-up input |
|---|---:|---:|---:|
| Native Pi | 9/9 | 3/3 | 28,452 |
| Historical summary only | 0/9 | 3/3 | 2,863 |
| Current hybrid | 9/9 | 3/3 | 8,706 |

## What survived

The agent read three synthetic logs (410, 410 and 100 rows) and identified a 503 error on page 3, row 51. We verified full reads, deleted the files and requested a checkpoint. Only then did we ask for three successful rows on page 3 plus the original failure. The agent had to answer without tools or say `UNKNOWN`.

The nine unexpected IDs were absent from the summaries. Native Pi and the hybrid retained the recent tool output. The hybrid kept page 3 but not page 2. Summary-only returned `UNKNOWN` rather than guessing. This tests the latest page, not older history or overall coding accuracy.

The hybrid trials repeated the original seeds and prompts after the first two methods had been tested. Each run started fresh, with about 48–50K tokens before compaction.

| Seed | Page 3 controls | Native input | Historical summary-only input | Hybrid input |
|---|---|---:|---:|---:|
| 1 | 5, 35, 79 | 28,552 | 2,811 | 8,630 |
| 2 | 30, 46, 81 | 28,584 | 2,873 | 8,636 |
| 3 | 8, 37, 90 | 28,220 | 2,904 | 8,852 |

## Reproduce

Follow the [setup](../README.md#setup). From `benchmarks/recall/`, run one seed first or all nine sessions below. `summary` is a present-day zero-retention control, not the historical build.

```sh
root=$(mktemp -d)
for seed in 1 2 3; do
  for mode in base summary plugin; do
    node run.mjs "$mode" "$root/$mode-$seed" "$seed"
  done
done
```

[run.mjs](run.mjs) generates IDs from the first 16 hex characters of SHA-256 of `recall-v1:SEED:PAGE:ROW`. It verifies the original failure, checkpoint method and lack of follow-up tool results. In each `report.json`, compare `answer` against `expected` **by row**, not just by ID presence. Score row 51 separately. `inSummary` shows whether the ID appeared in the checkpoint text; `input` counts the follow-up request only.
