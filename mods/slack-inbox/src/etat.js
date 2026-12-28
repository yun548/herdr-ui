/**
 * Ce que l'onglet Slack dit de l'état de chaque conversation et du panneau,
 * sans Herdr : le voyant d'une carte, le libellé du brouillon, le pied.
 * Couvert par `npm test`.
 */

/**
 * Le voyant d'une conversation : « blocked » (elle attend ta réponse) par
 * défaut, « working » pendant que Claude écrit son brouillon, « done » quand
 * un brouillon de Claude attend ta relecture. Seule la conversation ouverte
 * peut sortir de « blocked ».
 */
export function voyantConversation(canal, { ouverte, etat, propose }) {
  if (canal !== ouverte) return "blocked";
  if (etat === "brouillon") return "working";
  if (propose) return "done";
  return "blocked";
}

/** Le libellé du champ de réponse : « ecrit », « pret » ou « mien » (pas de brouillon de Claude). */
export function modeBrouillon({ etat, propose }) {
  if (etat === "brouillon") return "ecrit";
  if (propose) return "pret";
  return "mien";
}

/** Le pied du panneau : « 3 à répondre · 2 canaux » (canaux distincts du résumé ; absents tant qu'il n'y a pas de résumé). */
export function textePied(conversations, resume) {
  const n = conversations?.length ?? 0;
  const gauche = n ? `${n} à répondre` : "Rien à répondre";
  const canaux = new Set((resume?.sujets ?? []).map((s) => s.canal).filter(Boolean));
  if (!canaux.size) return gauche;
  return `${gauche} · ${canaux.size} ${canaux.size > 1 ? "canaux" : "canal"}`;
}

/** Le titre d'un canal privé arrive préfixé « 🔒 # » : on ne garde que le nom. */
export function nomAffiche(titre) {
  return String(titre ?? "").replace(/^🔒\s*#?\s*/u, "");
}
