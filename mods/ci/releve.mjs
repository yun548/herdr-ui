#!/usr/bin/env node
/**
 * Le panneau CI, côté réseau. Le mod l'appelle ; la commande imprime un objet
 * JSON sur stdout.
 *
 *   node releve.mjs etat [jours]  → { projets, periode, verdict, agg, moi,
 *                                     aggMoi, verdictMoi, qarth, etat, lu }
 *                                   ou { erreur } (code 1)
 *
 * GitLab : `glab api graphql` (le projet est lu par tranches de 2 jours en
 * parallèle, chacune paginée, au plus 6 appels à la fois ; la première page
 * ramène aussi la branche par défaut ; `glab api user` donne « moi »). Qarth : facultatif, `GET {url}/api/v1/orgs/
 * {org}/flaky/tests` avec le jeton du trousseau (service herdr-qarth).
 * Projets : ~/.config/herdr-app/pipelines.json, surchargés par ci.json.
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { PERIODES, agrege, dedoublonne, depotDe, etatPartage, filtreMoi, lisConfig, resumeProjet, resumeQarth, tranches, verdict, verdictMoi } from "./src/ci.js";

const DELAI_GLAB_MS = 40_000;
const DELAI_QARTH_MS = 8_000;
const PAGES_MAX = 10;
/** Au plus 6 appels `glab` en même temps, tous projets et tranches confondus. */
const GLAB_PARALLELES = 6;
const TRANCHE_JOURS = 2;

/** Un limiteur : au plus `n` tâches à la fois, les autres attendent leur tour. */
function pool(n) {
  let actifs = 0;
  const file = [];
  const suivant = () => {
    if (actifs >= n || !file.length) return;
    actifs++;
    const { tache, resolve, reject } = file.shift();
    tache().then(resolve, reject).finally(() => {
      actifs--;
      suivant();
    });
  };
  return (tache) =>
    new Promise((resolve, reject) => {
      file.push({ tache, resolve, reject });
      suivant();
    });
}
const limite = pool(GLAB_PARALLELES);

function lis(fichier) {
  try {
    return fs.readFileSync(fichier, "utf8");
  } catch {
    return null;
  }
}

function cmd(prog, args, delai = DELAI_GLAB_MS) {
  return new Promise((resolve, reject) => {
    execFile(prog, args, { timeout: delai, maxBuffer: 32 << 20 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message).trim().split("\n")[0]));
      resolve(stdout);
    });
  });
}

async function graphql(requete) {
  const sortie = await limite(() => cmd("glab", ["api", "graphql", "-f", `query=${requete}`]));
  const j = JSON.parse(sortie);
  if (j.errors?.length) throw new Error(j.errors[0].message);
  return j.data;
}

/** Une tranche de dates, paginée par 100 ; la première page ramène aussi la branche par défaut. */
async function tranche(chemin, { apres, avant }) {
  const base = JSON.stringify(chemin);
  const noeuds = [];
  let racine = null;
  let curseur = null;
  for (let i = 0; i < PAGES_MAX; i++) {
    const filtres = `first: 100, updatedAfter: ${JSON.stringify(apres)}${avant ? `, updatedBefore: ${JSON.stringify(avant)}` : ""}${curseur ? `, after: ${JSON.stringify(curseur)}` : ""}`;
    const d = await graphql(
      `query { project(fullPath: ${base}) { ${i === 0 ? "repository { rootRef } " : ""}pipelines(${filtres}) { pageInfo { hasNextPage endCursor } nodes { iid status ref source duration createdAt mergeRequest { iid title author { name username } } jobs(statuses: [FAILED]) { nodes { name stage { name } allowFailure retried } } } } } }`,
    );
    if (!d.project) throw new Error(`projet introuvable : ${chemin}`);
    if (i === 0) racine = d.project.repository?.rootRef ?? null;
    const p = d.project.pipelines;
    noeuds.push(...p.nodes);
    if (!p.pageInfo.hasNextPage) break;
    curseur = p.pageInfo.endCursor;
  }
  return { racine, noeuds };
}

async function projet(chemin, debut, fin) {
  const lues = await Promise.all(tranches(debut, fin, TRANCHE_JOURS).map((t) => tranche(chemin, t)));
  const racine = lues.find((l) => l.racine)?.racine;
  if (!racine) throw new Error(`branche par défaut introuvable : ${chemin}`);
  return resumeProjet(chemin, racine, dedoublonne(lues.flatMap((l) => l.noeuds)));
}

/** Le login GitLab courant (`glab api user`), ou celui de ci.json ("moi"). */
async function utilisateur(surcharge) {
  let u = null;
  try {
    u = JSON.parse(await cmd("glab", ["api", "user"], 10_000));
  } catch {}
  const login = surcharge ?? u?.username ?? null;
  if (!login) return null;
  const nom = u?.username && u.username.toLowerCase() === login.toLowerCase() ? (u.name ?? login) : login;
  return { login, nom };
}

async function qarth(cfg) {
  if (!cfg.qarth) return { etat: "non-configure" };
  let jeton = "";
  try {
    jeton = (await cmd("security", ["find-generic-password", "-a", "herdr", "-s", "herdr-qarth", "-w"], 5000)).trim();
  } catch {}
  if (!jeton) return { etat: "non-configure" };
  const { url, org } = cfg.qarth;
  try {
    const r = await fetch(`${url}/api/v1/orgs/${encodeURIComponent(org)}/flaky/tests?window=${cfg.periode}d&limit=50`, {
      headers: { Authorization: `Bearer ${jeton}` },
      signal: AbortSignal.timeout(DELAI_QARTH_MS),
    });
    if (r.status === 401 || r.status === 403) return { etat: "refuse" };
    if (!r.ok) return { etat: "injoignable" };
    return resumeQarth(await r.json());
  } catch {
    return { etat: "injoignable" };
  }
}

async function etat(jours) {
  const home = os.homedir();
  const dossier = path.join(home, ".config/herdr-app");
  const cfg = lisConfig(lis(path.join(dossier, "pipelines.json")), lis(path.join(dossier, "ci.json")), home);
  if (!cfg.projets.length) throw new Error("aucun projet (pipelines.json ou ci.json)");
  const periode = PERIODES.includes(jours) ? jours : cfg.periode;
  cfg.periode = periode;
  const fin = Date.now();
  const debut = fin - periode * 86_400_000;

  const [resumes, flaky, moi] = await Promise.all([Promise.all(cfg.projets.map((p) => projet(p, debut, fin))), qarth(cfg), utilisateur(cfg.moi)]);
  const agg = agrege(resumes);
  const resumesMoi = moi ? filtreMoi(resumes, moi.login) : null;
  const aggMoi = resumesMoi ? agrege(resumesMoi) : null;
  return {
    periode,
    projets: resumes.map((r) => ({ nom: r.projet, racine: r.racine, depot: depotDe(r.projet, cfg.depots), cases: r.cases, pipelines: r.pipelines.length, taux: agrege([r]).taux })),
    agg,
    verdict: verdict(resumes, agg, periode),
    moi,
    aggMoi,
    verdictMoi: resumesMoi ? verdictMoi(resumesMoi, aggMoi, periode) : null,
    etat: etatPartage(resumes),
    qarth: flaky,
    lu: Date.now(),
  };
}

if (process.argv[2] !== "etat") {
  process.stderr.write("usage : node releve.mjs etat [7|14|30]\n");
  process.exit(2);
}
try {
  process.stdout.write(JSON.stringify(await etat(Number(process.argv[3]))));
} catch (e) {
  process.stdout.write(JSON.stringify({ erreur: String(e?.message ?? e) }));
  process.exit(1);
}
