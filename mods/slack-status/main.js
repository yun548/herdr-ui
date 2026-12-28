/**
 * Statut Slack : une petite carte au-dessus de la bande Usage, qui montre le
 * statut Slack du moment et ouvre un sélecteur pour en poser un autre, tiré
 * des packs français de switchboard.
 *
 * Deux visages, un mod : la carte dans la colonne, et le sélecteur (popup,
 * `props().choix`). Le sélecteur prévient la carte par `setShared` quand il a
 * posté. Ce fichier ne contient que l'hôte et l'affichage : les règles vivent
 * dans src/ et sont couvertes par `npm test`, le réseau dans statut.mjs.
 */

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  appHome,
  checking,
  closeOverlay,
  exec,
  layout,
  notify,
  openOverlay,
  props,
  setShared,
  shared,
  theme,
  window as win,
} from "herdr";

import { MIX, duree, glyphe, jusqua, packsDuJour, suggestions } from "./src/packs.js";

const MOD = "slack-status";
const PARTAGE = "slack-status.statut";

/** Quelqu'un peut changer son statut depuis son téléphone : on relit de temps en temps. */
const CADENCE_MS = 5 * 60_000;

/** En dessous, la colonne est repliée en rail : plus de place pour les mots. */
const LARGEUR_REPLIEE = 160;

function trouve(noeud, id) {
  if (noeud?.id === id) return noeud;
  for (const enfant of noeud?.children ?? []) {
    const r = trouve(enfant, id);
    if (r) return r;
  }
  return null;
}

async function statut(args, timeout = 15_000) {
  const r = await exec("node", [`${appHome()}/mods/${MOD}/statut.mjs`, ...args], { timeout });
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
  if (e.message === "sans-jeton") return "Pas de jeton Slack";
  if (e.message === "missing_scope") return "Jeton sans users.profile:write";
  if (e.message === "invalid_auth" || e.message === "token_revoked") return "Jeton Slack refusé";
  return e.message;
}

export default class SlackStatus extends View {
  init(_props, cx) {
    this.choix = Boolean(props()?.choix);
    this.glyphes = {};
    this.lignes = null;
    this.statut = null;
    this.lu = 0;
    this.erreur = null;
    this.commande = null;
    this.pack = MIX;
    this.tour = 0;
    this.envoi = null;

    if (checking()) {
      // `herdr-app check` exécute init pour de vrai : pas de réseau ni de
      // minuterie, mais un statut semé pour traverser le rendu peint.
      this.glyphes = { pizza: "🍕", rocket: "🚀" };
      this.lignes = {
        food: [{ code: "pizza", texte: "Pivot nutritionnel du midi", minutes: 45 }],
        startup: [{ code: "rocket", texte: "Disrupter le café" }],
      };
      this.statut = { texte: "Pivot nutritionnel du midi", code: "pizza", expireA: null };
      return;
    }

    this.chargePacks(cx);
    if (this.choix) return;
    this.relis(cx);
    cx.timer.every(CADENCE_MS, (cx) => {
      if (win()?.visible === false) return;
      this.relis(cx);
    });
  }

  chargePacks(cx) {
    cx.spawn(async (cx) => {
      try {
        const { lignes, glyphes } = await statut(["packs"]);
        this.lignes = lignes;
        this.glyphes = glyphes;
      } catch (e) {
        if (this.choix) this.erreur = messageErreur(e);
      } finally {
        cx.notify();
      }
    });
  }

  relis(cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await statut(["lire"]);
        this.statut = r.statut;
        this.lu = Date.now();
        this.erreur = null;
        this.commande = null;
      } catch (e) {
        this.erreur = messageErreur(e);
        this.commande = e.commande ?? null;
      } finally {
        cx.notify();
      }
    });
  }

  /** Le plus récent des deux : ce que la carte a lu, ou ce que le sélecteur vient de poser. */
  actuel() {
    const pose = shared(PARTAGE);
    if (pose && typeof pose === "object" && pose.at > this.lu) return pose.statut ?? null;
    return this.statut;
  }

  pose(item, cx) {
    if (this.envoi) return;
    this.envoi = item ? item.texte : "effacer";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = item ? await statut(["poster", JSON.stringify(item)]) : await statut(["effacer"]);
        setShared(PARTAGE, { statut: r.statut, at: Date.now() });
        if (this.choix) closeOverlay(props().overlay);
        else {
          this.statut = r.statut;
          this.lu = Date.now();
        }
      } catch (e) {
        const message = messageErreur(e);
        notify({ title: "Statut Slack", body: message, level: "error" });
        this.erreur = message;
      } finally {
        this.envoi = null;
        cx.notify();
      }
    });
  }

  ouvreChoix() {
    openOverlay({ mod: MOD, kind: "popup", width: 400, height: 460, props: { choix: true } });
  }

  render() {
    const t = theme();
    return this.choix ? this.selecteur(t) : this.carte(t);
  }

  // ——— La carte, dans la colonne ———

  carte(t) {
    const largeur = trouve(layout(), "sidebar")?.size?.px ?? 268;
    const s = this.actuel();
    const emoji = s ? glyphe(this.glyphes, s.code) : "";

    if (largeur < LARGEUR_REPLIEE) {
      return h_flex().id("slack-rail").size_full().items_center().justify_center().cursor_pointer()
        .tooltip(s ? `Slack : ${s.texte}` : "Slack : aucun statut")
        .on_click(() => this.ouvreChoix())
        .child(div().text_size(15).text_color(t.dim).child(s ? emoji || "💬" : "💬"));
    }

    const fin = s ? jusqua(s.expireA, new Date()) : null;
    const ligne = this.erreur
      ? div().flex_1().min_w(0).truncate().text_color(t.blocked)
          .when(Boolean(this.commande), (el) => el.tooltip(`À ranger dans le trousseau :\n${this.commande}`))
          .child(this.erreur)
      : s
        ? h_flex().flex_1().min_w(0).gap(6).items_center()
            .child(div().flex_none().text_size(13).child(emoji))
            .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).tooltip(s.texte).child(s.texte))
        : div().flex_1().min_w(0).truncate().text_color(t.dim).child("Aucun statut");

    return v_flex().id("slack-carte").size_full().min_h(0).px(14).py(9).gap(6)
      .child(
        h_flex().h(20).flex_none().items_center().gap(8)
          .child(
            div().flex_none().px(5).rounded(2).border_1().border_color(t.muted)
              .text_size(9.5).font_semibold().text_color(t.foreground).child("SLACK"),
          )
          .child(div().flex_1().h(1).bg(t.border))
          .when(Boolean(this.envoi || fin), (el) =>
            el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(this.envoi ? "envoi…" : fin)),
          )
          .when(Boolean(s) && !this.envoi, (el) => el.child(this.bouton(t, "slack-effacer", "✕", "Effacer le statut", (cx) => this.pose(null, cx))))
          .child(this.boiteChanger(t)),
      )
      .child(h_flex().h(18).flex_none().items_center().text_size(12.5).child(ligne));
  }

  /** « Changer » en bouton encadré. Le clic utilise son propre cx, jamais celui du render. */
  boiteChanger(t) {
    return div().id("slack-changer").flex_none().h(20).px(7).flex().items_center().rounded(3)
      .border_1().border_color(t.input).text_size(11).font_medium().text_color(t.foreground)
      .hover((s) => s.bg(t.hover)).cursor_pointer().tooltip("Choisir un statut")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.ouvreChoix();
      })
      .child("Changer");
  }

  bouton(t, id, texte, aide, action) {
    return div().id(id).flex_none().px(6).h(18).rounded(5).text_size(11.5).text_color(t.dim)
      .hover((s) => s.bg(t.selected).text_color(t.foreground)).cursor_pointer().tooltip(aide)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action(cx);
      })
      .child(texte);
  }

  // ——— Le sélecteur, en popup ———

  selecteur(t) {
    const maintenant = new Date();
    const racine = v_flex().size_full().min_h(0).bg(t.background).text_color(t.foreground);
    if (!this.lignes) {
      return racine.p(16).text_size(12.5).text_color(this.erreur ? t.blocked : t.dim)
        .child(this.erreur ?? "Chargement des statuts…");
    }
    const packs = packsDuJour(this.lignes, maintenant);
    const items = suggestions(this.lignes, this.pack, maintenant, this.tour);
    return racine
      .child(
        h_flex().flex_none().flex_wrap().gap(4).px(12).pt(12).pb(8)
          .children(packs.map((p) => {
            const actif = p.id === this.pack;
            return div().id(`slack-pack-${p.id}`).px(8).h(22).flex_none().rounded(6).text_size(11.5)
              .flex().items_center()
              .bg(actif ? t.selected : t.raised).text_color(actif ? t.foreground : t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
              .on_click((_e, cx) => {
                this.pack = p.id;
                this.tour = 0;
                cx.notify();
              })
              .child(p.titre);
          })),
      )
      .child(
        v_flex().id("slack-suggestions").flex_1().min_h(0).px(6).overflow_y_scrollbar()
          .children(items.map((item, i) => this.suggestion(t, item, i))),
      )
      .child(
        h_flex().h(40).flex_none().px(12).gap(8).items_center().border_t(1).border_color(t.border)
          .child(this.action(t, "slack-autres", "↻ Autres", () => { this.tour += 1; }))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(this.erreur ? t.blocked : t.dim)
            .child(this.envoi ? "Envoi à Slack…" : this.erreur ?? ""))
          .child(this.action(t, "slack-effacer-choix", "Effacer mon statut", (cx) => this.pose(null, cx))),
      );
  }

  suggestion(t, item, i) {
    return h_flex().id(`slack-suggestion-${i}`).min_h(34).flex_none().px(8).py(6).gap(10).rounded(7).items_center()
      .hover((s) => s.bg(t.hover)).cursor_pointer()
      .when(this.envoi === item.texte, (el) => el.bg(t.selected))
      .on_click((_e, cx) => this.pose(item, cx))
      .child(div().w(20).flex_none().text_size(15).child(glyphe(this.glyphes, item.code)))
      .child(div().flex_1().min_w(0).whitespace_normal().text_size(12.5).line_height("17px").child(item.texte))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(duree(item.minutes)));
  }

  action(t, id, texte, faire) {
    return div().id(id).flex_none().px(8).h(24).flex().items_center().rounded(6).text_size(12)
      .text_color(t.muted).bg(t.raised).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .on_click((_e, cx) => {
        faire(cx);
        cx.notify();
      })
      .child(texte);
  }
}
