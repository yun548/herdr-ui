/**
 * Où atterrit un fichier choisi dans l'explorateur. Pure : pas de disque ici.
 */

/**
 * Le chemin de la copie à déposer, ou null si la sélection n'est pas un
 * fichier. On garde le nom tel quel — c'est sous ce nom que la personne le
 * reconnaîtra, espaces et accents compris.
 */
export function depotDe(choisi, dossier) {
  const nom = (choisi ?? "").split("/").pop();
  return nom ? `${dossier}/${nom}` : null;
}

/** Ce que le Finder échappe quand on glisse un fichier dans un terminal. */
const A_ECHAPPER = /[\s'"()&;$`\\!*?#<>|{}[\]]/g;

/**
 * Le texte envoyé à la session : les chemins, échappés comme un glisser-déposer,
 * pour que Claude Code reconnaisse une image et la joigne.
 */
export function messageDe(chemins) {
  return chemins.map((c) => c.replace(A_ECHAPPER, (x) => `\\${x}`)).join(" ");
}

/**
 * La session à qui envoyer : le terminal qui avait le focus à l'ouverture du
 * dialogue, nommé comme son pane, sinon son onglet. null sans terminal.
 */
export function cibleDe(focus, agents) {
  const terminal = focus?.terminal;
  if (!terminal) return null;
  const agent = (agents ?? []).find((a) => a.address === terminal);
  return { terminal, nom: agent?.pane_name || agent?.tab_name || "la session en cours" };
}
