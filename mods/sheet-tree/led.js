import { div } from "gpui-kit";
import { h_flex } from "gpui-base";

/**
 * Le voyant d'état, inspiré des LED de la TR-808 (layout HR-808) : une
 * alvéole sombre de 12 px, et dedans une marque dont la FORME dit l'état —
 * point plein (travaille), carré (t'attend), anneau (fini), point éteint
 * (inactif). Lisible sans compter sur la couleur, et rien ne clignote : un
 * agent peut travailler ou attendre des heures.
 */
export function led(t, status, size = 12) {
  const socket = h_flex().size(size).flex_none().rounded_full().bg("#0000004d").items_center().justify_center();
  const k = size / 12;
  if (status === "working") return socket.child(div().size(8 * k).rounded_full().bg(t.working));
  if (status === "blocked") return socket.child(div().size(7 * k).rounded(1).bg(t.blocked));
  if (status === "done") return socket.child(div().size(8 * k).rounded_full().border(1.5).border_color(t.done));
  return socket.child(div().size(5 * k).rounded_full().bg((t.idle ?? t.dim) + "80"));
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

const ordre = { blocked: 4, done: 3, working: 2, idle: 1 };

/** Combien d'agents dans chaque état, pour les compteurs du pied de colonne. */
export function compteParEtat(list) {
  const n = { working: 0, blocked: 0, done: 0, idle: 0 };
  for (const a of list) if (a.status in n) n[a.status] += 1;
  return n;
}

export const plusUrgent = statuses => statuses.reduce((top, s) => (ordre[s] ?? 0) > (ordre[top] ?? 0) ? s : top, null);
