import { test } from 'node:test';
import assert from 'node:assert/strict';

import { etatLed, pireEtat } from '../src/etat.js';

test('etatLed : failed → blocked, en cours → working, success → done, reste → idle', () => {
  assert.equal(etatLed('failed'), 'blocked');
  for (const s of ['running', 'pending', 'created']) assert.equal(etatLed(s), 'working');
  assert.equal(etatLed('success'), 'done');
  for (const s of ['canceled', 'skipped', 'manual', 'scheduled', 'bizarre']) {
    assert.equal(etatLed(s), 'idle');
  }
});

test('pireEtat : blocked > working > done > idle, null sans ligne', () => {
  const r = (...s) => s.map((status) => ({ pipeline: { status } }));
  assert.equal(pireEtat([]), null);
  assert.equal(pireEtat(r('manual')), 'idle');
  assert.equal(pireEtat(r('manual', 'success')), 'done');
  assert.equal(pireEtat(r('success', 'running', 'manual')), 'working');
  assert.equal(pireEtat(r('success', 'running', 'failed')), 'blocked');
});
