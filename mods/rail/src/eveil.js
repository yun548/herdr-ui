/**
 * Herdr ne lance le mod d'un bloc qu'au premier affichage : un panneau caché
 * dans un `stack` (CI, Comptoir, Tilt, les onglets Slack, Prod, Claukki…) ne
 * lit rien tant qu'on ne l'a pas ouvert, et son badge reste vide. Une fois
 * lancé, il continue de travailler même caché.
 *
 * Au démarrage, le rail (toujours affiché) montre donc une fois chaque enfant
 * caché de chaque stack, y compris les stacks imbriqués (la colonne de droite
 * vit dans le panneau Agents), puis remet chaque stack sur l'enfant qu'il
 * montrait.
 *
 * Pur : rend la suite des `layout.select` à jouer, dans l'ordre.
 *
 * @param {unknown} racine  l'arbre de `layout()`
 * @returns {{ stack: string, child: string }[]}
 */
export function planEveil(racine) {
  const pas = [];
  const visite = (noeud) => {
    if (!visible(noeud)) return;
    const enfants = (noeud.children ?? []).filter(visible);
    if (noeud.type !== "stack") {
      enfants.forEach(visite);
      return;
    }
    if (typeof noeud.id !== "string" || !enfants.length) return;
    const actif = enfants.find((e) => e.id === noeud.active) ?? enfants[0];
    // L'enfant affiché est déjà lancé ; seuls ses stacks imbriqués restent à parcourir.
    visite(actif);
    const caches = enfants.filter((e) => e !== actif && contientMod(e));
    for (const enfant of caches) {
      pas.push({ stack: noeud.id, child: enfant.id });
      visite(enfant);
    }
    if (caches.length) pas.push({ stack: noeud.id, child: actif.id });
  };
  visite(racine);
  return pas;
}

function visible(noeud) {
  return !!noeud && typeof noeud === "object" && typeof noeud.id === "string" && !noeud.hidden;
}

function contientMod(noeud) {
  if (!visible(noeud)) return false;
  if (typeof noeud.content?.mod === "string") return true;
  return (noeud.children ?? []).some(contientMod);
}
