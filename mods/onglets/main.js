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
 * barre l'affiche dans une pastille à côté du titre. `vif` : la pastille passe
 * en couleur d'accent quand le nombre n'est pas nul (des messages qui attendent).
 */

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, layout, props, run, shared, theme } from "herdr";

function trouve(noeud, id) {
  if (noeud?.id === id) return noeud;
  for (const enfant of noeud?.children ?? []) {
    const r = trouve(enfant, id);
    if (r) return r;
  }
  return null;
}

export default class Onglets extends View {
  init() {
    const p = props() ?? {};
    this.stack = p.stack ?? null;
    this.onglets = Array.isArray(p.onglets) ? p.onglets : [];
    if (checking() && !this.onglets.length) {
      this.stack = "corps";
      this.onglets = [{ id: "a", titre: "Pipelines" }, { id: "b", titre: "Slack", vif: true }];
    }
  }

  render() {
    const t = theme();
    const actif = trouve(layout(), this.stack)?.active ?? this.onglets[0]?.id;
    return h_flex().size_full().px(14).gap(18).items_stretch().bg(t.chrome).border_b_1().border_color(t.border)
      .children(this.onglets.map((o) => this.onglet(t, o, o.id === actif)));
  }

  onglet(t, o, choisi) {
    const brut = o.compte ? shared(o.compte) : null;
    const n = typeof brut === "number" ? brut : null;
    const vif = Boolean(o.vif) && n > 0;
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
          .when(n != null, (el) => el.child(
            h_flex().h(18).min_w(18).px(5).justify_center().items_center().rounded(9)
              .text_size(11).font_semibold()
              .bg(vif ? t.accent : t.raised).text_color(vif ? t.accent_foreground : t.muted)
              .child(String(n)),
          )),
      )
      // Le soulignement de l'onglet actif, posé sur la bordure du bas.
      .child(div().h(2).flex_none().rounded(1).bg(choisi ? t.accent : "#00000000"));
  }
}
