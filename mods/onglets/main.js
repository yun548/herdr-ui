/**
 * Une barre d'onglets au-dessus d'un `stack` de la mise en page : un clic
 * montre l'enfant voulu (`layout.select`), comme Files/Changes.
 *
 * Tout vient des props posées par le layout (voir layout/ancrer-onglets.py) :
 *
 *   { "stack": "droite-corps",
 *     "onglets": [ { "id": "pipelines-body", "titre": "Pipelines", "compte": "pipelines.compte" },
 *                  { "id": "slack-body", "titre": "Slack", "compte": "slack-inbox.compte", "vif": true } ] }
 *
 * `compte` est une clé de `shared` : le mod de l'onglet y pose un nombre, la
 * barre l'affiche à côté du titre, précédé d'une LED, et le masque à 0.
 * `vif` : LED « bloqué » et nombre en couleur d'alerte (des messages qui
 * attendent). Sinon `etat` (clé de `shared`, ex. "pipelines.etat") donne la
 * LED : "blocked" | "working" | "done" | "idle", le nombre restant discret.
 */

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, layout, props, run, shared, theme } from "herdr";

import { pastille } from "./src/pastille.js";
import { aEveiller } from "./src/eveil.js";

/** Le petit texte gris (âges, compteurs, détails) : Fira Code, livrée dans mods/sheet-tree/fonts/. */
const MONO = "Fira Code";
/** Le texte de l'interface en 500 (Medium) ; le petit texte gris en Fira Code se remet à 400. */
const POIDS = 500;
const graisse = (el) => div().size_full().flex().flex_col().font_weight(POIDS).child(el);
/** Le temps de laisser chaque onglet se dessiner (et lancer son mod) avant de passer au suivant. */
const PAS_EVEIL_MS = 400;
/**
 * Une fois par lancement de Herdr : la barre peut être recréée (changement de
 * mise en page) sans qu'on refasse défiler les onglets, déjà lancés.
 */
let eveilFait = false;

/** La LED partagée par les mods (même code partout) : douille de 12 px et un repère par état. */
function led(t, etat) {
  const socle = div().size(12).flex_none().flex().items_center().justify_center().rounded_full().bg("#0000004d");
  if (etat === "working") return socle.child(div().size(8).rounded_full().bg(t.working));
  if (etat === "blocked") return socle.child(div().size(7).rounded(1).bg(t.blocked));
  if (etat === "done") return socle.child(div().size(8).rounded_full().border(1.5).border_color(t.done));
  return socle.child(div().size(5).rounded_full().bg(t.idle + "80"));
}

function trouve(noeud, id) {
  if (noeud?.id === id) return noeud;
  for (const enfant of noeud?.children ?? []) {
    const r = trouve(enfant, id);
    if (r) return r;
  }
  return null;
}

export default class Onglets extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.stack = p.stack ?? null;
    this.onglets = Array.isArray(p.onglets) ? p.onglets : [];
    if (checking()) {
      if (!this.onglets.length) {
        this.stack = "corps";
        this.onglets = [{ id: "a", titre: "Pipelines" }, { id: "b", titre: "Slack", vif: true }];
      }
      return;
    }
    this.eveille(cx);
  }

  /**
   * Au démarrage, chaque onglet caché est montré une fois pour que son mod se
   * lance et commence à lire ses données, puis on revient à l'onglet affiché
   * (voir src/eveil.js).
   */
  eveille(cx) {
    if (eveilFait || !this.stack) return;
    eveilFait = true;
    const suite = aEveiller(this.onglets, trouve(layout(), this.stack)?.active);
    suite.forEach((id, i) => {
      cx.timer.after((i + 1) * PAS_EVEIL_MS, () => run("layout.select", { stack: this.stack, child: id }));
    });
  }

  render() {
    return graisse(this.vue());
  }

  vue() {
    const t = theme();
    const actif = trouve(layout(), this.stack)?.active ?? this.onglets[0]?.id;
    return h_flex().size_full().px(14).gap(18).items_stretch().bg(t.chrome).border_b_1().border_color(t.border)
      .children(this.onglets.map((o) => this.onglet(t, o, o.id === actif)));
  }

  onglet(t, o, choisi) {
    const p = pastille(o, o.compte ? shared(o.compte) : null, o.etat ? shared(o.etat) : null);
    return v_flex().id(`onglet-${o.id}`).h_full().flex_none()
      .when(!choisi, (el) => el.cursor_pointer())
      .on_click(() => {
        if (!choisi && this.stack) run("layout.select", { stack: this.stack, child: o.id });
      })
      .child(
        h_flex().flex_1().items_center().gap(7).text_size(14.5)
          .text_color(choisi ? t.foreground : t.dim)
          .when(choisi, (el) => el.font_semibold())
          .when(!choisi, (el) => el.hover((s) => s.text_color(t.muted)))
          .child(o.titre)
          .when(p !== null, (el) => el.child(
            h_flex().items_center().gap(5).text_size(11).font_family(MONO).font_weight(400).font_semibold()
              .text_color(p.vif ? t.blocked : t.muted)
              .child(led(t, p.etat))
              .child(String(p.compte)),
          )),
      )
      // Le soulignement de l'onglet actif, posé sur la bordure du bas.
      .child(div().h(2).flex_none().rounded(1).bg(choisi ? t.accent : "#00000000"));
  }
}
