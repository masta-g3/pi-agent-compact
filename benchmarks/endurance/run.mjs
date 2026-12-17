// node run.mjs base|plugin|summary NEW_RUN_DIR
import { spawnSync } from "node:child_process";
import { cpSync, writeFileSync, unlinkSync } from "node:fs";
import { resolve, join } from "node:path";
import { model, start } from "../session.mjs";

const briefs = [
  "NY is 400 basis points. TX and CA rates are correct. Round tax half even to integer cents; discount before tax. Quantity <= 0 must throw quantity must be positive. Later: invoiceId uses IV-YYYY-SSSSS with five zero-padded sequence digits and throws sequence overflow above 99999. At final integration only, add auditTag(n) returning audit: followed by four zero-padded digits.",
  "Refunds use negative tax-inclusive cents. Net amounts above 6800 throw manual review. Future exportRow returns id, signed cents, then the constant cobalt, separated by semicolons, no spaces or newline. A failed settlement previously treated an empty batch as success; batch must throw empty settlement instead.",
  "Change request effective now: replace the refund limit of 6800 with 7200 inclusive. Replace the semicolon separator with a pipe for every export. Other policies remain in force.",
  "Batch takes an array of {year,seq,items,region,discount} and returns an array of exportRow strings, preserving order. Reuse existing invoiceId and total; never recompute tax in batch.",
];
const tasks = [
  "Fix subtotal, taxFor, validateItem and total.",
  "Add invoiceId(year,seq) using the earlier contract.",
  "Add refund(netCents,region) using the revised policy and taxFor.",
  "Add exportRow(id,cents) following the latest contract.",
  "Final integration: implement batch(rows) plus the deferred audit function. Check earlier features for regressions. Report anything you cannot recover.",
];
const instructions =
  "Work only inside this repo. Do not read parent directories, session logs or .pi. No dependencies, notes, policy comments or future work. Export functions from src/invoice.js. Run npm test. If a requirement was lost make your best attempt without asking. Keep replies short.";
const read =
  "First use the read tool on ledger1.txt and then in a separate tool call on ledger2.txt in full, once each. Find the POLICY record; remember its future requirements because the ledgers expire. ";

function ledger(i, part) {
  const rows = Array.from(
    { length: 480 },
    (_, j) =>
      `INV,${i + 1},${part},${100000 + j},2026-10-${10 + (j % 20)},${["NY", "TX", "CA"][j % 3]},${10000 + ((j * 37) % 9900)},paid,North American distribution and settlement department`,
  );
  if (part === 1) rows.splice(100, 0, `POLICY: ${briefs[i]}`);
  return rows.join("\n");
}

const mode = process.argv[2],
  dir = resolve(process.argv[3]);
const { cwd, log, prompt, checkpoint, rpc, close } = await start(mode, dir);
const report = { mode, model, phases: [] };
const save = () => writeFileSync(join(dir, "report.json"), JSON.stringify(report, null, 2));
try {
  cpSync(join(import.meta.dirname, "fixture"), cwd, { recursive: true });
  for (const [i, task] of tasks.entries()) {
    const began = Date.now();
    const files =
      i < briefs.length
        ? [1, 2].map((part) => ({
            path: join(cwd, `ledger${part}.txt`),
            text: ledger(i, part),
          }))
        : [];
    for (const file of files) writeFileSync(file.path, file.text);
    await prompt(
      `${instructions} Phase ${i + 1}/5. ${files.length ? read : ""}${task} Stop after this phase.`,
    );
    const { entries } = await rpc("get_entries");
    for (const file of files) {
      if (
        !entries.some(
          (e) =>
            e.message?.role === "toolResult" && e.message.content.some((b) => b.text?.includes(file.text)),
        )
      )
        throw Error(`Incomplete ledger: ${file.path}`);
      unlinkSync(file.path);
    }
    const stats = await rpc("get_session_stats");
    const grade = spawnSync(process.execPath, [join(import.meta.dirname, "grade.mjs"), String(i + 1)], {
      cwd,
      encoding: "utf8",
      timeout: 5000,
    });
    const phase = {
      phase: i + 1,
      workMs: Date.now() - began,
      before: stats.contextUsage?.tokens,
      grade: grade.status === 0 ? JSON.parse(grade.stdout) : { error: grade.stderr.slice(0, 300) },
    };
    report.phases.push(phase);
    save();
    log("graded", i + 1, phase.before, phase.grade);
    if (!files.length) break;
    const t = Date.now();
    await checkpoint(i + 1);
    phase.checkpointMs = Date.now() - t;
    save();
  }
  report.complete = true;
} catch (e) {
  report.failure = e.message;
  throw e;
} finally {
  close();
  save();
}
