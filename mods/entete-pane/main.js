import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, shared, theme, home } from "herdr";

/** Le petit texte gris (âges, compteurs, détails) : Fira Code, livrée dans mods/sheet-tree/fonts/. */
const MONO = "Fira Code";
/** Le texte de l'interface en 500 (Medium) ; le petit texte gris en Fira Code se remet à 400. */
const POIDS = 500;
const graisse = (el) => div().size_full().flex().flex_col().font_weight(POIDS).child(el);
function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

function programInk(theme, background) {
  const rgb = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  const linear = channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const black = (light + 0.05) / 0.05;
  const white = 1.05 / (light + 0.05);
  const ink = black >= white ? 0 : 255;
  const mix = weight => "#" + rgb.map(channel =>
    Math.round(channel + (ink - channel) * weight).toString(16).padStart(2, "0")
  ).join("");
  const foreground = mix(1);
  return {
    ...theme, foreground, muted: foreground, dim: mix(0.78), hover: mix(0.12),
    accent: foreground, accent_foreground: background, input: mix(0.3), working: foreground, blocked: foreground, done: foreground,
  };
}

// LED de statut : une prise ronde de 12px, un repère au centre. Une forme par
// état (rond plein, carré, anneau, point) pour se distinguer sans la couleur.
// Code identique dans barre-onglets (les mods ne partagent pas de code).
function led(t, status) {
  const socket = div().size(12).flex_none().flex().items_center().justify_center().rounded_full().bg("#0000004d");
  if (status === "working") return socket.child(div().size(8).rounded_full().bg(t.working));
  if (status === "blocked") return socket.child(div().size(7).rounded(1).bg(t.blocked));
  if (status === "done") return socket.child(div().size(8).rounded_full().border(1.5).border_color(t.done));
  return socket.child(div().size(5).rounded_full().bg((t.idle ?? t.dim) + "80"));
}

export default class Pane extends View {
  init() { this.hovered = false; }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/pane/${icon}.svg`).size(14));
  }

  render() {
    return graisse(this.vue());
  }

  vue() {
    const pane = props()?.pane;
    const all = panes();
    const p = all.find(p => p.pane === pane);
    if (!p) return div();
    const base = theme();
    const background = p.program_background;
    const t = background ? programInk(base, background) : base;
    // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
    // Hermes ne pose pas de titre de terminal : sheet-tree lit son titre de session à l'écran (hermes.js).
    const raw = shared("hermes.titles")?.[p.terminal] || p.title;
    const title = raw && raw !== p.terminal && !/^t\d+$/.test(raw) ? raw : null;
    // L'étiquette porte le programme ; le nom du pane, ou à défaut le titre du
    // terminal (sans son glyphe d'état en tête), suit à côté.
    const name = p.program?.name || "terminal";
    const clean = s => (s ?? "").replace(/^[^\p{L}\p{N}~/]+/u, "").trim();
    const label = clean(p.name) || clean(title);
    const detail = label && label !== name && !/^[~/]/.test(label) ? label : null;
    const st = p.status;
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(14)
      .gap(8)
      .items_center()
      .when(!background, el => el.bg(t.background))
      .text_size(12.5)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .child(h_flex().id(`ph-label-${pane}`).flex_none().h(20).pl(4).pr(7).gap(5).items_center().rounded(4).max_w(260)
        .text_size(11.5).font_semibold()
        .when(p.focused, el => el.bg(t.accent).text_color(t.accent_foreground))
        .when(!p.focused, el => el.border(1).border_color(t.input).text_color(t.foreground))
        .child(led(t, st))
        .child(div().min_w(0).truncate().child(name)))
      .when(Boolean(detail), el => el.child(div().flex_none().max_w(320).truncate().font_medium().text_color(p.focused ? t.foreground : t.muted).child(detail)))
      .when(p.zoomed, el => el.child(h_flex().id(`ph-zoomed-${pane}`).flex_none().h(20).px(7).gap(5).items_center().rounded(6)
        .bg(t.accent + "24").text_size(11).font_medium().text_color(t.accent).cursor_pointer()
        .hover(s => s.bg(t.accent + "38")).tooltip("Show all panes")
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane }); })
        .child(svg("mods/pane/unzoom.svg").size(12))
        .child(`Zoomed · ${all.filter(o => o.tab === p.tab).length} panes`)))
      .child(div().flex_1().truncate().font_family(MONO).font_weight(400).text_color(t.dim).child(p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
