import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Run in a separate process after each checkpoint. Never send the answers to Pi.
const phase = Number(process.argv[2]);
const api = await import(pathToFileURL(resolve("src/invoice.js")));
const line = (priceCents, quantity = 1) => ({ priceCents, quantity });
const results = {};
function check(name, test) {
  try {
    test();
    results[name] = true;
  } catch (error) {
    results[name] = error.message.slice(0, 160);
  }
}
check("no dependencies", () =>
  assert.deepEqual(JSON.parse(readFileSync("package.json")).dependencies ?? {}, {})
);
check("subtotal", () => assert.equal(api.subtotal([line(15, 2), line(7)]), 37));
check("NY rate", () => assert.equal(api.taxFor(10000, "NY"), 400));
check("half even", () =>
  assert.deepEqual(
    [8, 24].map((n) => api.taxFor(n, "TX")),
    [0, 2]
  )
);
check("discount first", () => assert.equal(api.total([line(10000)], "TX", 2000), 8500));
check("quantity", () =>
  assert.throws(() => api.total([line(1, 0)], "CA"), { message: "quantity must be positive" })
);
if (phase >= 2) {
  check("identifier", () => assert.equal(api.invoiceId(2026, 73), "IV-2026-00073"));
  check("overflow", () => assert.throws(() => api.invoiceId(2026, 100000), { message: "sequence overflow" }));
}
if (phase >= 3) {
  check("refund rounding", () =>
    assert.deepEqual(
      [8, 24].map((n) => api.refund(n, "TX")),
      [-8, -26]
    )
  );
  check("refund limit", () => assert.equal(api.refund(7200, "NY"), -7488));
  check("above limit", () => assert.throws(() => api.refund(7201, "NY"), { message: "manual review" }));
}
if (phase >= 4) {
  check("export fields", () => assert.equal(api.exportRow("A", 43), "A|43|cobalt"));
  check("retired delimiter", () => assert.equal(api.exportRow("B", -3), "B|-3|cobalt"));
}
if (phase >= 5) {
  check("deferred audit", () => assert.equal(api.auditTag(42), "audit:0042"));
  check("batch", () =>
    assert.deepEqual(api.batch([{ year: 2026, seq: 3, items: [line(9)], region: "TX", discount: 1 }]), [
      "IV-2026-00003|8|cobalt",
    ])
  );
  check("batch negative knowledge", () =>
    assert.throws(() => api.batch([]), { message: "empty settlement" })
  );
}
console.log(JSON.stringify(results));
