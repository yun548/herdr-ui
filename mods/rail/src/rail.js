/**
 * Ce que dit le rail : quel panneau est actif, quel badge porte chaque bouton.
 * Pur : ni Herdr ni couleurs, seulement des états.
 */

export const STACK = "principal";

/** Les quatre panneaux, de haut en bas ; `id` est l'enfant du stack `principal`. */
export const PANNEAUX = [
  { id: "agents", titre: "Agents", icone: "agents", touche: "⌘⌥1" },
  { id: "ci-body", titre: "CI", icone: "ci", touche: "⌘⌥2", etat: "ci.etat" },
  { id: "comptoir-body", titre: "Comptoir", icone: "comptoir", touche: "⌘⌥3", compte: "comptoir.compte" },
  { id: "tilt-body", titre: "Tilt", icone: "tilt", touche: "⌘⌥4", etat: "tilt.etat" },
];

const ETATS = ["blocked", "working", "done"];
/** Du plus urgent au moins urgent. */
const URGENCE = ["blocked", "done", "working"];

function trouve(noeud, id) {
  if (noeud?.id === id) return noeud;
  for (const enfant of noeud?.children ?? []) {
    const r = trouve(enfant, id);
    if (r) return r;
  }
  return null;
}

/** L'enfant affiché du stack `principal` d'après `layout()` ; le premier panneau à défaut. */
export function panneauActif(arbre, panneaux = PANNEAUX) {
  const actif = trouve(arbre, STACK)?.active;
  return panneaux.some((p) => p.id === actif) ? actif : panneaux[0].id;
}

/** LED d'une clé `etat` : rien pour « idle », absent ou inconnu. */
export function badgeEtat(etat) {
  return ETATS.includes(etat) ? { type: "led", etat } : null;
}

/** Pastille de compte : rien à 0, absent ou invalide ; « 99+ » au-delà. */
export function badgeCompte(brut) {
  if (typeof brut !== "number" || !Number.isFinite(brut) || brut <= 0) return null;
  const n = Math.floor(brut);
  if (n <= 0) return null;
  return { type: "pastille", compte: n, texte: n > 99 ? "99+" : String(n) };
}

/** La LED de l'agent le plus urgent (blocked > done > working) ; rien si tous sont au repos. */
export function badgeAgents(agents) {
  const etats = new Set((Array.isArray(agents) ? agents : []).map((a) => a?.status));
  const etat = URGENCE.find((e) => etats.has(e));
  return etat ? { type: "led", etat } : null;
}

/**
 * Le badge d'un panneau.
 * @param {{id: string, etat?: string, compte?: string}} panneau
 * @param {{ shared: (cle: string) => unknown, agents: () => unknown[] }} source
 */
export function badge(panneau, source) {
  if (panneau.id === "agents") return badgeAgents(source.agents());
  if (panneau.compte) return badgeCompte(source.shared(panneau.compte));
  if (panneau.etat) return badgeEtat(source.shared(panneau.etat));
  return null;
}
