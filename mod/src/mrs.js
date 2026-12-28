/**
 * Les merge requests ouvertes de la personne, réduites à ce que la barre
 * latérale dessine en pastilles sur les lignes d'agent. Pur, sans Herdr.
 */

/**
 * @typedef {object} MrInfo
 * @property {number} iid
 * @property {string} url
 * @property {'success'|'running'|'failed'|null} ci
 * @property {'approved'|'changes'|'required'|null} review
 * @property {boolean} draft
 */

/** @param {string | undefined | null} status statut d'un pipeline GitLab */
export function ciDePipeline(status) {
  if (status === 'success') return 'success';
  if (status === 'failed') return 'failed';
  if (
    status === 'running' ||
    status === 'pending' ||
    status === 'created' ||
    status === 'preparing' ||
    status === 'waiting_for_resource'
  ) {
    return 'running';
  }
  return null;
}

/**
 * CI : `head_pipeline` s'il existe, sinon ce que dit `detailed_merge_status`,
 * sinon le dernier pipeline connu de la branche. Dans le doute, `null`.
 *
 * @param {any} mr
 * @param {string | undefined} [statutBranche] statut du dernier pipeline de la branche
 */
export function ciDeMr(mr, statutBranche) {
  const direct = ciDePipeline(mr?.head_pipeline?.status);
  if (direct) return direct;
  if (mr?.detailed_merge_status === 'ci_still_running') return 'running';
  if (mr?.detailed_merge_status === 'ci_must_pass') return 'failed';
  return ciDePipeline(statutBranche);
}

/** @param {any} mr */
export function revueDeMr(mr) {
  const s = mr?.detailed_merge_status;
  if (s === 'not_approved') return 'required';
  if (s === 'requested_changes') return 'changes';
  if (s === 'mergeable') return 'approved';
  return null;
}

/**
 * @param {readonly any[]} mrs MR ouvertes de la personne (liste GitLab)
 * @param {ReadonlyMap<string, string>} [statutsBranches] branche → statut du dernier pipeline
 * @returns {Record<string, MrInfo>}
 */
export function construireMrs(mrs, statutsBranches = new Map()) {
  /** @type {Record<string, MrInfo>} */
  const carte = {};
  for (const mr of mrs) {
    if (typeof mr?.source_branch !== 'string' || mr.source_branch === '') continue;
    carte[mr.source_branch] = {
      iid: mr.iid,
      url: mr.web_url,
      ci: ciDeMr(mr, statutsBranches.get(mr.source_branch)),
      review: revueDeMr(mr),
      draft: Boolean(mr.draft),
    };
  }
  return carte;
}
