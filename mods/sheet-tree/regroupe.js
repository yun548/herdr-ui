// Un dossier, un space : quand un space apparaît pour un dossier (ou un dépôt
// git) qui a déjà le sien, ses terminaux passent dans le space existant.
//
// Ce module ne fait que choisir : il ne lit pas Herdr et ne lance rien, pour se
// tester sans fenêtre. L'exécution est dans unspace.js.

const sansBarre = (p) => String(p ?? "").replace(/\/+$/, "");
const base = (p) => sansBarre(p).split("/").pop() ?? "";

// Le dossier d'un dépôt d'après son dossier git commun (`git rev-parse
// --git-common-dir`) : celui qui tient .git, ou un dépôt nu — son propre
// dossier, ou celui qui tient un `.bare` caché. Une worktree rend le même que
// son clone principal : c'est ce qui la range avec lui.
export function racineDepot(commun) {
  const c = sansBarre(commun);
  if (c.endsWith("/.git")) return c.slice(0, -5);
  if (c.endsWith("/.bare")) return c.slice(0, -6);
  return c;
}

// Ce qui identifie un space : son dépôt s'il est dans un dépôt git, sinon son
// dossier ; toujours sur sa machine. Un space du dossier personnel n'a pas
// d'identité : on peut en ouvrir plusieurs, c'est là que tombe un space créé
// sans dossier.
//   depots : dossier -> dossier git commun, null quand ce n'est pas un dépôt ;
//            un dossier absent n'a pas encore été regardé.
// Rend { cle }, { exempt: true } ou { inconnu: true }.
export function identite(space, depots, maison, { inconnuVautNul = false } = {}) {
  const machine = space.machine ?? null;
  const dossier = sansBarre(space.folder);
  if (!dossier || (!machine && dossier === sansBarre(maison))) return { exempt: true };
  if (!depots.has(dossier) && !machine && !inconnuVautNul) return { inconnu: true };
  const commun = depots.get(dossier);
  return { cle: JSON.stringify([machine, commun ? racineDepot(commun) : dossier]) };
}

// Le space où replier `nouveau`, parmi les `anciens` (ceux qui étaient déjà là).
// Rend { space }, { attendre: true } quand un git manque encore pour trancher,
// ou null : rien à replier, le nouveau space reste.
//
// Entre plusieurs anciens du même dépôt, par ordre de préférence :
//   1. le même dossier, sous le nom de ce dossier (pas renommé, ou renommé pareil) ;
//   2. un space renommé du nom du dépôt ;
//   3. le même dossier, renommé autrement ;
//   4. le dossier du dépôt lui-même ;
//   5. un autre dossier du dépôt (une worktree, un sous-dossier).
// À rang égal, le premier de la liste.
export function cible(nouveau, anciens, depots, maison, options = {}) {
  const sienne = identite(nouveau, depots, maison, options);
  if (sienne.exempt) return null;

  const dossier = sansBarre(nouveau.folder);
  const machine = nouveau.machine ?? null;
  const memeDossier = (s) => (s.machine ?? null) === machine && sansBarre(s.folder) === dossier;
  const nomDe = (s) => String(s.name ?? "").toLowerCase();

  let depot = null;
  let racine = null;
  if (sienne.cle) {
    [, racine] = JSON.parse(sienne.cle);
    depot = base(racine).toLowerCase();
  }

  const rang = (s) => {
    const exact = memeDossier(s);
    if (exact && (!s.named || nomDe(s) === base(dossier).toLowerCase())) return 1;
    if (s.named && depot && nomDe(s) === depot) return 2;
    if (exact) return 3;
    if (racine && sansBarre(s.folder) === racine) return 4;
    return 5;
  };

  let manque = false;
  let meilleur = null;
  let meilleurRang = Infinity;
  for (const s of anciens) {
    if (s.id === nouveau.id) continue;
    let pareil = memeDossier(s);
    if (!pareil && sienne.cle) {
      const autre = identite(s, depots, maison, options);
      if (autre.inconnu) manque = true;
      pareil = autre.cle === sienne.cle;
    }
    if (!pareil) continue;
    const r = rang(s);
    if (r < meilleurRang) { meilleur = s; meilleurRang = r; }
  }

  // Le même dossier suffit à trancher sans attendre git : rien ne battra le rang 1.
  if (meilleurRang === 1) return { space: meilleur };
  if (sienne.inconnu || manque) return { attendre: true };
  return meilleur ? { space: meilleur } : null;
}
