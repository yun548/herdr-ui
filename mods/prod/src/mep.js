/**
 * Les mises en production et les fenêtres où l'on apprend ce qui est
 * « normal ». Pur : ni réseau ni Herdr. Les heures sont des millisecondes.
 */

export const MINUTE = 60_000;
export const HEURE = 60 * MINUTE;
export const JOUR = 24 * HEURE;

/** Combien de MEP précédentes prêtent l'heure qui les a suivies aux références. */
export const MEP_DE_REFERENCE = 5;

/**
 * La fin d'une MEP : la fin du job `jobFin` réussi (le dernier s'il a été relancé).
 * @param {{name: string, status: string, finished_at: string | null}[] | null} jobs
 * @param {string} jobFin
 * @returns {number | null}
 */
export function finDeMep(jobs, jobFin) {
  let fin = null;
  for (const j of jobs ?? []) {
    if (j?.name !== jobFin || j.status !== "success" || !j.finished_at) continue;
    const t = Date.parse(j.finished_at);
    if (Number.isFinite(t) && (fin === null || t > fin)) fin = t;
  }
  return fin;
}

/**
 * Les fenêtres de référence de la MEP finie à `mep` :
 *
 * - `avant` : l'heure avant la MEP, arrêtée à la plus ancienne MEP de cette
 *   heure s'il y en a (un correctif 20 min après une MEP ne doit pas apprendre
 *   comme « normales » les erreurs que la MEP a fait naître) ;
 * - `j7` : la même heure 7 jours plus tôt ;
 * - `mep1`… : l'heure après chacune des 5 MEP précédentes (hors celles de
 *   l'heure avant), coupée à la MEP suivante.
 *
 * @param {number} mep
 * @param {number[]} toutes  les fins de MEP connues du projet, `mep` comprise, dans n'importe quel ordre
 * @returns {{nom: string, debut: number, fin: number}[]}
 */
export function fenetresReference(mep, toutes) {
  const triees = [...new Set(toutes)].sort((a, b) => b - a);
  const precedentes = triees.filter((t) => t < mep);
  const chaine = precedentes.filter((t) => t > mep - HEURE);
  const finAvant = chaine.length ? Math.min(...chaine) : mep;

  const fenetres = [
    { nom: "avant", debut: mep - HEURE, fin: finAvant },
    { nom: "j7", debut: mep - 7 * JOUR, fin: mep - 7 * JOUR + HEURE },
  ];

  const anciennes = precedentes.filter((t) => t <= mep - HEURE).slice(0, MEP_DE_REFERENCE);
  anciennes.forEach((t, i) => {
    const suivante = triees.filter((x) => x > t).at(-1) ?? Infinity;
    fenetres.push({ nom: `mep${i + 1}`, debut: t, fin: Math.min(t + HEURE, suivante) });
  });
  return fenetres;
}
