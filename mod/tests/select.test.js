import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectVisible, failedJob, branchFromRef } from '../src/select.js';

/** @param {Partial<import('../src/select.js').Pipeline>} [over] */
function pipeline(over = {}) {
  return {
    id: 1,
    project: 'mon-groupe/mon-app',
    ref: 'main',
    branch: 'main',
    status: 'success',
    source: 'push',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    webUrl: 'https://gitlab.com/x/-/pipelines/1',
    ...over,
  };
}

const NOW = new Date('2026-12-20T14:00:00.000Z');

test('garde un pipeline en cours quel que soit son age', () => {
  const vieux = pipeline({ id: 1, status: 'running', updatedAt: '2026-12-01T00:00:00.000Z' });
  assert.deepEqual(selectVisible([vieux], NOW).map((p) => p.id), [1]);
});

test('garde un pipeline termine il y a 3h59', () => {
  const p = pipeline({ id: 2, status: 'failed', updatedAt: '2026-12-20T10:01:00.000Z' });
  assert.deepEqual(selectVisible([p], NOW).map((p) => p.id), [2]);
});

test('ecarte un pipeline termine il y a 4h01', () => {
  const p = pipeline({ id: 3, status: 'failed', updatedAt: '2026-12-20T09:59:00.000Z' });
  assert.deepEqual(selectVisible([p], NOW), []);
});

test('ne garde que le dernier pipeline de chaque branche', () => {
  const vieux = pipeline({ id: 4, branch: 'feat/x', createdAt: '2026-12-20T11:00:00.000Z', updatedAt: '2026-12-20T11:00:00.000Z' });
  const recent = pipeline({ id: 5, branch: 'feat/x', createdAt: '2026-12-20T13:00:00.000Z', updatedAt: '2026-12-20T13:00:00.000Z' });
  assert.deepEqual(selectVisible([vieux, recent], NOW).map((p) => p.id), [5]);
});

test('deduplique une branche vue a la fois en push et en merge request', () => {
  const push = pipeline({ id: 6, branch: 'feat/x', ref: 'feat/x', source: 'push', createdAt: '2026-12-20T12:00:00.000Z', updatedAt: '2026-12-20T12:00:00.000Z' });
  const mr = pipeline({ id: 7, branch: 'feat/x', ref: 'refs/merge-requests/10062/head', source: 'merge_request_event', createdAt: '2026-12-20T13:00:00.000Z', updatedAt: '2026-12-20T13:00:00.000Z' });
  assert.deepEqual(selectVisible([push, mr], NOW).map((p) => p.id), [7]);
});

test('compare en UTC, pas en heure locale', () => {
  const p = pipeline({ id: 8, status: 'failed', updatedAt: '2026-12-20T09:30:00.000Z' });
  assert.deepEqual(selectVisible([p], NOW), []);
});

test('trie les plus recents en premier', () => {
  const a = pipeline({ id: 9, branch: 'a', updatedAt: '2026-12-20T12:00:00.000Z' });
  const b = pipeline({ id: 10, branch: 'b', updatedAt: '2026-12-20T13:00:00.000Z' });
  assert.deepEqual(selectVisible([a, b], NOW).map((p) => p.id), [10, 9]);
});

test('failedJob renvoie null si aucun job en echec', () => {
  const jobs = [
    { id: 1, name: 'lint', status: 'success', stage: 'test' },
    { id: 2, name: 'build', status: 'canceled', stage: 'build' },
  ];
  assert.equal(failedJob(jobs), null);
});

test('failedJob renvoie le premier job en echec', () => {
  const jobs = [
    { id: 1, name: 'lint', status: 'success', stage: 'test' },
    { id: 2, name: 'test:unit', status: 'failed', stage: 'test' },
    { id: 3, name: 'e2e', status: 'failed', stage: 'test' },
  ];
  assert.equal(failedJob(jobs)?.name, 'test:unit');
});

test('failedJob ecarte les jobs autorises a echouer', () => {
  // Vu sur stock tournant 5 : ↻ relançait app-view:webkit (allow_failure),
  // pas le test e2e qui faisait vraiment échouer le pipeline.
  const jobs = [
    { id: 3, name: 'app-view:webkit', status: 'failed', stage: 'e2e', allowFailure: true },
    { id: 2, name: 'e2e:frontend 2/4', status: 'failed', stage: 'e2e', allowFailure: false },
    { id: 1, name: 'lint', status: 'failed', stage: 'prepare', allowFailure: true },
  ];
  assert.equal(failedJob(jobs)?.name, 'e2e:frontend 2/4');
});

test('failedJob se rabat sur un job autorise a echouer s il n y a que lui', () => {
  const jobs = [{ id: 1, name: 'lint', status: 'failed', stage: 'prepare', allowFailure: true }];
  assert.equal(failedJob(jobs)?.name, 'lint');
});

test('branchFromRef resout un ref de merge request via la table des MR', () => {
  const mrs = new Map([[10062, 'feat/redesign-demandes']]);
  assert.equal(branchFromRef('refs/merge-requests/10062/head', mrs), 'feat/redesign-demandes');
});

test('branchFromRef rend le ref tel quel pour un pipeline de push', () => {
  assert.equal(branchFromRef('feat/stock-tournant', new Map()), 'feat/stock-tournant');
});

test('branchFromRef garde un ref de merge request inconnu lisible', () => {
  assert.equal(branchFromRef('refs/merge-requests/9999/head', new Map()), '!9999');
});

test('un pipeline manual vieux de deux jours ne reste pas affiche', () => {
  const p = pipeline({ id: 11, status: 'manual', updatedAt: '2026-12-18T14:54:59.326Z' });
  assert.deepEqual(selectVisible([p], NOW), []);
});

test('un pipeline scheduled ancien ne reste pas affiche non plus', () => {
  const p = pipeline({ id: 12, status: 'scheduled', updatedAt: '2026-12-18T14:54:59.326Z' });
  assert.deepEqual(selectVisible([p], NOW), []);
});

test('un pipeline pending recent reste affiche', () => {
  const p = pipeline({ id: 13, status: 'pending', updatedAt: '2026-12-01T00:00:00.000Z' });
  assert.deepEqual(selectVisible([p], NOW).map((p) => p.id), [13]);
});

test('une relance tardive ne fait pas remonter une vieille pipeline a la place de la derniere', () => {
  // Cas reel du 21/12 sur la MR 10062 : la pipeline de 10h34 est annulee a
  // 13h29, donc son updated_at depasse celui de la pipeline de 13h10 qui,
  // elle, est la derniere lancee.
  const annuleeTard = pipeline({
    id: 3227727113,
    branch: 'feat/redesign-demandes-quick-order',
    status: 'canceled',
    createdAt: '2026-12-21T10:34:46.000Z',
    updatedAt: '2026-12-21T13:29:37.000Z',
  });
  const derniere = pipeline({
    id: 3228381008,
    branch: 'feat/redesign-demandes-quick-order',
    status: 'running',
    createdAt: '2026-12-21T13:10:02.000Z',
    updatedAt: '2026-12-21T13:10:05.000Z',
  });

  const vus = selectVisible([annuleeTard, derniere], new Date('2026-12-21T13:30:00.000Z'));

  assert.deepEqual(vus.map((p) => p.id), [3228381008]);
});
