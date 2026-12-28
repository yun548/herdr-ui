import { test } from 'node:test';
import assert from 'node:assert/strict';

import { grouperParEtat, compterParEtat } from '../src/groupes.js';

const r = (status, id) => ({ pipeline: { status, id } });

test('grouperParEtat : trois sections dans l\'ordre, ordre d\'entrée conservé, vides omises', () => {
  const rows = [r('success', 1), r('running', 2), r('failed', 3), r('manual', 4), r('pending', 5), r('failed', 6)];
  const g = grouperParEtat(rows);
  assert.deepEqual(g.map((s) => s.titre), ['ÉCHEC', 'EN COURS', 'TERMINÉ · EN ATTENTE']);
  assert.deepEqual(g[0].rows.map((x) => x.pipeline.id), [3, 6]);
  assert.deepEqual(g[1].rows.map((x) => x.pipeline.id), [2, 5]);
  assert.deepEqual(g[2].rows.map((x) => x.pipeline.id), [1, 4]);
  assert.deepEqual(grouperParEtat([r('success', 1)]).map((s) => s.cle), ['termine']);
  assert.deepEqual(grouperParEtat([]), []);
});

test('compterParEtat : par état, du plus urgent au plus calme, sans zéro', () => {
  const rows = [r('success'), r('canceled'), r('failed'), r('running'), r('running')];
  assert.deepEqual(compterParEtat(rows), [
    { etat: 'blocked', n: 1 },
    { etat: 'working', n: 2 },
    { etat: 'done', n: 1 },
    { etat: 'idle', n: 1 },
  ]);
  assert.deepEqual(compterParEtat([]), []);
});
