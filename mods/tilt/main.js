/**
 * Panneau Tilt, un des panneaux principaux (pile « principal », enfant
 * « tilt-body ») : l'environnement local de LokkiApp (`tilt up`) au thème de
 * Herdr. Ne montre que ce qui tourne, avec sa mémoire ; le reste se trouve par
 * « Activer… » (⌘K). Lance et arrête Tilt.
 *
 * Ce fichier ne contient que l'hôte et l'affichage : les règles vivent dans
 * src/tilt.js et src/memoire.js (couverts par `npm test`), Tilt, ps et Docker
 * dans releve.mjs. Spec : docs/superpowers/specs/2026-12-30-panneau-tilt-design.md.
 */

import { View, div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, ScrollHandle } from "gpui-base";
import { appHome, checking, exec, home, knownAgents, layout, nextCommand, readTextFile, run, setShared, shared, spaces, theme, window as win } from "herdr";

import {
  FAMILLES, PRINCIPAL, aRetenir, bornes, texteChoisi, argsLancement, cherche, duree, estErreur, etatGlobal, filtreErreurs, memoire,
  memoireAttendue, normalise, promptCorriger, puces, replieDocker, testsEnEchec, texteEtat, vuesSuivantes,
} from "./src/tilt.js";
import { pics } from "./src/memoire.js";

const MOD = "tilt";
/** Lu par le rail : blocked | working | done | idle. */
const PARTAGE_ETAT = "tilt.etat";
/** Posé par le rail sur ⌘K : un horodatage, ouvrir « Activer… ». */
const PARTAGE_PALETTE = "tilt.palette";
const STACK = "principal";
const ENFANT = "tilt-body";

const CADENCE_MS = 3_000;
const CADENCE_MEMOIRE_MS = 10_000;
/** Pression élevée : un relevé de mémoire sur trois. */
const RALENTI = 3;
/** Une suite qui attend ses serveurs abandonne au bout de 10 min. */
const ATTENTE_MAX_MS = 10 * 60_000;

/** Le petit texte gris : Fira Code, livrée dans mods/sheet-tree/fonts/. */
const MONO = "Fira Code";
/** Le texte de l'interface en 500 (Medium) ; le petit texte gris en Fira Code se remet à 400. */
const POIDS = 500;
const graisse = (el) => div().size_full().flex().flex_col().font_weight(POIDS).child(el);

const TITRES = { apps: "APPS", infra: "INFRA", docker: "INFRA", quality: "QUALITY" };

// ------------------------------------------------------------------------- hôte

const STOCKAGE = { vues: "tilt.vues", hier: "tilt.hier", pics: "tilt.pics" };
function lis(cle, defaut) {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(cle) ?? "null") ?? defaut;
  } catch {
    return defaut;
  }
}
function ecris(cle, valeur) {
  try {
    globalThis.localStorage?.setItem(cle, JSON.stringify(valeur));
  } catch {}
}

async function releve(args, timeout = 30_000) {
  const r = await exec("node", [`${appHome()}/mods/${MOD}/releve.mjs`, ...args.map(String)], { timeout });
  let sortie = null;
  try {
    sortie = JSON.parse(r.stdout);
  } catch {}
  if (r.code !== 0 || !sortie || sortie.erreur) {
    throw new Error(sortie?.erreur ?? ((r.stderr || "").trim() || `code ${r.code}`));
  }
  return sortie;
}

function trouve(noeud, id) {
  if (noeud?.id === id) return noeud;
  for (const enfant of noeud?.children ?? []) {
    const r = trouve(enfant, id);
    if (r) return r;
  }
  return null;
}

/** Le panneau Tilt est-il celui que montre la pile ? */
const affiche = () => trouve(layout(), STACK)?.active === ENFANT;

function teinte(couleur, alpha) {
  return /^#[0-9a-f]{6}$/i.test(couleur ?? "") ? `${couleur}${alpha}` : couleur;
}

/** Le voyant des autres mods : une alvéole de 12 px, la FORME de la marque dit l'état. */
function led(t, etat) {
  const alveole = h_flex().size(12).flex_none().rounded_full().bg("#0000004d").items_center().justify_center();
  if (etat === "blocked") return alveole.child(div().size(7).rounded(1).bg(t.blocked));
  if (etat === "working") return alveole.child(div().size(8).rounded_full().bg(t.working));
  if (etat === "done") return alveole.child(div().size(8).rounded_full().border(1.5).border_color(t.done));
  return alveole.child(div().size(5).rounded_full().bg(teinte(t.idle ?? t.dim, "80")));
}

const heure = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** « hier, de 15:28 à 18:40 » */
function quandSession(debut, fin, maintenant = Date.now()) {
  if (!debut || !fin) return null;
  const jour = (ms) => new Date(ms).toDateString();
  const hier = new Date(maintenant - 86_400_000).toDateString();
  const d = new Date(debut);
  const quand = jour(debut) === new Date(maintenant).toDateString() ? "aujourd'hui"
    : jour(debut) === hier ? "hier" : `le ${d.getDate()}/${d.getMonth() + 1}`;
  return `${quand}, de ${heure(debut)} à ${heure(fin)}`;
}

/** Un faux relevé pour `herdr-app check` : de quoi traverser tout le rendu. */
function exemple() {
  const maintenant = Date.now();
  const iso = (ms) => new Date(maintenant - ms).toISOString();
  const r = (name, labels, status) => ({ metadata: { name, labels: Object.fromEntries(labels.map((l) => [l, l])) }, status: { disableStatus: { state: "Enabled" }, ...status } });
  const pret = (n, l, port) => r(n, [l], { runtimeStatus: "ok", updateStatus: "not_applicable", buildHistory: [{ startTime: iso(4e5), finishTime: iso(3e5) }], endpointLinks: port ? [{ url: `http://localhost:${port}` }] : [] });
  return {
    tourne: true, pid: 1, debut: iso(42 * 60_000), db: "local", branche: "master",
    workspaces: { slots: { 1: { worktree: "/tmp/ws1", branch: "feat/LOK-1234-panier", label: "ws1", status: "ready" } } },
    attentes: { "e2e:rental-place": ["api", "rental-place"] },
    ressources: [
      pret("api", "apps.api", 5000), pret("api-worker", "apps.api"), pret("frontend", "apps.web", 3000),
      r("rental-place", ["apps.web"], { runtimeStatus: "pending", updateStatus: "in_progress", currentBuild: { startTime: iso(12_000) }, endpointLinks: [{ url: "http://localhost:3002" }] }),
      r("widget", ["apps.web"], { runtimeStatus: "none", updateStatus: "none", triggerMode: 3 }),
      pret("mongo", "infra.docker"), pret("redis", "infra.docker"),
      r("unit:api", ["quality.unit"], { runtimeStatus: "not_applicable", updateStatus: "error", triggerMode: 2, buildHistory: [{ startTime: iso(170_000), finishTime: iso(120_000), error: "exit status 1" }] }),
      r("e2e:rental-place", ["quality.e2e"], { runtimeStatus: "not_applicable", updateStatus: "none", triggerMode: 2 }),
      r("sdk:generate", ["commands.build"], { runtimeStatus: "not_applicable", updateStatus: "none", triggerMode: 2 }),
      pret("ws1:api", "ws1"),
    ],
    boutons: [
      { nom: "unit-api-filter", texte: "Run matching", ressource: "unit:api", global: false, confirmation: false, desactive: false, entrees: [{ nom: "FILTER", libelle: "Test files matching", genre: "texte", defaut: "", indice: "order", choix: [] }] },
      { nom: "db-switch", texte: "DB: local · click to switch the API to staging", ressource: null, global: true, confirmation: true, desactive: false, entrees: [] },
      { nom: "workspace-new", texte: "＋ Workspace", ressource: null, global: true, confirmation: false, desactive: false, entrees: [{ nom: "BRANCH", libelle: "Branch", genre: "texte", defaut: "", indice: "feat/LOK-1234-my-task", choix: [] }, { nom: "BASE", libelle: "Base", genre: "texte", defaut: "master", indice: "", choix: [] }] },
    ],
  };
}

// ------------------------------------------------------------------------- vue

export default class Tilt extends View {
  init(_props, cx) {
    this.config = { depot: `${home()}/Documents/LokkiApp`, port: 10350 };
    /** Le dernier relevé `etat`, ressources normalisées. */
    this.etat = null;
    this.erreur = null;
    this.message = null;
    this.memo = null;
    this.logs = null;
    /** Tests en échec lus dans les logs, par ressource. */
    this.echecs = {};
    this.ws = PRINCIPAL;
    this.sel = null;
    this.deplie = false;
    /** null : erreurs si la ressource est en échec, sinon tout. */
    this.filtre = null;
    /** Le bouton qui attend son second clic (confirmation). */
    this.confirme = null;
    /** Choix des boutons Tilt qui ne sont pas du texte (case, choix), par `bouton/entrée`. */
    this.valeurs = new Map();
    /** Les champs texte des boutons Tilt, par `bouton/entrée`. */
    this.champs = new Map();
    /** Les suites qui attendent leurs serveurs : nom → { deps, depuis }. */
    this.attentes = new Map();
    /** Allumées depuis le panneau, dans cette session Tilt. */
    this.allumes = new Set();
    this.formWs = false;
    this.choix = "defaut";
    this.palette = null;
    this.tick = 0;
    this.enVol = new Set();
    this.scroll = ScrollHandle.new();
    /** Lignes de logs choisies à la souris, `{ a, b }` dans les lignes affichées ; les logs ne bougent plus tant qu'il y en a. */
    this.lignesChoisies = null;
    this.glisse = false;
    this.focusLogs = cx.focus_handle();
    this.recherche = InputState.new({ placeholder: "Activer une ressource…" });
    this.recherche.on("change", (_e, cx) => {
      if (this.palette) this.palette.index = 0;
      cx.notify();
    });
    this.recherche.on("submit", (e, cx) => this.valideRecherche(Boolean(e?.secondary), cx));
    this.hier = lis(STOCKAGE.hier, null);
    this.pics = lis(STOCKAGE.pics, {});

    if (checking()) {
      this.applique(exemple());
      this.memo = { ressources: { api: 2.1 * 1024 ** 3, frontend: 1.4 * 1024 ** 3 }, total: 7.7 * 1024 ** 3, mac: { total: 16 * 1024 ** 3, utilisee: 13.1 * 1024 ** 3, pression: "normale" } };
      this.logs = { ressource: "unit:api", lignes: [" ❯ src/v2/checkout/cart-price.spec.ts (12 tests | 2 failed)", "   × computes the deposit", "      Tests  3 failed | 1281 passed (1284)"] };
      return;
    }

    this.relis(cx);
    cx.timer.every(CADENCE_MS, (cx) => {
      if (win()?.visible === false) return;
      this.relis(cx);
      if (affiche() && this.sel && this.etat?.tourne) this.relisLogs(cx);
    });
    cx.timer.every(CADENCE_MEMOIRE_MS, (cx) => {
      if (win()?.visible === false || !affiche() || !this.etat?.tourne) return;
      this.tick++;
      const presse = ["élevée", "critique"].includes(this.memo?.mac?.pression);
      if (presse && this.tick % RALENTI !== 0) return;
      this.relisMemoire(cx);
    });
    // ⌘K arrive au rail (toujours affiché, une commande de mod ne va qu'aux copies affichées) :
    // il montre ce panneau et pose `tilt.palette` ; on l'ouvre ici.
    this.demande = shared(PARTAGE_PALETTE) ?? 0;
    cx.timer.every(150, (cx) => {
      const d = shared(PARTAGE_PALETTE) ?? 0;
      if (d === this.demande) return;
      this.demande = d;
      if (this.etat?.tourne) this.ouvrePalette(cx);
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "activer") this.ouvrePalette(cx);
        cx.notify();
      }
    });
  }

  // ----------------------------------------------------------------------- relevés

  /** Une lecture à la fois par genre. */
  unSeul(genre, cx, travail) {
    if (this.enVol.has(genre)) return;
    this.enVol.add(genre);
    cx.spawn(async (cx) => {
      try {
        await travail(cx);
      } finally {
        this.enVol.delete(genre);
        cx.notify();
      }
    });
  }

  /** `~/.config/herdr-app/tilt.json`, relu à chaque relevé : un changement prend sans redémarrer. */
  async lisConfig() {
    const brut = await readTextFile(`${appHome()}/tilt.json`).catch(() => null);
    const c = { depot: `${home()}/Documents/LokkiApp`, port: 10350 };
    try {
      const lu = brut ? JSON.parse(brut) : {};
      if (lu.depot) c.depot = String(lu.depot).replace(/^~(?=\/)/, home());
      if (lu.port) c.port = Number(lu.port);
    } catch (e) {
      this.erreur = `tilt.json illisible : ${e?.message ?? e}`;
    }
    this.config = c;
  }

  relis(cx) {
    this.unSeul("etat", cx, async () => {
      await this.lisConfig();
      try {
        const partir = this.applique(await releve(["etat", this.config.port, this.config.depot]));
        if (this.erreur?.startsWith("Lecture")) this.erreur = null;
        for (const nom of partir) {
          try {
            await releve(["action", this.config.port, "trigger", nom]);
            this.message = { texte: `${nom} lancée : ses serveurs sont prêts` };
          } catch (e) {
            this.message = { texte: String(e?.message ?? e), erreur: true };
          }
        }
      } catch (e) {
        this.erreur = `Lecture de Tilt impossible : ${e?.message ?? e}`;
      }
    });
  }

  relisMemoire(cx) {
    this.unSeul("memoire", cx, async () => {
      try {
        this.memo = await releve(["memoire", this.config.port]);
        this.pics = pics(this.pics, this.memo.ressources);
        ecris(STOCKAGE.pics, this.pics);
      } catch {}
    });
  }

  relisLogs(cx) {
    const nom = this.sel;
    this.unSeul("logs", cx, async () => {
      try {
        const l = await releve(["logs", this.config.port, nom]);
        if (this.sel !== nom || this.lignesChoisies) return;
        const avant = this.logs?.ressource === nom ? this.logs.lignes.length : -1;
        this.logs = l;
        this.echecs[nom] = testsEnEchec(l.lignes);
        if (l.lignes.length !== avant) this.colleEnBas(avant < 0);
      } catch {}
    });
  }

  /** Suit la fin des logs, sauf si on est remonté les lire. */
  colleEnBas(force) {
    try {
      const y = this.scroll.offset().y;
      const bas = y + this.scroll.viewport_size().height >= this.scroll.content_size().height - 40;
      if (!force && !bas) return;
    } catch {}
    const n = this.lignesAffichees().length;
    if (n) this.scroll.scroll_to_item(n - 1);
  }

  /**
   * Normalise un relevé, tient à jour « vues », « Comme hier », les attentes et la LED du rail.
   * Rend les suites dont les serveurs viennent d'être prêts, à déclencher.
   */
  applique(e) {
    if (!e.tourne) {
      this.etat = { ...e, ressources: [] };
      this.allumes.clear();
      this.attentes.clear();
      setShared(PARTAGE_ETAT, "idle");
      return [];
    }
    const stock = lis(STOCKAGE.vues, { session: null, noms: [] });
    if (stock.session !== e.debut) this.allumes.clear();
    const vues = new Set([...(stock.session === e.debut ? stock.noms : []), ...this.allumes]);
    const ressources = e.ressources
      .slice()
      .sort((a, b) => (a.status?.order ?? 0) - (b.status?.order ?? 0))
      .map((r) => normalise(r, vues));
    for (const r of ressources) {
      const a = this.attentes.get(r.nom);
      if (a) r.attend = a.deps.filter((d) => ressources.find((x) => x.nom === d)?.runtime !== "ok");
    }
    ecris(STOCKAGE.vues, { session: e.debut, noms: [...vuesSuivantes(ressources)] });
    const noms = aRetenir(ressources);
    if (noms.length) {
      this.hier = {
        noms,
        apps: ressources.filter((r) => r.famille === "apps" && r.ws === PRINCIPAL).map((r) => r.nom),
        debut: Date.parse(e.debut) || null,
        fin: Date.now(),
      };
      ecris(STOCKAGE.hier, this.hier);
    }
    this.etat = { ...e, ressources };
    setShared(PARTAGE_ETAT, etatGlobal(true, ressources));
    const partir = this.avanceAttentes();
    this.preparesChamps();
    if (!this.puces().some((p) => p.id === this.ws)) this.ws = PRINCIPAL;
    const visibles = this.actives();
    const choisie = ressources.find((r) => r.nom === this.sel);
    if (!choisie || (!choisie.allumee && choisie.famille !== "commande")) {
      this.choisis((visibles.find((r) => r.etat === "blocked") ?? visibles[0])?.nom ?? null);
    }
    return partir;
  }

  /** Une suite dont les serveurs sont prêts part ; au bout de 10 min, on abandonne. */
  avanceAttentes() {
    const partir = [];
    for (const [nom, a] of this.attentes) {
      const r = this.ressource(nom);
      if (!r) continue;
      if (r.attend?.length === 0) {
        this.attentes.delete(nom);
        r.attend = undefined;
        partir.push(nom);
      } else if (Date.now() - a.depuis > ATTENTE_MAX_MS) {
        this.attentes.delete(nom);
        this.message = { texte: `${nom} : ${r.attend.join(", ")} toujours pas prêt, abandon`, erreur: true };
      }
    }
    return partir;
  }

  /** Un champ texte par entrée texte des boutons Tilt (créés hors du rendu). */
  preparesChamps() {
    for (const b of this.etat?.boutons ?? []) {
      for (const en of b.entrees) {
        const cle = `${b.nom}/${en.nom}`;
        if (en.genre === "texte" && !this.champs.has(cle)) {
          this.champs.set(cle, InputState.new({ placeholder: en.indice || en.libelle, value: en.defaut || "" }));
        }
      }
    }
  }

  // ----------------------------------------------------------------------- données

  ressource(nom) {
    return this.etat?.ressources?.find((r) => r.nom === nom) ?? null;
  }

  puces() {
    return puces(this.etat?.ressources ?? [], this.etat?.workspaces, this.etat?.branche);
  }

  /** Les allumées du workspace choisi, hors commandes et cachées. */
  actives() {
    return (this.etat?.ressources ?? []).filter((r) => r.ws === this.ws && r.allumee && !["cachee", "commande"].includes(r.famille));
  }

  commandes() {
    return (this.etat?.ressources ?? []).filter((r) => r.ws === this.ws && r.famille === "commande");
  }

  bouton(nom) {
    return this.etat?.boutons?.find((b) => b.nom === nom) ?? null;
  }

  lignesAffichees() {
    const r = this.ressource(this.sel);
    const lignes = this.logs?.ressource === this.sel ? this.logs.lignes : [];
    const erreurs = this.filtre ?? (r?.etat === "blocked" ? "erreurs" : "tout");
    return erreurs === "erreurs" ? filtreErreurs(lignes) : lignes.slice(-200);
  }

  memoireDe(nom) {
    return this.memo?.ressources?.[nom] ?? null;
  }

  // ----------------------------------------------------------------------- actions

  /** Lance une sous-commande de releve.mjs ; l'erreur s'affiche, on relit ensuite. */
  lance(args, cx, ok) {
    const fait = async (cx) => {
      try {
        await releve(args);
        if (ok) this.message = { texte: ok };
      } catch (e) {
        this.message = { texte: String(e?.message ?? e), erreur: true };
      }
      this.relis(cx);
      cx.notify();
    };
    cx.spawn(fait);
  }

  choisis(nom, cx) {
    if (this.sel === nom) return;
    this.sel = nom;
    this.filtre = null;
    this.confirme = null;
    this.lignesChoisies = null;
    if (cx && nom) this.relisLogs(cx);
  }

  relance(r, cx) {
    this.lance(["action", this.config.port, "trigger", r.nom], cx, `${r.nom} relancée`);
  }

  eteins(r, cx) {
    this.allumes.delete(r.nom);
    this.lance(["action", this.config.port, "disable", r.nom], cx, `${r.nom} éteinte`);
  }

  /**
   * Allume une ressource : `enable` si désactivée, puis `trigger` si elle ne démarre pas
   * seule. Une suite qui attend des serveurs les allume d'abord et part quand ils sont prêts.
   */
  active(r, selectionner, cx) {
    const port = this.config.port;
    const deps = (this.etat?.attentes?.[r.nom] ?? []).map((n) => this.ressource(n)).filter(Boolean);
    const aAllumer = [...deps.filter((d) => !(d.allumee && d.runtime === "ok")), r];
    for (const x of aAllumer) this.allumes.add(x.nom);
    if (selectionner) this.choisis(r.nom, cx);
    this.message = { texte: `${r.nom} s'allume…` };
    cx.spawn(async (cx) => {
      try {
        const desactivees = aAllumer.filter((x) => !x.activee).map((x) => x.nom);
        if (desactivees.length) {
          await releve(["action", port, "enable", ...desactivees]);
          await new Promise((ok) => setTimeout(ok, 1500));
        }
        const frais = await releve(["etat", port, this.config.depot]);
        this.applique(frais);
        const jamais = (nom) => this.ressource(nom)?.jamais;
        for (const d of aAllumer.slice(0, -1)) if (jamais(d.nom)) await releve(["action", port, "trigger", d.nom]);
        const attend = deps.filter((d) => this.ressource(d.nom)?.runtime !== "ok").map((d) => d.nom);
        if (attend.length) {
          this.attentes.set(r.nom, { deps: deps.map((d) => d.nom), depuis: Date.now() });
          this.message = { texte: `${r.nom} part quand ${attend.join(", ")} ${attend.length > 1 ? "sont prêts" : "est prêt"}` };
        } else if (jamais(r.nom) || (r.manuelle && !desactivees.includes(r.nom))) {
          await releve(["action", port, "trigger", r.nom]);
          this.message = { texte: `${r.nom} allumée` };
        } else {
          this.message = { texte: `${r.nom} allumée` };
        }
      } catch (e) {
        this.message = { texte: String(e?.message ?? e), erreur: true };
      }
      this.relis(cx);
      cx.notify();
    });
  }

  /** Clique un bouton Tilt ; second clic si confirmation demandée. */
  clique(b, cx) {
    if (b.desactive) return;
    if (b.confirmation && this.confirme !== b.nom) {
      this.confirme = b.nom;
      cx.notify();
      return;
    }
    this.confirme = null;
    const valeurs = {};
    for (const en of b.entrees) {
      const cle = `${b.nom}/${en.nom}`;
      valeurs[en.nom] = en.genre === "texte" ? this.champs.get(cle)?.value() ?? "" : this.valeurs.get(cle) ?? en.defaut;
    }
    if (b.nom === "workspace-new") this.formWs = false;
    this.lance(["bouton", this.config.port, b.nom, JSON.stringify(valeurs)], cx, `${b.texte.replace(/^[^\w]+/, "")} : lancé`);
  }

  /** La base de l'API : le bouton du Tiltfile s'il existe, sinon le fichier `.tilt-db`. */
  changeDb(cible, cx) {
    if (this.etat?.db === cible) return;
    if (cible === "staging" && this.confirme !== "db") {
      this.confirme = "db";
      cx.notify();
      return;
    }
    this.confirme = null;
    const b = this.bouton("db-switch");
    if (this.etat?.tourne && b) {
      if (b.desactive) return;
      this.lance(["bouton", this.config.port, b.nom, "{}"], cx, `API → ${cible}, Tilt recharge`);
    } else {
      this.lance(["db", this.config.depot, cible], cx, `API sur ${cible} au prochain lancement`);
    }
  }

  arrete(cx) {
    if (this.confirme !== "stop") {
      this.confirme = "stop";
      cx.notify();
      return;
    }
    this.confirme = null;
    this.lance(["stop", this.config.port], cx, "Tilt s'arrête");
  }

  /** Le space qui tient un dossier (ou le dépôt), sinon null. */
  espace(dossier) {
    const d = dossier.replace(/\/+$/, "");
    const nom = d.split("/").pop()?.toLowerCase();
    const ici = spaces().filter((s) => !s.machine);
    return ici.find((s) => s.folder?.replace(/\/+$/, "") === d) ?? ici.find((s) => s.named && s.name.toLowerCase() === nom) ?? null;
  }

  /** Un onglet terminal dans le space du dossier, sinon un nouveau space. */
  onglet(dossier, argv, nom, focus = true) {
    const e = this.espace(dossier);
    const lancement = { folder: dossier, argv, name: nom, focus };
    if (e) run("tab.new", { space: e.id, ...lancement });
    else run("space.new", { folder: dossier, argv, name: nom });
    return e;
  }

  demarre(cx) {
    const args = argsLancement(this.choix, this.hier?.noms ?? []);
    if (this.config.port !== 10350) args.push("--port", String(this.config.port));
    const e = this.onglet(this.config.depot, ["tilt", ...args], "tilt", false);
    this.message = { texte: `tilt ${args.join(" ").replace(/^up/, "up")} · onglet dans ${e?.name ?? "un nouveau space"}` };
    this.relis(cx);
  }

  logsComplets(r) {
    const args = ["tilt", "logs", "-f", r.nom];
    if (this.config.port !== 10350) args.push("--port", String(this.config.port));
    this.onglet(this.config.depot, args, `logs ${r.nom}`);
  }

  ouvre(url) {
    if (url) exec("open", [url]).catch(() => {});
  }

  corrige(r, cx) {
    const dossier = this.puces().find((p) => p.id === r.ws)?.dossier ?? this.config.depot;
    cx.spawn(async (cx) => {
      try {
        const [c, l] = await Promise.all([
          releve(["cmd", this.config.port, r.nom]).catch(() => ({})),
          this.logs?.ressource === r.nom ? this.logs : releve(["logs", this.config.port, r.nom]),
        ]);
        const installes = (await knownAgents()).filter((a) => a.installed);
        const agent = installes.find((a) => a.key === "claude") ?? installes[0];
        if (!agent) throw new Error("Aucun agent installé");
        const e = this.espace(dossier);
        const lancement = { folder: dossier, argv: agent.run, task: promptCorriger(r, c.commande, l.lignes) };
        if (e) run("tab.new", { space: e.id, ...lancement });
        else run("space.new", lancement);
        this.message = { texte: `${r.nom} confiée à Claude, ${e ? `onglet dans ${e.name}` : "nouveau space"}` };
      } catch (e) {
        this.message = { texte: String(e?.message ?? e), erreur: true };
      }
      cx.notify();
    });
  }

  // ----------------------------------------------------------------------- Activer…

  ouvrePalette(cx) {
    this.palette = { index: 0 };
    this.recherche.set_value("");
    this.recherche.focus();
    cx.notify();
  }

  fermePalette(cx) {
    this.palette = null;
    this.recherche.blur();
    cx.notify();
  }

  resultats() {
    return cherche(this.recherche.value(), this.etat?.ressources ?? [], this.ws).slice(0, 8);
  }

  valideRecherche(selectionner, cx) {
    const r = this.resultats()[this.palette?.index ?? 0];
    if (!r) return;
    this.fermePalette(cx);
    this.active(r, selectionner, cx);
  }

  touchePalette(e, cx) {
    const n = this.resultats().length;
    if (e.key === "escape") {
      this.fermePalette(cx);
    } else if (e.key === "down" && n) {
      this.palette.index = (this.palette.index + 1) % n;
    } else if (e.key === "up" && n) {
      this.palette.index = (this.palette.index - 1 + n) % n;
    } else {
      return;
    }
    cx.stop_propagation();
    cx.notify();
  }

  // ----------------------------------------------------------------------- rendu

  render(cx) {
    return graisse(this.vue(cx));
  }

  vue(_cx) {
    const t = theme();
    const e = this.etat;
    return v_flex().id("tilt").relative().size_full().min_h(0).bg(t.chrome).text_color(t.foreground).text_size(14)
      .child(this.entete(t))
      .child(!e ? this.attente(t) : e.tourne ? this.enMarche(t) : this.arretee(t))
      .when(Boolean(this.palette && e?.tourne), (el) => el.child(this.paletteVue(t)));
  }

  petit(t, texte, couleur) {
    return div().flex_none().text_size(11.5).text_color(couleur ?? t.dim).font_family(MONO).font_weight(400).child(texte);
  }

  /** 46 px : « Tilt », l'état, la mémoire, la base, Arrêter. */
  entete(t) {
    const e = this.etat;
    const m = this.memo?.mac ?? null;
    const enMarche = Boolean(e?.tourne);
    const depuis = enMarche && e.debut ? `en marche depuis ${duree((Date.now() - Date.parse(e.debut)) / 1000)}` : e ? "arrêté" : "";
    const msg = this.message ?? (this.erreur ? { texte: this.erreur, erreur: true } : null);
    const el = h_flex().flex_none().h(46).pl(44).pr(16).gap(14).items_center().border_b(1).border_color(t.border)
      .child(div().flex_none().text_size(16).font_semibold().child("Tilt"))
      .child(div().flex_none().text_size(12).text_color(t.dim).font_family(MONO).font_weight(400).child(`LokkiApp · ${depuis}`))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_family(MONO).font_weight(400)
        .text_color(msg?.erreur ? t.blocked : t.accent).child(msg?.texte ?? ""));
    if (enMarche && this.memo) {
      const part = m?.total ? Math.min(1, this.memo.total / m.total) : 0;
      const reste = m?.total && m.utilisee ? Math.max(0, Math.min(1, m.utilisee / m.total) - part) : 0;
      el.child(h_flex().flex_none().gap(8).items_center()
        .child(div().text_size(12).text_color(t.muted).child("Tilt + Docker"))
        .child(div().text_size(13).font_family(MONO).font_weight(400).child(memoire(this.memo.total)))
        .child(h_flex().w(110).h(6).rounded(3).bg(teinte(t.border, "99")).overflow_hidden()
          .child(div().h_full().bg(t.accent).w(`${Math.round(part * 100)}%`))
          .child(div().h_full().bg(teinte(t.muted, "66")).w(`${Math.round(reste * 100)}%`))));
    }
    if (m?.total) {
      const presse = ["élevée", "critique"].includes(m.pression);
      el.child(this.petit(t, `Mac ${m.utilisee ? memoire(m.utilisee).replace(" Go", "") : "?"} / ${Math.round(m.total / 1024 ** 3)} Go${m.pression ? ` · pression ${m.pression}` : ""}`, presse ? t.blocked : t.dim));
    }
    if (enMarche) {
      el.child(this.choixDb(t));
      el.child(this.boutonTexte(t, "tilt-arreter", this.confirme === "stop" ? "Confirmer l'arrêt" : "Arrêter",
        "SIGINT à Tilt, comme un Ctrl-C (les conteneurs restent)", (cx) => this.arrete(cx), this.confirme === "stop"));
    }
    return el;
  }

  choixDb(t) {
    const db = this.etat?.db ?? "local";
    const force = Boolean(this.bouton("db-switch")?.desactive);
    const seg = (cible, libelle) => {
      const actif = db === cible;
      const confirme = cible === "staging" && this.confirme === "db";
      return div().id(`tilt-db-${cible}`).h(22).px(9).flex().items_center()
        .text_size(11.5).font_family(MONO).font_weight(400)
        .bg(actif ? t.accent : confirme ? teinte(t.blocked, "33") : "#00000000")
        .text_color(actif ? t.chrome : confirme ? t.blocked : t.muted)
        .when(!actif && !force, (x) => x.cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.changeDb(cible, cx)))
        .tooltip(force ? "Forcé par --staging-db" : cible === "staging" ? "Données réelles, vrais e-mails : second clic pour confirmer" : "L'API sur le Mongo local")
        .child(confirme ? "confirmer staging" : libelle);
    };
    return h_flex().flex_none().rounded(4).border(1).border_color(t.input).overflow_hidden()
      .child(seg("local", "DB local")).child(seg("staging", "staging"));
  }

  boutonTexte(t, id, texte, infobulle, action, accent = false, plein = false) {
    return h_flex().id(id).flex_none().h(26).px(11).items_center().rounded(5)
      .border(1).border_color(accent ? t.accent : t.input)
      .bg(plein ? t.accent : "#00000000")
      .text_size(12.5).text_color(plein ? t.chrome : accent ? t.accent : t.foreground)
      .tooltip(infobulle).cursor_pointer().hover((s) => s.bg(plein ? t.accent : t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action(cx);
      })
      .child(texte);
  }

  icone(t, id, glyphe, infobulle, action) {
    return div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(4)
      .text_size(13).text_color(t.muted).tooltip(infobulle).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action(cx);
      })
      .child(glyphe);
  }

  attente(t) {
    return v_flex().flex_1().p(28).child(this.petit(t, this.erreur ?? "Lecture de Tilt…", this.erreur ? t.blocked : t.dim));
  }

  // ----------------------------------------------------------------------- Tilt arrêté

  arretee(t) {
    const h = this.hier;
    const session = quandSession(h?.debut, h?.fin);
    const attendue = memoireAttendue(h?.apps ?? [], this.pics);
    const extra = (h?.noms ?? []).filter((n) => !["api", "api-worker", "frontend"].includes(n));
    const options = [
      { id: "defaut", titre: "Par défaut", detail: "infra · API · frontend" },
      ...(h?.noms?.length ? [{ id: "hier", titre: "Comme hier", detail: extra.length ? `+ ${extra.slice(0, 3).join(" · ")}${extra.length > 3 ? ` · +${extra.length - 3}` : ""}` : "infra · API · frontend" }] : []),
      { id: "apps", titre: "Toutes les apps", detail: attendue ? `≈ ${memoire(attendue)}` : `${h?.apps?.length || "toutes les"} apps` },
    ];
    const args = argsLancement(this.choix, h?.noms ?? []);
    return v_flex().flex_1().min_h(0).items_center().justify_center().p(28)
      .child(v_flex().w(600).gap(22).px(30).py(28).rounded(10).bg(t.raised)
        .child(v_flex().gap(6)
          .child(div().text_size(20).font_semibold().child("Tilt ne tourne pas"))
          .child(div().text_size(12.5).text_color(t.muted).child(
            `${session ? `Dernière session : ${session}. ` : ""}Les conteneurs Docker restent : rien ne lance tilt down.`)))
        .child(v_flex().gap(8)
          .child(div().text_size(11.5).text_color(t.dim).child("Démarrer"))
          .child(h_flex().gap(6).children(options.map((o) => {
            const actif = this.choix === o.id;
            return v_flex().id(`tilt-choix-${o.id}`).gap(2).px(12).py(7).rounded(5)
              .border(actif ? 1.5 : 1).border_color(actif ? t.accent : t.input).cursor_pointer().hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => {
                this.choix = o.id;
                cx.notify();
              })
              .child(div().text_size(13).child(o.titre))
              .child(div().text_size(11).text_color(t.dim).font_family(MONO).font_weight(400).child(o.detail));
          }))))
        .child(h_flex().gap(12).items_center()
          .child(div().text_size(11.5).text_color(t.dim).child("API sur"))
          .child(this.choixDb(t)))
        .child(h_flex().gap(14).items_center()
          .child(this.boutonTexte(t, "tilt-lancer", "Lancer Tilt", "Un onglet tilt up dans le space LokkiApp", (cx) => this.demarre(cx), false, true))
          .child(this.petit(t, `tilt ${args.join(" ")}`)))
        .child(div().text_size(11.5).text_color(t.dim).child("Ouvre un onglet tilt up dans le space LokkiApp : la sortie brute de Tilt y reste lisible.")));
  }

  // ----------------------------------------------------------------------- Tilt en marche

  enMarche(t) {
    return v_flex().flex_1().min_h(0)
      .child(this.barre(t))
      .when(this.ws !== PRINCIPAL || this.formWs, (el) => el.child(this.barreWorkspace(t)))
      .child(h_flex().flex_1().min_h(0).items_start().gap(16).px(20).pt(12).pb(16)
        .child(this.liste(t))
        .child(this.detail(t)));
  }

  /** Les puces de workspace, ＋, le champ Activer… */
  barre(t) {
    const nouveau = this.bouton("workspace-new");
    return h_flex().flex_none().gap(6).items_center().px(20).pt(14)
      .children(this.puces().map((p) => {
        const actif = this.ws === p.id;
        return h_flex().id(`tilt-ws-${p.id}`).flex_none().h(28).px(10).gap(7).items_center().rounded(5)
          .border(actif ? 1.5 : 1).border_color(actif ? t.accent : t.input).cursor_pointer().hover((s) => s.bg(t.hover))
          .tooltip(p.dossier ?? this.config.depot)
          .on_click((_e, cx) => {
            this.ws = p.id;
            this.sel = null;
            this.lignesChoisies = null;
            const v = this.actives();
            this.choisis((v.find((r) => r.etat === "blocked") ?? v[0])?.nom ?? null, cx);
            cx.notify();
          })
          .child(led(t, p.etat))
          .child(div().text_size(12.5).text_color(actif ? t.foreground : t.muted).child(p.nom))
          .child(div().text_size(11.5).text_color(t.dim).font_family(MONO).font_weight(400)
            .child(p.statut !== "ready" ? p.statut : p.pause ? "en pause" : p.branche ?? ""));
      }))
      .when(Boolean(nouveau), (el) => el.child(this.icone(t, "tilt-ws-nouveau", "＋",
        nouveau.desactive ? nouveau.texte : "Nouveau workspace (une branche dans un worktree)",
        (cx) => {
          if (nouveau.desactive) return;
          this.formWs = !this.formWs;
          cx.notify();
        })))
      .child(div().flex_1())
      .child(h_flex().id("tilt-activer").w(340).h(28).px(10).gap(8).items_center().rounded(5)
        .border(1).border_color(t.input).bg(t.raised).cursor_pointer().hover((s) => s.border_color(t.accent))
        .on_click((_e, cx) => this.ouvrePalette(cx))
        .child(div().text_size(12.5).text_color(t.dim).child("⌕"))
        .child(div().flex_1().text_size(12.5).text_color(t.dim).child("Activer une ressource…"))
        .child(div().px(5).rounded(3).border(1).border_color(t.input).text_size(10.5).text_color(t.dim).font_family(MONO).font_weight(400).child("⌘K")));
  }

  /** Sous les puces : les boutons du workspace choisi, ou le formulaire « ＋ ». */
  barreWorkspace(t) {
    const el = h_flex().flex_none().gap(8).items_center().px(20).pt(10).flex_wrap();
    if (this.formWs) {
      const b = this.bouton("workspace-new");
      if (b) return el.child(this.boutonTilt(t, b, "Créer le workspace"));
    }
    const boutons = (this.etat?.boutons ?? []).filter((b) => b.ressource === `${this.ws}:workspace`);
    const dossier = this.puces().find((p) => p.id === this.ws)?.dossier;
    return el
      .child(this.petit(t, dossier ?? ""))
      .children(boutons.map((b) => this.boutonTilt(t, b)));
  }

  /** ACTIVES : apps, infra (docker replié), quality, puis la rangée COMMANDES. */
  liste(t) {
    const actives = this.actives();
    const total = actives.reduce((a, r) => a + (this.memoireDe(r.nom) ?? 0), 0);
    const tous = (this.etat?.ressources ?? []).filter((r) => r.ws === this.ws && !["cachee", "commande"].includes(r.famille));
    const haut = Math.max(1, ...actives.map((r) => this.memoireDe(r.nom) ?? 0));
    const corps = v_flex().gap(2);
    const titre = (texte) => div().pt(8).pb(2).text_size(10.5).text_color(t.dim).font_family(MONO).font_weight(400).child(texte);
    let precedent = null;
    for (const f of FAMILLES) {
      if (f === "docker") {
        const d = replieDocker(actives);
        if (!d) continue;
        if (precedent !== "INFRA") corps.child(titre("INFRA"));
        precedent = "INFRA";
        corps.child(this.ligneDocker(t, d));
        if (this.deplie) d.ressources.forEach((r) => corps.child(this.ligne(t, r, haut, true)));
        continue;
      }
      const siennes = actives.filter((r) => r.famille === f);
      if (!siennes.length) continue;
      if (precedent !== TITRES[f]) corps.child(titre(TITRES[f]));
      precedent = TITRES[f];
      siennes.forEach((r) => corps.child(this.ligne(t, r, haut)));
    }
    if (!actives.length) corps.child(div().py(10).text_size(12.5).text_color(t.dim).child("Rien d'allumé ici. ⌘K pour allumer une ressource."));
    const commandes = this.commandes();
    return v_flex().w(560).flex_none().h_full().min_h(0).px(14).py(12).rounded(8).bg(t.raised)
      .child(this.titreSection(t, "ACTIVES", `${actives.length} sur ${tous.length}${total ? ` · ${memoire(total)}` : ""}`))
      .child(v_flex().id("tilt-liste").flex_1().min_h(0).overflow_y_scrollbar().child(corps))
      .when(commandes.length > 0, (el) => el.child(v_flex().flex_none().gap(6).pt(10).border_t(1).border_color(t.border)
        .child(div().text_size(10.5).text_color(t.dim).font_family(MONO).font_weight(400).child("COMMANDES"))
        .child(h_flex().gap(6).flex_wrap().children(commandes.map((c) => {
          const tourne = c.etat === "working";
          return h_flex().id(`tilt-cmd-${c.nom}`).flex_none().h(24).px(8).gap(6).items_center().rounded(4)
            .border(this.sel === c.nom ? 1.5 : 1).border_color(this.sel === c.nom ? t.accent : t.input)
            .cursor_pointer().hover((s) => s.bg(t.hover))
            .tooltip(c.etat === "blocked" ? "Dernier lancement en échec" : `Lancer ${c.nom}`)
            .on_click((_e, cx) => {
              this.choisis(c.nom, cx);
              if (tourne) return;
              if (c.activee) this.relance(c, cx);
              else this.active(c, true, cx);
              cx.notify();
            })
            .child(c.etat === "idle" ? div().text_size(10).text_color(t.muted).child("▶") : led(t, c.etat))
            .child(div().text_size(11.5).font_family(MONO).font_weight(400).child(c.court));
        })))));
  }

  titreSection(t, libelle, detail) {
    return h_flex().flex_none().items_center().gap(8).pb(6)
      .child(div().flex_none().px(5).rounded(2).border(1).border_color(t.muted)
        .text_size(9.5).line_height("14px").font_semibold().text_color(t.foreground).child(libelle))
      .child(div().flex_1().h(1).bg(t.border))
      .when(Boolean(detail), (el) => el.child(this.petit(t, detail)));
  }

  ligne(t, r, haut, retrait = false) {
    const choisie = this.sel === r.nom;
    const o = this.memoireDe(r.nom);
    const texte = texteEtat(r, Date.now(), this.echecs[r.nom]);
    const couleur = r.etat === "blocked" ? t.blocked : r.etat === "working" ? t.working : t.muted;
    const test = r.famille === "quality";
    return h_flex().id(`tilt-r-${r.nom}`).flex_none().h(34).pl(retrait ? 22 : 8).pr(4).gap(10).items_center().rounded(6)
      .border(1.5).border_color(choisie ? t.accent : "#00000000").when(choisie, (el) => el.bg(teinte(t.accent, "14")))
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        this.choisis(r.nom, cx);
        cx.notify();
      })
      .child(led(t, r.etat))
      .child(div().w(150).flex_none().truncate().text_size(13).font_family(MONO).font_weight(400).child(r.court))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(couleur).child(texte))
      .when(!test, (el) => el.child(v_flex().w(80).flex_none().gap(3).items_end()
        .child(div().text_size(11.5).font_family(MONO).font_weight(400).child(o ? memoire(o) : ""))
        .child(div().w(80).h(3).rounded(2).bg(teinte(t.border, "99"))
          .child(div().h_full().rounded(2).bg(t.accent).w(`${o ? Math.max(2, Math.round((o / haut) * 100)) : 0}%`)))))
      .when(!test, (el) => el.child(div().id(`tilt-lien-${r.nom}`).w(46).flex_none().text_size(11.5).font_family(MONO).font_weight(400)
        .text_color(t.working).when(Boolean(r.lien), (x) => x.cursor_pointer().hover((s) => s.text_color(t.foreground))
          .tooltip(r.lien?.url ?? "").on_click((_e, cx) => {
            cx.stop_propagation();
            this.ouvre(r.lien.url);
          }))
        .child(r.lien?.port ?? "")))
      .child(this.icone(t, `tilt-relancer-${r.nom}`, test ? "▶" : "↻", test ? `Lancer ${r.nom}` : `Relancer ${r.nom}`, (cx) => this.relance(r, cx)))
      .child(this.icone(t, `tilt-eteindre-${r.nom}`, "⏻", `Éteindre ${r.nom} (tilt disable)`, (cx) => this.eteins(r, cx)));
  }

  ligneDocker(t, d) {
    const o = d.ressources.reduce((a, r) => a + (this.memoireDe(r.nom) ?? 0), 0);
    return h_flex().id("tilt-docker").flex_none().h(34).px(8).gap(10).items_center().rounded(6)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(d.ressources.map((r) => r.nom).join(" · "))
      .on_click((_e, cx) => {
        this.deplie = !this.deplie;
        cx.notify();
      })
      .child(led(t, d.etat))
      .child(div().w(150).flex_none().text_size(13).font_family(MONO).font_weight(400).child("docker"))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(d.etat === "blocked" ? t.blocked : t.muted).child(d.texte))
      .child(div().w(80).flex_none().text_size(11.5).font_family(MONO).font_weight(400).text_right().child(o ? memoire(o) : ""))
      .child(div().w(46).flex_none())
      .child(div().w(52).flex_none().text_size(12).text_color(t.muted).text_center().child(this.deplie ? "▾" : "▸"));
  }

  /** À droite : la ressource choisie, ses boutons, ses logs. */
  detail(t) {
    const r = this.ressource(this.sel);
    const boite = v_flex().flex_1().min_w(0).h_full().min_h(0).gap(12).px(16).py(14).rounded(8).bg(t.raised);
    if (!r) return boite.child(this.petit(t, "Choisis une ressource à gauche."));
    const d = r.dernier;
    const faits = [
      texteEtat(r, Date.now(), this.echecs[r.nom]),
      !r.serveur && d?.debut && d?.fin ? `en ${duree((d.fin - d.debut) / 1000)}` : null,
      r.manuelle ? "lancée à la main" : null,
    ].filter(Boolean).join(" · ");
    const boutons = (this.etat?.boutons ?? []).filter((b) => b.ressource === r.nom);
    const simples = boutons.filter((b) => !b.entrees.some((en) => en.genre !== "cache"));
    const aChamps = boutons.filter((b) => !simples.includes(b));
    const lignes = this.lignesAffichees();
    const erreurs = (this.filtre ?? (r.etat === "blocked" ? "erreurs" : "tout")) === "erreurs";
    const filtre = (id, libelle, actif) => div().id(`tilt-filtre-${id}`).h(20).px(7).flex().items_center().rounded(3)
      .border(actif ? 1.5 : 1).border_color(actif ? t.accent : t.input)
      .text_size(11).font_family(MONO).font_weight(400).text_color(actif ? t.foreground : t.muted)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        this.filtre = id;
        this.lignesChoisies = null;
        this.colleEnBas(true);
        cx.notify();
      })
      .child(libelle);
    return boite
      .child(h_flex().flex_none().items_start().gap(10)
        .child(div().pt(4).child(led(t, r.etat)))
        .child(v_flex().flex_1().min_w(0).gap(3)
          .child(div().truncate().text_size(17).font_family(MONO).font_weight(400).child(r.nom))
          .child(div().truncate().text_size(12.5).text_color(r.etat === "blocked" ? t.blocked : t.muted).child(faits)))
        .child(this.petit(t, r.labels.join(" "))))
      .child(h_flex().flex_none().gap(8).flex_wrap()
        .child(this.boutonTexte(t, "tilt-d-relancer", r.famille === "quality" || r.famille === "commande" ? "Lancer" : "Relancer",
          `tilt trigger ${r.nom}`, (cx) => this.relance(r, cx), false, true))
        .when(r.etat === "blocked", (el) => el.child(this.boutonTexte(t, "tilt-d-claude", "Corriger avec Claude",
          "Une session Claude dans le dossier du workspace, avec la commande et les dernières lignes", (cx) => this.corrige(r, cx))))
        .child(this.boutonTexte(t, "tilt-d-logs", "Logs complets", `tilt logs -f ${r.nom} dans un onglet`, () => this.logsComplets(r)))
        .when(Boolean(r.lien), (el) => el.child(this.boutonTexte(t, "tilt-d-ouvrir", `Ouvrir ${r.lien?.port ?? ""}`, r.lien?.url ?? "", () => this.ouvre(r.lien.url))))
        .children(simples.map((b) => this.boutonTilt(t, b))))
      .children(aChamps.map((b) => this.boutonTilt(t, b)))
      .child(this.titreSection(t, "DERNIÈRES LIGNES", null)
        .child(h_flex().gap(4).child(filtre("tout", "tout", !erreurs)).child(filtre("erreurs", "erreurs", erreurs))))
      .child(v_flex().id("tilt-logs").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .px(12).py(10).rounded(6).bg(t.background)
        .track_focus(this.focusLogs)
        .on_key_down((e, cx) => this.toucheLogs(e, lignes, cx))
        .on_mouse_down("left", (_e, cx) => {
          this.focusLogs.focus();
          if (!this.lignesChoisies) return;
          this.lignesChoisies = null;
          cx.notify();
        })
        .on_window_mouse_up("left", () => { this.glisse = false; })
        .children(lignes.length
          ? lignes.map((l, i) => this.ligneLog(t, l, i))
          : [div().text_size(12).font_family(MONO).font_weight(400).text_color(t.dim)
            .child(this.logs?.ressource === r.nom ? (erreurs ? "Aucune ligne d'erreur." : "Aucune ligne.") : "Lecture des logs…")]));
  }

  /**
   * Une ligne de logs. Clic : la choisit ; glisser : étend jusqu'à la ligne survolée ;
   * Maj+clic : étend depuis l'ancre. ⌘C copie, ⌘A prend tout, Échap annule (toucheLogs).
   */
  ligneLog(t, l, i) {
    const b = bornes(this.lignesChoisies);
    const prise = b && i >= b[0] && i <= b[1];
    return div().id(`tilt-ligne-${i}`).px(4).mx(-4).rounded(2).cursor_text()
      .text_size(12).line_height("18px").font_family(MONO).font_weight(400)
      .text_color(l === "…" ? t.dim : estErreur(l) ? t.blocked : prise ? t.foreground : t.muted)
      .when(prise, (el) => el.bg(teinte(t.accent, "38")))
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        this.focusLogs.focus();
        const a = e.modifiers?.shift && this.lignesChoisies ? this.lignesChoisies.a : i;
        this.lignesChoisies = { a, b: i };
        this.glisse = true;
        cx.notify();
      })
      .on_mouse_move((e, cx) => {
        if (!this.glisse || !this.lignesChoisies) return;
        if (e.pressed_button !== "left") {
          this.glisse = false;
          return;
        }
        if (this.lignesChoisies.b === i) return;
        this.lignesChoisies.b = i;
        cx.notify();
      })
      .child(l || " ");
  }

  toucheLogs(e, lignes, cx) {
    if (e.keystroke === "cmd-c" && this.lignesChoisies) {
      const texte = texteChoisi(lignes, this.lignesChoisies);
      cx.write_to_clipboard(texte);
      const n = texte.split("\n").length;
      this.message = { texte: `${n} ligne${n > 1 ? "s" : ""} copiée${n > 1 ? "s" : ""}` };
    } else if (e.keystroke === "cmd-a" && lignes.length) {
      this.lignesChoisies = { a: 0, b: lignes.length - 1 };
    } else if (e.keystroke === "escape" && this.lignesChoisies) {
      this.lignesChoisies = null;
      this.colleEnBas(true);
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  /** Un bouton du Tiltfile, avec ses champs ; second clic si confirmation. */
  boutonTilt(t, b, libelle) {
    const confirme = this.confirme === b.nom;
    const texte = confirme ? `Confirmer : ${b.texte}` : libelle ?? b.texte;
    const action = this.boutonTexte(t, `tilt-b-${b.nom}`, texte, b.desactive ? "Désactivé par le Tiltfile" : b.confirmation ? "Demande une confirmation" : b.texte,
      (cx) => this.clique(b, cx), confirme);
    const visibles = b.entrees.filter((en) => en.genre !== "cache");
    if (!visibles.length) return action;
    const ligne = h_flex().flex_none().gap(8).items_center().px(10).py(6).rounded(6).border(1).border_color(t.border)
      .child(div().flex_none().text_size(12.5).text_color(t.muted).child(libelle ? "" : b.texte));
    for (const en of visibles) {
      const cle = `${b.nom}/${en.nom}`;
      if (en.genre === "texte") {
        const champ = this.champs.get(cle);
        ligne.child(champ
          ? Input.new(champ).flex_1().min_w(120).h(26).px(8).rounded(4).border_1().border_color(t.input).bg(t.background)
            .text_size(12).font_family(MONO)
          : div().flex_1());
      } else if (en.genre === "case") {
        const v = (this.valeurs.get(cle) ?? en.defaut) === true;
        ligne.child(h_flex().id(`tilt-case-${cle}`).gap(6).items_center().cursor_pointer()
          .on_click((_e, cx) => {
            this.valeurs.set(cle, !v);
            cx.notify();
          })
          .child(div().size(14).rounded(3).border(1.5).border_color(v ? t.accent : t.input).bg(v ? t.accent : "#00000000"))
          .child(div().text_size(12).text_color(t.muted).child(en.libelle)));
      } else if (en.genre === "choix") {
        const v = this.valeurs.get(cle) ?? en.defaut;
        ligne.child(h_flex().gap(4).children(en.choix.map((c) => div().id(`tilt-choix-${cle}-${c}`).h(22).px(7).flex().items_center().rounded(3)
          .border(v === c ? 1.5 : 1).border_color(v === c ? t.accent : t.input).text_size(11.5)
          .cursor_pointer().on_click((_e, cx) => {
            this.valeurs.set(cle, c);
            cx.notify();
          })
          .child(c))));
      }
    }
    return ligne.child(action);
  }

  // ----------------------------------------------------------------------- Activer…

  paletteVue(t) {
    const res = this.resultats();
    const tous = cherche("", this.etat?.ressources ?? [], this.ws).length;
    const index = Math.min(this.palette.index, Math.max(0, res.length - 1));
    return div().id("tilt-palette-fond").absolute().top(0).left(0).size_full().bg("#00000066")
      .flex().flex_col().items_center().pt(90)
      .on_click((_e, cx) => this.fermePalette(cx))
      .child(v_flex().id("tilt-palette").w(640).rounded(10).border(1).border_color(t.input).bg(t.popover ?? t.raised)
        .overflow_hidden()
        .on_click((_e, cx) => cx.stop_propagation())
        .on_key_down((e, cx) => this.touchePalette(e, cx))
        .child(h_flex().flex_none().h(48).px(14).gap(10).items_center().border_b(1).border_color(t.border)
          .child(div().text_size(15).text_color(t.dim).child("⌕"))
          .child(Input.new(this.recherche).flex_1().h(30).text_size(15).border_0().bg("#00000000"))
          .child(this.petit(t, `${this.recherche.value().trim() ? res.length : tous} éteinte${tous > 1 ? "s" : ""}`)))
        .child(v_flex().p(6).gap(2)
          .children(res.length ? res.map((r, i) => this.resultat(t, r, i === index))
            : [div().px(10).py(12).text_size(12.5).text_color(t.dim).child("Aucune ressource éteinte ne correspond.")]))
        .child(h_flex().flex_none().gap(18).px(14).py(8).border_t(1).border_color(t.border)
          .text_size(11.5).text_color(t.dim)
          .child("↵ activer").child("⌘↵ activer et ouvrir").child("↑↓ choisir").child(div().flex_1()).child("Échap fermer")));
  }

  resultat(t, r, choisi) {
    const deps = (this.etat?.attentes?.[r.nom] ?? []).filter((n) => {
      const d = this.ressource(n);
      return d && !(d.allumee && d.runtime === "ok");
    });
    const pic = this.pics[r.nom];
    const famille = { apps: "app", quality: "test", infra: "infra", docker: "docker" }[r.famille] ?? r.famille;
    const ws = this.puces().find((p) => p.id === r.ws);
    const info = [
      famille,
      ws?.id === PRINCIPAL ? "principal" : `${r.ws}${ws?.branche ? ` · ${ws.branche}` : ""}`,
      pic ? `environ ${memoire(pic)}` : null,
      deps.length ? `allume aussi ${deps.join(", ")}, qu'il attend` : null,
    ].filter(Boolean).join(" · ");
    return h_flex().id(`tilt-res-${r.nom}`).flex_none().px(10).py(7).gap(12).items_center().rounded(7)
      .border(1.5).border_color(choisi ? t.accent : "#00000000").when(choisi, (el) => el.bg(teinte(t.accent, "14")))
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        this.fermePalette(cx);
        this.active(r, false, cx);
      })
      .child(led(t, "idle"))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(13.5).font_family(MONO).font_weight(400).child(r.nom))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(info)))
      .child(this.petit(t, r.lien?.port ?? ""))
      .child(div().w(70).text_size(11.5).text_right().text_color(choisi ? t.foreground : t.dim).child(choisi ? "↵ Activer" : ""));
  }
}
