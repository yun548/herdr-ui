/**
 * Les règles du panneau Comptoir : tri, filtre par affectation, chiffres,
 * semaines ISO, prompt pour Claude. Pur, sans réseau ni gpui.
 */

import { PRIORITES, STATUTS } from "./notion.js";

const JOUR = 86_400_000;
const SEMAINE = 7 * JOUR;
/** Combien de semaines l'histogramme couvre, et la fenêtre des délais. */
export const SEMAINES = 11;
export const SEMAINES_DELAIS = 4;
/** Au-delà, l'âge passe en corail. */
export const JOURS_VIEUX = 30;

const rangPriorite = (cle) => {
  const i = PRIORITES.findIndex((p) => p.cle === cle);
  return i < 0 ? PRIORITES.length : i;
};

export const estOuverte = (d) => STATUTS.find((s) => s.cle === d.statut)?.ouvert ?? true;
/** Dans la liste « À traiter » : ouverte, et pas « vue pas priorisée ». */
export const estATraiter = (d) => STATUTS.find((s) => s.cle === d.statut)?.aTraiter ?? true;
export const estClose = (d) => d.statut === "done" || d.statut === "rejected";
/** Critique ou Important, pas encore sorti de Sandbox. */
export const estImportantePasPrise = (d) =>
  d.statut === "sandbox" && (d.priorite === "critique" || d.priorite === "important");

/** Priorité d'abord, puis la plus ancienne. */
export function trie(demandes) {
  return [...demandes].sort(
    (a, b) => rangPriorite(a.priorite) - rangPriorite(b.priorite) || (a.cree ?? 0) - (b.cree ?? 0) || (a.id ?? 0) - (b.id ?? 0),
  );
}

// ——— Affectation ———

const cle = (p) => (p.email || p.nom || p.id || "").toLowerCase();

/** Cette personne est-elle « moi » ? `moi` est l'email Notion ; sans email lisible, on compare le nom. */
export function estMoi(personne, moi) {
  if (!moi) return false;
  const m = moi.trim().toLowerCase();
  if (personne.email) return personne.email.toLowerCase() === m;
  return (personne.nom ?? "").trim().toLowerCase() === m;
}

/** Les personnes affectées aux demandes, avec leur compte, les plus chargées d'abord. */
export function personnes(demandes) {
  /** @type {Map<string, {cle:string, nom:string, prenom:string, n:number}>} */
  const m = new Map();
  for (const d of demandes) {
    for (const p of d.assignes ?? []) {
      const k = cle(p);
      if (!k) continue;
      // Sans nom ni email (compte supprimé ou invité invisible pour la connexion) : pas d'identifiant brut.
      const nom = p.nom || p.email?.split("@")[0] || "Inconnu";
      const e = m.get(k) ?? { cle: k, nom, prenom: nom.split(/\s+/)[0], n: 0 };
      e.n += 1;
      m.set(k, e);
    }
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.prenom.localeCompare(b.prenom, "fr"));
}

/** Le filtre : { mode: "toutes" | "moi" | "non" | "personne", cle? }. */
export const TOUTES = { mode: "toutes" };

export function correspond(d, filtre, moi) {
  const a = d.assignes ?? [];
  switch (filtre?.mode) {
    case "moi":
      return a.some((p) => estMoi(p, moi));
    case "non":
      return a.length === 0;
    case "personne":
      return a.some((p) => cle(p) === filtre.cle);
    default:
      return true;
  }
}

export const filtre = (demandes, f, moi) => demandes.filter((d) => correspond(d, f, moi));

/** Les comptes des puces : toutes, moi, non affectées (+ `personnes()`). */
export function comptes(ouvertes, moi) {
  return {
    toutes: ouvertes.length,
    moi: moi ? filtre(ouvertes, { mode: "moi" }, moi).length : 0,
    non: filtre(ouvertes, { mode: "non" }).length,
  };
}

// ——— Chiffres ———

export function compteParCle(liste, f) {
  /** @type {Map<string, number>} */
  const m = new Map();
  for (const x of liste) m.set(f(x), (m.get(f(x)) ?? 0) + 1);
  return m;
}

const moyenne = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * Les quatre chiffres + les répartitions, sur des demandes déjà filtrées.
 * @param {any[]} ouvertes
 * @param {any[]} recentes  créées sur les dernières semaines (ouvertes ou closes)
 */
export function chiffres(ouvertes, recentes, maintenant = Date.now()) {
  const parStatut = STATUTS.filter((s) => s.ouvert).map((s) => ({
    cle: s.cle,
    libelle: s.libelle,
    n: ouvertes.filter((d) => d.statut === s.cle).length,
  }));
  const n = (c) => parStatut.find((s) => s.cle === c)?.n ?? 0;
  const importantes = trie(ouvertes.filter(estImportantePasPrise));
  const parType = [...compteParCle(ouvertes, (d) => d.typeLibelle)]
    .map(([libelle, nb]) => ({ libelle, n: nb }))
    .sort((a, b) => b.n - a.n || a.libelle.localeCompare(b.libelle, "fr"));
  const depuis = maintenant - SEMAINES_DELAIS * SEMAINE;
  const fenetre = recentes.filter((d) => (d.cree ?? 0) >= depuis);
  const valeurs = (champ) => fenetre.map((d) => d[champ]).filter((v) => typeof v === "number");
  return {
    ouvertes: ouvertes.length,
    sandbox: n("sandbox"),
    enCours: n("progress"),
    parStatut,
    parType,
    importantes,
    delaiPrise: moyenne(valeurs("delaiPrise")),
    delaiResolution: moyenne(valeurs("delaiResolution")),
  };
}

// ——— Semaines ISO ———

/** Le lundi 00:00 UTC de la semaine ISO qui contient `ms`. */
export function lundi(ms) {
  const d = new Date(ms);
  const jour = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - jour);
}

/** Le numéro de semaine ISO 8601 de `ms`. */
export function semaineIso(ms) {
  const l = lundi(ms);
  const jeudi = new Date(l + 3 * JOUR);
  const debut = Date.UTC(jeudi.getUTCFullYear(), 0, 1);
  return { annee: jeudi.getUTCFullYear(), semaine: Math.floor((jeudi.getTime() - debut) / SEMAINE) + 1 };
}

/** Le début de la fenêtre de l'histogramme, en ISO (pour la requête Notion). */
export const depuisIso = (maintenant = Date.now(), n = SEMAINES) =>
  new Date(lundi(maintenant) - (n - 1) * SEMAINE).toISOString();

/**
 * L'histogramme : une entrée par semaine, de la plus ancienne à la courante,
 * `creees` = demandes créées cette semaine, `closes` = parmi elles celles
 * qui sont déjà closes.
 */
export function parSemaine(recentes, maintenant = Date.now(), n = SEMAINES) {
  const fin = lundi(maintenant);
  const semaines = [];
  for (let i = n - 1; i >= 0; i--) {
    const debut = fin - i * SEMAINE;
    const { semaine } = semaineIso(debut);
    const dans = recentes.filter((d) => d.cree != null && d.cree >= debut && d.cree < debut + SEMAINE);
    semaines.push({ debut, semaine, creees: dans.length, closes: dans.filter(estClose).length });
  }
  return semaines;
}

// ——— Âge ———

export const ageJours = (d, maintenant = Date.now()) => (d.cree ? Math.max(0, Math.floor((maintenant - d.cree) / JOUR)) : null);

/** « 3 h », « 6 j », « 5 sem. » */
export function ageCourt(d, maintenant = Date.now()) {
  if (!d.cree) return "";
  const h = Math.max(0, Math.round((maintenant - d.cree) / 3_600_000));
  if (h < 48) return `${h} h`;
  const j = Math.round(h / 24);
  return j < 60 ? `${j} j` : `${Math.round(j / 30)} mois`;
}

/** Heures → « 7,5 h » ou « 2,3 j » (journée ouvrée de 8 h). */
export function formatDelai(h) {
  if (h == null) return "—";
  if (h < 16) return `${(Math.round(h * 10) / 10).toString().replace(".", ",")} h`;
  return `${(Math.round((h / 8) * 10) / 10).toString().replace(".", ",")} j`;
}

// ——— Claude ———

/** Le premier message de la session Claude pour une demande. */
export function promptDemande(d) {
  const lignes = [
    `Demande du Comptoir #${d.id} : ${d.titre}`,
    "",
    `- Type : ${d.typeLibelle}`,
    `- Priorité : ${d.prioriteLibelle}${d.urgent ? " (marquée urgente)" : ""}`,
    `- Statut : ${d.statutLibelle}`,
    `- Demandée par : ${d.demandeur || "inconnu"}${d.demandeurEmail ? ` (${d.demandeurEmail})` : ""}`,
  ];
  if (d.assignes?.length) lignes.push(`- Affectée à : ${d.assignes.map((p) => p.nom).join(", ")}`);
  if (d.url) lignes.push(`- Page Notion : ${d.url}`);
  if (d.slack) lignes.push(`- Fil Slack : ${d.slack}`);
  lignes.push("", "Description :", d.description || "(aucune description)", "");
  lignes.push(
    "Instruis cette demande dans le code (et lis la page Notion via le MCP Notion si il est disponible), " +
      "puis propose une réponse pour le demandeur ou un correctif. " +
      "Ne change ni le statut Notion ni rien d'externe (Slack, GitLab, base de données) sans mon accord.",
  );
  return lignes.join("\n");
}
