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
 * @property {Cellule[]} cells Un état par job, dans l'ordre du pipeline (gauche → droite).
 */

/** @typedef {'done'|'running'|'failed'|'pending'} Cellule */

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

/** Au-delà, les jobs sont fusionnés par paquets : des cellules plus fines que 1 px ne diraient plus rien. */
export const CELLULES_MAX = 30;

/** @param {string} status @returns {Cellule} */
function celluleDe(status) {
  if (status === 'success' || status === 'skipped') return 'done';
  if (status === 'running') return 'running';
  if (status === 'failed') return 'failed';
  return 'pending';
}

/**
 * Un état par job, dans l'ordre du pipeline : GitLab rend les jobs du plus
 * récent au plus ancien, donc on trie par identifiant croissant (l'ordre de
 * création, étage après étage). Plus de `max` jobs : paquets contigus, un
 * paquet valant failed s'il en contient un, sinon running, sinon done s'il est
 * entièrement fini, sinon pending.
 *
 * @param {readonly Job[]} jobs
 * @param {number} [max]
 * @returns {Cellule[]}
 */
export function cellulesOf(jobs, max = CELLULES_MAX) {
  const etats = [...jobs].sort((a, b) => a.id - b.id).map((j) => celluleDe(j.status));
  if (etats.length <= max) return etats;
  const paquets = [];
  for (let i = 0; i < max; i++) {
    const part = etats.slice(Math.floor((i * etats.length) / max), Math.floor(((i + 1) * etats.length) / max));
    paquets.push(
      part.includes('failed')
        ? 'failed'
        : part.includes('running')
          ? 'running'
          : part.every((e) => e === 'done')
            ? 'done'
            : 'pending',
    );
  }
  return paquets;
}

/**
 * @param {Pipeline} pipeline
 * @param {readonly Job[] | null} jobs `null` quand on n'a pas interrogé les jobs.
 * @returns {Row}
 */
export function buildRow(pipeline, jobs) {
  if (!jobs) return { pipeline, failed: null, progress: null, ratio: null, cells: [] };

  const failed = pipeline.status === 'failed' ? failedJob(jobs) : null;
  return {
    pipeline,
    failed,
    progress: failed ? null : progressOf(jobs),
    ratio: failed ? null : ratioOf(jobs),
    cells: cellulesOf(jobs),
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
