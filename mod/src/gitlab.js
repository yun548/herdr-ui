/**
 * Tout ce qui parle à GitLab, via la ligne de commande `glab`.
 *
 * Le lanceur est un paramètre, jamais un import : ce module ne connaît donc ni
 * l'hôte Herdr ni Node. C'est ce qui lui permet d'être testé sans réseau ni
 * jeton, et d'être chargé tel quel par le mod. `main.js` fournit le lanceur
 * réel, bâti sur l'`exec()` de l'hôte.
 */

import { branchFromRef, mrIidOf } from './select.js';

/**
 * @typedef {import('./select.js').Pipeline} Pipeline
 * @typedef {import('./select.js').Job} Job
 * @typedef {(args: string[]) => Promise<string>} Runner Rend le stdout de `glab`.
 */

/**
 * GitLab veut le chemin de projet encodé dans l'URL.
 * @param {string} project
 * @returns {string}
 */
export function projectPath(project) {
  return encodeURIComponent(project);
}

/**
 * @param {Runner} run
 * @param {string} chemin
 * @param {string[]} [options]
 * @returns {Promise<any>}
 */
async function apiJson(run, chemin, options = []) {
  return JSON.parse(await run(['api', ...options, chemin]));
}

/**
 * L'identifiant du compte connecté à `glab` : les pipelines affichés sont les
 * siens. Rien à écrire dans le code ni dans la configuration.
 *
 * @param {Runner} run
 * @returns {Promise<string>}
 */
export async function fetchUsername(run) {
  const moi = await apiJson(run, 'user');
  if (typeof moi?.username !== 'string' || moi.username === '') {
    throw new Error('GitLab ne rend aucun compte : lance `glab auth login`.');
  }
  return moi.username;
}

/**
 * Table iid → branche source, pour résoudre les `ref` de merge request.
 * Une seule requête par projet et par rafraîchissement.
 *
 * @param {string} project
 * @param {string} username
 * @param {Runner} run
 * @returns {Promise<Map<number, string>>}
 */
async function fetchMrBranches(project, username, run) {
  const mrs = await apiJson(
    run,
    `projects/${projectPath(project)}/merge_requests` +
      `?author_username=${encodeURIComponent(username)}` +
      `&per_page=100&order_by=updated_at&sort=desc`,
  );
  return new Map(mrs.map((mr) => [mr.iid, mr.source_branch]));
}

/**
 * Complète la table avec les MR que la personne a fait tourner sans en être
 * l'autrice — une MR ouverte par un bot, par exemple. Une requête par MR
 * manquante, retenue dans `connues` : la branche source d'une MR ne change pas,
 * inutile de la redemander à chaque rafraîchissement.
 *
 * Une MR illisible (supprimée, droits retirés) est passée sous silence : sa
 * ligne garde `!iid`, mais le reste du panneau s'affiche.
 *
 * @param {string} project
 * @param {readonly string[]} refs
 * @param {Map<number, string>} mrBranches Complétée sur place.
 * @param {Map<string, string>} connues Cache `projet!iid` → branche, entre deux appels.
 * @param {Runner} run
 */
async function completerMrBranches(project, refs, mrBranches, connues, run) {
  const manquantes = new Set();
  for (const ref of refs) {
    const iid = mrIidOf(ref);
    if (iid !== null && !mrBranches.has(iid)) manquantes.add(iid);
  }

  for (const iid of manquantes) {
    const cle = `${project}!${iid}`;
    if (!connues.has(cle)) {
      try {
        const mr = await apiJson(run, `projects/${projectPath(project)}/merge_requests/${iid}`);
        if (typeof mr?.source_branch === 'string') connues.set(cle, mr.source_branch);
      } catch {
        continue;
      }
    }
    const branche = connues.get(cle);
    if (branche) mrBranches.set(iid, branche);
  }
}

/**
 * Les pipelines déclenchés par `username` sur `project`, branche déjà résolue.
 *
 * @param {string} project
 * @param {string} username
 * @param {Runner} run
 * @param {Map<string, string>} [connues] Cache des MR résolues une à une ; à
 *   garder d'un rafraîchissement à l'autre.
 * @returns {Promise<Pipeline[]>}
 */
export async function fetchPipelines(project, username, run, connues = new Map()) {
  const mrBranches = await fetchMrBranches(project, username, run);

  const bruts = await apiJson(
    run,
    `projects/${projectPath(project)}/pipelines` +
      `?username=${encodeURIComponent(username)}` +
      `&per_page=100&order_by=updated_at&sort=desc`,
  );

  await completerMrBranches(project, bruts.map((p) => p.ref), mrBranches, connues, run);

  return bruts.map((p) => ({
    id: p.id,
    project,
    ref: p.ref,
    branch: branchFromRef(p.ref, mrBranches),
    status: p.status,
    source: p.source,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    webUrl: p.web_url,
  }));
}

/**
 * Les jobs d'un pipeline, dans l'ordre rendu par GitLab.
 *
 * @param {string} project
 * @param {number} pipelineId
 * @param {Runner} run
 * @returns {Promise<Job[]>}
 */
export async function fetchJobs(project, pipelineId, run) {
  const bruts = await apiJson(
    run,
    `projects/${projectPath(project)}/pipelines/${pipelineId}/jobs?per_page=100`,
  );
  return bruts.map((j) => ({
    id: j.id,
    name: j.name,
    status: j.status,
    stage: j.stage,
    allowFailure: j.allow_failure === true,
  }));
}

/**
 * @typedef {object} Stage
 * @property {string} name
 * @property {string} status Le `detailedStatus.group` de GitLab : `success`,
 *   `success-with-warnings`, `failed`, `running`, `pending`, `manual`,
 *   `skipped`, `canceled`…
 */

/** Les stages d'un pipeline, dans l'ordre et avec l'état que GitLab dessine. */
const STAGES_QUERY =
  'query($p: ID!, $id: CiPipelineID!) { project(fullPath: $p) { pipeline(id: $id) ' +
  '{ stages { nodes { name detailedStatus { group } } } } } }';

/**
 * Les stages d'un pipeline, tels que GitLab les affiche dans son graphe : une
 * case par stage, dans l'ordre du `.gitlab-ci.yml`, avec l'état composé par
 * GitLab (jobs relancés écartés, `allow_failure` rendu en « passé avec
 * avertissements »). L'API REST ne donne ni l'ordre des stages ni cet état :
 * d'où GraphQL. Les champs autres que `query` sont les variables GraphQL.
 *
 * @param {string} project
 * @param {number} pipelineId
 * @param {Runner} run
 * @returns {Promise<Stage[]>}
 */
export async function fetchStages(project, pipelineId, run) {
  const res = await apiJson(run, 'graphql', [
    '-f', `query=${STAGES_QUERY}`,
    '-f', `p=${project}`,
    '-f', `id=gid://gitlab/Ci::Pipeline/${pipelineId}`,
  ]);
  if (res?.errors?.length) throw new Error(`GitLab GraphQL : ${res.errors[0].message}`);
  const nodes = res?.data?.project?.pipeline?.stages?.nodes ?? [];
  return nodes.map((n) => ({ name: n.name, status: n.detailedStatus?.group ?? 'created' }));
}

/**
 * Relance un job échoué. Passe par l'API plutôt que par `glab ci retry`, qui
 * déduit le projet du répertoire courant — or le mod ne tourne dans aucun
 * dépôt. Rend l'identifiant du job créé par la relance.
 *
 * @param {string} project
 * @param {number} jobId
 * @param {Runner} run
 * @returns {Promise<number>}
 */
export async function retryJob(project, jobId, run) {
  const res = await apiJson(
    run,
    `projects/${projectPath(project)}/jobs/${jobId}/retry`,
    ['-X', 'POST'],
  );
  return res.id;
}

/**
 * Le log d'un job. Contourne `apiJson` : GitLab rend la trace en texte brut, et
 * un `JSON.parse` dessus échouerait sur la première ligne venue.
 *
 * @param {string} project
 * @param {number} jobId
 * @param {Runner} run
 * @returns {Promise<string>}
 */
export async function fetchTrace(project, jobId, run) {
  return run(['api', `projects/${projectPath(project)}/jobs/${jobId}/trace`]);
}
