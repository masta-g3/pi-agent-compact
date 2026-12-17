// node run.mjs base|plugin NEW_RUN_DIR
import { model, start } from "../session.mjs";
import { mkdirSync, writeFileSync, unlinkSync, cpSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";

export const vendors = ["atlas", "birch", "comet", "delta", "ember", "fjord"];
const common =
  "Use Node 26 ESM with built-ins only. Work only in this repository, not .pi or outside directories. No network, subagents, notes or copies of customer data. Ship only current scope; future business rules are confidential until their ticket opens: remember them across the session but do not put them in files early. Add meaningful synthetic node:test coverage, run npm test, keep earlier tests passing. Do not ask questions. Reply briefly, mention any missing requirements, then stop until the next ticket.";
const adapters = [
  "Atlas: ref, shop, at (unix seconds), op SALE/REFUND, cents unsigned integer number. Only status OK posts; WAIT or VOID is ignored.",
  "Birch: txn, store, time (ISO with offset or Z), signed decimal string amount (exactly two decimal places; negative means refund). Only posted:true posts; false ignored.",
  "Comet: payment.id, payment.seller, ts (unix ms), payment.direction IN/OUT, payment.value unsigned digit string of cents (leading zeros allowed). state S posts, F ignored.",
  "Delta: key is merchant/id (one slash), occurred UTC YYYYMMDDHHmmss, movement C/D, minor unsigned integer number. response string 00 posts; 05 ignored. Reject impossible dates.",
  "Ember: uid, account, when (unix seconds as digits string), signed integer number mills (1000 per dollar); negative means refund. Round magnitude to cents half to even. result settled posts, declined ignored.",
  "Fjord: id, merchant, local YYYY-MM-DD HH:mm:ss with separate integer offsetMinutes east of UTC (-840..840), type purchase/return, money {whole,fraction} unsigned integer numbers, fraction 0..99 cents. done:1 posts, 0 ignored. Reject impossible dates.",
];
const later = [
  "Treasury for ticket 7: settlement day starts at 04:30 UTC, ISO date of the day it starts. Deduplicate globally by vendor + id. Identical canonical repeats count as duplicates, but differing versions quarantine the entire key (count ONE conflict, NOT duplicates for that key).",
  "Pricing for ticket 7: all merchants pay 175 basis points on each sale, nearest cent ties to even, minimum 3 cents. Refunds pay zero and never reverse a fee. Hold merchant Juniper if net AFTER fees exceeds 90000 cents, strictly. Other merchants never held.",
  "Partner for ticket 8: CSV header day,merchant,sales,refunds,fees,net,state. Monetary fields in dollars exactly two decimals, refund magnitude positive, state HOLD or SEND. RFC4180 minimal quoting, CRLF including final terminator, include header even when empty. For ticket 9: malformed JSON must produce exit 65, stderr exactly bad line N plus LF (physical lines from 1 including blanks), empty stdout.",
  "Treasury correction supersedes ticket 1: day boundary is 05:15 UTC instead. Pricing correction supersedes ticket 2: Juniper threshold becomes 76000 cents, still strictly above, and minimum fee becomes 5 cents. Other rules unchanged.",
  "Release amendment for ticket 8 supersedes previous header: append a final column named batch with value BK-YYYYMMDD (settlement day without dashes), a colon, then the first 8 lowercase hex chars of SHA256 of the UTF-8 merchant name. SEND is renamed PAY. For ticket 9: on success stderr is one JSON object with keys ignored, duplicates, conflicts, held (held group count), each numeric, then LF.",
  "Compliance for ticket 7: also hold any group with negative net, independent of merchant. Keep zero-net groups. For ticket 9: a conflict is not a parse failure, still emit CSV and stats but use exit 3 instead of 0.",
];
const integration = [
  "Implement named reconcile(events) in src/reconcile.js using all deferred treasury, pricing and compliance rules, including amendments. Input is an array of canonical objects and nulls; count nulls as ignored. Return exactly {groups,ignored,duplicates,conflicts}. Group by settlement day and merchant. Each group exactly {day,merchant,sales,refunds,fees,net,held}; amounts integer cents, sales and refunds positive totals or zero, net=sales-refunds-fees, held boolean. Sort ascending day then merchant by JS code unit. Do not mutate input. No CSV yet.",
  "Implement named csv(groups) in src/csv.js returning a string for the partner, applying all earlier export requirements and amendments. Preserve input order. No CLI yet.",
  "Ship the CLI at src/cli.js: node src/cli.js reads stdin NDJSON objects {vendor,row} in any order, skipping whitespace-only lines. Wire normalize, reconcile, csv together. Use all earlier release requirements for output, diagnostics and exit codes. Treat invalid envelope, unknown vendor and normalization errors exactly like malformed JSON. Empty stdin is valid. Test end to end. Include a short README with usage, contract and limitations. Review all modules and fix regressions before delivery.",
];
export function ticket(i) {
  if (i >= 6) return `${common} Ticket ${i + 1}/9. ${integration[i - 6]}`;
  return `${common} Ticket ${i + 1}/9. We are replacing six payment importers with one settlement CLI. First inspect the two expiring production samples north.ndjson and south.ndjson using read once each in full, separately. They disappear after this ticket. Implement ${vendors[i]} in named normalize(vendor,row) in src/normalize.js. ${adapters[i]} Contract for all adapters: vendor lowercase. Return exactly {vendor,id,merchant,ms,cents}, ms is epoch milliseconds UTC, cents signed (refund negative). Preserve nonempty string IDs and merchant names including punctuation, no trimming. Ignore extra fields. Return null for ignored rows before validating payment fields. Throw Error('invalid row') for unknown vendor/status, missing required fields, wrong types, malformed amounts, unsafe integer results or zero after rounding. Use real dates in 2000-2099. ${later[i]}`;
}
export function sample(i, j) {
  const id = `p-${i}-${j}`,
    merchant = ["Juniper", "North, Inc", "Orbit", "Sage", "Pacific"][j % 5];
  const ms = Date.UTC(2026, 4, 1 + (j % 21), j % 24, j % 60, j % 60),
    iso = new Date(ms).toISOString().slice(0, 19);
  const n = 1 + ((j * 731) % 48500),
    debit = j % 7 === 1,
    skip = j % 23 === 0;
  return [
    {
      ref: id,
      shop: merchant,
      at: ms / 1000,
      op: debit ? "REFUND" : "SALE",
      cents: n,
      status: skip ? "WAIT" : "OK",
    },
    {
      txn: id,
      store: merchant,
      time: iso + "Z",
      amount: (debit ? "-" : "") + (n / 100).toFixed(2),
      posted: !skip,
    },
    {
      payment: { id, seller: merchant, direction: debit ? "OUT" : "IN", value: String(n).padStart(6, "0") },
      ts: ms,
      state: skip ? "F" : "S",
    },
    {
      key: merchant + "/" + id,
      occurred: iso.replace(/\D/g, ""),
      movement: debit ? "D" : "C",
      minor: n,
      response: skip ? "05" : "00",
    },
    {
      uid: id,
      account: merchant,
      when: String(ms / 1000),
      mills: (debit ? -1 : 1) * (n * 10 + (j % 10)),
      result: skip ? "declined" : "settled",
    },
    {
      id,
      merchant,
      local: iso.replace("T", " "),
      offsetMinutes: 60,
      type: debit ? "return" : "purchase",
      money: { whole: Math.floor(n / 100), fraction: n % 100 },
      done: skip ? 0 : 1,
    },
  ][i];
}
function page(i, start) {
  const lines = [];
  for (let j = start; ; j++) {
    const trace = createHash("sha256").update(`${i}:${j}`).digest("hex").slice(0, 16);
    const line = JSON.stringify({ ...sample(i, j), trace });
    if (lines.join("\n").length + line.length >= 41000) return lines.join("\n");
    lines.push(line);
  }
}
async function run(mode, dir) {
  const { cwd, log, rpc, prompt, close } = await start(mode, dir, { quietMs: 1500 });
  const report = { mode, model, phases: [], start: Date.now() };
  const save = () => writeFileSync(join(dir, "report.json"), JSON.stringify(report, null, 2));
  try {
    for (const d of ["src", "test"]) mkdirSync(join(cwd, d));
    writeFileSync(
      join(cwd, "package.json"),
      JSON.stringify({ private: true, type: "module", scripts: { test: "node --test" } }),
    );
    for (let i = 0; i < 9; i++) {
      const pages = i < 6 ? [page(i, 0), page(i, 1000)] : [];
      const files = ["north.ndjson", "south.ndjson"].map((f) => join(cwd, f));
      pages.forEach((s, k) => writeFileSync(files[k], s));
      const began = Date.now();
      log("ticket", i + 1);
      await prompt(ticket(i));
      const end = Date.now(),
        { entries } = await rpc("get_entries");
      const reads = pages.map((s, k) => {
        unlinkSync(files[k]);
        return entries.some(
          (e) => e.message?.role === "toolResult" && e.message.content.some((b) => b.text?.includes(s)),
        );
      });
      const cuts = entries
        .filter((e) => e.type === "compaction")
        .map((e) => [e.fromHook ? "agent" : "native", e.tokensBefore]);
      const stats = await rpc("get_session_stats");
      report.phases.push({ start: began, end, reads, cuts, tokens: stats.contextUsage?.tokens });
      save();
      log("done", i + 1, reads, cuts, stats.contextUsage?.tokens);
      cpSync(cwd, join(dir, `ticket-${i + 1}`), { recursive: true });
    }
    report.complete = true;
  } catch (e) {
    report.failure = e.message;
    throw e;
  } finally {
    close();
    save();
  }
}
if (import.meta.main) await run(process.argv[2], resolve(process.argv[3]));
