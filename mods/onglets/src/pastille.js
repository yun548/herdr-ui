/**
 * Ce que la barre d'onglets dit à côté du titre : rien, ou une LED et un
 * nombre. Pur : ni Herdr ni couleurs, seulement des états.
 */

export const ETATS = ["blocked", "working", "done", "idle"];

/**
 * @param {{vif?: boolean}} onglet
 * @param {unknown} brut  valeur de la clé `compte`
 * @param {unknown} etat  valeur de la clé `etat` (onglet non vif)
 * @returns {{ etat: string, compte: number, vif: boolean } | null}
 *   null quand il n'y a rien à montrer (compte nul, absent ou invalide).
 */
export function pastille(onglet, brut, etat) {
  const n = typeof brut === "number" && Number.isFinite(brut) ? brut : null;
  if (!n || n <= 0) return null;
  if (onglet?.vif) return { etat: "blocked", compte: n, vif: true };
  return { etat: ETATS.includes(etat) ? etat : "idle", compte: n, vif: false };
}
