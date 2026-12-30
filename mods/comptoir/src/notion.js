/**
 * Lecture des pages de la base Notion « Backlog Comptoir » (API 2022-06-28) :
 * une `page` et ses `properties` deviennent une demande à plat. Pur, sans réseau.
 */

export const BASE_DEFAUT = "2b6686f6af8c80e086b3c4c8383ec272";
export const CONFIG_FICHIER = "comptoir.json";
export const DEPOT_DEFAUT = "~/Documents/LokkiApp";

export const STATUT_DONE = "✅ 3 - Done";
export const STATUT_REJECTED = "🙅🏻‍♂️ 4 - Rejected";

/**
 * Statuts, dans l'ordre d'avancement : clé, libellé à l'écran. `aTraiter` :
 * la demande figure dans la liste « À traiter » (une demande vue mais pas
 * priorisée reste ouverte, sans être à traiter).
 */
export const STATUTS = [
  { cle: "sandbox", motif: /sandbox/i, libelle: "Sandbox", ouvert: true, aTraiter: true },
  { cle: "info", motif: /need more information/i, libelle: "Besoin d'infos", ouvert: true, aTraiter: true },
  { cle: "ack", motif: /acknowledged/i, libelle: "Vue pas priorisée", ouvert: true, aTraiter: false },
  { cle: "progress", motif: /in progress/i, libelle: "En cours", ouvert: true, aTraiter: true },
  { cle: "done", motif: /\bdone\b/i, libelle: "Terminée", ouvert: false, aTraiter: false },
  { cle: "rejected", motif: /rejected/i, libelle: "Rejetée", ouvert: false, aTraiter: false },
];

/** Priorités, de la plus urgente à la moins : clé, rang, libellé sans émoji. */
export const PRIORITES = [
  { cle: "critique", motif: /critique/i, libelle: "Critique" },
  { cle: "important", motif: /important/i, libelle: "Important" },
  { cle: "medium", motif: /medium/i, libelle: "Medium" },
  { cle: "low", motif: /\blow\b/i, libelle: "Low" },
  { cle: "triage", motif: /triage/i, libelle: "Triage" },
  { cle: "nonprio", motif: /non\s*prior/i, libelle: "Non priorisé" },
];

/** Les types, en français court. */
export const TYPES = {
  "Technical Question": "Question technique",
  "Database Update": "Mise à jour de base",
  "Functional Documentation": "Doc fonctionnelle",
  "Amélioration Comptoir": "Amélioration Comptoir",
  Other: "Autre",
  Devops: "Devops",
  "Code Promo": "Code promo",
};

const texteRiche = (a) => (Array.isArray(a) ? a.map((x) => x?.plain_text ?? x?.text?.content ?? "").join("") : "");

export function lisTexte(p) {
  if (!p) return "";
  if (p.type === "title") return texteRiche(p.title).trim();
  if (p.type === "rich_text") return texteRiche(p.rich_text).trim();
  return "";
}
export const lisSelect = (p) => (p?.type === "select" || p?.type === "status" ? p[p.type]?.name ?? null : null);
export const lisCase = (p) => Boolean(p?.type === "checkbox" && p.checkbox);
export const lisNombre = (p) => (p?.type === "number" && typeof p.number === "number" ? p.number : null);
export const lisDate = (p) => {
  const v = p?.type === "created_time" ? p.created_time : p?.type === "date" ? p.date?.start : null;
  const ms = v ? Date.parse(v) : NaN;
  return Number.isFinite(ms) ? ms : null;
};
export const lisId = (p) => (p?.type === "unique_id" && p.unique_id?.number != null ? p.unique_id.number : null);
export const lisPersonnes = (p) =>
  p?.type === "people"
    ? (p.people ?? []).map((x) => ({ id: x.id, nom: x.name ?? "", email: x.person?.email ?? null }))
    : [];

function trouve(liste, nom) {
  if (!nom) return null;
  return liste.find((x) => x.motif.test(nom)) ?? null;
}

/** Le premier lien d'un texte (ou d'un lien Notion porté par le rich_text). */
export function lisLien(p) {
  if (!p || p.type !== "rich_text") return null;
  for (const x of p.rich_text ?? []) {
    if (x?.href) return x.href;
    if (x?.text?.link?.url) return x.text.link.url;
  }
  return /https?:\/\/\S+/.exec(lisTexte(p))?.[0] ?? null;
}

/** « Prénom Nom - email » → { nom, email, prenom }. */
export function lisDemandeur(texte) {
  const brut = (texte ?? "").trim();
  if (!brut) return { nom: "", email: null, prenom: "" };
  const i = brut.lastIndexOf(" - ");
  const nom = (i >= 0 ? brut.slice(0, i) : brut).trim();
  const email = i >= 0 ? brut.slice(i + 3).trim() || null : null;
  return { nom, email, prenom: nom.split(/\s+/)[0] ?? "" };
}

/** Une page Notion → une demande à plat (ou null si ce n'en est pas une). */
export function lisPage(page) {
  const pr = page?.properties;
  if (!pr) return null;
  const statutBrut = lisSelect(pr.Status);
  const prioBrute = lisSelect(pr.Priority);
  const typeBrut = lisSelect(pr.Type);
  const statut = trouve(STATUTS, statutBrut);
  const prio = trouve(PRIORITES, prioBrute);
  const demandeur = lisDemandeur(lisTexte(pr["Demandé par"]));
  return {
    pageId: page.id,
    id: lisId(pr.ID),
    titre: lisTexte(pr.Title) || "(sans titre)",
    statut: statut?.cle ?? "inconnu",
    statutLibelle: statut?.libelle ?? statutBrut ?? "?",
    priorite: prio?.cle ?? "nonprio",
    prioriteLibelle: prio?.libelle ?? "Non priorisé",
    type: typeBrut,
    typeLibelle: typeBrut ? TYPES[typeBrut] ?? typeBrut : "Sans type",
    assignes: lisPersonnes(pr.Assignee),
    demandeur: demandeur.nom,
    demandeurEmail: demandeur.email,
    demandeurPrenom: demandeur.prenom,
    description: lisTexte(pr.Description),
    urgent: lisCase(pr["Is this an Urgent Request ?"]),
    slack: lisLien(pr["Slack Thread"]),
    equipe: lisSelect(pr["Team Owner"]),
    delaiPrise: lisNombre(pr["Délai prise en charge (h ouvrées)"]),
    delaiResolution: lisNombre(pr["Délai résolution (h ouvrées)"]),
    cree: lisDate(pr["Created time"]) ?? (page.created_time ? Date.parse(page.created_time) : null),
    url: page.url ?? null,
  };
}

/** Corps de la requête « les ouvertes » (Status ≠ Done et ≠ Rejected). */
export function requeteOuvertes() {
  return {
    page_size: 100,
    filter: {
      and: [
        { property: "Status", status: { does_not_equal: STATUT_DONE } },
        { property: "Status", status: { does_not_equal: STATUT_REJECTED } },
      ],
    },
  };
}

/** Corps de la requête « créées depuis » (ISO). */
export function requeteRecentes(depuisIso) {
  return {
    page_size: 100,
    filter: { timestamp: "created_time", created_time: { on_or_after: depuisIso } },
  };
}

/** Lecture de ~/.config/herdr-app/comptoir.json (texte ou null). */
export function lisConfig(texte, home) {
  let c = {};
  try {
    c = JSON.parse(texte ?? "{}") ?? {};
  } catch {}
  const chaine = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const depot = (chaine(c.depot) ?? DEPOT_DEFAUT).replace(/^~(?=\/|$)/, home).replace(/\/+$/, "");
  return { base: chaine(c.base) ?? BASE_DEFAUT, moi: chaine(c.moi), depot };
}
