import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchPipelines, fetchJobs, fetchStages, retryJob, fetchTrace, fetchUsername, projectPath } from '../src/gitlab.js';

/** Faux lanceur : répond selon le chemin d'API demandé. */
function runner(reponses, vu = []) {
  return async (args) => {
    const chemin = args[args.length - 1];
    vu.push(chemin);
    for (const [cle, valeur] of Object.entries(reponses)) {
      if (chemin.includes(cle)) return JSON.stringify(valeur);
    }
    throw new Error(`chemin inattendu: ${chemin}`);
  };
}

test('projectPath encode la barre oblique du chemin de projet', () => {
  assert.equal(projectPath('mon-groupe/mon-app'), 'mon-groupe%2Fmon-app');
});

test('fetchPipelines transpose les champs GitLab vers Pipeline', async () => {
  const run = runner({
    merge_requests: [],
    pipelines: [
      {
        id: 42,
        ref: 'feat/stock-tournant',
        status: 'failed',
        source: 'push',
        updated_at: '2026-12-20T13:00:00.000Z',
        web_url: 'https://gitlab.com/x/-/pipelines/42',
      },
    ],
  });

  const [p] = await fetchPipelines('mon-groupe/mon-app', 'quelquun', run);
  assert.equal(p.id, 42);
  assert.equal(p.project, 'mon-groupe/mon-app');
  assert.equal(p.branch, 'feat/stock-tournant');
  assert.equal(p.status, 'failed');
  assert.equal(p.updatedAt, '2026-12-20T13:00:00.000Z');
  assert.equal(p.webUrl, 'https://gitlab.com/x/-/pipelines/42');
});

test('fetchPipelines resout la branche source d une merge request', async () => {
  const run = runner({
    merge_requests: [{ iid: 10062, source_branch: 'feat/redesign-demandes' }],
    pipelines: [
      {
        id: 43,
        ref: 'refs/merge-requests/10062/head',
        status: 'running',
        source: 'merge_request_event',
        updated_at: '2026-12-20T13:30:00.000Z',
        web_url: 'https://gitlab.com/x/-/pipelines/43',
      },
    ],
  });

  const [p] = await fetchPipelines('mon-groupe/mon-app', 'quelquun', run);
  assert.equal(p.branch, 'feat/redesign-demandes');
  assert.equal(p.ref, 'refs/merge-requests/10062/head');
});

/** Un pipeline de MR, déclenché par la personne sur une MR ouverte par un bot. */
const pipelineDeMr = (iid) => ({
  id: 50,
  ref: `refs/merge-requests/${iid}/head`,
  status: 'failed',
  source: 'merge_request_event',
  updated_at: '2026-12-21T18:00:00.000Z',
  web_url: 'https://gitlab.com/x/-/pipelines/50',
});

test('fetchPipelines resout la branche d une MR ouverte par quelqu un d autre', async () => {
  // Vu sur une MR ouverte par un bot : absente des MR de la personne, la ligne
  // restait « !1234 » et perdait ses boutons de correction.
  const run = runner({
    'merge_requests/1234': { iid: 1234, source_branch: 'chore/ouverte-par-un-bot' },
    merge_requests: [],
    pipelines: [pipelineDeMr(1234)],
  });

  const [p] = await fetchPipelines('mon-groupe/mon-app', 'quelquun', run);
  assert.equal(p.branch, 'chore/ouverte-par-un-bot');
});

test('fetchPipelines ne redemande pas une MR deja resolue', async () => {
  const vu = [];
  const run = runner(
    {
      'merge_requests/1234': { iid: 1234, source_branch: 'chore/ouverte-par-un-bot' },
      merge_requests: [],
      pipelines: [pipelineDeMr(1234), { ...pipelineDeMr(1234), id: 51 }],
    },
    vu,
  );
  const connues = new Map();

  await fetchPipelines('mon-groupe/mon-app', 'quelquun', run, connues);
  await fetchPipelines('mon-groupe/mon-app', 'quelquun', run, connues);

  assert.equal(vu.filter((c) => c.includes('merge_requests/1234')).length, 1);
});

test('fetchPipelines garde !iid si la MR ne se lit pas, sans echouer', async () => {
  const run = async (args) => {
    const chemin = args[args.length - 1];
    if (chemin.includes('merge_requests/1234')) throw new Error('404 Not Found');
    if (chemin.includes('merge_requests')) return '[]';
    return JSON.stringify([pipelineDeMr(1234)]);
  };

  const [p] = await fetchPipelines('mon-groupe/mon-app', 'quelquun', run);
  assert.equal(p.branch, '!1234');
});

test('fetchPipelines filtre sur le declencheur demande', async () => {
  const vu = [];
  const run = runner({ merge_requests: [], pipelines: [] }, vu);
  await fetchPipelines('mon-groupe/mon-app', 'quelquun', run);
  const appelPipelines = vu.find((c) => c.includes('pipelines'));
  assert.ok(appelPipelines?.includes('username=quelquun'), `attendu username=quelquun dans ${appelPipelines}`);
});

test('fetchJobs transpose les champs et garde l ordre de GitLab', async () => {
  const run = runner({
    jobs: [
      { id: 1, name: 'lint', status: 'success', stage: 'test', allow_failure: true },
      { id: 2, name: 'test:unit', status: 'failed', stage: 'test' },
    ],
  });

  const jobs = await fetchJobs('mon-groupe/mon-app', 42, run);
  assert.deepEqual(jobs.map((j) => j.name), ['lint', 'test:unit']);
  assert.equal(jobs[1].id, 2);
  assert.equal(jobs[0].allowFailure, true);
  assert.equal(jobs[1].allowFailure, false);
});

test('fetchPipelines remonte l erreur de glab sans la masquer', async () => {
  const run = async () => {
    throw new Error('glab: token expired');
  };
  await assert.rejects(() => fetchPipelines('mon-groupe/mon-app', 'quelquun', run), /token expired/);
});

test('retryJob poste sur la route de relance du bon job', async () => {
  let vu = [];
  const run = async (args) => {
    vu = args;
    return '{"id": 224356863, "status": "pending"}';
  };

  await retryJob('mon-groupe/mon-app', 224356863, run);

  assert.ok(vu.includes('POST'), `methode POST attendue dans ${vu.join(' ')}`);
  assert.equal(vu[vu.length - 1], 'projects/mon-groupe%2Fmon-app/jobs/224356863/retry');
});

test('retryJob remonte l erreur de glab sans la masquer', async () => {
  const run = async () => {
    throw new Error('glab: 403 Forbidden');
  };
  await assert.rejects(() => retryJob('mon-groupe/mon-app', 1, run), /403 Forbidden/);
});

test('retryJob rend l identifiant du nouveau job', async () => {
  const run = async () => '{"id": 999, "status": "pending"}';
  assert.equal(await retryJob('mon-groupe/mon-app', 1, run), 999);
});

test('fetchTrace rend le texte brut du job, sans passer par JSON', async () => {
  const vu = [];
  const run = async (args) => {
    vu.push(args[args.length - 1]);
    return 'rspec: 1 failure\nnot JSON at all\n';
  };

  const trace = await fetchTrace('mon-groupe/mon-app', 42, run);

  assert.equal(trace, 'rspec: 1 failure\nnot JSON at all\n');
  assert.deepEqual(vu, ['projects/mon-groupe%2Fmon-app/jobs/42/trace']);
});

test('fetchPipelines transporte created_at, qui decide de la derniere pipeline', async () => {
  const run = runner({
    merge_requests: [],
    pipelines: [
      {
        id: 3228381008,
        ref: 'feat/x',
        status: 'running',
        source: 'push',
        created_at: '2026-12-21T13:10:02.000Z',
        updated_at: '2026-12-21T13:10:05.000Z',
        web_url: 'https://gitlab.com/x/-/pipelines/3228381008',
      },
    ],
  });

  const [p] = await fetchPipelines('mon-groupe/mon-app', 'quelquun', run);

  assert.equal(p.createdAt, '2026-12-21T13:10:02.000Z');
  assert.equal(p.updatedAt, '2026-12-21T13:10:05.000Z');
});

test('fetchUsername lit le compte connecté à glab', async () => {
  const vu = [];
  const run = runner({ user: { id: 7, username: 'quelquun' } }, vu);
  assert.equal(await fetchUsername(run), 'quelquun');
  assert.deepEqual(vu, ['user']);
});

test('fetchUsername échoue clairement si GitLab ne rend pas de compte', async () => {
  const run = runner({ user: {} });
  await assert.rejects(fetchUsername(run), /glab auth login/);
});

test('fetchStages lit les stages GitLab dans l ordre, avec leur etat calcule par GitLab', async () => {
  /** @type {string[][]} */
  const appels = [];
  const run = async (args) => {
    appels.push(args);
    return JSON.stringify({
      data: {
        project: {
          pipeline: {
            stages: {
              nodes: [
                { name: '.pre', detailedStatus: { group: 'success' } },
                { name: 'prepare', detailedStatus: { group: 'success-with-warnings' } },
                { name: 'test-e2e', detailedStatus: { group: 'failed' } },
              ],
            },
          },
        },
      },
    });
  };

  const stages = await fetchStages('mon-groupe/mon-app', 42, run);
  assert.deepEqual(stages, [
    { name: '.pre', status: 'success' },
    { name: 'prepare', status: 'success-with-warnings' },
    { name: 'test-e2e', status: 'failed' },
  ]);
  const args = appels[0];
  assert.equal(args[args.length - 1], 'graphql');
  assert.ok(args.includes('p=mon-groupe/mon-app'));
  assert.ok(args.includes('id=gid://gitlab/Ci::Pipeline/42'));
});

test('fetchStages rend une liste vide quand GitLab ne connait pas le pipeline', async () => {
  const run = async () => JSON.stringify({ data: { project: { pipeline: null } } });
  assert.deepEqual(await fetchStages('mon-groupe/mon-app', 42, run), []);
});

test('fetchStages remonte une erreur GraphQL', async () => {
  const run = async () => JSON.stringify({ errors: [{ message: 'champ inconnu' }] });
  await assert.rejects(() => fetchStages('mon-groupe/mon-app', 42, run), /champ inconnu/);
});
