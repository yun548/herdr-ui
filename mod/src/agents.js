/**
 * Quel agent travaille sur la branche d'un pipeline ? Pur, sans Herdr.
 */

/** Du plus à regarder au moins : un agent qui attend passe avant celui qui travaille. */
const URGENCE = { blocked: 3, working: 2, done: 1, idle: 0 };

/**
 * L'agent dont le pane est sur `branch` (agents() → panes() → pane.branch).
 * Plusieurs : le plus urgent, puis le plus récent (`seq`). `null` sinon.
 *
 * @param {string} branch
 * @param {readonly { pane: string, status: string, seq?: number }[]} agents
 * @param {readonly { pane: string, branch: string | null }[]} panes
 * @returns {any | null}
 */
export function agentSurBranche(branch, agents, panes) {
  if (!branch) return null;
  const surBranche = new Set(panes.filter((p) => p.branch === branch).map((p) => p.pane));
  let meilleur = null;
  for (const a of agents) {
    if (!surBranche.has(a.pane)) continue;
    if (
      !meilleur ||
      (URGENCE[a.status] ?? 0) > (URGENCE[meilleur.status] ?? 0) ||
      ((URGENCE[a.status] ?? 0) === (URGENCE[meilleur.status] ?? 0) && (a.seq ?? 0) > (meilleur.seq ?? 0))
    ) {
      meilleur = a;
    }
  }
  return meilleur;
}

/**
 * La couleur de la marque d'un space : `colors[spaceId]` est un nom de jeton du
 * thème (ansi2…) ou un #rrggbb, comme dans la barre latérale ; à défaut, `repli`.
 *
 * @param {Record<string, string>} theme
 * @param {Record<string, unknown> | null | undefined} colors
 * @param {string} spaceId
 * @param {string} repli
 * @returns {string}
 */
export function couleurEspace(theme, colors, spaceId, repli) {
  const c = colors?.[spaceId];
  if (typeof c !== 'string') return repli;
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  return theme[c] ?? repli;
}
