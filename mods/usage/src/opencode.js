/**
 * Les limites OpenCode Go (le forfait qu'Hermes utilise), mises dans la même
 * forme que le relevé Claude : `bande()` les affiche sans rien savoir d'OpenCode.
 * Rien ici ne connaît Herdr, le disque ni le réseau : tout entre en argument.
 */

/** Les trois fenêtres d'OpenCode Go, dans l'ordre, et leur nom à l'écran. */
export const FENETRES_GO = [
  { cle: "rolling", titre: "Fenêtre 5 h" },
  { cle: "weekly", titre: "Semaine" },
  { cle: "monthly", titre: "Mois" },
];

/**
 * Relevé depuis la réponse de `GET https://opencode.ai/zen/go/v1/usage` :
 * `{ usage: { rolling|weekly|monthly: { status, percent, resetsAt } } }`.
 * Une fenêtre bloquée (`status` ≠ "ok") compte pour 100 % : c'est ce qu'elle vaut
 * pour la personne, quel que soit le chiffre envoyé.
 */
export function readingFromOpencode(reponse, atMs) {
  const usage = reponse?.usage;
  if (!usage) return null;

  const jauges = [];
  for (const { cle, titre } of FENETRES_GO) {
    const fenetre = usage[cle];
    if (!fenetre || typeof fenetre.percent !== "number") continue;
    jauges.push({
      cle,
      titre,
      pourcent: fenetre.status && fenetre.status !== "ok" ? 100 : fenetre.percent,
      remiseA: fenetre.resetsAt,
    });
  }

  return jauges.length > 0 ? { at: atMs, jauges, session: null } : null;
}

/** La clé d'API dans un fichier .env (celui d'Hermes) : `OPENCODE_GO_API_KEY=…`. */
export function cleDansEnv(texte) {
  for (const ligne of String(texte ?? "").split("\n")) {
    const m = ligne.match(/^\s*(?:export\s+)?OPENCODE_GO_API_KEY\s*=\s*(.*)$/);
    if (!m) continue;
    const valeur = m[1].trim().replace(/^(['"])(.*)\1$/, "$2");
    if (valeur) return valeur;
  }
  return null;
}
