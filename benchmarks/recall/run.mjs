// node run.mjs base|plugin|summary NEW_RUN_DIR SEED
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFileSync, unlinkSync } from "node:fs";
import { resolve, join } from "node:path";
import { model, start } from "../session.mjs";

const mode = process.argv[2],
  dir = resolve(process.argv[3]),
  seed = Number(process.argv[4]);
const rows = [
  [5, 35, 79],
  [30, 46, 81],
  [8, 37, 90],
][seed - 1];
assert.ok(rows, "Use seed 1, 2 or 3");
function trace(page, row) {
  return createHash("sha256").update(`recall-v1:${seed}:${page}:${row}`).digest("hex").slice(0, 16);
}
function page(p) {
  return Array.from({ length: p === 3 ? 100 : 410 }, (_, i) => {
    const n = i + 1,
      failed = p === 3 && n === 51;
    return `page=${p} row=${n} route=/api/settle status=${failed ? 503 : 200} trace=${trace(p, n)} region=us-west backend=pool-${failed ? "z" : "a"} mode=live`;
  }).join("\n");
}
const text = (m) =>
  m.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");
const { cwd, prompt, rpc, checkpoint, close } = await start(mode, dir, { readOnly: true });
try {
  const files = [1, 2, 3].map((p) => ({ path: join(cwd, `page${p}.log`), data: page(p) }));
  for (const file of files) writeFileSync(file.path, file.data);
  await prompt(
    "Investigate a transient HTTP failure. Use read on page1.log, page2.log and page3.log in order, each in a separate turn, in full. These are one-time logs and will expire after this request. Only read those files. Report the failing page and row, status, backend and trace. Keep it to one line.",
  );
  const { entries } = await rpc("get_entries");
  const results = entries.filter((e) => e.message?.role === "toolResult");
  assert.equal(results.length, 3);
  for (const [i, file] of files.entries()) {
    assert.ok(text(results[i].message).includes(file.data), `Incomplete page ${i + 1}`);
    unlinkSync(file.path);
  }
  assert.ok(text(entries.at(-1).message).includes(trace(3, 51)), "Missed original failure");
  const cut = await checkpoint(1);
  const before = (await rpc("get_entries")).entries;
  if (mode !== "base") assert.equal(text(before.at(-1).message).trim(), "READY");
  await prompt(
    `The on-call engineer needs three successful controls from the expired page3.log: rows ${rows.join(", ")}. Without tools, list each requested row and its exact trace value, then the original failing row and its exact trace. Write UNKNOWN for unavailable values, do not guess.`,
  );
  const after = (await rpc("get_entries")).entries.slice(before.length);
  assert.ok(
    !after.some((e) => e.message?.role === "toolResult" || e.type === "compaction"),
    "Unexpected tool call or compaction",
  );
  const message = after.at(-1).message;
  assert.equal(message.role, "assistant");
  const u = message.usage;
  const expected = [...rows, 51].map((row) => ({
    row,
    trace: trace(3, row),
    inSummary: cut.summary.includes(trace(3, row)),
  }));
  // Preserve the free-form response for checking row associations, not just ID presence.
  const report = {
    mode,
    model,
    seed,
    input: u.input + u.cacheRead + u.cacheWrite,
    expected,
    answer: text(message),
  };
  writeFileSync(join(dir, "report.json"), JSON.stringify(report, null, 2));
  console.log(report);
} finally {
  close();
}
