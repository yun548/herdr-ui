/**
 * Bande Usage : où en sont mes limites Claude Code, épinglée en bas de la
 * colonne des spaces.
 *
 * Ce fichier ne contient que l'hôte et l'affichage. Les règles (ce qu'une
 * jauge vaut, ce qu'elle dit, quand un relevé n'est plus croyable) vivent dans
 * src/, sans rien savoir de Herdr, et sont couvertes par `npm test`.
 */

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, exec, layout, theme, window as win } from "herdr";

import { bande } from "./src/usage.js";

/**
 * Le status line de chaque session réécrit le relevé toutes les 15 s
 * (`refreshInterval`) : la bande suit au même rythme, pour que les deux
 * affichages ne s'écartent jamais plus de quelques secondes.
 */
const CADENCE_MS = 15_000;

/** En dessous, la colonne est repliée en rail : plus de place pour les mots. */
const LARGEUR_REPLIEE = 160;

/** Chaque sévérité emprunte une couleur que tous les thèmes de Herdr ont. */
const COULEUR = { normale: "accent", alerte: "working", critique: "blocked" };

function trouve(noeud, id) {
  if (noeud?.id === id) return noeud;
  for (const enfant of noeud?.children ?? []) {
    const trouve_ = trouve(enfant, id);
    if (trouve_) return trouve_;
  }
  return null;
}

export default class Usage extends View {
  init(_props, cx) {
    this.releve = null;
    this.seuils = null;
    this.erreur = null;
    this.chargement = true;

    // `herdr-app check` exécute init pour de vrai : pas de minuterie ni de
    // processus fils sous vérification. On sème un relevé pour que la
    // vérification traverse le rendu peint, et pas seulement la bande vide.
    if (checking()) {
      this.chargement = false;
      this.seuils = { warning: 75, critical: 90 };
      this.releve = {
        at: Date.now(),
        session: { modele: "Opus", entree: 133_200, sortie: 894 },
        jauges: [
          {
            cle: "session",
            titre: "Session",
            pourcent: 21.1,
            remiseA: new Date(Date.now() + 3_600_000).toISOString(),
          },
          {
            cle: "semaine",
            titre: "Semaine",
            pourcent: 91.4,
            remiseA: new Date(Date.now() + 3 * 86_400_000).toISOString(),
          },
        ],
      };
      return;
    }

    this.rafraichis(cx);
    cx.timer.every(CADENCE_MS, (cx) => {
      // Fenêtre cachée : rien à montrer, donc rien à relire.
      if (win()?.visible === false) return;
      this.rafraichis(cx);
    });
  }

  rafraichis(cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await exec("node", [`${appHome()}/mods/usage/releve.mjs`, "lire"], {
          timeout: 10_000,
        });
        if (r.code !== 0) {
          throw new Error((r.stderr || "").trim() || `code ${r.code}`);
        }
        const { releve, seuils } = JSON.parse(r.stdout);
        this.releve = releve;
        this.seuils = seuils;
        this.erreur = null;
      } catch (e) {
        // On garde le dernier relevé connu : un hoquet ne doit pas vider la
        // bande sous les yeux de la personne.
        this.erreur = String(e?.message ?? e);
      } finally {
        this.chargement = false;
        cx.notify();
      }
    });
  }

  render() {
    const t = theme();
    const largeur = trouve(layout(), "sidebar")?.size?.px ?? 268;
    const etroit = largeur < LARGEUR_REPLIEE;
    const vue = bande(this.releve, new Date(), this.seuils);

    if (etroit) {
      return v_flex().size_full().min_h(0).px(6).py(8).gap(8)
        .children(vue.jauges.map((j) => this.barre(j, t, true)));
    }

    // Une carte posée sur la colonne, comme la maquette : fond légèrement
    // relevé, coins arrondis, et de l'air autour des jauges.
    return v_flex()
      .size_full()
      .min_h(0)
      .p(6)
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .px(14)
          .py(13)
          .rounded(10)
          .bg(t.raised)
          .child(this.entete(t, vue))
          .child(this.tour(t, vue))
          .children(vue.jauges.map((j, i) => this.jauge(j, t, i))),
      );
  }

  /** « Usage », puis en gris l'âge du relevé — la place du « plus plan ». */
  entete(t, vue) {
    const second = this.erreur && !this.releve ? "illisible" : vue.age ?? (this.chargement ? "…" : null);
    return h_flex()
      .h(16)
      .flex_none()
      .items_center()
      .gap(8)
      .child(div().text_size(13).font_medium().text_color(t.foreground).child("Usage"))
      .when(Boolean(second), (el) =>
        el.child(div().min_w_0().truncate().text_size(11.5).text_color(t.dim).child(second)),
      );
  }

  /** Le modèle du tour, puis ce qu'il a consommé. */
  tour(t, vue) {
    const session = vue.session;
    return h_flex()
      .h(15)
      .mt(9)
      .flex_none()
      .items_center()
      .gap(14)
      .text_size(11.5)
      .child(
        div()
          .flex_none()
          .text_color(t.dim)
          .child(session?.modele ?? (vue.jauges.length === 0 ? "pas de relevé" : "—")),
      )
      .when(Boolean(session), (el) =>
        el.child(div().min_w_0().truncate().text_color(t.muted).child(session.tokens)),
      );
  }

  /** Le libellé et ce qui est consommé, puis la barre en dessous. */
  jauge(j, t, i) {
    return v_flex()
      .flex_none()
      .mt(i === 0 ? 14 : 13)
      .gap(5)
      .child(
        h_flex()
          .h(15)
          .items_center()
          .justify_between()
          .gap(8)
          .text_size(11.5)
          .text_color(t.muted)
          .child(div().flex_none().child(j.titre))
          .child(
            div()
              .min_w_0()
              .truncate()
              .child(j.remise ? `${j.texte} · réinit. ${j.remise}` : j.texte),
          ),
      )
      .child(this.barre(j, t, false));
  }

  /**
   * Pas de piste derrière : la maquette ne montre que le plein, posé sur le
   * fond de la carte. Une fenêtre sans relevé ne montre donc aucune barre.
   */
  barre(j, t, compacte) {
    const rempli = j.utilise === null ? 0 : Math.max(0, Math.min(100, j.utilise));
    return div()
      .w_full()
      .h(4)
      .flex_none()
      .when(compacte, (el) => el.tooltip(`${j.titre} — ${j.texte}`))
      .when(rempli > 0, (el) =>
        el.child(div().h_full().rounded_full().bg(t.accent).w(`${rempli}%`)),
      );
  }
}
