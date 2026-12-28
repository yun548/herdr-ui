import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";

export { compteParEtat, etatAffiche, etatsAffiches, plusUrgent, urgence } from "./etat.js";

/**
 * La marque d'état d'un agent (voir etat.js pour les états) :
 * - blocked : étiquette « Needs you » — il attend ta réponse ;
 * - done : étiquette « Done » — il a fini, il attend d'être fermé ;
 * - working : un spinner — il travaille ;
 * - fond : une horloge — son tour est fini, il attend une tâche de fond ;
 * - idle : rien, son nom s'efface déjà.
 * `compact` réduit les étiquettes à « ! » et « ✓ » (rail, space, en-tête plié) ;
 * `still` fige le spinner (compteurs du pied). Renvoie null quand il n'y a rien à montrer.
 */
export function marque(t, status, { compact = false, still = false } = {}) {
  if (status === "blocked" || status === "done") {
    const c = t[status];
    return h_flex().h(compact ? 14 : 16).px(compact ? 0 : 5).when(compact, el => el.w(14)).flex_none()
      .items_center().justify_center().rounded(4).bg(c + "26").text_color(c)
      .text_size(compact ? 10 : 10.5).font_semibold()
      .child(compact ? (status === "blocked" ? "!" : "✓") : (status === "blocked" ? "Needs you" : "Done"));
  }
  if (status === "working") {
    const spinner = svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working);
    return still ? spinner : spinner.spin(900);
  }
  if (status === "fond") return svg("mods/workspace-chrome/clock.svg").size(12).flex_none().text_color(t.working + "a6");
  return null;
}

/** La marque dans une case de largeur fixe, pour garder les noms alignés. */
export function caseMarque(t, status, opts) {
  const m = marque(t, status, opts);
  return h_flex().w(14).flex_none().items_center().justify_center().when(Boolean(m), el => el.child(m));
}

/** Titre de section façon sérigraphie : libellé encadré, puis un filet jusqu'au bout. */
export function boxedHeading(t, label) {
  return h_flex().flex_1().min_w(0).gap(8).items_center()
    .child(div().flex_none().px(5).rounded(2).border(1).border_color(t.muted)
      .text_size(9.5).line_height("14px").font_semibold().text_color(t.foreground).child(label.toUpperCase()))
    .child(div().flex_1().h(1).bg(t.border));
}

/** Le séparateur à graduations (17 crans de 4 px sous un filet). */
export function tickRule(t) {
  return h_flex().flex_none().h(6).mx(16).border_t(1).border_color(t.border).justify_between()
    .children(Array.from({ length: 17 }, () => div().w(1).h(4).bg(t.border)));
}
