/**
 * La configuration propre à chaque personne : quels projets GitLab suivre, et
 * où vivent ses clones. Rien de tout cela n'est dans le dépôt, qui se partage :
 * le fichier vit dans le dossier de Herdr, hors du mod.
 *
 * L'identifiant GitLab n'y figure pas : il se lit sur le compte connecté à
 * `glab` (voir fetchUsername dans gitlab.js).
 */

/** Chemin du fichier, relatif au dossier de l'app (`appHome()`). */
export const CONFIG_FICHIER = 'pipelines.json';

/** Ce qu'on propose d'écrire quand le fichier manque. */
export const CONFIG_EXEMPLE = `{
  "projets": ["mon-groupe/mon-projet"],
  "depots": "~/Documents"
}`;

/**
 * @typedef {object} Config
 * @property {string[]} projets Chemins GitLab `groupe/projet` dont on suit les pipelines.
 * @property {string} depots Dossier absolu où sont clonés ces projets, sous leur nom.
 */

/**
 * @param {string} raison
 * @returns {Error}
 */
function erreur(raison) {
  return new Error(
    `~/.config/herdr-app/${CONFIG_FICHIER} : ${raison}. Exemple :\n${CONFIG_EXEMPLE}`,
  );
}

/**
 * Lit et valide le fichier de configuration.
 *
 * @param {string | null} texte Contenu du fichier, null s'il n'existe pas.
 * @param {string} home Dossier personnel, pour développer `~`.
 * @returns {Config}
 */
export function lireConfig(texte, home) {
  if (texte == null) throw erreur('fichier absent, crée-le');

  let brut;
  try {
    brut = JSON.parse(texte);
  } catch {
    throw erreur('JSON illisible');
  }

  const liste = brut?.projets;
  if (!Array.isArray(liste) || liste.length === 0 || liste.some((p) => typeof p !== 'string')) {
    throw erreur('« projets » doit lister au moins un projet GitLab');
  }
  const projets = liste.map((p) => p.trim());
  const fautif = projets.find((p) => !/^[^/\s]+(\/[^/\s]+)+$/.test(p));
  if (fautif !== undefined) {
    throw erreur(`« ${fautif} » n'est pas un chemin GitLab groupe/projet`);
  }

  const maison = home.replace(/\/$/, '');
  let depots = `${maison}/Documents`;
  if (brut.depots !== undefined) {
    const d = typeof brut.depots === 'string' ? brut.depots.trim() : '';
    if (d === '~' || d.startsWith('~/')) depots = maison + d.slice(1);
    else if (d.startsWith('/')) depots = d;
    else throw erreur('« depots » doit être un chemin absolu ou commencer par ~');
    depots = depots.replace(/\/+$/, '') || '/';
  }

  return { projets, depots };
}
