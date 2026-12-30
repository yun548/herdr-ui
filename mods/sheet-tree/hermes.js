import { agents, hc, setShared, shared, window } from "herdr";
import { titleFromScreen } from "./titre-hermes.js";

/**
 * Hermes ne pose pas de titre de terminal (Claude Code y met le nom de session) : herdr
 * n'avait que le numéro de l'onglet. Le CLI Hermes dessine pourtant le titre de session au
 * bout de la règle au-dessus de l'invite (`──── Corriger la config ─`). On lit l'écran des
 * terminaux Hermes et on partage les titres sous HERMES_TITLES (adresse -> titre) pour la
 * liste des agents, la barre d'onglets et l'en-tête de pane.
 */
export const HERMES_TITLES = "hermes.titles";
const CADENCE_MS = 5000;

export const isHermes = a => a?.program?.key === "hermes" || /^hermes\b/i.test(a?.program?.name ?? "");

/** Le titre partagé d'un terminal Hermes, sinon le titre que le terminal annonce. */
export function liveTitle(address, title) {
  return shared(HERMES_TITLES)?.[address] || title;
}

export function watchHermesTitles(cx) {
  let busy = false;
  const read = cx => {
    const watched = agents().filter(isHermes).map(a => a.address);
    if (busy || !window()?.visible) return;
    const before = shared(HERMES_TITLES) ?? {};
    if (!watched.length) {
      if (Object.keys(before).length) setShared(HERMES_TITLES, {});
      return;
    }
    busy = true;
    cx.spawn(async () => {
      try {
        const next = {};
        for (const address of watched) {
          let found = null;
          try {
            const r = await hc(["read", address]);
            if (r.code === 0) found = titleFromScreen(r.stdout);
          } catch {}
          const title = found ?? before[address];
          if (title) next[address] = title;
        }
        const same = JSON.stringify(next) === JSON.stringify(before);
        if (!same) setShared(HERMES_TITLES, next);
      } finally {
        busy = false;
      }
    });
  };
  read(cx);
  cx.timer.every(CADENCE_MS, read);
}
