# Pi compaction vs pi-agent-compact: benchmark, 2026-12-09

Model: `claude-code/claude-opus-5-5`, Pi 1.8.0. Each run is a fresh Pi session in its own copy of the repo. All runs ran in parallel.

## Reproduce

```bash
./run.sh D plugin dplug-1          # agent compaction
./run.sh D base dbase-1 966000     # Pi compaction
```

Run from this folder. When a session goes idle, score it with `./grade.sh <name>`, `node metrics.js <name>` and `node summaries.js <name>`. Runs go to `runs/`, which git ignores.

## Tasks

The repo `templates/*` holds a small invoice library: 3 bugs, 2 missing functions, and a 108K-character spec. The spec has 40 rules; 7 apply to the code, and the rest is filler. The hidden grader `grader/grade.test.mjs` runs 11 checks of exact behavior and error messages. The agent never sees it.

- **B**: the spec is a file, `SPEC.md`. The agent also writes the rules to `agent-work/rules.md`.
- **D**: the spec can be fetched once, in 4 parts (`node spec.js <n>`), and notes on disk are forbidden. After compaction, only the summary holds the spec rules.

Limits were scaled down so compaction ran mid-task:
- baseline: Pi compacts at about 34–45K
- plugin: soft limit about 34K, Pi backstop 45K

## Results

| Run | Compaction | Grader | First context after | Re-reads after | Summarizer call |
|---|---|---|---|---|---|
| B base-3, base-4 | Pi, at 38K, kept tail | 11/11, 11/11 | 25.4K | 3, 5 | about 2.4K in / 0.9K out |
| B plugin-1, plugin-2 | agent, at 42–43K, no tail | 11/11, 11/11 | 10.4–10.6K | 2, 2 | none |
| D dbase-3, dbase-4 | Pi, at 38K, kept tail | 11/11, 11/11 | 24.8K | 1, 2 | about 2.3K in / 1.1K out |
| D dplug-1 to dplug-4 | agent, at 40–41K, no tail | 11/11 × 4 | 10.2–10.4K | 1–3 | none |

Spec facts that survived compaction (`summaries.js`). S means in the summary, t means only in Pi's kept tail, and - means lost. The last column is the user's instruction quoted word for word.

```
         R7 R12 R19 NY400 R23 R28 R31f R31 R36 user
base-3   S  -   -   t     t   t   t    t   t   S
base-4   S  -   -   t     t   t   t    t   t   -
dbase-3  S  t   t   t     t   t   t    t   t   S
dbase-4  S  t   t   t     t   t   t    t   t   S
plugin-* S  S   S   S     S   S   S    S   S   S
dplug-*  S  S   S   S     S   S   S    S   S   S (dplug-2: user -)
```

## Findings

1. Correctness was the same: every compacted run scored 11/11. One run without compaction (`dbase-2`) scored 6/11: it sent spec part 3 to `/dev/null` by mistake and lost it.
2. Pi's summaries held almost no spec rules. Its summarizer sees tool output cut to 2,000 characters, so the rules survived only because they were in the 20K tail Pi keeps word for word. In task B, base-3 compacted before writing `rules.md`. R12 and R19 sat outside both the summary and the tail, so the agent grepped `SPEC.md` again to recover them.
3. The agent's summaries quoted every rule word for word (3.0–4.1K characters, compared with 2.4–2.7K for Pi).
4. After compaction, the plugin's context was 2.4 times smaller (about 10K against about 25K), and it made no summarizer call. Total input tokens per run were about the same here, because both setups compacted only once in short sessions.
5. In every run, the agent compacted at a clean break: after Phase 1, before editing code.

## Limits

- 10 compacted runs on one task family; all short (about 45K). Results at 375K and 500K, with several compactions, are untested.
- The grader saturated, so it did not separate the two methods. The rule-survival table is the clearer signal.
- In task B, Pi's lost rules were recoverable from a file. Task D shows what happens when no file exists: Pi depends on its tail.
