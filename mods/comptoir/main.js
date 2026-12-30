/**
 * Panneau Comptoir : le tableau de bord des demandes du « Comptoir des
 * demandes » de Lokki, lues dans la base Notion « Backlog Comptoir ». Un
 * panneau principal plein écran (mod.json : place "none", posé par la mise en
 * page `pilotage` dans le stack `principal`).
 *
 * De haut en bas : l'en-tête avec le filtre par affectation, quatre chiffres,
 * puis « À traiter » (les ouvertes sauf « vue pas priorisée », priorité puis ancienneté, et de quoi les
 * confier à Claude dans le space LokkiApp) à gauche, « Par semaine » et
 * « Ouvertes » à droite.
 *
 * Ce fichier ne contient que l'hôte et l'affichage : les règles vivent dans
 * src/ (couvert par `npm test`), le réseau dans releve.mjs.
 */

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, knownAgents, run, setShared, spaces, theme, window as win } from "herdr";

import {
  JOURS_VIEUX, SEMAINES, ageCourt, ageJours, chiffres, comptes, estATraiter, estImportantePasPrise, filtre, formatDelai,
  parSemaine, personnes, promptDemande, trie,
} from "./src/demandes.js";
import { nomOnglet, trouveSession } from "./src/session.js";

const MOD = "comptoir";
/** Le stack des panneaux principaux et l'enfant du panneau Agents (layout/ancrer-panneaux.py). */
const STACK = "principal";
const PANNEAU_AGENTS = "agents";
/** Au-delà, un lancement dont l'onglet n'est jamais apparu ne bloque plus le bouton. */
const DELAI_LANCEMENT_MS = 15_000;
/** Le compteur que lit le rail : importantes ou critiques pas encore prises en charge. */
const PARTAGE_COMPTE = "comptoir.compte";
/** Un relevé toutes les 3 min tant que Herdr est visible. */
const CADENCE_MS = 3 * 60_000;
const DELAI_RELEVE_MS = 90_000;

/** Le corail des alertes (même rouge que Pipelines, Prod et Claukki). */
/** La longueur du début de description montré sous la demande choisie. */
const EXTRAIT = 320;
const ROUGE = "#f2655f";
const ORANGE = "#f0a050";
const JAUNE = "#e5c24a";
/** Le petit texte gris : Fira Code, livrée dans mods/sheet-tree/fonts/. */
const MONO = "Fira Code";
/** Le texte de l'interface en 500 (Medium) ; le petit texte gris en Fira Code se remet à 400. */
const POIDS = 500;
const graisse = (el) => div().size_full().flex().flex_col().font_weight(POIDS).child(el);

const AIDE_OAUTH = [
  "Le panneau lit la base Notion « Backlog Comptoir ». Connexion OAuth (recommandée) :",
  "1. notion.so/my-integrations → nouvelle intégration, type « Publique ».",
  "   URL de redirection : http://localhost:8723/notion/callback",
  "   Droits : lecture du contenu, lecture des utilisateurs (avec email).",
  "2. Range le client ID et le client secret dans le trousseau (chaque commande te le demande) :",
  "    security add-generic-password -U -a herdr -s herdr-notion-client-id -w",
  "    security add-generic-password -U -a herdr -s herdr-notion-client-secret -w",
  "3. Clique sur « Connecter Notion », autorise dans le navigateur et coche la base Backlog Comptoir.",
];

const AIDE_JETON = [
  "Sinon, avec une intégration interne (si tu en as le droit) :",
  "1. Crée l'intégration sur notion.so/my-integrations (type interne, droit de lecture).",
  "2. Ouvre la base Backlog Comptoir → ••• → Connexions → ajoute l'intégration.",
  "3. Range le jeton dans le trousseau :",
  "    security add-generic-password -U -a herdr -s herdr-notion -w",
  "Autre base, « moi » (email Notion) ou dossier : ~/.config/herdr-app/comptoir.json.",
];

const DELAI_CONNEXION_MS = 5.5 * 60_000;

async function releve() {
  const r = await exec("node", [`${appHome()}/mods/${MOD}/releve.mjs`, "etat"], { timeout: DELAI_RELEVE_MS });
  let sortie = null;
  try {
    sortie = JSON.parse(r.stdout);
  } catch {}
  if (r.code !== 0 || !sortie || sortie.erreur) {
    throw new Error(sortie?.erreur ?? ((r.stderr || "").trim() || `code ${r.code}`));
  }
  return sortie;
}

function messageErreur(e) {
  if (e.message === "sans-jeton") return "Pas de jeton Notion";
  if (e.message === "oauth-expire") return "Connexion Notion expirée : reconnecte";
  if (e.message === "base-non-partagee") return "Base non partagée : reconnecte et coche la page Backlog Comptoir, ou partage-la avec la connexion";
  return e.message;
}

function ilYa(at, maintenant = Date.now()) {
  if (!at) return "";
  const min = Math.round((maintenant - at) / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  if (min < 48 * 60) return `il y a ${Math.round(min / 60)} h`;
  return `il y a ${Math.round(min / 1440)} j`;
}

function teinte(couleur, alpha) {
  return /^#[0-9a-f]{6}$/i.test(couleur ?? "") ? `${couleur}${alpha}` : couleur;
}

/** Le voyant des autres mods : une alvéole de 12 px, la FORME de la marque dit l'état. */
function led(t, etat) {
  const alveole = h_flex().size(12).flex_none().rounded_full().bg("#0000004d").items_center().justify_center();
  if (etat === "rouge") return alveole.child(div().size(7).rounded(1).bg(ROUGE));
  if (etat === "working") return alveole.child(div().size(8).rounded_full().bg(t.working));
  return alveole.child(div().size(5).rounded_full().bg(teinte(t.idle ?? t.dim, "80")));
}

const couleurPriorite = (t, p) =>
  ({ critique: ROUGE, important: ORANGE, medium: JAUNE, low: t.working, triage: t.muted, nonprio: t.dim })[p] ?? t.dim;

const couleurStatut = (t, s) => ({ sandbox: t.accent, info: ORANGE, ack: t.dim, progress: t.working })[s] ?? t.dim;

/** Un faux état pour `herdr-app check` : de quoi traverser tout le rendu. */
function exemple() {
  const il = (j) => Date.now() - j * 86_400_000;
  const alice = { id: "a", nom: "Alice Martin", email: "alice@exemple.com" };
  const bob = { id: "b", nom: "Bob Petit", email: "bob@exemple.com" };
  const d = (id, statut, priorite, type, j, assignes = [], extra = {}) => ({
    pageId: `p${id}`, id, titre: `Demande d'exemple numéro ${id} avec un titre assez long pour être tronqué`,
    statut, statutLibelle: { sandbox: "Sandbox", info: "Besoin d'infos", ack: "Vue pas priorisée", progress: "En cours", done: "Terminée" }[statut],
    priorite, prioriteLibelle: { critique: "Critique", important: "Important", medium: "Medium", low: "Low", nonprio: "Non priorisé" }[priorite],
    type, typeLibelle: type, assignes, demandeur: "Camille Durand", demandeurEmail: "camille@exemple.com", demandeurPrenom: "Camille",
    description: "Description d'exemple", urgent: false, slack: null, equipe: null, delaiPrise: 3, delaiResolution: 22, cree: il(j),
    url: "https://www.notion.so/exemple", ...extra,
  });
  const ouvertes = [
    d(534, "sandbox", "critique", "Question technique", 2, [], { urgent: true, slack: "https://slack.exemple/p1" }),
    d(538, "sandbox", "important", "Autre", 4, [alice]),
    d(512, "sandbox", "important", "Devops", 40, [bob]),
    d(520, "progress", "medium", "Question technique", 12, [alice]),
    d(501, "ack", "low", "Autre", 70),
    d(530, "info", "nonprio", "Mise à jour de base", 9),
  ];
  const recentes = [...ouvertes, d(490, "done", "medium", "Autre", 20), d(480, "done", "low", "Devops", 35), d(470, "done", "low", "Autre", 60)];
  return { ouvertes, recentes, moi: "alice@exemple.com", depot: "/tmp/LokkiApp", base: "exemple", lu: Date.now() };
}

export default class Comptoir extends View {
  init(_props, cx) {
    this.etat = null;
    this.erreur = null;
    this.chargement = false;
    /** Le filtre par affectation. */
    this.filtre = { mode: "toutes" };
    /** La demande sélectionnée (id). */
    this.sel = null;
    /** L'onglet de la session Claude de chaque demande, vu une fois : id → id d'onglet (résiste au renommage). */
    this.sessions = new Map();
    /** Lancements dont l'onglet n'est pas encore apparu : id → instant (contre le double clic). */
    this.lancees = new Map();
    /** Ce qu'une action vient de faire, montré dans le pied. */
    this.message = null;
    /** La connexion OAuth est en attente dans le navigateur. */
    this.connexion = false;

    if (checking()) {
      this.etat = exemple();
      this.sel = 538;
      return;
    }

    this.relis(cx);
    cx.timer.every(CADENCE_MS, (cx) => {
      if (win()?.visible === false) return;
      this.relis(cx);
    });
  }

  // ——— Données ———

  relis(cx) {
    if (this.chargement) return;
    this.chargement = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.etat = await releve();
        this.erreur = null;
        // Le compteur du rail ignore le filtre.
        setShared(PARTAGE_COMPTE, this.etat.ouvertes.filter(estImportantePasPrise).length);
      } catch (e) {
        // On garde le dernier état connu : un Notion lent ne doit pas vider le panneau.
        this.erreur = messageErreur(e);
      } finally {
        this.chargement = false;
        cx.notify();
      }
    });
  }

  /** Lance `releve.mjs connecter` (navigateur + callback local), puis relit. */
  connecte(cx) {
    if (this.connexion) return;
    this.connexion = true;
    this.message = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("node", [`${appHome()}/mods/${MOD}/releve.mjs`, "connecter"], { timeout: DELAI_CONNEXION_MS });
        let sortie = null;
        try {
          sortie = JSON.parse(r.stdout);
        } catch {}
        if (!sortie?.ok) throw new Error(sortie?.erreur ?? ((r.stderr || "").trim() || `code ${r.code}`));
        this.erreur = null;
        this.message = sortie.workspace ? `Notion connecté (${sortie.workspace})` : "Notion connecté";
        this.connexion = false;
        this.relis(cx);
      } catch (e) {
        this.connexion = false;
        this.erreur = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  ouvre(url) {
    if (url) exec("open", [url]).catch(() => {});
  }

  /** Les données filtrées que tout l'affichage lit. */
  donnees() {
    const e = this.etat;
    const moi = e.moi;
    // La liste, les puces et leurs comptes : les demandes à traiter (sans les « vues pas priorisées »).
    // Les chiffres et la répartition gardent toutes les ouvertes.
    const aTraiter = e.ouvertes.filter(estATraiter);
    const gens = personnes(aTraiter);
    if (this.filtre.mode === "personne" && !gens.some((p) => p.cle === this.filtre.cle)) this.filtre = { mode: "toutes" };
    if (this.filtre.mode === "moi" && !moi) this.filtre = { mode: "toutes" };
    const ouvertes = trie(filtre(e.ouvertes, this.filtre, moi));
    const liste = ouvertes.filter(estATraiter);
    const recentes = filtre(e.recentes, this.filtre, moi);
    const sel = liste.find((d) => d.id === this.sel) ?? liste[0] ?? null;
    return {
      gens, ouvertes: liste, sel,
      nombres: comptes(aTraiter, moi),
      ch: chiffres(ouvertes, recentes),
      semaines: parSemaine(recentes),
    };
  }

  /**
   * Ouvre une session Claude dans le dépôt LokkiApp, dans le space qui le
   * tient déjà, sinon dans un nouveau space.
   * @param {any} demande  celle qu'on confie (pour la marquer)
   */
  /** L'onglet de la session Claude de la demande, s'il est ouvert. */
  session(d) {
    const s = trouveSession(spaces(), d.id, this.sessions.get(d.id));
    if (s) {
      this.sessions.set(d.id, s.tab);
      this.lancees.delete(d.id);
    } else this.sessions.delete(d.id);
    return s;
  }

  /** Montre la session : panneau Agents, son space, son onglet. */
  bascule(s) {
    run("layout.select", { stack: STACK, child: PANNEAU_AGENTS });
    run("space.select", { id: s.space });
    run("tab.select", { id: s.tab });
  }

  confie(demande, cx) {
    const deja = this.session(demande);
    if (deja) return this.bascule(deja);
    const lancee = this.lancees.get(demande.id);
    if (lancee && Date.now() - lancee < DELAI_LANCEMENT_MS) return;
    const depot = this.etat?.depot;
    if (!depot) return;
    this.lancees.set(demande.id, Date.now());
    cx.notify();
    cx.timer.after(DELAI_LANCEMENT_MS + 100, (cx) => cx.notify()); // l'attente expire même si rien ne bouge
    cx.spawn(async (cx) => {
      try {
        const installes = (await knownAgents()).filter((a) => a.installed);
        const agent = installes.find((a) => a.key === "claude") ?? installes[0];
        if (!agent) throw new Error("Aucun agent installé");
        const lancement = { folder: depot, argv: agent.run, task: promptDemande(demande) };
        const onglet = nomOnglet(demande.id);
        const nom = depot.split("/").pop()?.toLowerCase();
        const ici = spaces().filter((s) => !s.machine);
        const espace =
          ici.find((s) => s.folder?.replace(/\/+$/, "") === depot) ??
          ici.find((s) => s.named && s.name.toLowerCase() === nom);
        // Le nouvel onglet est montré tout de suite ; il reste à quitter le panneau Comptoir.
        if (espace) run("tab.new", { space: espace.id, name: onglet, ...lancement });
        else run("space.new", { tab: onglet, ...lancement });
        run("layout.select", { stack: STACK, child: PANNEAU_AGENTS });
        this.message = `#${demande.id} confiée à Claude, ${espace ? `onglet dans ${espace.name}` : "nouveau space"}`;
        this.erreur = null;
      } catch (e) {
        this.lancees.delete(demande.id);
        this.message = null;
        this.erreur = String(e?.message ?? e);
      }
      cx.notify();
    });
  }


  // ——— Affichage ———

  render(cx) {
    return graisse(this.vue(cx));
  }

  vue(cx) {
    const t = theme();
    const e = this.etat;
    const racine = v_flex().size_full().min_h(0).bg(t.chrome).text_color(t.foreground).text_size(15);
    if (!e) return racine.child(this.entete(t, null)).child(this.corpsVide(t)).child(this.pied(t));
    const dn = this.donnees();
    return racine
      .child(this.entete(t, dn))
      .child(v_flex().id("comptoir-corps").flex_1().min_h(0).overflow_y_scrollbar().px(16).py(14).gap(14)
        .child(this.chiffres(t, dn))
        .child(h_flex().flex_1().min_h(0).items_start().gap(16)
          .child(this.aTraiter(t, dn))
          .child(v_flex().flex_none().w(400).gap(14).child(this.semaines(t, dn)).child(this.repartition(t, dn)))))
      .child(this.pied(t));
  }

  corpsVide(t) {
    const ligne = (l) => div().text_size(12.5).line_height("19px").text_color(t.muted).font_family(MONO).font_weight(400).child(l);
    const reconnexion = this.erreur === "Connexion Notion expirée : reconnecte" || this.erreur?.startsWith("Base non partagée");
    if (this.erreur === "Pas de jeton Notion" || reconnexion) {
      return v_flex().id("comptoir-aide").flex_1().min_h(0).overflow_y_scrollbar().p(16).gap(4)
        .child(div().text_size(15).font_medium().pb(6).child(reconnexion ? "Reconnecter Notion" : "Brancher Notion"))
        .when(!reconnexion, (el) => el.children(AIDE_OAUTH.map(ligne)))
        .child(h_flex().py(10).gap(10).items_center()
          .child(this.connexion
            ? div().text_size(13).text_color(t.accent).child("Autorise Herdr dans le navigateur… — coche la base Backlog Comptoir")
            : this.bouton(t, "comptoir-connecter", "Connecter Notion", "Ouvre Notion dans le navigateur pour autoriser Herdr", (cx) => this.connecte(cx))))
        .when(!reconnexion, (el) => el.child(div().h(1).bg(t.border).my(6)).children(AIDE_JETON.map(ligne)));
    }
    return this.erreur
      ? v_flex().flex_1()
      : v_flex().flex_1().p(16).child(div().text_size(13).text_color(t.dim).font_family(MONO).font_weight(400).child("Lecture du Comptoir…"));
  }

  /** L'en-tête 46 px (retrait gauche 44 px : les feux macOS) : titre, sous-titre, filtre par affectation, fraîcheur. */
  entete(t, dn) {
    const e = this.etat;
    const f = this.filtre;
    const puce = (id, libelle, n, actif, action) =>
      h_flex().id(`comptoir-f-${id}`).flex_none().h(24).px(9).gap(6).items_center().rounded(12)
        .border(actif ? 1.5 : 1).border_color(actif ? t.accent : t.input)
        .text_size(12).text_color(actif ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover)).cursor_pointer()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          action();
          cx.notify();
        })
        .child(libelle)
        .child(div().text_size(10.5).text_color(t.dim).font_family(MONO).font_weight(400).child(String(n)));
    return h_flex().flex_none().h(46).pl(44).pr(16).gap(12).items_center().border_b(1).border_color(t.border)
      .child(div().flex_none().text_size(15).font_semibold().child("Comptoir des demandes"))
      .child(div().flex_none().text_size(11.5).text_color(t.dim).font_family(MONO).font_weight(400)
        .child(e ? `Backlog Comptoir · ${e.ouvertes.length} ouvertes` : "Backlog Comptoir"))
      .child(h_flex().flex_1().min_w(0).items_center().gap(6).overflow_hidden()
        .when(Boolean(dn), (el) => el
          .child(puce("toutes", "Toutes", dn.nombres.toutes, f.mode === "toutes", () => { this.filtre = { mode: "toutes" }; }))
          .when(Boolean(e.moi), (x) => x.child(puce("moi", "Moi", dn.nombres.moi, f.mode === "moi", () => { this.filtre = { mode: "moi" }; })))
          .child(puce("non", "Non affectées", dn.nombres.non, f.mode === "non", () => { this.filtre = { mode: "non" }; }))
          .children(dn.gens.map((p) =>
            puce(`p-${p.cle}`, p.prenom, p.n, f.mode === "personne" && f.cle === p.cle, () => { this.filtre = { mode: "personne", cle: p.cle }; })))))
      .child(div().flex_none().text_size(11.5).text_color(t.dim).font_family(MONO).font_weight(400)
        .child(this.chargement ? "lecture…" : e?.lu ? `lu ${ilYa(e.lu)}` : ""));
  }

  /** Une carte de chiffre : libellé, grande valeur, détail. */
  carte(t, libelle, valeur, detail, couleur) {
    return v_flex().flex_1().min_w(0).px(14).py(11).gap(3).rounded(6).bg(t.raised)
      .child(div().text_size(9.5).font_semibold().text_color(t.muted).child(libelle))
      .child(div().text_size(26).line_height("30px").font_semibold().text_color(couleur ?? t.foreground).child(valeur))
      .child(div().truncate().text_size(11.5).text_color(t.dim).font_family(MONO).font_weight(400).child(detail));
  }

  chiffres(t, dn) {
    const c = dn.ch;
    const imp = c.importantes;
    return h_flex().flex_none().gap(12)
      .child(this.carte(t, "OUVERTES", String(c.ouvertes), `dont ${c.sandbox} en Sandbox, ${c.enCours} en cours`))
      .child(this.carte(t, "IMPORTANTES PAS PRISES", String(imp.length),
        imp.length ? imp.map((d) => `#${d.id}${d.urgent ? " urgente" : ""}`).join(" · ") : "rien en attente",
        imp.length ? ROUGE : t.done))
      .child(this.carte(t, "PRISE EN CHARGE", formatDelai(c.delaiPrise), "moyenne, 4 dernières semaines"))
      .child(this.carte(t, "RÉSOLUTION", formatDelai(c.delaiResolution), "moyenne, 4 dernières semaines"));
  }

  /** Titre encadré façon sérigraphie, effectif, filet. */
  titre(t, libelle, n) {
    return h_flex().flex_none().items_center().gap(8).px(2).pb(6)
      .child(div().flex_none().px(5).rounded(2).border(1).border_color(t.muted)
        .text_size(9.5).line_height("14px").font_semibold().text_color(t.foreground).child(libelle))
      .when(n != null, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).font_family(MONO).font_weight(400).child(String(n))))
      .child(div().flex_1().h(1).bg(t.border));
  }

  bouton(t, id, texte, infobulle, action) {
    return h_flex().id(id).flex_none().h(24).px(9).gap(5).items_center().rounded(3)
      .border(1).border_color(t.input).text_size(12).text_color(t.foreground)
      .tooltip(infobulle).hover((s) => s.bg(t.hover)).cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action(cx);
      })
      .child(texte);
  }

  /** La liste « À traiter » et les boutons de la demande sélectionnée. */
  aTraiter(t, dn) {
    const { ouvertes, sel } = dn;
    const maintenant = Date.now();
    const lignes = ouvertes.map((d) => this.ligne(t, d, d.id === sel?.id, maintenant));
    const vide = div().px(8).py(10).text_size(12.5).text_color(t.dim).font_family(MONO).font_weight(400).child("Aucune demande ouverte pour ce filtre.");
    return v_flex().flex_1().min_w(0).gap(2)
      .child(this.titre(t, "À TRAITER", ouvertes.length))
      .child(v_flex().gap(2).children(lignes.length ? lignes : [vide]));
  }

  /** Une demande : LED, n°, titre, détail, puce de priorité, âge. */
  ligne(t, d, actif, maintenant) {
    const importante = d.priorite === "critique" || d.priorite === "important";
    const jours = ageJours(d, maintenant);
    const vieux = jours != null && jours > JOURS_VIEUX;
    const detail = [d.typeLibelle, d.demandeurPrenom, d.statutLibelle].filter(Boolean).join(" · ");
    const couleur = couleurPriorite(t, d.priorite);
    const rangee = h_flex().gap(9).items_center()
      .child(led(t, importante ? "rouge" : d.statut === "progress" ? "working" : "idle"))
      .child(div().flex_none().w(40).text_size(12).text_color(t.dim).font_family(MONO).font_weight(400).child(`#${d.id}`))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().items_center().gap(6).min_w(0)
          .child(div().min_w(0).truncate().text_size(13.5).child(d.titre))
          .when(d.urgent, (el) => el.child(div().flex_none().text_size(10.5).text_color(ROUGE).child("urgente")))
          .when(Boolean(this.session(d)), (el) => el.child(div().flex_none().px(5).rounded(3).bg(teinte(t.accent, "33")).text_size(10.5).text_color(t.accent).child("Claude"))))
        .child(div().truncate().text_size(11).text_color(t.dim).font_family(MONO).font_weight(400).child(detail)))
      .child(div().flex_none().px(6).rounded(3).bg(teinte(couleur, "26")).text_size(10.5).text_color(couleur).child(d.prioriteLibelle))
      .child(div().flex_none().w(46).text_right().text_size(11.5).text_color(vieux ? ROUGE : t.dim).font_family(MONO).font_weight(400).child(ageCourt(d, maintenant)));
    // La demande choisie se déplie sur place : le début de la description, puis ses boutons.
    return v_flex().id(`comptoir-d-${d.id}`).flex_none().px(9).py(6).rounded(6)
      .border(actif ? 1.5 : 1).border_color(actif ? t.accent : "#00000000")
      .when(actif, (el) => el.bg(t.raised))
      .hover((s) => s.border_color(actif ? t.accent : t.border))
      .cursor_pointer()
      .on_click((_e, cx) => {
        this.sel = d.id;
        cx.notify();
      })
      .child(rangee)
      .when(actif, (el) => el.child(this.deplie(t, d)));
  }

  /** Sous la demande choisie : trois lignes de description et les actions. */
  deplie(t, d) {
    const texte = (d.description ?? "").replace(/\s+/g, " ").trim();
    const extrait = texte.length > EXTRAIT ? `${texte.slice(0, EXTRAIT).trimEnd()}…` : texte;
    return v_flex().pl(58).pt(4).gap(2)
      .when(Boolean(extrait), (el) => el.child(div().text_size(12).line_height("18px").text_color(t.muted).child(extrait)))
      .child(this.actions(t, d));
  }

  /** Sous la liste : Traiter avec Claude, Notion, Slack. */
  actions(t, d) {
    const ouverte = this.session(d);
    const lancee = !ouverte && Date.now() - (this.lancees.get(d.id) ?? 0) < DELAI_LANCEMENT_MS;
    const claude = ouverte
      ? this.bouton(t, "comptoir-claude", `↪ Aller à la session Claude #${d.id}`,
        "La session ouverte pour cette demande (onglet « " + nomOnglet(d.id) + " ») ; le bouton se libère quand l'onglet est fermé",
        (cx) => this.confie(d, cx))
      : lancee
        ? div().flex_none().h(24).px(9).flex().items_center().text_size(12).text_color(t.dim).child("Lancement de la session Claude…")
        : this.bouton(t, "comptoir-claude", `✎ Traiter #${d.id} avec Claude`,
          "Une session Claude dans le space LokkiApp qui instruit cette demande dans le code ; vous y bascule",
          (cx) => this.confie(d, cx));
    return h_flex().flex_none().flex_wrap().items_center().gap(8).pt(10)
      .child(claude)
      .when(Boolean(d.url), (el) => el.child(this.bouton(t, "comptoir-notion", "↗ Ouvrir dans Notion", "Ouvrir la page de la demande", () => this.ouvre(d.url))))
      .when(Boolean(d.slack), (el) => el.child(this.bouton(t, "comptoir-slack", "↗ Fil Slack", "Ouvrir le fil Slack de la demande", () => this.ouvre(d.slack))));
  }

  /** « Par semaine » : créées / déjà closes sur les 11 dernières semaines. */
  semaines(t, dn) {
    const HAUT = 84;
    const max = Math.max(1, ...dn.semaines.map((s) => s.creees));
    const hauteur = (n) => (n > 0 ? Math.max(3, Math.round((n / max) * HAUT)) : 0);
    const colonne = (s, i) => {
        const courante = i === dn.semaines.length - 1;
        return v_flex().flex_1().items_center().gap(4)
          .child(div().text_size(10).text_color(t.dim).font_family(MONO).font_weight(400).child(s.creees ? String(s.creees) : ""))
          .child(h_flex().h(HAUT).items_end().gap(2)
            .child(div().w(9).h(hauteur(s.creees)).rounded(1).bg(t.accent))
            .child(div().w(9).h(hauteur(s.closes)).rounded(1).bg(t.done)))
          .child(div().text_size(10).text_color(courante ? t.foreground : t.dim).font_family(MONO).font_weight(400).child(`S${s.semaine}`));
    };
    const legende = (couleur, texte) => h_flex().items_center().gap(5)
      .child(div().size(8).rounded(1).bg(couleur))
      .child(div().text_size(11).text_color(t.dim).font_family(MONO).font_weight(400).child(texte));
    return v_flex().flex_none().px(12).py(10).gap(6).rounded(6).bg(t.raised)
      .child(this.titre(t, "PAR SEMAINE", null))
      .child(h_flex().items_end().gap(2).children(dn.semaines.map(colonne)))
      .child(h_flex().gap(14).pt(2).child(legende(t.accent, "créées")).child(legende(t.done, `déjà closes (${SEMAINES} sem.)`)));
  }

  /** « Ouvertes » : une barre empilée par statut, puis une barre par type. */
  repartition(t, dn) {
    const LARGEUR = 374;
    const c = dn.ch;
    const total = Math.max(1, c.ouvertes);
    const segments = c.parStatut.filter((s) => s.n > 0);
    const maxType = Math.max(1, ...c.parType.map((x) => x.n));
    return v_flex().flex_none().px(12).py(10).gap(8).rounded(6).bg(t.raised)
      .child(this.titre(t, "OUVERTES", c.ouvertes))
      .child(h_flex().w(LARGEUR).h(10).gap(1).rounded(3).overflow_hidden()
        .children(segments.map((s) => div().h(10).w(Math.max(2, Math.round((s.n / total) * LARGEUR))).bg(couleurStatut(t, s.cle)))))
      .child(h_flex().flex_wrap().gap(12)
        .children(c.parStatut.map((s) => h_flex().items_center().gap(5)
          .child(div().size(8).rounded(1).bg(couleurStatut(t, s.cle)))
          .child(div().text_size(11).text_color(t.muted).child(s.libelle))
          .child(div().text_size(11).text_color(t.dim).font_family(MONO).font_weight(400).child(String(s.n))))))
      .child(div().h(1).bg(t.border))
      .child(v_flex().gap(5)
        .children(c.parType.map((x) => h_flex().items_center().gap(8)
          .child(div().flex_none().w(130).truncate().text_size(11.5).text_color(t.muted).child(x.libelle))
          .child(div().h(7).w(Math.max(3, Math.round((x.n / maxType) * 190))).rounded(2).bg(teinte(t.accent, "bb")))
          .child(div().text_size(11).text_color(t.dim).font_family(MONO).font_weight(400).child(String(x.n))))));
  }

  /** Le pied : l'erreur, l'action, ou la fraîcheur, puis ↻. */
  pied(t) {
    const e = this.etat;
    const texte = this.erreur === "Pas de jeton Notion" && !e ? "" : this.erreur ?? this.message ?? (this.chargement ? "lecture de Notion…" : e?.lu ? `lu ${ilYa(e.lu)}` : "");
    return h_flex().flex_none().h(34).px(16).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5)
      .child(div().id("comptoir-pied").font_family(MONO).font_weight(400).flex_1().min_w(0).truncate().text_right().text_color(this.erreur ? t.blocked : this.message ? t.accent : t.dim)
        .child(texte))
      .child(div().id("comptoir-relire").w(24).h(22).flex_none().flex().items_center().justify_center().rounded(3)
        .border(1).border_color(t.input).text_size(12).text_color(t.foreground)
        .tooltip("Relire le Comptoir").hover((s) => s.bg(t.hover)).cursor_pointer()
        .on_click((_e, cx) => {
          this.message = null;
          this.relis(cx);
        })
        .child("↻"));
  }
}
