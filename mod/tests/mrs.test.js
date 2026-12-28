import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ciDeMr, revueDeMr, construireMrs } from '../src/mrs.js';
import { fetchOpenMrs } from '../src/gitlab.js';

test('ciDeMr : head_pipeline d\'abord', () => {
  assert.equal(ciDeMr({ head_pipeline: { status: 'success' } }), 'success');
  assert.equal(ciDeMr({ head_pipeline: { status: 'failed' } }), 'failed');
  assert.equal(ciDeMr({ head_pipeline: { status: 'pending' } }), 'running');
});

test('ciDeMr : sinon detailed_merge_status, sinon le pipeline de la branche', () => {
  assert.equal(ciDeMr({ detailed_merge_status: 'ci_still_running' }), 'running');
  assert.equal(ciDeMr({ detailed_merge_status: 'ci_must_pass' }), 'failed');
  assert.equal(ciDeMr({ detailed_merge_status: 'mergeable' }, 'success'), 'success');
  assert.equal(ciDeMr({ detailed_merge_status: 'checking' }, 'canceled'), null);
  assert.equal(ciDeMr({}), null);
});

test('revueDeMr', () => {
  assert.equal(revueDeMr({ detailed_merge_status: 'not_approved' }), 'required');
  assert.equal(revueDeMr({ detailed_merge_status: 'requested_changes' }), 'changes');
  assert.equal(revueDeMr({ detailed_merge_status: 'mergeable' }), 'approved');
  assert.equal(revueDeMr({ detailed_merge_status: 'checking' }), null);
});

test('construireMrs : indexée par branche source', () => {
  const carte = construireMrs(
    [
      { iid: 7, web_url: 'https://x/7', source_branch: 'feat/a', draft: true, detailed_merge_status: 'not_approved' },
      { iid: 8, web_url: 'https://x/8', source_branch: 'feat/b', head_pipeline: { status: 'failed' }, detailed_merge_status: 'mergeable' },
      { iid: 9, web_url: 'https://x/9' },
    ],
    new Map([['feat/a', 'running']]),
  );
  assert.deepEqual(carte, {
    'feat/a': { iid: 7, url: 'https://x/7', ci: 'running', review: 'required', draft: true },
    'feat/b': { iid: 8, url: 'https://x/8', ci: 'failed', review: 'approved', draft: false },
  });
});

test('fetchOpenMrs : un appel de liste filtré', async () => {
  const appels = [];
  const run = async (args) => {
    appels.push(args);
    return '[{"iid":1}]';
  };
  const mrs = await fetchOpenMrs('g/p', 'moi', run);
  assert.equal(mrs.length, 1);
  assert.equal(appels.length, 1);
  assert.match(appels[0].at(-1), /projects\/g%2Fp\/merge_requests\?state=opened&author_username=moi&per_page=50/);
});
