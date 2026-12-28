import { test } from "node:test";
import assert from "node:assert/strict";

import { casesAllumees, metre } from "../src/segments.js";

test("casesAllumees : round(pct/5)", () => {
  assert.equal(casesAllumees(50), 10);
  assert.equal(casesAllumees(21.1), 4);
  assert.equal(casesAllumees(91.4), 18);
  assert.equal(casesAllumees(100), 20);
});

test("casesAllumees : au moins une case dès que pct > 0", () => {
  assert.equal(casesAllumees(0.4), 1);
  assert.equal(casesAllumees(1), 1);
});

test("casesAllumees : rien sans relevé, plafonné à 20", () => {
  assert.equal(casesAllumees(0), 0);
  assert.equal(casesAllumees(null), 0);
  assert.equal(casesAllumees(NaN), 0);
  assert.equal(casesAllumees(250), 20);
});

test("metre : 20 cases, alerte à partir de 80 %", () => {
  const m = metre(79.9);
  assert.equal(m.cases.length, 20);
  assert.equal(m.cases.filter(Boolean).length, 16);
  assert.equal(m.alerte, false);
  assert.equal(metre(80).alerte, true);
  assert.equal(metre(null).alerte, false);
  assert.deepEqual(metre(null).cases.filter(Boolean), []);
});
