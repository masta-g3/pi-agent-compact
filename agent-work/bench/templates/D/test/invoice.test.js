import test from "node:test";
import assert from "node:assert/strict";
import { subtotal, taxFor, total } from "../src/invoice.js";

const items = [
  { quantity: 2, priceCents: 1500 },
  { quantity: 1, priceCents: 4000 },
  { quantity: 3, priceCents: 1000 },
];

test("subtotal sums every line", () => assert.equal(subtotal(items), 10000));
test("NY tax", () => assert.equal(taxFor(10000, "NY"), 400));
test("discount applies before tax", () => assert.equal(total(items, "TX", 2000), 8500));
