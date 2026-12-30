/**
 * Le rail à gauche : quatre boutons icône (Agents, CI, Comptoir, Tilt) qui choisissent
 * le panneau principal, l'enfant du stack `principal` de la mise en page
 * (`layout.select`, voir layout/ancrer-panneaux.py). Le bloc porte
 * `window_drag` : la zone vide du haut (feux de la fenêtre) déplace la fenêtre,
 * les boutons s'excluent du glisser en arrêtant l'appui.
 *
 * Badges : `shared("ci.etat")` et `shared("tilt.etat")` (LED), `shared("comptoir.compte")` (pastille
 * corail, masquée à 0), et la LED de l'agent le plus urgent pour Agents.
 * ⌘K (`rail.tilt-activer`) montre le panneau Tilt et y ouvre « Activer… ».
 * Au lancement, le rail montre une fois chaque panneau et onglet caché pour que
 * son mod démarre et lise ses données (voir src/eveil.js).
 * La logique pure est dans src/rail.js et src/eveil.js.
 */

import { View, div, svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { agents, checking, layout, nextCommand, run, setShared, shared, theme } from "herdr";

import { PANNEAUX, STACK, badge, panneauActif } from "./src/rail.js";
import { planEveil } from "./src/eveil.js";

/** Le petit texte gris : Fira Code, livrée dans mods/sheet-tree/fonts/. */
const MONO = "Fira Code";
const POIDS = 500;
const graisse = (el) => div().size_full().flex().flex_col().font_weight(POIDS).child(el);

const HAUT_PX = 46;
const BOUTON_PX = 32;
const ECART_PX = 8;
/** Le temps de laisser chaque panneau se dessiner (et lancer son mod) avant de passer au suivant. */
const PAS_EVEIL_MS = 400;

/** La LED partagée par les mods (même code partout) : douille de 12 px et un repère par état. */
function led(t, etat) {
  const socle = div().size(12).flex_none().flex().items_center().justify_center().rounded_full().bg("#0000004d");
  if (etat === "working") return socle.child(div().size(8).rounded_full().bg(t.working));
  if (etat === "blocked") return socle.child(div().size(7).rounded(1).bg(t.blocked));
  if (etat === "done") return socle.child(div().size(8).rounded_full().border(1.5).border_color(t.done));
  return socle.child(div().size(5).rounded_full().bg(t.idle + "80"));
}

/** Empêche l'appui sur un bouton de démarrer le glisser de la fenêtre (`window_drag`). */
const sansGlisser = (_e, cx) => cx.stop_propagation();

export default class Rail extends View {
  init(_props, cx) {
    // Tout se lit dans layout(), shared() et agents() ; seul ⌘K demande une écoute.
    this.exemple = checking();
    if (this.exemple) return;
    this.eveille(cx);
    // ⌘K (keys.json, `rail.tilt-activer`) : le rail est toujours affiché, le panneau Tilt pas
    // forcément ; on le montre et on lui demande d'ouvrir « Activer… » (`tilt.palette`).
    cx.spawn(async () => {
      for (;;) {
        if ((await nextCommand()) !== "tilt-activer") continue;
        run("layout.select", { stack: STACK, child: "tilt-body" });
        setShared("tilt.palette", Date.now());
      }
    });
  }

  /**
   * Une fois par lancement de Herdr : montre chaque enfant caché des stacks
   * (panneaux du rail, onglets de droite) puis remet chaque stack comme il
   * était. Le drapeau vit sur globalThis pour qu'enregistrer ce fichier, qui
   * recharge le rail, ne refasse pas défiler des panneaux déjà lancés.
   */
  eveille(cx) {
    if (globalThis.__herdrUiEveilFait) return;
    globalThis.__herdrUiEveilFait = true;
    planEveil(layout()).forEach((pas, i) => {
      cx.timer.after((i + 1) * PAS_EVEIL_MS, () => run("layout.select", pas));
    });
  }

  render() {
    return graisse(this.vue());
  }

  vue() {
    const t = theme();
    const actif = this.exemple ? "ci-body" : panneauActif(layout());
    const source = this.exemple
      ? { shared: (k) => ({ "ci.etat": "blocked", "comptoir.compte": 3 })[k], agents: () => [{ status: "working" }] }
      : { shared, agents };
    const courant = PANNEAUX.find((p) => p.id === actif) ?? PANNEAUX[0];
    return v_flex().size_full().items_center().bg(t.chrome).border_r_1().border_color(t.border)
      .child(div().h(HAUT_PX).w_full().flex_none())
      .child(
        v_flex().gap(ECART_PX).items_center()
          .children(PANNEAUX.map((p) => this.bouton(t, p, p.id === actif, badge(p, source)))),
      )
      .child(div().flex_1())
      .child(
        div().h(28).flex_none().flex().items_center().justify_center()
          .text_size(9.5).font_family(MONO).font_weight(400).text_color(t.dim)
          .child(courant.touche),
      );
  }

  bouton(t, p, choisi, b) {
    return div().id(`rail-${p.id}`).relative().size(BOUTON_PX).flex_none().flex().items_center().justify_center()
      .rounded(8).border(1.5).border_color(choisi ? t.accent : "#00000000")
      .text_color(choisi ? t.foreground : t.muted)
      .when(!choisi, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)))
      .tooltip(`${p.titre}  ${p.touche}`)
      .on_mouse_down("left", sansGlisser)
      .on_click(() => {
        if (!choisi) run("layout.select", { stack: STACK, child: p.id });
      })
      .child(svg(`mods/rail/icons/${p.icone}.svg`).size(18))
      .when(b?.type === "led", (el) => el.child(div().absolute().top(2).right(2).child(led(t, b.etat))))
      .when(b?.type === "pastille", (el) => el.child(
        div().absolute().top(-4).right(-4).h(14).min_w(14).px(4).rounded_full().flex().items_center().justify_center()
          .bg(t.blocked).text_color(t.chrome).text_size(9).font_family(MONO).font_semibold()
          .child(b.texte),
      ));
  }
}
