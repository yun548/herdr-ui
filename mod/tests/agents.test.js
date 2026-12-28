import { test } from 'node:test';
import assert from 'node:assert/strict';

import { agentSurBranche, couleurEspace } from '../src/agents.js';

const panes = [
  { pane: 'p1', branch: 'feat/a' },
  { pane: 'p2', branch: 'feat/b' },
  { pane: 'p3', branch: 'feat/a' },
];

test('agentSurBranche : l\'agent dont le pane est sur la branche', () => {
  const agents = [{ pane: 'p2', status: 'working', seq: 1 }];
  assert.equal(agentSurBranche('feat/b', agents, panes), agents[0]);
  assert.equal(agentSurBranche('feat/a', agents, panes), null);
  assert.equal(agentSurBranche('', agents, panes), null);
});

test('agentSurBranche : plusieurs → le plus urgent, puis le plus récent', () => {
  const a = { pane: 'p1', status: 'working', seq: 9 };
  const b = { pane: 'p3', status: 'blocked', seq: 1 };
  assert.equal(agentSurBranche('feat/a', [a, b], panes), b);
  const c = { pane: 'p3', status: 'working', seq: 10 };
  assert.equal(agentSurBranche('feat/a', [a, c], panes), c);
});

test('couleurEspace : jeton du thème, hex tel quel, repli sinon', () => {
  const t = { ansi2: '#00ff00' };
  assert.equal(couleurEspace(t, { s: 'ansi2' }, 's', '#111111'), '#00ff00');
  assert.equal(couleurEspace(t, { s: '#abcdef' }, 's', '#111111'), '#abcdef');
  assert.equal(couleurEspace(t, { s: 'ansi9' }, 's', '#111111'), '#111111');
  assert.equal(couleurEspace(t, {}, 's', '#111111'), '#111111');
  assert.equal(couleurEspace(t, null, 's', '#111111'), '#111111');
});
