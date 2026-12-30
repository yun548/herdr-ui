/** Seules les dernières lignes portent la règle et la barre d'état : pas le fil de la conversation. */
const TAIL = 12;
const TITLED = /^─.*?─{3,} (\S.*?) ─\s*$/;
const BARE = /^─{8,}\s*$/;

/**
 * Le titre de session que le CLI Hermes dessine au bout de la règle au-dessus de l'invite
 * (`──── Corriger la config ─`). "" quand cette règle est nue (pas encore de titre, ou /new),
 * null quand on ne peut pas trancher (règle masquée pendant un tour, pane étroit).
 */
export function titleFromScreen(screen) {
  const lines = (screen ?? "").split("\n").slice(-TAIL);
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i].match(TITLED);
    if (m) return m[1].trim();
    if (BARE.test(lines[i]) && lines[i + 1]?.startsWith("❯")) return "";
  }
  return null;
}
