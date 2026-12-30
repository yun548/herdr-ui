/**
 * Un faux Herdr pour tester le câblage des boutons hors de l'app.
 *
 * Ce qui compte, c'est la règle de Herdr que la vue avait enfreinte : un `cx`
 * reçu par `render` ne vaut que pendant ce rendu. Gardé dans une fonction de
 * rappel et utilisé au clic, il échoue — et l'action s'arrête là. Ici aussi.
 */

import { registerHooks } from "node:module";

const FAUX = {
  "gpui-kit": "faux:gpui-kit",
  "gpui-base": "faux:gpui-base",
  herdr: "faux:herdr",
};

/** Les éléments dessinés, par identifiant, avec leurs gestionnaires. */
export const elements = new Map();

function element() {
  const e = { gestionnaires: {} };
  const proxy = new Proxy(e, {
    get(cible, nom) {
      if (nom in cible) return cible[nom];
      return (...args) => {
        if (nom === "id") elements.set(args[0], cible);
        if (nom === "on_click") cible.gestionnaires.clic = args[0];
        if (nom === "on_mouse_down") cible.gestionnaires.appui = args[1];
        if (nom === "when" && args[0]) return args[1](proxy);
        return proxy;
      };
    },
  });
  return proxy;
}

globalThis.__faux = {
  element,
  etatChamp: () => ({
    valeur: "",
    on() {},
    value() { return this.valeur; },
    set_value(v) { this.valeur = v; },
    focus() {},
  }),
  executions: [],
};

registerHooks({
  resolve(specifier, context, next) {
    if (FAUX[specifier]) return { url: FAUX[specifier], shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === "faux:gpui-kit") {
      return { format: "module", shortCircuit: true, source: "export class View {}; export const div = () => globalThis.__faux.element();" };
    }
    if (url === "faux:gpui-base") {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export const h_flex = () => globalThis.__faux.element();
          export const v_flex = () => globalThis.__faux.element();
          export const InputState = { new: () => globalThis.__faux.etatChamp() };
          export const Input = { new: () => globalThis.__faux.element() };`,
      };
    }
    if (url === "faux:herdr") {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export const appHome = () => "/faux";
          export const checking = () => true;
          export const exec = async (cmd, args) => { globalThis.__faux.executions.push([cmd, ...args]); return { code: 0, stdout: "{}" }; };
          export const knownAgents = async () => [{ key: "claude", installed: true, run: ["claude"] }];
          export const run = (nom, args) => { globalThis.__faux.executions.push(["run", nom, args]); return null; };
          export const spaces = () => [];
          export const layout = () => ({ id: "root", children: [{ id: "pipelines", size: { px: 300 } }] });
          export const notify = () => "";
          export const setShared = () => null;
          export const theme = () => new Proxy({}, { get: () => "#a48cf2" });
          export const window = () => ({ visible: true });`,
      };
    }
    return next(url, context);
  },
});

/** Un `cx` comme Herdr en donne : valable tant que son appel n'est pas fini. */
export function contexte(nom) {
  const cx = {
    nom,
    fini: false,
    notifications: 0,
    taches: [],
    verifie() {
      if (cx.fini) throw new Error(`${nom} : cx utilisé après la fin de son appel`);
    },
    notify() { cx.verifie(); cx.notifications += 1; },
    stop_propagation() { cx.verifie(); },
    spawn(f) { cx.verifie(); cx.taches.push(f); },
    timer: {
      after(_ms, f) { cx.verifie(); cx.taches.push(f); },
      every() { cx.verifie(); },
    },
  };
  return cx;
}

/** Dessine la vue, puis rend son `cx` inutilisable, comme Herdr à la fin d'un rendu. */
export function dessine(vue) {
  elements.clear();
  const cx = contexte("rendu");
  vue.render(cx);
  cx.fini = true;
}

/** Un clic sur l'élément `id` : appui puis clic, chacun avec son propre `cx` d'événement. */
export function clique(id) {
  const e = elements.get(id);
  if (!e) throw new Error(`pas d'élément « ${id} » à l'écran`);
  const appui = contexte("appui");
  e.gestionnaires.appui?.({}, appui);
  const cx = contexte("clic");
  e.gestionnaires.clic?.({}, cx);
  return cx;
}
