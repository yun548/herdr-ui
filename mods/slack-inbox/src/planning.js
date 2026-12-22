/**
 * Quelles conversations interroger à ce passage.
 *
 * Slack n'a pas d'appel qui dise « voici ce qui est non lu » : il faut sonder
 * chaque conversation, et Slack freine au-delà d'une cinquantaine d'appels par
 * minute. Avec des centaines de DM de groupe, la plupart dormants, on ne peut
 * pas tout relire toutes les 2 minutes. D'où :
 *
 * - chaudes (un message cette semaine, ou affichées) : à chaque passage ;
 * - dormantes : au plus toutes les 30 min, à tour de rôle ;
 * - jamais vues : en premier, les plus récemment touchées (`updated`) en tête ;
 * - un budget par passage, les moins récemment vérifiées d'abord.
 *
 * Un message dans une conversation dormante apparaît donc en 30 min au pire,
 * puis elle devient chaude.
 */

export const CHAUD_MS = 7 * 86_400_000;
export const FROID_MS = 30 * 60_000;
export const BUDGET = 45;

export function aSonder(convs, etat, maintenant = Date.now(), { budget = BUDGET } = {}) {
  const chaudes = [];
  const inconnues = [];
  const dues = [];
  for (const c of convs) {
    const e = etat[c.id];
    if (!e) inconnues.push(c);
    else if (e.enAttente || e.nonLu || maintenant - Number(e.activite ?? 0) * 1000 < CHAUD_MS) chaudes.push(c);
    else if (maintenant - (e.verifie ?? 0) >= FROID_MS) dues.push(c);
  }
  const verifie = (c) => etat[c.id]?.verifie ?? 0;
  chaudes.sort((a, b) => verifie(a) - verifie(b));
  inconnues.sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0));
  dues.sort((a, b) => verifie(a) - verifie(b));
  return [...chaudes, ...inconnues, ...dues].slice(0, budget);
}
