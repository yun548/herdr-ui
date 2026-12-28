/**
 * Un `stack` ne lance le mod d'un enfant qu'au premier affichage : un onglet
 * jamais ouvert ne lit rien (pas de pipelines, pas de Slack, pas de prod) et
 * son compteur reste vide. Au démarrage, la barre montre donc une fois chaque
 * onglet caché, puis revient à celui qui était affiché. Une fois lancé, un
 * onglet continue de travailler même caché.
 *
 * Pur : rend la suite des enfants à montrer, dans l'ordre.
 *
 * @param {{ id: string }[]} onglets
 * @param {string | null | undefined} actif  l'enfant affiché au démarrage
 * @returns {string[]}  les onglets cachés, puis l'actif ; vide s'il n'y a rien à éveiller
 */
export function aEveiller(onglets, actif) {
  const ids = onglets.map((o) => o?.id).filter((id) => typeof id === "string" && id);
  const retour = actif && ids.includes(actif) ? actif : ids[0];
  const caches = ids.filter((id) => id !== retour);
  return caches.length ? [...caches, retour] : [];
}
