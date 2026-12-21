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
