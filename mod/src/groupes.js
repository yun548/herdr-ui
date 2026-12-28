/**
 * Regroupement des lignes par état, pour les sections du panneau. Pur, sans Herdr.
 */

import { etatLed } from './etat.js';

/** Du plus urgent au plus calme ; le libellé est celui du titre encadré. */
const SECTIONS = [
  { cle: 'echec', titre: 'ÉCHEC', etat: 'blocked' },
  { cle: 'en-cours', titre: 'EN COURS', etat: 'working' },
  { cle: 'termine', titre: 'TERMINÉ · EN ATTENTE', etat: null },
];

/**
 * Range les lignes en sections ÉCHEC / EN COURS / TERMINÉ · EN ATTENTE, l'ordre
 * d'entrée (le plus récent d'abord) conservé dans chacune. Une section vide
 * n'est pas rendue.
 *
 * @template {{ pipeline: { status: string } }} R
 * @param {readonly R[]} rows
 * @returns {{ cle: string, titre: string, rows: R[] }[]}
 */
export function grouperParEtat(rows) {
  const parCle = new Map(SECTIONS.map((s) => [s.cle, []]));
  for (const row of rows) {
    const etat = etatLed(row.pipeline.status);
    const s = SECTIONS.find((x) => x.etat === etat) ?? SECTIONS[SECTIONS.length - 1];
    parCle.get(s.cle).push(row);
  }
  return SECTIONS.map((s) => ({ cle: s.cle, titre: s.titre, rows: parCle.get(s.cle) })).filter(
    (g) => g.rows.length > 0,
  );
}

/**
 * Le nombre de lignes par état, du plus urgent au plus calme, sans les états à
 * zéro : ce que le pied du panneau résume.
 *
 * @param {readonly { pipeline: { status: string } }[]} rows
 * @returns {{ etat: import('./etat.js').Etat, n: number }[]}
 */
export function compterParEtat(rows) {
  const n = { blocked: 0, working: 0, done: 0, idle: 0 };
  for (const r of rows) n[etatLed(r.pipeline.status)] += 1;
  return Object.entries(n)
    .filter(([, v]) => v > 0)
    .map(([etat, v]) => ({ etat: /** @type {any} */ (etat), n: v }));
}
