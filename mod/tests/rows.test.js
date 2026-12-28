import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsJobs, progressOf, ratioOf, buildRow, markOf } from '../src/rows.js';

/** @param {Partial<import('../src/select.js').Pipeline>} [over] */
function pipeline(over = {}) {
  return {
    id: 1,
    project: 'mon-groupe/mon-app',
    ref: 'feat/x',
    branch: 'feat/x',
    status: 'success',
    source: 'push',
    updatedAt: '2026-12-20T13:00:00.000Z',
    webUrl: 'https://gitlab.com/x/-/pipelines/1',
    ...over,
  };
}

const j = (name, status) => ({ id: 1, name, status, stage: 'test' });

test('un pipeline passe ne declenche aucune requete de jobs', () => {
  assert.equal(needsJobs(pipeline({ status: 'success' })), false);
});

test('un pipeline echoue declenche une requete de jobs', () => {
  assert.equal(needsJobs(pipeline({ status: 'failed' })), true);
});

test('un pipeline en cours declenche une requete de jobs', () => {
  assert.equal(needsJobs(pipeline({ status: 'running' })), true);
});

test('un pipeline annule ne declenche aucune requete de jobs', () => {
  assert.equal(needsJobs(pipeline({ status: 'canceled' })), false);
});

test('progressOf compte les jobs termines sur le total', () => {
  const jobs = [j('lint', 'success'), j('build', 'success'), j('test', 'running'), j('e2e', 'created')];
  assert.equal(progressOf(jobs), 'test 2/4');
});

test('progressOf nomme le premier job en cours', () => {
  const jobs = [j('lint', 'success'), j('build', 'running'), j('test', 'running')];
  assert.equal(progressOf(jobs), 'build 1/3');
});

test('progressOf rend null sans job', () => {
  assert.equal(progressOf([]), null);
});

test('progressOf sans job en cours donne seulement le compte', () => {
  const jobs = [j('lint', 'success'), j('build', 'created')];
  assert.equal(progressOf(jobs), '1/2');
});

test('ratioOf rend la part des jobs termines', () => {
  const jobs = [j('lint', 'success'), j('build', 'failed'), j('test', 'running'), j('e2e', 'created')];
  assert.equal(ratioOf(jobs), 0.5);
});

test('ratioOf rend null sans job', () => {
  assert.equal(ratioOf([]), null);
});

test('buildRow pose le job fautif sur un pipeline echoue', () => {
  const row = buildRow(pipeline({ status: 'failed' }), [j('lint', 'success'), j('test:unit', 'failed')]);
  assert.equal(row.failed?.name, 'test:unit');
  assert.equal(row.progress, null, 'pas d avancement a afficher sur un echec');
  assert.equal(row.ratio, null, 'pas de barre sur un echec');
});

test('buildRow pose l avancement sur un pipeline en cours', () => {
  const row = buildRow(pipeline({ status: 'running' }), [j('lint', 'success'), j('build', 'running')]);
  assert.equal(row.failed, null);
  assert.equal(row.progress, 'build 1/2');
  assert.equal(row.ratio, 0.5);
});

test('buildRow sans jobs rend une ligne nue', () => {
  const row = buildRow(pipeline({ status: 'success' }), null);
  assert.equal(row.failed, null);
  assert.equal(row.progress, null);
  assert.equal(row.ratio, null);
});

test('markOf distingue passe, echoue et inerte', () => {
  assert.equal(markOf('success'), 'passe');
  assert.equal(markOf('failed'), 'echoue');
  assert.equal(markOf('canceled'), 'inerte');
  assert.equal(markOf('skipped'), 'inerte');
});

test('markOf marque ce qui tourne vraiment', () => {
  assert.equal(markOf('running'), 'tourne');
  assert.equal(markOf('pending'), 'tourne');
  assert.equal(markOf('preparing'), 'tourne');
});

test('un pipeline manual attend, il ne tourne pas', () => {
  // Vu sur master : affiche un rouage, il laissait croire a un travail en cours.
  assert.equal(markOf('manual'), 'attend');
});

test('un pipeline scheduled attend aussi', () => {
  assert.equal(markOf('scheduled'), 'attend');
});

import { cellulesOf } from '../src/rows.js';

const st = (name, status) => ({ name, status });

test('cellulesOf : une case par stage, dans l ordre de GitLab', () => {
  // Pipeline 3254953426 (stock tournant 5) tel que GitLab le dessine.
  const stages = [
    st('.pre', 'success'),
    st('prepare', 'success-with-warnings'),
    st('build', 'success'),
    st('test', 'success-with-warnings'),
    st('deploy', 'success'),
    st('test-e2e', 'failed'),
    st('test-e2e-mobile', 'failed'),
    st('destroy', 'skipped'),
  ];
  assert.deepEqual(cellulesOf(stages), ['done', 'warning', 'done', 'warning', 'done', 'failed', 'failed', 'skipped']);
});

test('cellulesOf : ce qui tourne, ce qui attend, ce qui est annule', () => {
  const stages = [
    st('a', 'running'),
    st('b', 'pending'),
    st('c', 'created'),
    st('d', 'manual'),
    st('e', 'canceled'),
    st('f', 'waiting-for-resource'),
    st('g', 'preparing'),
  ];
  assert.deepEqual(cellulesOf(stages), ['running', 'pending', 'pending', 'pending', 'skipped', 'pending', 'running']);
});

test('buildRow pose une case par stage, y compris sur un échec', () => {
  const jobs = [
    { id: 1, name: 'a', status: 'success', stage: 'build' },
    { id: 2, name: 'b', status: 'failed', stage: 'test' },
  ];
  const stages = [st('build', 'success'), st('test', 'failed')];
  const row = buildRow({ id: 1, status: 'failed', project: 'g/p', branch: 'b' }, jobs, stages);
  assert.deepEqual(row.cells, ['done', 'failed']);
  assert.equal(row.failed?.name, 'b');
  assert.deepEqual(buildRow({ id: 2, status: 'success' }, null, null).cells, []);
  assert.deepEqual(buildRow({ id: 3, status: 'failed' }, jobs, null).cells, [], 'sans stages, pas de cases');
});
