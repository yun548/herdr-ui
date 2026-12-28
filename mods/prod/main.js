/**
 * Onglet Prod, à côté des Pipelines et de Slack : dans l'heure qui suit une
 * mise en production, un verdict (pic, erreurs jamais vues, rien d'anormal),
 * une ligne par service, les nouvelles erreurs triées en bugs probables et
 * erreurs attendues (avec de quoi faire taire ces dernières : une session
 * Claude dans le dépôt), les connues repliées. Hors de
 * cette heure, une ligne qui résume la dernière MEP. Conception :
 * docs/superpowers/specs/2026-12-28-prod-erreurs-design.md
 *
 * Ce fichier ne contient que l'hôte et l'affichage : les règles vivent dans
 * src/ (couvertes par `npm test`), GitLab, Loki et le cache dans releve.mjs.
 */

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, knownAgents, run, setShared, spaces, theme, window as win } from "herdr";

import { promptCorriger, promptNePlusLogger } from "./src/tri.js";

const MOD = "prod";
/** Le compteur que lit la barre d'onglets. */
const PARTAGE_COMPTE = "prod.compte";

/** Dans l'heure qui suit une MEP : un relevé par minute. */
const CADENCE_MS = 60_000;
/** Hors de l'heure : un coup d'œil à GitLab toutes les 5 min, pour voir arriver la MEP suivante. */
const CADENCE_REPOS_MS = 5 * 60_000;
/** Le premier relevé d'une MEP lit 7 heures de références dans Loki. */
const DELAI_RELEVE_MS = 10 * 60_000;

/** Le rouge des pics et des nouvelles (même rouge que les échecs de Pipelines). */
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
  if (r.code !== 0 || !sortie) {
    const e = new Error(sortie?.erreur ?? ((r.stderr || "").trim() || `code ${r.code}`));
    e.commande = sortie?.commande;
    throw e;
  }
  return sortie;
}

function messageErreur(e) {
  if (e.message === "sans-jeton") return "Pas de jeton Grafana";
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

/** Une couleur du thème avec de la transparence : `#rrggbb` + `aa`. */
function teinte(couleur, alpha) {
  return /^#[0-9a-f]{6}$/i.test(couleur ?? "") ? `${couleur}${alpha}` : couleur;
}

/** Le voyant des autres mods : une alvéole de 12 px, la FORME de la marque dit l'état. */
function led(t, etat, taille = 12) {
  const k = taille / 12;
  const alveole = h_flex().size(taille).flex_none().rounded_full().bg("#0000004d").items_center().justify_center();
  if (etat === "rouge") return alveole.child(div().size(7 * k).rounded(1).bg(ROUGE));
  if (etat === "blocked") return alveole.child(div().size(7 * k).rounded(1).bg(t.blocked));
  if (etat === "working") return alveole.child(div().size(8 * k).rounded_full().bg(t.working));
  if (etat === "done") return alveole.child(div().size(8 * k).rounded_full().border(1.5).border_color(t.done));
  return alveole.child(div().size(5 * k).rounded_full().bg(teinte(t.idle ?? t.dim, "80")));
}

/** Le voyant et la couleur d'un verdict. */
function teinteVerdict(t, genre) {
  if (genre === "pic") return { led: "rouge", couleur: ROUGE };
  if (genre === "bugs") return { led: "blocked", couleur: t.blocked };
  return { led: "done", couleur: t.done };
}

/** Un faux état pour `herdr-app check` : de quoi traverser tout le rendu. */
function exemple() {
  const fin = Date.now() - 23 * 60_000;
  const barres = (vals, nouvelles = []) =>
    Array.from({ length: 24 }, (_, i) => {
      const v = vals[i] ?? 0;
      return { v, h: v / Math.max(1, ...vals), apres: i >= 12, avenir: i > 16, nouvelle: nouvelles.includes(i) };
    });
  const msg = (service, message, n, premier) => ({ service, message, n, premier: fin + premier * 60_000, lien: "https://grafana.exemple.com" });
  return {
    mep: { projet: "Projet", gitlab: "groupe/projet", tag: "v1.251.0", fin, depot: "/tmp/projet", dansLHeure: true },
    verdict: { genre: "pic", titre: "Pic sur marketplace", lignes: ["41 erreurs, 1 d'habitude à cette heure", "dont 1 bug probable", "1 erreur attendue, à faire taire"] },
    services: [
      { nom: "marketplace", n: 41, attendu: 0.6, pic: true, barres: barres([2, 1, 2, 1, 1, 2, 0, 0, 1, 0, 1, 0, 6, 20, 16, 14, 8], [13]) },
      { nom: "saas", n: 3, attendu: 1.5, pic: false, barres: barres([1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 1]) },
      { nom: "worker", n: 0, attendu: 0, pic: false, barres: barres([]) },
    ],
    bugs: [{ ...msg("marketplace", "Error while getting products insurance info: TypeError: Cannot read properties of undefined (reading 'error')", 38, 4), genre: "bug", raison: "exception de programmation", par: "regle" }],
    attendues: [{ ...msg("marketplace", "[Checkout] Failed to send email for order <id> Invalid email address", 2, 12), genre: "attendue", raison: "refus 406 d'un service", par: "regle", statut: 406 }],
    connues: [msg("saas", "delivery_municipality_lookup_failed", 2, 9), msg("saas", "Error in payment webhook", 1, 15)],
    compte: 1,
    incomplet: false,
    retard: false,
    lu: Date.now(),
  };
}

export default class Prod extends View {
  init(_props, cx) {
    this.etat = null;
    this.erreur = null;
    this.commande = null;
    this.chargement = false;
    /** Les erreurs connues sont repliées ; un clic les déplie. */
    this.connuesOuvertes = false;
    /** Les erreurs dépliées (clé : service + message) : message complet, détail, lien Grafana. */
    this.ouvertes = new Set();
    /** Ce qu'une action vient de faire (« confié à Claude… »), montré dans le pied. */
    this.message = null;

    // `herdr-app check` exécute init pour de vrai : ni minuterie ni réseau.
    if (checking()) {
      this.etat = exemple();
      this.connuesOuvertes = true;
      return;
    }

    this.relis(cx);
    cx.timer.every(CADENCE_MS, (cx) => {
      if (win()?.visible === false) return;
      const e = this.etat;
      const auRepos = e && !this.erreur && !e.mep?.dansLHeure && Date.now() - (e.lu ?? 0) < CADENCE_REPOS_MS;
      if (!auRepos) this.relis(cx);
      else cx.notify(); // l'âge « il y a … » avance quand même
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
        this.message = null;
        this.commande = null;
        setShared(PARTAGE_COMPTE, this.etat.compte ?? 0);
      } catch (e) {
        // On garde le dernier état connu : Grafana lent ou le réseau coupé ne
        // doit pas vider le panneau sous les yeux de la personne.
        this.erreur = messageErreur(e);
        this.commande = e.commande ?? null;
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
   * Confie une erreur à une session Claude neuve, dans le dépôt du projet, sur
   * une nouvelle branche : un bug probable à corriger (promptCorriger), une
   * erreur attendue à ne plus loguer en erreur (promptNePlusLogger). L'onglet
   * s'ouvre dans le space qui tient déjà le dépôt, sinon dans un nouveau space.
   */
  confie(m, faire, cx) {
    const mep = this.etat?.mep;
    if (!mep?.depot) return;
    cx.spawn(async (cx) => {
      try {
        const installes = (await knownAgents()).filter((a) => a.installed);
        const agent = installes.find((a) => a.key === "claude") ?? installes[0];
        if (!agent) throw new Error("Aucun agent installé");
        const task = faire === "corriger" ? promptCorriger(m, mep) : promptNePlusLogger(m, mep);
        const lancement = { folder: mep.depot, argv: agent.run, task };
        const nom = mep.depot.split("/").pop()?.toLowerCase();
        const ici = spaces().filter((s) => !s.machine);
        const espace =
          ici.find((s) => s.folder?.replace(/\/+$/, "") === mep.depot) ??
          ici.find((s) => s.named && s.name.toLowerCase() === nom);
        if (espace) run("tab.new", { space: espace.id, ...lancement });
        else run("space.new", lancement);
        this.message = `confié à Claude, ${espace ? `onglet dans ${espace.name}` : "nouveau space"}`;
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
      if (this.commande) return vide("Range un jeton Grafana (compte de service, lecture) dans le trousseau : la commande est dans l'infobulle du pied.");
      return this.erreur ? v_flex().flex_1() : vide("Lecture de Grafana…");
    }
    if (!e.mep) return vide("Aucune mise en production trouvée dans les derniers pipelines de tag.");
    if (!e.services) return v_flex().flex_1().px(8).py(10).child(this.carte(t, e));

    return v_flex().id("prod-corps").flex_1().min_h(0).overflow_y_scrollbar().px(8).py(10).gap(12)
      .child(this.carte(t, e))
      .child(this.services(t, e))
      .when((e.bugs ?? []).length > 0, (el) => el.child(this.liste(t, "BUGS PROBABLES", e.bugs, "bug")))
      .when((e.attendues ?? []).length > 0, (el) => el.child(this.liste(t, "ERREURS ATTENDUES", e.attendues, "attendue")))
      .when(e.connues.length > 0, (el) => el.child(this.connues(t, e)));
  }

  /**
   * La carte du haut : tag, temps écoulé, puis le verdict. Pendant l'heure, la
   * barre avance ; après, elle est pleine et grise, et le verdict est celui de
   * l'heure qui a suivi la MEP.
   */
  carte(t, e) {
    const dansLHeure = e.mep.dansLHeure;
    const ecoule = Math.min(60, Math.max(0, Math.floor((Date.now() - e.mep.fin) / 60_000)));
    const { led: marque, couleur } = teinteVerdict(t, e.verdict?.genre);
    const quand = dansLHeure ? `+${ecoule} min / 60` : `MEP ${ilYa(e.mep.fin)}`;
    return v_flex().flex_none().mx(2).px(12).py(10).gap(7).rounded(6).bg(t.raised)
      .child(h_flex().items_center().text_size(11.5).text_color(t.muted).font_family(MONO).font_weight(400)
        .child(div().flex_1().min_w(0).truncate().child(`${e.mep.tag} · ${e.mep.projet}`))
        .child(div().flex_none().text_color(t.dim).child(quand)))
      .child(div().h(3).rounded(2).bg(t.chrome)
        .child(div().h_full().rounded(2).bg(dansLHeure ? t.accent : t.border).w(dansLHeure ? `${Math.round((ecoule / 60) * 100)}%` : "100%")))
      .child(h_flex().items_center().gap(9).pt(3)
        .child(led(t, e.verdict ? marque : "idle"))
        .child(div().flex_1().min_w(0).truncate().text_size(14).font_medium().text_color(couleur)
          .child(e.verdict?.titre ?? "Calcul en cours…")))
      .child(v_flex().pl(21).text_size(12).text_color(t.muted).font_family(MONO).font_weight(400)
        .children((e.verdict?.lignes ?? []).map((l) => div().child(l)))
        .when(!dansLHeure && Boolean(e.verdict), (el) => el.child(div().text_color(t.dim).child("dans l'heure qui a suivi la MEP"))));
  }

  /** Titre encadré façon sérigraphie, effectif, filet. */
  titre(t, libelle, n) {
    return h_flex().flex_none().items_center().gap(8).px(6).pt(4).pb(6)
      .child(div().flex_none().px(5).rounded(2).border(1).border_color(t.muted)
        .text_size(9.5).line_height("14px").font_semibold().text_color(t.foreground).child(libelle))
      .child(div().flex_none().text_size(11).text_color(t.dim).font_family(MONO).font_weight(400).child(String(n)))
      .child(div().flex_1().h(1).bg(t.border));
  }

  services(t, e) {
    return v_flex().flex_none().gap(2)
      .child(this.titre(t, "SERVICES", e.services.length))
      .children(e.services.map((s) =>
        h_flex().id(`prod-s-${s.nom}`).items_center().gap(9).px(8).py(6).rounded(6)
          .tooltip(`${s.app ?? s.nom} : ${s.n} erreur${s.n > 1 ? "s" : ""} depuis la MEP, ${Math.round(s.attendu)} d'habitude`)
          .child(led(t, s.pic ? "rouge" : "done"))
          .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(t.foreground).child(s.nom))
          .child(this.histogramme(t, s.barres))
          .child(h_flex().flex_none().w(72).justify_end().gap(3).text_size(11.5).font_family(MONO).font_weight(400)
            .child(div().text_color(s.pic ? ROUGE : t.muted).child(String(s.n)))
            .child(div().text_color(t.dim).child(`/ ${Math.round(s.attendu)}`))),
      ));
  }

  /** 24 barres de 5 min, le trait accent à la MEP ; à venir en creux, rouges quand une nouvelle y apparaît. */
  histogramme(t, barres) {
    const HAUT = 18;
    const barre = (b) => {
      const couleur = b.avenir ? t.raised : b.nouvelle ? ROUGE : teinte(t.dim, "99");
      const h = b.avenir ? HAUT : b.v > 0 ? Math.max(2, Math.round(b.h * HAUT)) : 1;
      return div().flex_1().h(h).rounded_t(1).bg(couleur);
    };
    return h_flex().flex_none().w(120).h(HAUT).items_end().gap(1)
      .children(barres.slice(0, 12).map(barre))
      .child(div().flex_none().w(1).h(HAUT + 4).bg(t.accent))
      .children(barres.slice(12).map(barre));
  }

  /**
   * Une liste d'erreurs : voyant, message, nombre ; un clic déplie le détail.
   * `genre` : "bug" (rouge, alerte), "attendue" (corail, à faire taire) ou
   * "connue" (gris).
   */
  liste(t, libelle, messages, genre) {
    return v_flex().flex_none().gap(2)
      .child(this.titre(t, libelle, messages.length))
      .children(messages.map((m, i) => this.erreurLigne(t, m, `${genre}-${i}`, genre)));
  }

  /**
   * Une erreur. Repliée : voyant, message sur une ligne, nombre. Dépliée : le
   * message complet tel qu'il a été écrit, pourquoi elle est rangée là,
   * service, nombre, première apparition ; ↗ pour Grafana, et pour une erreur
   * attendue, de quoi la faire taire.
   */
  erreurLigne(t, m, id, genre) {
    const k = `${m.service}\u0000${m.message}`;
    const ouverte = this.ouvertes.has(k);
    const depuis = Math.max(0, Math.round((m.premier - (this.etat?.mep?.fin ?? 0)) / 60_000));
    const marque = { bug: "rouge", attendue: "blocked" }[genre] ?? "idle";
    const couleurNombre = { bug: ROUGE, attendue: t.blocked }[genre] ?? t.dim;
    const bascule = (_e, cx) => {
      if (this.ouvertes.has(k)) this.ouvertes.delete(k);
      else this.ouvertes.add(k);
      cx.notify();
    };
    const ligne = v_flex().id(`prod-${id}`).px(8).py(6).gap(6).rounded(6)
      .border(1).border_color(ouverte ? t.border : "#00000000")
      .when(ouverte, (el) => el.bg(t.raised))
      .hover((s) => s.border_color(t.border))
      .cursor_pointer()
      .on_click(bascule)
      .child(h_flex().items_center().gap(9)
        .child(led(t, marque))
        .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(genre === "connue" ? t.muted : t.foreground).child(m.message))
        .child(div().flex_none().text_size(11.5).text_color(couleurNombre).font_family(MONO).font_weight(400).child(`${m.n}×`))
        .child(div().flex_none().w(10).text_size(10).text_color(t.dim).child(ouverte ? "▴" : "▸")));
    if (!ouverte) return ligne;

    const bouton = (suffixe, texte, infobulle, action) =>
      h_flex().id(`prod-${id}-${suffixe}`).flex_none().h(22).px(7).gap(5).items_center().rounded(3)
        .border(1).border_color(t.input).text_size(11.5).text_color(t.foreground)
        .tooltip(infobulle).hover((s) => s.bg(t.hover)).cursor_pointer()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          action(cx);
        })
        .child(texte);

    return ligne.child(v_flex().pl(21).gap(6)
      .child(div().text_size(12).line_height("18px").text_color(t.muted).font_family(MONO).font_weight(400).child(m.exemple || m.message))
      .when(Boolean(m.raison), (el) => el.child(div().text_size(11.5).text_color(t.dim).font_family(MONO).font_weight(400)
        .child(`${genre === "bug" ? "Bug probable" : "Attendue"} : ${m.raison}${m.par === "claude" ? " (avis de Claude)" : ""}`)))
      .child(h_flex().items_center().gap(8).text_size(11.5).text_color(t.dim)
        .child(div().flex_none().px(5).rounded(3).bg(t.chrome).text_color(t.muted).font_family(MONO).font_weight(400).child(m.service))
        .child(div().flex_1().min_w(0).truncate().font_family(MONO).font_weight(400).child(`${m.n} fois · première à +${depuis} min`))
        .child(bouton("grafana", "↗ Grafana", "Ouvrir dans Grafana Explore", () => this.ouvre(m.lien))))
      .when(genre === "bug", (el) => el.child(h_flex()
        .child(bouton("corriger", "✎ Corriger",
          "Une session Claude dans le dépôt : nouvelle branche, cherche la cause en partant du diff de la MEP",
          (cx) => this.confie(m, "corriger", cx)))))
      .when(genre === "attendue", (el) => el.child(h_flex()
        .child(bouton("taire", "✎ Ne plus logger en erreur",
          "Une session Claude dans le dépôt : nouvelle branche, et l'erreur ne remonte plus en « error »",
          (cx) => this.confie(m, "taire", cx))))));
  }

  /** Les connues, repliées en une ligne grise ; un clic les déplie. */
  connues(t, e) {
    if (this.connuesOuvertes) {
      return v_flex().flex_none()
        .child(this.liste(t, "CONNUES", e.connues, "connue"))
        .child(this.repli(t, "Replier", "▴"));
    }
    const fois = e.connues.reduce((a, m) => a + m.n, 0);
    return v_flex().flex_none().gap(2)
      .child(this.titre(t, "CONNUES", e.connues.length))
      .child(this.repli(t, `${e.connues.length} message${e.connues.length > 1 ? "s" : ""} déjà vu${e.connues.length > 1 ? "s" : ""} · ${fois} fois`, "▸"));
  }

  repli(t, texte, fleche) {
    return h_flex().id(`prod-repli-${fleche}`).items_center().gap(9).px(8).py(6).rounded(6)
      .border(1).border_color("#00000000")
      .hover((s) => s.border_color(t.border))
      .cursor_pointer()
      .on_click((_e, cx) => {
        this.connuesOuvertes = !this.connuesOuvertes;
        cx.notify();
      })
      .child(led(t, "idle"))
      .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(t.dim).child(texte))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(fleche));
  }

  /** Le pied : l'erreur ou la fraîcheur, les réserves sur le calcul, puis ↻. */
  pied(t) {
    const e = this.etat;
    const reserves = [];
    if (e?.incomplet) reserves.push("référence incomplète");
    if (e?.retard) reserves.push("classement en retard");
    const texte = this.erreur ?? this.message ?? (this.chargement ? "lecture de Grafana…" : e?.lu ? `lu ${ilYa(e.lu)}` : "");
    return h_flex().flex_none().h(34).px(12).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5)
      .when(reserves.length > 0, (el) => el.child(div().flex_none().text_color(t.blocked).child(reserves.join(" · "))))
      .child(div().id("prod-pied").flex_1().min_w(0).truncate().text_right().font_family(MONO).font_weight(400).text_color(this.erreur ? t.blocked : this.message ? t.accent : t.dim)
        .when(Boolean(this.commande), (el) => el.tooltip(`À ranger dans le trousseau :\n${this.commande}`))
        .child(texte))
      .child(div().id("prod-relire").w(24).h(22).flex_none().flex().items_center().justify_center().rounded(3)
        .border(1).border_color(t.input).text_size(12).text_color(t.foreground)
        .tooltip("Relire Grafana").hover((s) => s.bg(t.hover)).cursor_pointer()
        .on_click((_e, cx) => this.relis(cx))
        .child("↻"));
  }
}
