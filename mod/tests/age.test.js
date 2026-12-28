import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ageLabel, luIlYA } from '../src/age.js';

const now = new Date('2026-12-28T12:00:00Z');
const il = (s) => new Date(now.getTime() - s * 1000).toISOString();

test('ageLabel : instant, minutes, heures, jours', () => {
  assert.equal(ageLabel('success', il(10), now), "à l'instant");
  assert.equal(ageLabel('success', il(4 * 60 + 5), now), '4 min');
  assert.equal(ageLabel('failed', il(2 * 3600 + 60), now), '2 h');
  assert.equal(ageLabel('success', il(3 * 86400 + 5), now), '3 j');
});

test('ageLabel : manuel/planifié → à déclencher ; date illisible → vide ; futur → instant', () => {
  assert.equal(ageLabel('manual', il(9999), now), 'à déclencher');
  assert.equal(ageLabel('scheduled', undefined, now), 'à déclencher');
  assert.equal(ageLabel('success', 'nimporte quoi', now), '');
  assert.equal(ageLabel('success', il(-30), now), "à l'instant");
});

test('luIlYA : secondes, minutes, vide sans lecture', () => {
  assert.equal(luIlYA(null, now), '');
  assert.equal(luIlYA(new Date(now - 20_000), now), 'lu il y a 20 s');
  assert.equal(luIlYA(new Date(now - 2 * 60_000), now), 'lu il y a 2 min');
  assert.equal(luIlYA(new Date(now - 1000), now), "lu à l'instant");
});
