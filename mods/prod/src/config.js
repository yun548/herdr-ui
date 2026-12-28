/**
 * ~/.config/herdr-app/prod.json, hors du dépôt :
 *
 *   { "grafana": "https://grafana.exemple.com",
 *     "loki": "<uid de la source Loki>",
 *     "projets": [ { "gitlab": "groupe/projet",
 *                    "depot": "~/Documents/projet",        (défaut : ~/Documents/<nom du projet>)
 *                    "jobFin": "notify:deployment:prod:end",
 *                    "services": [ { "nom": "saas", "app": "<label app de Loki>" } ] } ] }
 */

export const CONFIG_FICHIER = "prod.json";
export const JOB_FIN_DEFAUT = "notify:deployment:prod:end";

/**
 * @typedef {{ nom: string, app: string }} Service
 * @typedef {{ gitlab: string, depot: string, jobFin: string, services: Service[] }} Projet
 * @typedef {{ grafana: string, loki: string, projets: Projet[] }} Config
 */

/**
 * @param {string | null} texte
 * @param {string} [home]  le dossier personnel, pour `~` et le dépôt par défaut
 * @returns {Config}
 */
export function lisConfig(texte, home = "~") {
  let brut;
  try {
    brut = JSON.parse(texte ?? "");
  } catch {
    throw new Error(`~/.config/herdr-app/${CONFIG_FICHIER} absent ou illisible`);
  }
  const texteNonVide = (v) => typeof v === "string" && v.trim() !== "";
  if (!texteNonVide(brut?.grafana)) throw new Error(`${CONFIG_FICHIER} : « grafana » (URL) manquant`);
  if (!texteNonVide(brut.loki)) throw new Error(`${CONFIG_FICHIER} : « loki » (uid de la source) manquant`);
  if (!Array.isArray(brut.projets) || brut.projets.length === 0) {
    throw new Error(`${CONFIG_FICHIER} : « projets » vide`);
  }
  const projets = brut.projets.map((p) => {
    if (!texteNonVide(p?.gitlab)) throw new Error(`${CONFIG_FICHIER} : un projet sans « gitlab »`);
    if (!Array.isArray(p.services) || p.services.length === 0) {
      throw new Error(`${CONFIG_FICHIER} : ${p.gitlab} sans « services »`);
    }
    const services = p.services.map((s) => {
      if (!texteNonVide(s?.app)) throw new Error(`${CONFIG_FICHIER} : ${p.gitlab}, un service sans « app »`);
      return { nom: texteNonVide(s.nom) ? s.nom : s.app, app: s.app };
    });
    const depot = (texteNonVide(p.depot) ? p.depot.trim() : `~/Documents/${p.gitlab.split("/").pop()}`)
      .replace(/^~(?=\/|$)/, home)
      .replace(/\/+$/, "");
    return { gitlab: p.gitlab, depot, jobFin: texteNonVide(p.jobFin) ? p.jobFin : JOB_FIN_DEFAUT, services };
  });
  return { grafana: brut.grafana.trim().replace(/\/+$/, ""), loki: brut.loki.trim(), projets };
}
