/**
 * La session Claude d'une demande : un onglet nommé « Comptoir #N », lancé par
 * « Traiter avec Claude ». Tant que cet onglet existe dans Herdr, le bouton y
 * ramène au lieu d'en lancer un autre ; fermé, la demande est libre.
 */

/** Le nom de l'onglet d'une demande. */
export const nomOnglet = (id) => `Comptoir #${id}`;

/**
 * L'onglet de la demande parmi les spaces de cet ordinateur : d'abord celui
 * qu'on a vu naître (son id résiste à un renommage), sinon par son nom (après
 * un redémarrage de Herdr).
 * @param {{id:string, machine:string|null, tabs:{id:string, name:string}[]}[]} espaces
 * @param {number} id  le n° de la demande
 * @param {string|null|undefined} connu  l'id d'onglet retenu au lancement
 * @returns {{space:string, tab:string} | null}
 */
export function trouveSession(espaces, id, connu) {
  const ici = (espaces ?? []).filter((s) => !s.machine);
  if (connu) {
    for (const s of ici) if (s.tabs?.some((t) => t.id === connu)) return { space: s.id, tab: connu };
  }
  const nom = nomOnglet(id);
  for (const s of ici) {
    const t = s.tabs?.find((x) => x.name === nom);
    if (t) return { space: s.id, tab: t.id };
  }
  return null;
}

/** Les ids d'onglets de tous les spaces : pour repérer celui qui vient de naître. */
export const idsOnglets = (espaces) => new Set((espaces ?? []).flatMap((s) => (s.tabs ?? []).map((t) => t.id)));
