// Un dossier, un space — l'exécution. regroupe.js choisit, ce module agit :
//   - Regroupeur : un space qui apparaît pour un dossier ou un dépôt qui a déjà
//     le sien y est replié. Chacun de ses terminaux devient un onglet du space
//     existant, sans être relancé, puis le doublon disparaît. Les spaces déjà
//     ouverts au chargement ne sont jamais touchés, même s'ils font doublon.
//   - nouveauSpace : le bouton « New space » demande le dossier, et montre son
//     space s'il en a déjà un au lieu d'en créer un second.
//
// Il n'existe pas de commande pour déplacer un onglet d'un space à un autre :
// on gare le terminal (terminal.park, il tourne toujours, sans volet), puis on
// lui redonne un onglet (terminal.keep) dans le space affiché, qui est la cible.
// Garer le dernier terminal d'un space ferme ce space.

import { exec, home, machines, panes, pickFolder, run, spaces } from "herdr";
import { cible } from "./regroupe.js";

const sansBarre = (p) => String(p ?? "").replace(/\/+$/, "");
// Combien attendre git avant de traiter un dossier comme hors dépôt (une
// machine lente, un dossier effacé), et combien attendre un terminal garé.
const PATIENCE_GIT = 5000;
const PATIENCE_TERMINAL = 10000;

// Le dossier git commun d'un dossier de cette machine, null s'il n'est pas dans
// un dépôt (ou n'existe plus).
async function depotDe(dossier) {
  try {
    const r = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: dossier, timeout: 4000 });
    return r.code === 0 ? r.stdout.trim() || null : null;
  } catch {
    return null;
  }
}

// Les dossiers locaux des spaces, regardés une fois chacun : un dossier ne
// change pas de dépôt.
class Depots {
  constructor() {
    this.connus = new Map();
    this.enCours = new Set();
  }

  demander(liste) {
    for (const s of liste) {
      const d = sansBarre(s.folder);
      if (!d || s.machine || this.connus.has(d) || this.enCours.has(d)) continue;
      this.enCours.add(d);
      depotDe(d).then((commun) => {
        this.connus.set(d, commun);
        this.enCours.delete(d);
      });
    }
  }

  async tous(liste) {
    this.demander(liste);
    await Promise.all([...new Set(liste.map((s) => sansBarre(s.folder)))].filter((d) => d && !this.connus.has(d))
      .map(async (d) => this.connus.set(d, await depotDe(d))));
    return this.connus;
  }
}

const depots = new Depots();

export class Regroupeur {
  constructor(cx) {
    // Ce qui est là au chargement reste tel quel : seuls les nouveaux se replient.
    // Au démarrage de Herdr, la liste des spaces arrive après le mod : on ne la
    // prend qu'une fois la mise en page de chaque machine lue, sinon tous les
    // spaces passeraient pour nouveaux et se replieraient les uns dans les autres.
    this.anciens = new Set();
    this.pretes = new Set(); // machines dont la liste de spaces a été lue
    this.nes = {}; // space -> quand on l'a vu apparaître
    this.traites = new Set(); // spaces repliés (ils disparaissent) ou laissés en place
    this.aGarder = []; // { terminal, cible, nom, depuis } : garés, en attente d'un onglet
    this.aRenommer = []; // { terminal, nom, depuis } : onglet donné, à renommer
    cx.timer.every(250, () => this.tick());
  }

  tick() {
    const sp = spaces();
    const ps = panes();
    this.avancer(sp, ps);

    for (const m of machines()) {
      if (m.layout !== "ready" || this.pretes.has(m.name)) continue;
      this.pretes.add(m.name);
      for (const s of sp) if ((s.machine ?? null) === m.name) this.anciens.add(s.id);
    }

    const nouveaux = sp.filter((s) => this.pretes.has(s.machine ?? null)
      && !this.anciens.has(s.id) && !this.traites.has(s.id));
    if (!nouveaux.length) return;

    const anciens = sp.filter((s) => this.anciens.has(s.id));
    depots.demander([...nouveaux, ...anciens]);
    const now = Date.now();
    for (const s of nouveaux) {
      this.nes[s.id] ??= now;
      const r = cible(s, anciens, depots.connus, home(), { inconnuVautNul: now - this.nes[s.id] > PATIENCE_GIT });
      if (r?.attendre) continue;
      this.traites.add(s.id);
      delete this.nes[s.id];
      if (r?.space) this.replier(s, r.space, ps);
      else {
        // Il reste : il devient le space de son dossier pour les suivants.
        this.anciens.add(s.id);
        anciens.push(s);
      }
    }
  }

  replier(source, dest, ps) {
    const onglets = new Map((source.tabs ?? []).map((t) => [t.id, t]));
    const terminaux = ps.filter((p) => p.terminal && onglets.has(p.tab));
    if (!terminaux.length) return;
    const depuis = Date.now();
    run("space.select", { id: dest.id });
    for (const p of terminaux) {
      const onglet = onglets.get(p.tab);
      run("terminal.park", { terminal: p.terminal });
      // Un onglet nommé garde son nom ; sinon "" : il prend son numéro, au lieu
      // de l'adresse du terminal que terminal.keep lui donnerait.
      this.aGarder.push({ terminal: p.terminal, cible: dest.id, nom: onglet?.named ? onglet.name : "", depuis });
    }
  }

  // Garer et redonner un onglet ne sont pas immédiats : chaque étape attend
  // que la précédente se voie dans panes().
  avancer(sp, ps) {
    if (!this.aGarder.length && !this.aRenommer.length) return;
    const now = Date.now();
    const volet = new Map(ps.filter((p) => p.terminal).map((p) => [p.terminal, p]));
    const existe = new Set(sp.map((s) => s.id));

    this.aGarder = this.aGarder.filter((g) => {
      if (now - g.depuis > PATIENCE_TERMINAL || !existe.has(g.cible)) return false;
      if (volet.has(g.terminal)) return true; // pas encore garé
      run("space.select", { id: g.cible });
      run("terminal.keep", { terminal: g.terminal, place: "tab" });
      this.aRenommer.push({ terminal: g.terminal, nom: g.nom, depuis: now });
      return false;
    });

    this.aRenommer = this.aRenommer.filter((r) => {
      if (now - r.depuis > PATIENCE_TERMINAL) return false;
      const p = volet.get(r.terminal);
      if (!p) return true;
      run("tab.rename", { id: p.tab, name: r.nom });
      return false;
    });
  }
}

// « New space » : le dossier d'abord. S'il a déjà son space (ou son dépôt),
// c'est celui-là qui s'affiche. Le dossier personnel est exempt, comme dans le
// repli : on peut y ouvrir plusieurs spaces.
export async function nouveauSpace() {
  const dossier = await pickFolder({ prompt: "Ouvrir le space" });
  if (!dossier) return;
  const sp = spaces();
  const nouveau = { id: "", name: "", named: false, folder: dossier, machine: null };
  const connus = await depots.tous([nouveau, ...sp.filter((s) => !s.machine)]);
  const r = cible(nouveau, sp, connus, home(), { inconnuVautNul: true });
  if (r?.space) run("space.select", { id: r.space.id });
  else run("space.new", { folder: dossier, machine: "" });
}
