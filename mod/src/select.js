/**
 * Règles pures du panneau Pipelines : ce qui entre dans la liste, et comment
 * une branche se lit depuis un `ref` GitLab. Aucune entrée/sortie ici — tout
 * ce qui parle à GitLab vit dans gitlab.js.
 *
 * Spec § 7.1 (2026-12-20) : les pipelines en cours, ou terminés depuis moins de
 * 4 heures, et un seul par branche — le dernier.
 */

/**
 * @typedef {'created'|'waiting_for_resource'|'preparing'|'pending'|'running'
 *   |'scheduled'|'manual'|'success'|'failed'|'canceled'|'skipped'} PipelineStatus
 */

/**
 * @typedef {object} Pipeline
 * @property {number} id
 * @property {string} project
 * @property {string} ref `ref` brut de GitLab : branche, ou refs/merge-requests/<iid>/head.
 * @property {string} branch Branche réelle résolue depuis `ref`. Clé de déduplication.
 * @property {PipelineStatus} status
 * @property {string} source
 * @property {string} createdAt Quand elle a été lancée. Décide laquelle est la dernière.
 * @property {string} updatedAt Quand elle a bougé pour la dernière fois.
 * @property {string} webUrl
 */

/**
 * @typedef {object} Job
 * @property {number} id
 * @property {string} name
 * @property {string} status
 * @property {string} stage
 * @property {boolean} [allowFailure] Son échec n'échoue pas le pipeline.
 */

/**
 * Un pipeline dans l'un de ces états tourne encore : il entre toujours dans la
 * liste, quel que soit son âge.
 *
 * `manual` et `scheduled` en sont volontairement exclus : ils attendent un clic
 * ou une heure, donc ils peuvent stagner des jours. Les traiter comme « en
 * cours » collerait en permanence dans la liste des pipelines que personne ne
 * regarde — constaté sur `master`, bloqué en `manual` depuis deux jours. Ils
 * restent visibles pendant la fenêtre de 4 heures comme n'importe quel autre.
 *
 * @type {ReadonlySet<string>}
 */
const EN_COURS = new Set([
  'created',
  'waiting_for_resource',
  'preparing',
  'pending',
  'running',
]);

export const FENETRE_MS = 4 * 60 * 60 * 1000;

/** @param {string} status @returns {boolean} */
export function estEnCours(status) {
  return EN_COURS.has(status);
}

/**
 * Applique la règle de la spec § 7.1, puis trie du plus récent au plus ancien.
 * `updatedAt` est un horodatage ISO en UTC ; `Date.parse` le lit comme tel,
 * donc la comparaison ne dépend pas du fuseau de la machine.
 *
 * @param {readonly Pipeline[]} pipelines
 * @param {Date} now
 * @returns {Pipeline[]}
 */
export function selectVisible(pipelines, now) {
  const limite = now.getTime() - FENETRE_MS;

  const retenus = pipelines.filter(
    (p) => estEnCours(p.status) || Date.parse(p.updatedAt) > limite,
  );

  // La dernière pipeline d'une branche est celle qui a été *lancée* en dernier,
  // pas celle qui a bougé en dernier : annuler ou relancer une vieille pipeline
  // remonte son `updated_at` au-dessus de celui d'une plus récente, et c'est
  // alors l'avant-dernière qui s'affichait.
  /** @type {Map<string, Pipeline>} */
  const dernierParBranche = new Map();
  for (const p of retenus) {
    const actuel = dernierParBranche.get(p.branch);
    if (!actuel || Date.parse(p.createdAt) > Date.parse(actuel.createdAt)) {
      dernierParBranche.set(p.branch, p);
    }
  }

  return [...dernierParBranche.values()].sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
  );
}

/**
 * Le premier job en échec d'un pipeline, ou `null` s'il n'y en a pas. Un job
 * autorisé à échouer (`allow_failure`) n'est retenu qu'à défaut d'un autre :
 * ce n'est pas lui qui a fait échouer le pipeline, ni lui qu'il faut relancer.
 *
 * @param {readonly Job[]} jobs
 * @returns {Job | null}
 */
export function failedJob(jobs) {
  const echoues = jobs.filter((j) => j.status === 'failed');
  return echoues.find((j) => !j.allowFailure) ?? echoues[0] ?? null;
}

const REF_MR = /^refs\/merge-requests\/(\d+)\/head$/;

/**
 * Le numéro de MR porté par un `ref` de pipeline de merge request, ou `null`
 * pour un `ref` de branche.
 *
 * @param {string} ref
 * @returns {number | null}
 */
export function mrIidOf(ref) {
  const m = REF_MR.exec(ref);
  return m ? Number(m[1]) : null;
}

/**
 * Un pipeline de merge request porte un `ref` technique. La table des MR
 * ouvertes (une requête par projet) donne la branche source. Sans elle, on
 * retombe sur un libellé lisible plutôt que sur le ref brut.
 *
 * @param {string} ref
 * @param {ReadonlyMap<number, string>} mrBranches
 * @returns {string}
 */
export function branchFromRef(ref, mrBranches) {
  const iid = mrIidOf(ref);
  if (iid === null) return ref;
  return mrBranches.get(iid) ?? `!${iid}`;
}
