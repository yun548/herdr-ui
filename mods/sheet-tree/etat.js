/**
 * L'état affiché d'un agent : celui de herdr (working, blocked, done, idle),
 * plus « fond » — le tour de l'agent est fini, mais il attend une tâche de fond
 * (une surveillance de pipeline, une suite de tests lancée en arrière-plan).
 *
 * Claude Code le dit lui-même à herdr (OSC 7501) : à la fin d'un tour qui
 * laisse un shell en arrière-plan, il rapporte `state=working` avec un message
 * « 1 shell still running ». Pendant un tour actif, il n'y a pas de message.
 * Pur (sans gpui), pour les tests.
 */
export function etatAffiche(status, report) {
  const msg = typeof report === "string" ? report : report?.msg;
  if (status === "working" && /\bstill running\b/i.test(msg ?? "")) return "fond";
  return status;
}

/** Adresse → état affiché, d'après `terminals()` (seul à porter le rapport de l'agent). */
export function etatsAffiches(list, terminaux) {
  const rapports = new Map(terminaux.map(k => [k.address, k.report]));
  return new Map(list.map(a => [a.address, etatAffiche(a.status, rapports.get(a.address))]));
}

// Un agent qui attend sa tâche de fond passe après ceux qui travaillent, avant les inactifs.
const ordre = { blocked: 5, done: 4, working: 3, fond: 2, idle: 1 };
export const urgence = s => ordre[s] ?? 0;

/** Combien d'agents dans chaque état, pour les compteurs du pied de colonne. */
export function compteParEtat(etats) {
  const n = { blocked: 0, done: 0, working: 0, fond: 0, idle: 0 };
  for (const s of etats) if (s in n) n[s] += 1;
  return n;
}

export const plusUrgent = etats => etats.reduce((top, s) => urgence(s) > urgence(top) ? s : top, null);
