/**
 * Les limites Command Code, mises dans la même forme que le relevé Claude :
 * `bande()` les affiche sans rien savoir de Command Code.
 * Rien ici ne connaît Herdr, le disque ni le réseau : tout entre en argument.
 *
 * Les calculs reprennent ceux de `/usage` dans le CLI Command Code
 * (paquet npm `command-code`, v1.100) : le panneau doit dire le même chiffre.
 */

/** Crédits mensuels de chaque forfait, en dollars : la table du CLI (`$r`). */
export const CREDITS_PAR_FORFAIT = {
  "individual-go": 10,
  "individual-go-v1": 10,
  "individual-goat": 70,
  "individual-pro": 30,
  "individual-pro-v1": 80,
  "individual-provider": 15,
  "individual-max": 150,
  "individual-ultra": 300,
  "teams-pro": 40,
};

/** Le forfait d'un `planId` : le préfixe connu le plus long, comme le CLI. */
export function creditsDuForfait(planId) {
  if (!planId) return null;
  const id = String(planId).toLowerCase().replace(/_/g, "-");
  const cle = Object.keys(CREDITS_PAR_FORFAIT)
    .sort((a, b) => b.length - a.length)
    .find((k) => id.startsWith(k));
  return cle ? CREDITS_PAR_FORFAIT[cle] : null;
}

const positif = (n) => Math.max(0, typeof n === "number" ? n : 0);

/** Une fenêtre `{ used, cap, resetAt }` (dollars, ms epoch) en jauge. */
function jaugeFenetre(cle, titre, f) {
  if (!f || !(f.cap > 0) || typeof f.used !== "number") return null;
  return {
    cle,
    titre,
    pourcent: Math.min(100, (f.used / f.cap) * 100),
    remiseA: new Date(f.resetAt).toISOString(),
  };
}

/**
 * Le mois, comme `/usage` : la réserve du forfait actif (crédits mensuels, plus
 * ceux achetés ou offerts), moins ce qui reste. Sans forfait actif connu, pas
 * de jauge : on n'invente pas un plafond.
 */
function jaugeMois(credits, abonnement) {
  if (!credits || abonnement?.status !== "active") return null;
  const mensuel = creditsDuForfait(abonnement.planId);
  if (mensuel === null || !abonnement.currentPeriodEnd) return null;
  const restant = positif(credits.monthlyCredits) + positif(credits.purchasedCredits) + positif(credits.freeCredits);
  const reserve = Math.max(mensuel, positif(credits.monthlyCredits)) + positif(credits.purchasedCredits) + positif(credits.freeCredits);
  if (!(reserve > 0)) return null;
  return {
    cle: "mois",
    titre: "Mois",
    pourcent: Math.min(100, ((reserve - restant) / reserve) * 100),
    remiseA: new Date(abonnement.currentPeriodEnd).toISOString(),
  };
}

/**
 * Relevé depuis les réponses de `/v1/billing/credits` et `/v1/billing/subscriptions`.
 * Les fenêtres 5 h et semaine n'existent que quand le forfait en a (`limited`).
 */
export function readingFromCommandCode({ credits, abonnement }, atMs) {
  const fenetres = credits?.windowLimits;
  const jauges = [
    fenetres?.limited ? jaugeFenetre("cinqHeures", "Fenêtre 5 h", fenetres.fiveHour) : null,
    fenetres?.limited ? jaugeFenetre("semaine", "Semaine", fenetres.weekly) : null,
    jaugeMois(credits?.credits, abonnement?.data),
  ].filter(Boolean);
  return jauges.length > 0 ? { at: atMs, jauges, session: null } : null;
}

/** La clé d'API dans `~/.commandcode/auth.json` (texte), là où `cmd login` la range. */
export function cleDansAuth(texte) {
  try {
    const auth = JSON.parse(texte);
    return typeof auth?.apiKey === "string" && auth.apiKey ? auth.apiKey : null;
  } catch {
    return null;
  }
}
