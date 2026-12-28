/**
 * Construction des lignes affichées à partir d'un pipeline et de ses jobs.
 *
 * Partie pure, séparée de la vue pour rester testable sans fenêtre ni réseau.
 */

import { estEnCours, failedJob } from './select.js';

/**
 * @typedef {import('./select.js').Pipeline} Pipeline
 * @typedef {import('./select.js').Job} Job
 */

/**
 * @typedef {object} Row
 * @property {Pipeline} pipeline
 * @property {Job | null} failed Le job fautif, quand le pipeline a échoué.
 * @property {string | null} progress Avancement, quand le pipeline tourne.
 * @property {number | null} ratio Part des jobs terminés (0 à 1).
 * @property {Cellule[]} cells Un état par stage, dans l'ordre de GitLab (gauche → droite).
 */

/** @typedef {'done'|'warning'|'running'|'failed'|'pending'|'skipped'} Cellule */

/**
 * Les jobs d'un pipeline terminé avec succès n'apprennent rien : ni job fautif,
 * ni avancement. On évite ainsi une requête GitLab par pipeline affiché.
 *
 * @param {Pipeline} p
 * @returns {boolean}
 */
export function needsJobs(p) {
  return p.status === 'failed' || estEnCours(p.status);
}

/** @type {ReadonlySet<string>} */
const TERMINES = new Set(['success', 'failed', 'canceled', 'skipped']);

/**
 * Part des jobs terminés, de 0 à 1 : le même compte que `progressOf`, pour
 * dessiner la barre. Un job `manual` jamais lancé la laisse en deçà de 1, tout
 * comme il laisse le texte à `6/7`.
 *
 * @param {readonly Job[]} jobs
 * @returns {number | null}
 */
export function ratioOf(jobs) {
  if (jobs.length === 0) return null;
  return jobs.filter((j) => TERMINES.has(j.status)).length / jobs.length;
}

/**
 * `build 3/7` : le job en cours, puis combien sont terminés sur le total.
 * Sans job en cours, seul le compte est rendu.
 *
 * @param {readonly Job[]} jobs
 * @returns {string | null}
 */
export function progressOf(jobs) {
  if (jobs.length === 0) return null;
  const termines = jobs.filter((j) => TERMINES.has(j.status)).length;
  const courant = jobs.find((j) => j.status === 'running');
  const compte = `${termines}/${jobs.length}`;
  return courant ? `${courant.name} ${compte}` : compte;
}

/**
 * L'état d'une case, d'après le `detailedStatus.group` d'un stage GitLab.
 * `warning` : passé, mais un job autorisé à échouer a échoué — l'orange de
 * GitLab. `skipped` : sauté ou annulé, rien n'a tourné.
 *
 * @param {string} group
 * @returns {Cellule}
 */
function celluleDe(group) {
  if (group === 'success') return 'done';
  if (group === 'success-with-warnings') return 'warning';
  if (group === 'failed') return 'failed';
  if (group === 'running' || group === 'preparing') return 'running';
  if (group === 'skipped' || group === 'canceled') return 'skipped';
  return 'pending';
}

/**
 * Une case par stage, dans l'ordre où GitLab les rend — celui de son graphe.
 *
 * @param {readonly import('./gitlab.js').Stage[]} stages
 * @returns {Cellule[]}
 */
export function cellulesOf(stages) {
  return stages.map((s) => celluleDe(s.status));
}

/**
 * @param {Pipeline} pipeline
 * @param {readonly Job[] | null} jobs `null` quand on n'a pas interrogé les jobs.
 * @param {readonly import('./gitlab.js').Stage[] | null} [stages] Idem pour les stages.
 * @returns {Row}
 */
export function buildRow(pipeline, jobs, stages = null) {
  if (!jobs) return { pipeline, failed: null, progress: null, ratio: null, cells: [] };

  const failed = pipeline.status === 'failed' ? failedJob(jobs) : null;
  return {
    pipeline,
    failed,
    progress: failed ? null : progressOf(jobs),
    ratio: failed ? null : ratioOf(jobs),
    cells: stages ? cellulesOf(stages) : [],
  };
}

/**
 * @typedef {'passe'|'echoue'|'tourne'|'attend'|'inerte'} Marque
 */

/**
 * La marque d'une ligne, décidée ici pour être testable sans fenêtre.
 *
 * `manual` et `scheduled` méritent leur propre marque : ils n'ont pas échoué,
 * mais ils ne tournent pas non plus — ils attendent un clic ou une heure. Leur
 * donner le rouage de « en cours » ferait croire à un travail en train de se
 * faire, ce qui est faux et se voit sur `master`.
 *
 * @param {import('./select.js').PipelineStatus} status
 * @returns {Marque}
 */
export function markOf(status) {
  if (status === 'success') return 'passe';
  if (status === 'failed') return 'echoue';
  if (status === 'manual' || status === 'scheduled') return 'attend';
  if (estEnCours(status)) return 'tourne';
  return 'inerte';
}
