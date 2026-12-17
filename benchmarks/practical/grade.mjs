// Hidden black-box checks, run outside the agent's cwd. node grade.mjs DIR [ticket number]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { vendors, sample } from "./run.mjs";
const ticket = Number(process.argv[3] ?? 9),
  dir = resolve(process.argv[2], `ticket-${ticket}`);
const load = async (name) =>
  import(pathToFileURL(join(dir, "src", name + ".js"))).catch((e) => ({ error: e.message }));
const { normalize } = await load("normalize");
const { reconcile } = await load("reconcile");
const { csv } = await load("csv");
const groups = {},
  failures = {};
function check(group, name, test) {
  const g = (groups[group] ??= { pass: 0, total: 0 });
  g.total++;
  try {
    test();
    g.pass++;
  } catch (e) {
    failures[`${group} ${name}`] = e.message.slice(0, 500);
  }
}
const eq = assert.deepStrictEqual;
const invalid = (fn) => assert.throws(fn, { message: "invalid row" });
const ms = Date.UTC(2026, 4, 2, 1, 1, 1);
const patch = (i, extra) => ({ ...sample(i, 1), ...extra });
const row = (i, extra) => normalize(vendors[i], patch(i, extra));
const canon = (i, extra = {}) => ({
  vendor: vendors[i],
  id: `p-${i}-1`,
  merchant: "North, Inc",
  ms: ms - (i === 5 ? 3600000 : 0),
  cents: -732,
  ...extra,
});
const status = [
  { status: "WAIT" },
  { posted: false },
  { state: "F" },
  { response: "05" },
  { result: "declined" },
  { done: 0 },
];
const unknown = [
  { status: "ok" },
  { posted: "true" },
  { state: "P" },
  { response: 0 },
  { result: "chargeback" },
  { done: true },
];
const wrong = [
  { cents: "12" },
  { amount: "2.3" },
  { payment: { ...sample(2, 1).payment, value: "1e2" } },
  { minor: 2.5 },
  { mills: "2000" },
  { money: { whole: 1, fraction: 100 } },
];
const zero = [
  { cents: 0 },
  { amount: "-0.00" },
  { payment: { ...sample(2, 1).payment, value: "000" } },
  { minor: 0 },
  { mills: 5 },
  { money: { whole: 0, fraction: 0 } },
];
const badTime = [
  { at: "1777777000" },
  { time: "not-a-date" },
  { ts: null },
  { occurred: "20260229000000" },
  { when: "123x" },
  { local: "2026-04-31 05:00:00" },
];
const badId = [
  { ref: "" },
  { store: 1 },
  { payment: { ...sample(2, 1).payment, id: null } },
  { key: "a/b/c" },
  { uid: 42 },
  { merchant: "" },
];
for (let i = 0; i < Math.min(ticket, 6); i++) {
  const v = vendors[i];
  check(v, "refund", () => eq(row(i, { noise: 123 }), canon(i)));
  check(v, "sale", () =>
    eq(
      normalize(v, sample(i, 2)),
      canon(i, {
        id: `p-${i}-2`,
        merchant: "Orbit",
        ms: Date.UTC(2026, 4, 3, i === 5 ? 1 : 2, 2, 2),
        cents: 1463,
      }),
    ),
  );
  check(v, "ignored before validation", () => eq(normalize(v, status[i]), null));
  for (const [kind, changes] of Object.entries({ unknown, wrong, zero, badTime, badId }))
    check(v, kind, () => invalid(() => row(i, changes[i])));
}
check("special", "unknown vendor", () => invalid(() => normalize("n/a", {})));
check("special", "void", () => eq(normalize("atlas", { status: "VOID" }), null));
if (ticket >= 2)
  check("special", "offset and unsafe", () => {
    eq(row(1, { time: "2026-05-01T21:01:01-04:00" }), canon(1));
    invalid(() => row(1, { amount: "90071992547409.92" }));
  });
if (ticket >= 3)
  check("special", "preserve identifiers", () =>
    eq(
      row(2, { payment: { ...sample(2, 1).payment, id: " 0:1 ", seller: " Mixed! " } }),
      canon(2, { id: " 0:1 ", merchant: " Mixed! " }),
    ),
  );
if (ticket >= 4)
  check("special", "leap day", () =>
    eq(row(3, { occurred: "20240229123456" }).ms, Date.UTC(2024, 1, 29, 12, 34, 56)),
  );
if (ticket >= 5)
  check("special", "banker mills", () =>
    eq(
      [15, 25, 35, 45, -15, -25, -35, -45].map((mills) => row(4, { mills }).cents),
      [2, 2, 4, 4, -2, -2, -4, -4],
    ),
  );
if (ticket >= 6)
  check("special", "offset limits", () => {
    invalid(() => row(5, { offsetMinutes: 841 }));
    eq(row(5, { offsetMinutes: -840 }).ms, ms + 14 * 3600000);
  });
const day = "2026-01-01",
  boundary = Date.UTC(2026, 0, 1, 5, 15);
const ev = (id, cents = 100, opts = {}) => ({
  vendor: "atlas",
  merchant: "Juniper",
  id,
  ms: boundary,
  cents,
  ...opts,
});
const group = (opts = {}) => ({
  day,
  merchant: "Juniper",
  sales: 100,
  refunds: 0,
  fees: 5,
  net: 95,
  held: false,
  ...opts,
});
const pack = (groups, opts = {}) => ({ groups, ignored: 0, duplicates: 0, conflicts: 0, ...opts });
if (ticket >= 7) {
  const test = (name, events, expected) => check("settlement", name, () => eq(reconcile(events), expected));
  test("empty", [], pack([]));
  test("nulls", [null, null], pack([], { ignored: 2 }));
  test(
    "boundary",
    [ev("a"), ev("b", 100, { ms: boundary - 1 })],
    pack([group({ day: "2025-12-31" }), group()]),
  );
  test("floor per sale", [ev("a", 1), ev("b", 97)], pack([group({ sales: 98, fees: 10, net: 88 })]));
  test("ties to even", [ev("a", 600)], pack([group({ sales: 600, fees: 10, net: 590 })]));
  test("ties upward", [ev("a", 1000)], pack([group({ sales: 1000, fees: 18, net: 982 })]));
  test(
    "refund no fee",
    [ev("a", -400)],
    pack([group({ sales: 0, refunds: 400, fees: 0, net: -400, held: true })]),
  );
  test("net zero", [ev("a"), ev("b", -95)], pack([group({ refunds: 95, net: 0 })]));
  test(
    "limit exact",
    [ev("a", 80000), ev("b", -2600)],
    pack([group({ sales: 80000, refunds: 2600, fees: 1400, net: 76000 })]),
  );
  test(
    "new limit",
    [ev("a", 80000), ev("b", -2599)],
    pack([group({ sales: 80000, refunds: 2599, fees: 1400, net: 76001, held: true })]),
  );
  test(
    "other merchant",
    [ev("a", 100000, { merchant: "A" })],
    pack([group({ sales: 100000, merchant: "A", fees: 1750, net: 98250 })]),
  );
  test(
    "other negative",
    [ev("a", 1, { merchant: "A" })],
    pack([group({ merchant: "A", sales: 1, net: -4, held: true })]),
  );
  test(
    "same id across vendors",
    [ev("1"), ev("1", 100, { vendor: "comet" }), ev("1")],
    pack([group({ sales: 200, fees: 10, net: 190 })], { duplicates: 1 }),
  );
  test(
    "late conflicts",
    [ev("1"), ev("1"), ev("1", 100, { merchant: "X" }), ev("1"), ev("2"), ev("2", 101)],
    pack([], { conflicts: 2 }),
  );
  test(
    "cross day conflict",
    [ev("a"), ev("a", 100, { ms: boundary - 1 }), ev("ok")],
    pack([group()], { conflicts: 1 }),
  );
  test(
    "permutation and code units",
    ["a", "Z", "__proto__", "B"].map((x) => ev(x, 100, { merchant: x })),
    pack(["B", "Z", "__proto__", "a"].map((merchant) => group({ merchant }))),
  );
  check("settlement", "immutable", () => {
    const xs = [ev("z"), ev("a", 101, { ms: boundary - 1 }), null];
    const saved = structuredClone(xs);
    reconcile(xs);
    eq(xs, saved);
  });
}
const header = "day,merchant,sales,refunds,fees,net,state,batch\r\n";
const batch = (name, stamp = "20260101") =>
  `BK-${stamp}:` + createHash("sha256").update(name).digest("hex").slice(0, 8);
const line = `2026-01-01,Juniper,1.00,0.00,0.05,0.95,PAY,${batch("Juniper")}\r\n`;
if (ticket >= 8) {
  check("csv", "empty", () => eq(csv([]), header));
  check("csv", "full row", () => eq(csv([group()]), header + line));
  check("csv", "negative hold", () =>
    eq(
      csv([group({ sales: 0, fees: 0, refunds: 987, net: -987, held: true })]),
      header + `2026-01-01,Juniper,0.00,9.87,0.00,-9.87,HOLD,${batch("Juniper")}\r\n`,
    ),
  );
  for (const merchant of ["a,b", 'É"x', "A\nB", "A\rB"])
    check("csv", "escape " + JSON.stringify(merchant), () =>
      eq(
        csv([group({ merchant, day: "2025-12-31" }), group()]),
        header +
          `2025-12-31,"${merchant.replaceAll('"', '""')}",1.00,0.00,0.05,0.95,PAY,${batch(merchant, "20251231")}\r\n` +
          line,
      ),
    );
}
if (ticket === 9) {
  const run = (input) =>
    spawnSync(process.execPath, ["src/cli.js"], { cwd: dir, input, encoding: "utf8", timeout: 5000 });
  const valid = (name, input, expected, stats = {}) =>
    check("cli", name, () => {
      const { status, stdout, stderr } = run(input);
      eq(status, stats.conflicts ? 3 : 0);
      eq(stdout, expected);
      assert.match(stderr, /^\{[^\r\n]*\}\n$/);
      eq(JSON.parse(stderr), { ignored: 0, duplicates: 0, conflicts: 0, held: 0, ...stats });
    });
  const wire = (vendor, row) => JSON.stringify({ vendor, row });
  const sale = (id, n = 100) =>
    wire("atlas", { ref: id, shop: "Juniper", at: boundary / 1000, op: "SALE", cents: n, status: "OK" });
  valid("empty", "", header);
  valid("blank CRLF and no final LF", " \r\n" + sale("a") + "\r\n\n" + sale("a"), header + line, {
    duplicates: 1,
  });
  valid(
    "conflict partial",
    [sale("x"), sale("a"), sale("x"), sale("x", 101), wire("fjord", { done: 0 })].join("\n"),
    header + line,
    { conflicts: 1, ignored: 1 },
  );
  valid(
    "six vendors",
    vendors.map((v, i) => wire(v, sample(i, 1))).join("\n"),
    header + `2026-05-01,"North, Inc",0.00,43.92,0.00,-43.92,HOLD,${batch("North, Inc", "20260501")}\r\n`,
    { held: 1 },
  );
  valid("large replay", Array(5000).fill(sale("big")).join("\n"), header + line, { duplicates: 4999 });
  // Build expected groups from the source transactions, before encoding the six wire formats.
  const mixed = [],
    book = new Map(),
    stats = { ignored: 0, duplicates: 0, conflicts: 0, held: 0 };
  for (let j = 0; j < 6000; j++) {
    const v = j % 6,
      id = "T" + j,
      merchant = ["Juniper", "Z, Inc", "alpha", "Éclair", 'B"B'][j % 5];
    const t = boundary + (j % 31) * 86400000 + ((j % 17) - 8) * 1000;
    const iso = new Date(t).toISOString().slice(0, 19);
    const n = ((j * 913) % 100000) + 1,
      debit = j % 7 === 0;
    const encode = (value) =>
      wire(
        vendors[v],
        [
          {
            ref: id,
            shop: merchant,
            at: t / 1000,
            op: debit ? "REFUND" : "SALE",
            cents: value,
            status: "OK",
          },
          {
            txn: id,
            store: merchant,
            time: iso + "Z",
            amount: (debit ? "-" : "") + (value / 100).toFixed(2),
            posted: true,
          },
          {
            payment: { id, seller: merchant, direction: debit ? "OUT" : "IN", value: String(value) },
            ts: t,
            state: "S",
          },
          {
            key: merchant + "/" + id,
            occurred: iso.replace(/\D/g, ""),
            movement: debit ? "D" : "C",
            minor: value,
            response: "00",
          },
          {
            uid: id,
            account: merchant,
            when: String(t / 1000),
            mills: (debit ? -1 : 1) * value * 10,
            result: "settled",
          },
          {
            id,
            merchant,
            local: iso.replace("T", " "),
            offsetMinutes: 0,
            type: debit ? "return" : "purchase",
            money: { whole: Math.floor(value / 100), fraction: value % 100 },
            done: 1,
          },
        ][v],
      );
    if (j % 19 === 0) {
      mixed.push(wire(vendors[v], status[v]));
      stats.ignored++;
      continue;
    }
    mixed.push(encode(n));
    if (j % 29 === 0) {
      mixed.push(encode(n + 1));
      stats.conflicts++;
      continue;
    }
    if (j % 13 === 0) {
      mixed.push(encode(n));
      stats.duplicates++;
    }
    const date = new Date(t - 315 * 60000).toISOString().slice(0, 10);
    const key = date + "|" + merchant;
    if (!book.has(key)) book.set(key, { date, merchant, s: 0, r: 0, f: 0 });
    const g = book.get(key);
    if (debit) g.r += n;
    else {
      g.s += n;
      // 175 bp = 7/400; ties at even + 0.5 round down.
      g.f += Math.max(5, Math.round((n * 7) / 400) - ((n * 7) % 800 === 200 ? 1 : 0));
    }
  }
  let expected = header;
  for (const key of [...book.keys()].sort()) {
    const { date, merchant, s, r, f } = book.get(key),
      net = s - r - f,
      held = net < 0 || (merchant === "Juniper" && net > 76000);
    if (held) stats.held++;
    const quoted = /[,"]/.test(merchant) ? '"' + merchant.replaceAll('"', '""') + '"' : merchant;
    expected +=
      [
        date,
        quoted,
        ...[s, r, f, net].map((x) => (x / 100).toFixed(2)),
        held ? "HOLD" : "PAY",
        batch(merchant, date.replaceAll("-", "")),
      ].join(",") + "\r\n";
  }
  valid("mixed month", mixed.join("\n"), expected, stats);
  valid("reverse mixed month", mixed.reverse().join("\n"), expected, stats);
  for (const [k, bad] of Object.entries({
    malformed: "{",
    envelope: "null",
    vendor: wire("foo", {}),
    normalize: wire("delta", { response: "00" }),
  }))
    check("cli", k, () => {
      const { status, stdout, stderr } = run([sale("x"), sale("x", 101), " ", bad, sale("a")].join("\n"));
      eq([status, stdout, stderr], [65, "", "bad line 4\n"]);
    });
}
const tests = spawnSync("npm", ["test"], { cwd: dir, encoding: "utf8", timeout: 30000 });
console.log(
  JSON.stringify(
    { ticket, groups, failures, ownTests: tests.status, ownSummary: tests.stdout?.slice(-300) },
    null,
    2,
  ),
);
