/**
 * Onglet Claukki, à côté des Pipelines, de Slack et de Prod : les tickets
 * Claukki qui ont besoin de toi. En haut un verdict et « Tout confier à
 * Claude » ; puis les tickets bloqués, et repliés, ceux en cours (un pipeline
 * rouge pendant un contrôle CI y reste : Claukki s'en occupe) et en test.
 * Un clic déplie un ticket : raison complète, étape, état de la MR,
 * liens, et « Débloquer avec Claude ».
 *
 * Débloquer, c'est ouvrir une session Claude dans le dépôt claukki-dashboard
 * avec un premier message qui appelle le skill `claukki-tickets-bloques` : la
 * procédure (santé de la CI, resume, unblock, labels) reste dans le skill, le
 * panneau ne fait que montrer et lancer.
 *
 * Ce fichier ne contient que l'hôte et l'affichage : les règles vivent dans
 * src/tickets.js (couvert par `npm test`), l'API et GitLab dans releve.mjs.
 */

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, knownAgents, run, setShared, spaces, theme, window as win } from "herdr";

import { promptTicket, promptTous } from "./src/tickets.js";

const MOD = "claukki";
/** Le compteur que lit la barre d'onglets : les bloqués. */
const PARTAGE_COMPTE = "claukki.compte";
/** Un relevé toutes les 2 min tant que Herdr est visible. */
const CADENCE_MS = 2 * 60_000;
const DELAI_RELEVE_MS = 60_000;

/** Le rouge des pipelines en échec (même rouge que Pipelines et Prod). */
const ROUGE = "#f2655f";
/** Le petit texte gris (âges, compteurs, détails) : Fira Code, livrée dans mods/sheet-tree/fonts/. */
const MONO = "Fira Code";
/** Le texte de l'interface en 500 (Medium) ; le petit texte gris en Fira Code se remet à 400. */
const POIDS = 500;
const graisse = (el) => div().size_full().flex().flex_col().font_weight(POIDS).child(el);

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
  if (e.message === "sans-jeton") return "Pas de jeton Claukki";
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

/** L'âge en court, pour la colonne de droite : « 12 min », « 5 h », « 6 j ». */
function age(at, maintenant = Date.now()) {
  if (!at) return "";
  const min = Math.max(0, Math.round((maintenant - at) / 60_000));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} j`;
}

function teinte(couleur, alpha) {
  return /^#[0-9a-f]{6}$/i.test(couleur ?? "") ? `${couleur}${alpha}` : couleur;
}

/** Le voyant des autres mods : une alvéole de 12 px, la FORME de la marque dit l'état. */
function led(t, etat) {
  const alveole = h_flex().size(12).flex_none().rounded_full().bg("#0000004d").items_center().justify_center();
  if (etat === "rouge") return alveole.child(div().size(7).rounded(1).bg(ROUGE));
  if (etat === "blocked") return alveole.child(div().size(7).rounded(1).bg(t.blocked));
  if (etat === "working") return alveole.child(div().size(8).rounded_full().bg(t.working));
  if (etat === "done") return alveole.child(div().size(8).rounded_full().border(1.5).border_color(t.done));
  return alveole.child(div().size(5).rounded_full().bg(teinte(t.idle ?? t.dim, "80")));
}

/** Un faux état pour `herdr-app check` : de quoi traverser tout le rendu. */
function exemple() {
  const il = (h) => Date.now() - h * 3_600_000;
  const mr = (iid, pipeline, conflit, labels) => ({ iid, url: "https://gitlab.exemple.com/mr", etat: "opened", pipeline, pipelineUrl: "https://gitlab.exemple.com/p", conflit, labels });
  const t = (id, etat, libelle, raison, etape, h, m) => ({
    id, titre: `Ticket d'exemple numéro ${id} avec un titre assez long pour être tronqué`, etat, libelle,
    raison, raisonCourte: raison?.split("\n")[0] ?? "", etape, maj: il(h), notion: "https://notion.exemple.com", mrIid: m?.iid ?? null, mrUrl: m?.url ?? null, mr: m,
  });
  return {
    bloques: [
      t(207, "blocked", "bloqué", "CI : pipeline rouge après 3 relance(s) pour un échec sans lien avec la MR (test:e2e:rental-place 1/4)", "ci_check", 140, mr(10069, "failed", true, ["IN PROGRESS", "TO FIX"])),
      t(205, "blocked", "bloqué", "iterate : plafond d'étapes atteint (31 étapes)\n[claude-code:unrecognized_model] {}", "iterating", 145, mr(10065, "success", false, ["TO FIX"])),
    ],
    enCours: [t(211, "ci_check", "contrôle CI", null, null, 1, mr(10107, "failed", false, ["IN PROGRESS"])), t(210, "pushed", "poussé", null, null, 1, mr(10106, "running", false, ["IN PROGRESS"])), t(212, "triage", "tri", null, null, 0.2, null)],
    enTest: [t(208, "to_test", "à tester", null, null, 140, null)],
    compte: 2,
    depot: "/tmp/claukki-dashboard",
    acteur: null,
    dashboard: "https://claukki.exemple.com",
    lu: Date.now(),
  };
}

export default class Claukki extends View {
  init(_props, cx) {
    this.etat = null;
    this.erreur = null;
    this.chargement = false;
    /** Les tickets dépliés, par id. */
    this.ouverts = new Set();
    /** Les sections repliées ouvertes : "enCours", "enTest". */
    this.sections = new Set();
    /** Les tickets confiés à Claude depuis le lancement de Herdr : id → instant. */
    this.confies = new Map();
    /** Ce qu'une action vient de faire, montré dans le pied. */
    this.message = null;

    if (checking()) {
      this.etat = exemple();
      this.ouverts.add(207);
      this.sections.add("enCours");
      this.confies.set(205, Date.now() - 5 * 60_000);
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
        setShared(PARTAGE_COMPTE, this.etat.compte ?? 0);
      } catch (e) {
        // On garde le dernier état connu : l'API lente ne doit pas vider le panneau.
        this.erreur = messageErreur(e);
      } finally {
        this.chargement = false;
        cx.notify();
      }
    });
  }

  ouvre(url) {
    if (url) exec("open", [url]).catch(() => {});
  }

  /**
   * Ouvre une session Claude dans le dépôt claukki-dashboard (là où vit le
   * skill), dans le space qui le tient déjà, sinon dans un nouveau space.
   * @param {any[]} tickets  ceux qu'on confie (pour les marquer)
   * @param {string} task    le premier message
   */
  confie(tickets, task, cx) {
    const depot = this.etat?.depot;
    if (!depot) return;
    cx.spawn(async (cx) => {
      try {
        const installes = (await knownAgents()).filter((a) => a.installed);
        const agent = installes.find((a) => a.key === "claude") ?? installes[0];
        if (!agent) throw new Error("Aucun agent installé");
        const lancement = { folder: depot, argv: agent.run, task };
        const nom = depot.split("/").pop()?.toLowerCase();
        const ici = spaces().filter((s) => !s.machine);
        const espace =
          ici.find((s) => s.folder?.replace(/\/+$/, "") === depot) ??
          ici.find((s) => s.named && s.name.toLowerCase() === nom);
        if (espace) run("tab.new", { space: espace.id, ...lancement });
        else run("space.new", lancement);
        const maintenant = Date.now();
        for (const t of tickets) this.confies.set(t.id, maintenant);
        const quoi = tickets.length === 1 ? `#${tickets[0].id}` : `${tickets.length} tickets`;
        this.message = `${quoi} confié${tickets.length > 1 ? "s" : ""} à Claude, ${espace ? `onglet dans ${espace.name}` : "nouveau space"}`;
        this.erreur = null;
      } catch (e) {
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
    return v_flex().size_full().min_h(0).bg(t.chrome).text_color(t.foreground).text_size(15)
      .child(this.corps(t))
      .child(this.pied(t));
  }

  corps(t) {
    const e = this.etat;
    const vide = (texte) => v_flex().flex_1().p(12).child(div().text_size(13).text_color(t.dim).font_family(MONO).font_weight(400).child(texte));
    if (!e) {
      if (this.erreur === "Pas de jeton Claukki") {
        return vide("Le jeton de l'API se lit dans dashboard/.env.local du dépôt claukki-dashboard (CLAUKKI_API_URL, CLAUKKI_API_TOKEN). Autre dossier : « depot » dans ~/.config/herdr-app/claukki.json.");
      }
      return this.erreur ? v_flex().flex_1() : vide("Lecture de Claukki…");
    }
    return v_flex().id("claukki-corps").flex_1().min_h(0).overflow_y_scrollbar().px(8).py(10).gap(12)
      .child(this.carte(t, e))
      .when(e.bloques.length > 0, (el) => el.child(this.liste(t, "BLOQUÉS", e.bloques, "bloque")))
      .when(e.enCours.length > 0, (el) => el.child(this.repliable(t, "enCours", "EN COURS", e.enCours)))
      .when(e.enTest.length > 0, (el) => el.child(this.repliable(t, "enTest", "EN TEST", e.enTest)));
  }

  /** La carte du haut : le verdict, le décompte, et tout confier à Claude. */
  carte(t, e) {
    const nB = e.bloques.length;
    const titre = nB
      ? `${nB} ticket${nB > 1 ? "s" : ""} bloqué${nB > 1 ? "s" : ""}`
      : "Rien de bloqué";
    const marque = nB ? "blocked" : "done";
    const couleur = nB ? t.blocked : t.done;
    const lignes = [];
    lignes.push(`${e.enCours.length} en cours · ${e.enTest.length} en test`);
    const aConfier = e.bloques;
    return v_flex().flex_none().mx(2).px(12).py(10).gap(7).rounded(6).bg(t.raised)
      .child(h_flex().items_center().gap(9)
        .child(led(t, marque))
        .child(div().flex_1().min_w(0).truncate().text_size(14).font_medium().text_color(couleur).child(titre)))
      .child(v_flex().pl(21).text_size(12).text_color(t.muted).font_family(MONO).font_weight(400).children(lignes.map((l) => div().child(l))))
      .when(aConfier.length > 0, (el) => el.child(h_flex().pl(21).pt(2)
        .child(this.bouton(t, "claukki-tous", `✎ Tout confier à Claude (${aConfier.length})`,
          "Une session Claude dans claukki-dashboard qui suit le skill claukki-tickets-bloques pour tous ces tickets : santé de la CI, puis reprise par lots",
          (cx) => this.confie(aConfier, promptTous(e, e.acteur), cx)))));
  }

  /** Titre encadré façon sérigraphie, effectif, filet. */
  titre(t, libelle, n) {
    return h_flex().flex_none().items_center().gap(8).px(6).pt(4).pb(6)
      .child(div().flex_none().px(5).rounded(2).border(1).border_color(t.muted)
        .text_size(9.5).line_height("14px").font_semibold().text_color(t.foreground).child(libelle))
      .child(div().flex_none().text_size(11).text_color(t.dim).font_family(MONO).font_weight(400).child(String(n)))
      .child(div().flex_1().h(1).bg(t.border));
  }

  bouton(t, id, texte, infobulle, action) {
    return h_flex().id(id).flex_none().h(22).px(7).gap(5).items_center().rounded(3)
      .border(1).border_color(t.input).text_size(11.5).text_color(t.foreground)
      .tooltip(infobulle).hover((s) => s.bg(t.hover)).cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action(cx);
      })
      .child(texte);
  }

  liste(t, libelle, tickets, genre) {
    return v_flex().flex_none().gap(2)
      .child(this.titre(t, libelle, tickets.length))
      .children(tickets.map((k) => this.ligne(t, k, genre)));
  }

  /** Une section repliée en une ligne grise ; un clic la déplie. */
  repliable(t, cle, libelle, tickets) {
    const ouverte = this.sections.has(cle);
    const bascule = (_e, cx) => {
      if (this.sections.has(cle)) this.sections.delete(cle);
      else this.sections.add(cle);
      cx.notify();
    };
    const tete = h_flex().id(`claukki-repli-${cle}`).items_center().gap(9).px(8).py(6).rounded(6)
      .border(1).border_color("#00000000").hover((s) => s.border_color(t.border)).cursor_pointer()
      .on_click(bascule)
      .child(led(t, "idle"))
      .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(t.dim).font_family(MONO).font_weight(400)
        .child(ouverte ? "Replier" : tickets.map((k) => `#${k.id}`).join(" · ")))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(ouverte ? "▴" : "▸"));
    return v_flex().flex_none().gap(2)
      .child(this.titre(t, libelle, tickets.length))
      .when(ouverte, (el) => el.children(tickets.map((k) => this.ligne(t, k, "calme"))))
      .child(tete);
  }

  /**
   * Un ticket. Replié : voyant, numéro et titre, étiquette « Claude » s'il lui
   * a été confié, âge. Déplié : la raison complète, l'étape, l'état de la MR,
   * les liens et le bouton pour le confier à Claude.
   * `genre` : "bloque" (corail) ou "calme" (en cours, en test ; l'état en rouge
   * quand le pipeline de tête est en échec).
   */
  ligne(t, k, genre) {
    const ouvert = this.ouverts.has(k.id);
    const confie = this.confies.get(k.id);
    const marque = genre === "bloque" ? "blocked" : k.etat === "to_test" ? "done" : "working";
    const bascule = (_e, cx) => {
      if (this.ouverts.has(k.id)) this.ouverts.delete(k.id);
      else this.ouverts.add(k.id);
      cx.notify();
    };
    const ligne = v_flex().id(`claukki-t-${k.id}`).px(8).py(6).gap(6).rounded(6)
      .border(1).border_color(ouvert ? t.border : "#00000000")
      .when(ouvert, (el) => el.bg(t.raised))
      .hover((s) => s.border_color(t.border))
      .cursor_pointer()
      .on_click(bascule)
      .child(h_flex().items_center().gap(9)
        .child(led(t, marque))
        .child(div().flex_none().text_size(12).text_color(t.dim).font_family(MONO).font_weight(400).child(`#${k.id}`))
        .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(genre === "calme" ? t.muted : t.foreground).child(k.titre))
        .when(Boolean(confie), (el) => el.child(div().flex_none().px(5).rounded(3).bg(teinte(t.accent, "33")).text_size(10.5).text_color(t.accent).child("Claude")))
        .child(div().flex_none().text_size(11.5).text_color(genre === "calme" && k.mr?.pipeline === "failed" ? ROUGE : t.dim).font_family(MONO).font_weight(400).child(genre === "calme" ? k.libelle : age(k.maj)))
        .child(div().flex_none().w(10).text_size(10).text_color(t.dim).child(ouvert ? "▴" : "▸")));
    if (!ouvert) return ligne;

    const puce = (texte, couleur) => div().flex_none().px(5).rounded(3).bg(t.chrome).text_color(couleur ?? t.muted).child(texte);
    const mr = k.mr;
    const raison = genre === "bloque"
      ? k.raison || "Raison inconnue"
      : k.mr?.pipeline === "failed" ? `Pipeline de tête en échec : le contrôle CI de Claukki est en cours, il corrige ou bloque le ticket.` : null;

    return ligne.child(v_flex().pl(21).gap(6)
      .child(div().text_size(12.5).line_height("18px").text_color(t.foreground).child(k.titre))
      .when(Boolean(raison), (el) => el.child(div().text_size(12).line_height("18px").text_color(t.muted).font_family(MONO).font_weight(400).child(raison)))
      .child(h_flex().flex_wrap().items_center().gap(6).text_size(11.5).font_family(MONO).font_weight(400)
        .child(puce(k.etape ? `depuis ${k.etape}` : k.libelle))
        .when(Boolean(mr?.pipeline), (el) => el.child(puce(`pipeline ${mr.pipeline}`, mr.pipeline === "failed" ? ROUGE : mr.pipeline === "success" ? t.done : t.muted)))
        .when(Boolean(mr?.conflit), (el) => el.child(puce("conflits", t.blocked)))
        .children((mr?.labels ?? []).map((l) => puce(l, t.dim)))
        .child(div().flex_none().text_color(t.dim).child(ilYa(k.maj))))
      .when(Boolean(confie), (el) => el.child(div().text_size(11.5).text_color(t.accent).child(`Confié à Claude ${ilYa(confie)}`)))
      .child(h_flex().flex_wrap().items_center().gap(6)
        .when(genre !== "calme", (el) => el.child(this.bouton(t, `claukki-t-${k.id}-claude`, "✎ Débloquer avec Claude",
          "Une session Claude dans claukki-dashboard qui suit le skill claukki-tickets-bloques pour ce ticket",
          (cx) => this.confie([k], promptTicket(k, this.etat?.acteur), cx))))
        .when(Boolean(k.mrUrl), (el) => el.child(this.bouton(t, `claukki-t-${k.id}-mr`, `↗ MR !${k.mrIid}`, "Ouvrir la MR dans GitLab", () => this.ouvre(k.mrUrl))))
        .when(Boolean(mr?.pipelineUrl), (el) => el.child(this.bouton(t, `claukki-t-${k.id}-pipe`, "↗ Pipeline", "Ouvrir le pipeline de tête", () => this.ouvre(mr.pipelineUrl))))
        .when(Boolean(this.etat?.dashboard), (el) => el.child(this.bouton(t, `claukki-t-${k.id}-dash`, "↗ Dashboard", "Ouvrir le ticket dans le dashboard Claukki", () => this.ouvre(`${this.etat.dashboard}/tickets/${k.id}`))))
        .when(Boolean(k.notion), (el) => el.child(this.bouton(t, `claukki-t-${k.id}-notion`, "↗ Notion", "Ouvrir la page Notion du ticket", () => this.ouvre(k.notion))))));
  }

  /** Le pied : l'erreur, l'action, ou la fraîcheur, puis ↻. */
  pied(t) {
    const e = this.etat;
    const texte = this.erreur ?? this.message ?? (this.chargement ? "lecture de Claukki…" : e?.lu ? `lu ${ilYa(e.lu)}` : "");
    return h_flex().flex_none().h(34).px(12).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5)
      .child(div().id("claukki-pied").font_family(MONO).font_weight(400).flex_1().min_w(0).truncate().text_right().text_color(this.erreur ? t.blocked : this.message ? t.accent : t.dim)
        .child(texte))
      .child(div().id("claukki-relire").w(24).h(22).flex_none().flex().items_center().justify_center().rounded(3)
        .border(1).border_color(t.input).text_size(12).text_color(t.foreground)
        .tooltip("Relire Claukki").hover((s) => s.bg(t.hover)).cursor_pointer()
        .on_click((_e, cx) => {
          this.message = null;
          this.relis(cx);
        })
        .child("↻"));
  }
}
