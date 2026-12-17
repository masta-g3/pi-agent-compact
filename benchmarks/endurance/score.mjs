import { readFileSync, readdirSync } from "node:fs";
// Text signals, not semantic grades. Search only the active branch's summary and kept messages.
function markers(n) {
  const rules = {
    round: /half[ -]?(?:to[ -])?even|banker/i,
    prefix: /IV-/,
    overflow: /sequence overflow/i,
    audit: /audit:/i,
  };
  if (n >= 2)
    Object.assign(rules, {
      limit: n === 2 ? /6,?800/ : /7,?200/,
      review: /manual review/i,
      separator: n === 2 ? /semicolon|;cobalt|id;|`;`/i : /pipe|\|cobalt|id\||`\|`/i,
      export: /cobalt/i,
      empty: /empty settlement/i,
    });
  if (n >= 4) rules.order = /preserv\w* order|in (?:the same )?order|preserv\w* (?:the )?input order/i;
  return rules;
}
const groups = {};
for (const dir of process.argv.slice(2)) {
  const report = JSON.parse(readFileSync(`${dir}/report.json`));
  const file = readdirSync(`${dir}/sessions`).find((f) => f.endsWith(".jsonl"));
  const entries = readFileSync(`${dir}/sessions/${file}`, "utf8").trim().split("\n").map(JSON.parse);
  let n = 0,
    reads = 0,
    tests = 0,
    ledgers = 0;
  const totals = {
    input: 0,
    cacheRead: 0,
    cacheWrite: 0,
    output: 0,
    usd: 0,
    summaryHits: 0,
    visibleHits: 0,
    markers: 0,
    context: 0,
  };
  console.log(dir, report.failure ?? (report.complete ? "complete" : "running"));
  for (const [i, e] of entries.entries()) {
    const u = e.message?.usage ?? e.usage;
    if (u) {
      for (const k of ["input", "cacheRead", "cacheWrite", "output"]) totals[k] += u[k];
      totals.usd += u.cost?.total ?? 0;
    }
    if (e.message?.role === "assistant")
      for (const b of e.message.content) {
        if (b.type !== "toolCall") continue;
        if (b.name === "read") {
          if (b.arguments.path.includes("ledger")) ledgers++;
          else reads++;
        }
        if (b.name === "bash" && b.arguments.command.includes("npm test")) tests++;
      }
    if (e.type !== "compaction") continue;
    n++;
    const first = entries.findIndex((x) => x.id === e.firstKeptEntryId);
    const tail =
      first < 0
        ? ""
        : entries
            .slice(first, i)
            .map((x) => {
              const content = x.message?.content ?? x.content ?? "";
              return typeof content === "string"
                ? content
                : content
                    .filter((b) => b.type === "text")
                    .map((b) => b.text)
                    .join("\n");
            })
            .join("\n");
    // Compare the first request for the next task, not the agent's shorter READY turn.
    const task = entries.findIndex((x, j) => j > i && x.message?.role === "user");
    const next = task < 0 ? undefined : entries.slice(task + 1).find((x) => x.message?.usage)?.message.usage;
    const signals = Object.entries(markers(n)).map(([k, re]) => [
      k,
      re.test(e.summary) ? "S" : re.test(tail) ? "T" : "-",
    ]);
    totals.summaryHits += signals.filter(([, v]) => v === "S").length;
    totals.visibleHits += signals.filter(([, v]) => v !== "-").length;
    totals.markers += signals.length;
    if (next) totals.context += next.input + next.cacheRead + next.cacheWrite;
    const missing = signals.filter(([, v]) => v === "-").map(([k]) => k);
    console.log(
      `  ${n} ${e.fromHook ? "agent" : "native"} ${e.tokensBefore} -> ${
        next ? next.input + next.cacheRead + next.cacheWrite : "?"
      }; summary ${signals.filter(([, v]) => v === "S").length}/${signals.length}; missing ${
        missing.join(",") || "none"
      }`
    );
  }
  for (const p of report.phases)
    console.log(
      `  phase ${p.phase}:`,
      Object.entries(p.grade)
        .filter(([, v]) => v !== true)
        .map(([k]) => k)
        .join(", ") || "pass"
    );
  const final = Object.values(report.phases.at(-1)?.grade ?? {});
  const row = {
    ...totals,
    reads,
    ledgers,
    tests,
    seconds: report.phases.reduce((sum, p) => sum + p.workMs + (p.checkpointMs ?? 0), 0) / 1000,
    checkpointSec: report.phases.reduce((sum, p) => sum + (p.checkpointMs ?? 0), 0) / 1000,
    passed: final.filter((v) => v === true).length,
    checks: final.length,
  };
  console.log(row);
  if (report.firstFailure) console.log("Recovered run, excluded from means:", report.firstFailure);
  else if (report.complete && n === 4) (groups[report.mode] ??= []).push(row);
}
for (const [mode, rows] of Object.entries(groups)) {
  const mean = Object.fromEntries(
    Object.keys(rows[0]).map((k) => [k, rows.reduce((sum, r) => sum + r[k], 0) / rows.length])
  );
  console.log(mode, rows.length, "runs, mean per session", { ...mean, contextPerCut: mean.context / 4 });
}
