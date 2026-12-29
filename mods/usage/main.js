/**
 * Bande Usage : où en sont mes limites, épinglée en bas de la colonne des
 * spaces. Deux onglets : Claude (Claude Code) et Command Code.
 *
 * Ce fichier ne contient que l'hôte et l'affichage. Les règles (ce qu'une
 * jauge vaut, ce qu'elle dit, quand un relevé n'est plus croyable) vivent dans
 * src/, sans rien savoir de Herdr, et sont couvertes par `npm test`.
 */

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, exec, layout, theme, window as win } from "herdr";

import { bande } from "./src/usage.js";
import { metre, voyant } from "./src/segments.js";

/**
 * Le status line de chaque session réécrit le relevé toutes les 15 s
 * (`refreshInterval`) : la bande suit au même rythme, pour que les deux
 * affichages ne s'écartent jamais plus de quelques secondes.
 */
const CADENCE_MS = 15_000;

/** Command Code se lit sur le réseau : une fois par minute suffit. */
const CADENCE_CC_MS = 60_000;

const ONGLETS = [
  { cle: "claude", titre: "CLAUDE" },
  { cle: "cc", titre: "COMMAND CODE" },
];

/** En dessous, la colonne est repliée en rail : plus de place pour les mots. */
const LARGEUR_REPLIEE = 160;

/** Le petit texte gris (âges, compteurs, détails) : Fira Code, livrée dans mods/sheet-tree/fonts/. */
const MONO = "Fira Code";
/** Le texte de l'interface en 500 (Medium) ; le petit texte gris en Fira Code se remet à 400. */
const POIDS = 500;
const graisse = (el) => div().size_full().flex().flex_col().font_weight(POIDS).child(el);

/**
 * Les voyants des onglets : vert, jaune, rouge. Aucun thème de Herdr n'a de
 * jaune ; on prend celui de la palette du thème (Catppuccin) s'il n'en donne pas.
 */
const VOYANT = { bas: (t) => t.done, moyen: (t) => t.yellow ?? "#f9e2af", haut: (t) => t.blocked, vide: (t) => t.raised ?? t.hover };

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
    this.cc = { releve: null, etat: null, erreur: null, chargement: true };
    this.onglet = localStorage.getItem("usage.onglet") === "cc" ? "cc" : "claude";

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
      this.cc = { releve: this.releve, etat: null, erreur: null, chargement: false };
      return;
    }

    this.rafraichis(cx);
    this.rafraichisCc(cx);
    cx.timer.every(CADENCE_MS, (cx) => {
      // Fenêtre cachée : rien à montrer, donc rien à relire.
      if (win()?.visible === false) return;
      this.rafraichis(cx);
    });
    cx.timer.every(CADENCE_CC_MS, (cx) => {
      if (win()?.visible === false) return;
      this.rafraichisCc(cx);
    });
  }

  rafraichisCc(cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await exec("node", [`${appHome()}/mods/usage/commandcode.mjs`], { timeout: 12_000 });
        if (r.code !== 0) throw new Error((r.stderr || "").trim() || `code ${r.code}`);
        const { releve, etat } = JSON.parse(r.stdout);
        // « pas connecté », « session expirée » : une réponse franche, on vide.
        this.cc.releve = etat ? null : releve;
        this.cc.etat = etat ?? null;
        this.cc.erreur = null;
      } catch (e) {
        // Un hoquet réseau : comme pour Claude, on garde le dernier relevé connu.
        this.cc.erreur = String(e?.message ?? e);
      } finally {
        this.cc.chargement = false;
        cx.notify();
      }
    });
  }

  choisis(onglet, cx) {
    this.onglet = onglet;
    localStorage.setItem("usage.onglet", onglet);
    cx.notify();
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
    return graisse(this.vue());
  }

  vue() {
    const t = theme();
    const largeur = trouve(layout(), "sidebar")?.size?.px ?? 268;
    const etroit = largeur < LARGEUR_REPLIEE;
    const cc = this.onglet === "cc";
    const vue = cc ? bande(this.cc.releve, new Date()) : bande(this.releve, new Date(), this.seuils);

    if (etroit) {
      return v_flex().size_full().min_h(0).px(6).py(8).gap(8)
        .children(vue.jauges.map((j) => this.barre(j, t, true)));
    }

    // Une carte posée sur la colonne, comme la maquette : fond légèrement
    // relevé, coins arrondis, et de l'air autour des jauges.
    return v_flex()
      .size_full()
      .min_h(0)
      .px(14)
      .py(10)
      .child(this.entete(t, vue))
      // Command Code n'a pas de tour en cours : sa ligne laisse la place à la 3e jauge.
      .when(!cc, (el) => el.child(this.tour(t, vue)))
      .children(vue.jauges.map((j, i) => this.jauge(j, t, i)));
  }

  /**
   * Les deux onglets (l'actif encadré, l'autre en gris, cliquable), un filet
   * qui occupe le reste, puis le modèle (Claude), ou l'âge du relevé et ce qui
   * manque (Command Code).
   */
  entete(t, vue) {
    const cc = this.onglet === "cc";
    // Chaque onglet porte un voyant par fenêtre, lu même quand il n'est pas affiché.
    const maintenant = new Date();
    const vues = {
      claude: cc ? bande(this.releve, maintenant, this.seuils) : vue,
      cc: cc ? vue : bande(this.cc.releve, maintenant),
    };
    const modele = cc
      ? this.cc.etat ?? (this.cc.erreur && !this.cc.releve ? "illisible" : vue.age ?? (this.cc.chargement ? "…" : vue.jauges.length === 0 ? "pas de relevé" : null))
      : vue.session?.modele ?? (vue.jauges.length === 0 ? "pas de relevé" : null);
    return h_flex()
      .h(16)
      .flex_none()
      .items_center()
      .gap(6)
      .children(ONGLETS.map(({ cle, titre }) => {
        const actif = cle === this.onglet;
        return div()
          .id(`usage-onglet-${cle}`)
          .flex_none()
          .px(5)
          .rounded(2)
          .border_1()
          .border_color(actif ? t.muted : "#00000000")
          .text_size(9.5)
          .font_semibold()
          .text_color(actif ? t.foreground : t.dim)
          .when(!actif, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground))
            .on_click((_e, cx) => this.choisis(cle, cx)))
          .flex()
          .items_center()
          .gap(5)
          .tooltip(this.resume(cle, vues[cle]))
          .child(titre)
          .child(this.voyants(t, vues[cle]));
      }))
      .child(div().flex_1().h(1).bg(t.border))
      .when(Boolean(modele), (el) =>
        el.child(div().flex_none().text_size(11.5).text_color(t.dim).font_family(MONO).font_weight(400).child(modele)),
      );
  }

  /** Un petit carré par fenêtre, à la couleur de son usage. */
  voyants(t, vue) {
    return h_flex()
      .flex_none()
      .gap(2)
      .children(vue.jauges.map((j) => div().size(6).rounded(1).bg(VOYANT[voyant(j.utilise)](t))));
  }

  /** L'infobulle d'un onglet : chaque fenêtre et son chiffre, ou ce qui manque. */
  resume(cle, vue) {
    if (cle === "cc" && this.cc.erreur) return this.cc.erreur;
    if (cle === "cc" && this.cc.etat) return `Command Code : ${this.cc.etat}`;
    if (vue.jauges.length === 0) return "pas de relevé";
    return vue.jauges.map((j) => `${j.titre} : ${j.texte}`).join("\n");
  }

  /** Ce que le tour a consommé, puis l'âge du relevé s'il a vieilli. */
  tour(t, vue) {
    const second = this.erreur && !this.releve ? "illisible" : vue.age ?? (this.chargement ? "…" : null);
    return h_flex()
      .h(15)
      .mt(6)
      .flex_none()
      .items_center()
      .gap(10)
      .text_size(11.5)
      .font_family(MONO).font_weight(400)
      .when(Boolean(vue.session), (el) =>
        el.child(div().min_w_0().truncate().text_color(t.muted).child(vue.session.tokens)),
      )
      .when(Boolean(second), (el) =>
        el.child(div().flex_none().text_color(t.dim).child(second)),
      );
  }

  /** Le libellé et ce qui est consommé, puis la barre en dessous. */
  jauge(j, t, i) {
    return v_flex()
      .flex_none()
      .mt(i === 0 ? 10 : 9)
      .gap(4)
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
              .font_family(MONO).font_weight(400)
              .child(j.remise ? `${j.texte} · réinit. ${j.remise}` : j.texte),
          ),
      )
      .child(this.barre(j, t, false));
  }

  /**
   * Mètre segmenté : 20 cases de 6 px, allumées en accent (ou en « bloqué »
   * dès 80 %), les autres sur le fond relevé. Sans relevé, tout est éteint.
   */
  barre(j, t, compacte) {
    const { cases, alerte } = metre(j.utilise);
    const allume = alerte ? t.blocked : t.accent;
    const eteint = t.raised ?? t.hover;
    return h_flex()
      .w_full()
      .h(6)
      .flex_none()
      .gap(2)
      .when(compacte, (el) => el.tooltip(`${j.titre} — ${j.texte}`))
      .children(cases.map((on) => div().flex_1().h_full().rounded(1).bg(on ? allume : eteint)));
  }
}
