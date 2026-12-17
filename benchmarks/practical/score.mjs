// Account for assistant requests and separately metered Pi summaries, once each.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const read = (file) => readFileSync(file, "utf8");
const size = (usage) => usage.input + usage.cacheRead + usage.cacheWrite;
for (const dir of process.argv.slice(2)) {
  const report = JSON.parse(read(join(dir, "report.json")));
  const files = readdirSync(join(dir, "sessions")).filter((f) => f.endsWith(".jsonl"));
  if (files.length !== 1) throw Error("Expected a single session");
  const entries = read(join(dir, "sessions", files[0]))
    .trim()
    .split("\n")
    .map(JSON.parse);
  const totals = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, usd: 0 };
  const tools = {},
    cuts = [],
    requests = [];
  let notices = 0,
    resumes = 0,
    summaryCost = 0,
    unpriced = 0,
    ticket = 0;
  for (const [index, e] of entries.entries()) {
    const m = e.message,
      u = m?.usage ?? e.usage;
    if (m?.role === "user") ticket++;
    if (e.customType === "agent-compact-notice") notices++;
    if (e.customType === "agent-compact-resume") resumes++;
    if (u) {
      for (const k of ["input", "cacheRead", "cacheWrite", "output"]) totals[k] += u[k];
      totals.usd += u.cost?.total ?? 0;
      if (!u.cost?.total) unpriced++;
    }
    if (m?.role === "assistant") {
      if (u) requests.push(size(u));
      for (const block of m.content)
        if (block.type === "toolCall") {
          const key = block.name === "read" && /\.ndjson$/.test(block.arguments.path) ? "sample" : block.name;
          tools[key] = (tools[key] ?? 0) + 1;
        }
    }
    if (e.type !== "compaction") continue;
    const next = entries.slice(index + 1).find((x) => x.message?.role === "assistant")?.message.usage;
    const prev = entries.slice(0, index).findLast((x) => x.message?.role === "assistant")?.message;
    const summaryUsage = e.fromHook ? prev?.usage : e.usage;
    if (!summaryUsage) unpriced++;
    summaryCost += summaryUsage?.cost?.total ?? 0;
    cuts.push({
      ticket,
      kind: e.fromHook ? "agent" : "native",
      before: e.tokensBefore,
      after: next && size(next),
      summaryChars: e.summary.length,
      usd: summaryUsage?.cost?.total,
    });
  }
  const phases = report.phases;
  const elapsed = phases.reduce((sum, p) => sum + p.end - p.start, 0);
  console.log(
    JSON.stringify(
      {
        mode: report.mode,
        complete: report.complete,
        failure: report.failure,
        ticket,
        seconds: elapsed / 1000,
        phaseSeconds: phases.map((p) => Math.round((p.end - p.start) / 1000)),
        fullSamples: phases.flatMap((p) => p.reads).filter(Boolean).length,
        cuts,
        notices,
        resumes,
        tools,
        requests: requests.length,
        meanInput: Math.round(requests.reduce((a, b) => a + b, 0) / requests.length),
        totalInput: size(totals),
        ...totals,
        summaryCost,
        unpriced,
      },
      null,
      2,
    ),
  );
}
