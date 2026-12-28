/**
 * Le mètre segmenté de la bande : 20 cases, une par tranche de 5 %.
 * Pur : ni Herdr ni couleurs, seulement quelles cases s'allument.
 */

export const CASES = 20;

/** Seuil (en %) à partir duquel le mètre vire à l'alerte. */
export const SEUIL_ALERTE = 80;

/**
 * Cases allumées pour un pourcentage : round(pct/5), au moins une dès que
 * pct > 0 (une fenêtre entamée ne doit pas paraître vide), jamais plus de 20.
 * Sans relevé (null, NaN) ou à zéro : aucune.
 */
export function casesAllumees(pourcent) {
  if (typeof pourcent !== "number" || !Number.isFinite(pourcent) || pourcent <= 0) return 0;
  const n = Math.round(Math.min(100, pourcent) / (100 / CASES));
  return Math.max(1, Math.min(CASES, n));
}

/** Le mètre : une liste de 20 booléens (allumée ou non) et son alerte. */
export function metre(pourcent) {
  const allumees = casesAllumees(pourcent);
  return {
    cases: Array.from({ length: CASES }, (_, i) => i < allumees),
    alerte: typeof pourcent === "number" && pourcent >= SEUIL_ALERTE,
  };
}
