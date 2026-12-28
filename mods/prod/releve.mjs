#!/usr/bin/env node
/**
 * L'onglet Prod, côté réseau et disque. Le mod l'appelle ; la commande imprime
 * un objet JSON sur stdout.
 *
 *   node releve.mjs etat   → l'état de la MEP la plus récente des projets suivis :
 *                            { mep, verdict, services, bugs, attendues, connues,
 *                              compte, incomplet, retard, lu }, ou { mep: null }
 *                            Les nouvelles erreurs sont triées en bugs probables
 *                            et erreurs attendues (src/tri.js, Claude pour les
 *                            cas ambigus, avis gardés dans tri.json).
 *   node releve.mjs rejouer <date ISO>
 *                          → le même état, comme s'il était cette heure-là : pour
 *                            revoir une MEP passée ou régler les seuils. N'écrit
 *                            rien dans le cache.
 *
 * La MEP vient de GitLab (`glab api`, la fin du job de fin de déploiement du
 * dernier pipeline de tag), les erreurs de Loki, via le proxy de sources de
 * Grafana. Les références (ce qui est « connu ») sont lues une fois par MEP et
 * gardées dans ~/.config/herdr-app/data/prod/ ; ensuite seules les lignes
 * nouvelles depuis le dernier relevé sont lues.
 *
 * Le jeton Grafana (compte de service, lecture) vit dans le trousseau macOS :
 * service « herdr-grafana », compte « herdr ». GRAFANA_TOKEN le remplace quand
 * il est défini. Rien de personnel ici : l'URL, les projets et les services
 * viennent de ~/.config/herdr-app/prod.json.
 */

import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { lisConfig, CONFIG_FICHIER } from "./src/config.js";
import { finDeMep, fenetresReference, HEURE, JOUR, MINUTE } from "./src/mep.js";
import { regle, promptTri, lisTri, PAR_DEFAUT } from "./src/tri.js";
import {
  ajoute,
  attendu,
  barres,
  classe,
  cle,
  compteOnglet,
  estPic,
  normalise,
  parHeure,
  selecteur,
  finDeTranche,
  urlExplore,
  verdict,
} from "./src/erreurs.js";

const HERDR = process.env.HERDR_APP_HOME ?? path.join(os.homedir(), ".config", "herdr-app");
const DONNEES = path.join(HERDR, "data", "prod");

const TROUSSEAU = { service: "herdr-grafana", compte: "herdr" };
const COMMANDE_TROUSSEAU = `security add-generic-password -U -a ${TROUSSEAU.compte} -s ${TROUSSEAU.service} -w`;

/** Lignes lues par requête Loki ; au-delà, la page suivante au relevé d'après. */
const LIMITE_LIGNES = 5000;
/** Pages de lignes lues par relevé : de quoi rattraper une tempête sans y passer la nuit. */
const PAGES_PAR_RELEVE = 4;
/** Fenêtres de référence lues en même temps. */
const REFERENCES_EN_PARALLELE = 3;
const DELAI_LOKI_MS = 150_000;
/** Les caches d'une MEP passée ne servent plus après un mois. */
const GARDE_CACHE = 30 * JOUR;

/**
 * Version du cache d'une MEP : changer la façon de lire ou de reconnaître un
 * message la fait monter, et les caches plus anciens sont recalculés.
 */
const VERSION_CACHE = 2;
/** Le modèle qui trie les erreurs ambiguës : une poignée de messages, une fois chacun. */
const MODELE_TRI = process.env.PROD_MODELE_TRI || "haiku";

/** Statuts d'un pipeline qui ne bougeront plus. */
const FINIS = new Set(["success", "failed", "canceled", "skipped"]);

class Echec extends Error {
  constructor(erreur, extra = {}) {
    super(erreur);
    this.extra = extra;
  }
}

// ——— Disque ———

function lisJson(nom, defaut) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DONNEES, nom), "utf8"));
  } catch {
    return defaut;
  }
}

function ecrisJson(nom, valeur) {
  const chemin = path.join(DONNEES, nom);
  fs.mkdirSync(path.dirname(chemin), { recursive: true });
  const provisoire = `${chemin}.${process.pid}`;
  fs.writeFileSync(provisoire, JSON.stringify(valeur));
  fs.renameSync(provisoire, chemin);
}

/** Efface au passage les caches de MEP de plus d'un mois. */
function menage() {
  const limite = Date.now() - GARDE_CACHE;
  for (const projet of fs.existsSync(DONNEES) ? fs.readdirSync(DONNEES) : []) {
    const dossier = path.join(DONNEES, projet);
    if (!fs.statSync(dossier).isDirectory()) continue;
    for (const f of fs.readdirSync(dossier)) {
      if (f === "meps.json") continue;
      const chemin = path.join(dossier, f);
      if (fs.statSync(chemin).mtimeMs < limite) fs.rmSync(chemin, { force: true });
    }
  }
}

const dossierProjet = (gitlab) => gitlab.replaceAll("/", "__");

// ——— GitLab ———

function glab(chemin) {
  return new Promise((resolve, reject) => {
    execFile("glab", ["api", chemin], { timeout: 30_000, maxBuffer: 20 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Echec(`glab : ${(stderr || err.message).trim().split("\n")[0]}`));
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Echec("glab : réponse illisible"));
      }
    });
  });
}

/**
 * Les MEP d'un projet, la plus récente d'abord : [{ tag, fin }]. Un pipeline
 * fini ne change plus : sa MEP (ou son absence) est gardée dans meps.json.
 */
async function mepsDuProjet(projet) {
  const fichier = `${dossierProjet(projet.gitlab)}/meps.json`;
  const cache = lisJson(fichier, {});
  const id = encodeURIComponent(projet.gitlab);
  const pipelines = await glab(`projects/${id}/pipelines?scope=tags&per_page=20`);
  const meps = [];
  let change = false;
  for (const p of pipelines) {
    let connu = cache[p.id];
    if (!connu?.fige) {
      const jobs = await glab(`projects/${id}/pipelines/${p.id}/jobs?per_page=100&include_retried=true`);
      const fin = finDeMep(jobs, projet.jobFin);
      connu = { tag: p.ref, fin, fige: fin !== null || FINIS.has(p.status) };
      cache[p.id] = connu;
      change = true;
    }
    if (connu.fin !== null) meps.push({ tag: connu.tag, fin: connu.fin });
  }
  if (change) ecrisJson(fichier, cache);
  return meps.sort((a, b) => b.fin - a.fin);
}

// ——— Grafana / Loki ———

function jeton() {
  if (process.env.GRAFANA_TOKEN) return process.env.GRAFANA_TOKEN.trim();
  try {
    return (
      execFileSync("security", ["find-generic-password", "-a", TROUSSEAU.compte, "-s", TROUSSEAU.service, "-w"], {
        encoding: "utf8",
        timeout: 5_000,
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() || null
    );
  } catch {
    return null;
  }
}

function clientLoki(config) {
  const token = jeton();
  if (!token) throw new Echec("sans-jeton", { commande: COMMANDE_TROUSSEAU });
  const base = `${config.grafana}/api/datasources/proxy/uid/${encodeURIComponent(config.loki)}/loki/api/v1`;
  return async (chemin, parametres) => {
    const r = await fetch(`${base}/${chemin}?${new URLSearchParams(parametres)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(DELAI_LOKI_MS),
    });
    if (r.status === 401 || r.status === 403) throw new Echec("Jeton Grafana refusé", { commande: COMMANDE_TROUSSEAU });
    if (!r.ok) {
      const corps = (await r.text().catch(() => "")).trim().split("\n")[0].slice(0, 160);
      throw new Echec(`Loki : HTTP ${r.status}${corps ? ` — ${corps}` : ""}`);
    }
    return (await r.json()).data;
  };
}

const ns = (ms) => `${BigInt(Math.floor(ms)) * 1_000_000n}`;

/** Le nombre d'erreurs par label `app` sur [debut, fin]. */
async function comptes(loki, apps, debut, fin) {
  const duree = Math.round((fin - debut) / 1000);
  if (duree < 1) return {};
  const data = await loki("query", {
    query: `sum by (app) (count_over_time(${selecteur(apps)} [${duree}s]))`,
    time: String(fin / 1000),
  });
  return Object.fromEntries(data.result.map((x) => [x.metric.app, Math.round(Number(x.value[1]))]));
}

/** Par label `app` : Map(fin de tranche → nombre), tranches de 5 min calées sur l'horloge (voir `barres`). */
async function tranches(loki, apps, mep, jusqua) {
  const debut = finDeTranche(mep) - 12 * 5 * MINUTE;
  const fin = Math.min(jusqua, finDeTranche(mep) + 11 * 5 * MINUTE);
  const sortie = Object.fromEntries(apps.map((a) => [a, new Map()]));
  const data = await loki("query_range", {
    query: `sum by (app) (count_over_time(${selecteur(apps)} [5m]))`,
    start: String(debut / 1000),
    end: String(fin / 1000),
    step: "300",
  });
  for (const serie of data.result) {
    const m = sortie[serie.metric.app];
    if (!m) continue;
    for (const [t, v] of serie.values) m.set(Math.round(Number(t) * 1000), Math.round(Number(v)));
  }
  return sortie;
}

/**
 * Les lignes d'erreur de `debut` (ns, inclus) à `fin` (ms, exclu), les plus
 * anciennes d'abord. `pleine` : la limite est atteinte, il en reste peut-être.
 */
async function lignes(loki, apps, debutNs, fin) {
  const data = await loki("query_range", {
    query: selecteur(apps),
    start: debutNs,
    end: ns(fin),
    limit: String(LIMITE_LIGNES),
    direction: "forward",
  });
  const sortie = [];
  for (const flux of data.result) {
    const app = flux.stream.app;
    for (const [t, texte] of flux.values) sortie.push({ app, tns: t, ts: Number(BigInt(t) / 1_000_000n), texte });
  }
  sortie.sort((a, b) => (BigInt(a.tns) < BigInt(b.tns) ? -1 : BigInt(a.tns) > BigInt(b.tns) ? 1 : 0));
  return { lignes: sortie, pleine: sortie.length >= LIMITE_LIGNES };
}

/** Lance `taches` (fonctions async) `n` par `n`. */
async function parPaquets(taches, n) {
  const resultats = [];
  for (let i = 0; i < taches.length; i += n) {
    resultats.push(...(await Promise.all(taches.slice(i, i + n).map((f) => f()))));
  }
  return resultats;
}

/**
 * Les références d'une MEP, lues une fois : les messages connus et les
 * volumes habituels (par heure) de chaque service.
 */
async function references(loki, projet, mep, toutes) {
  const apps = projet.services.map((s) => s.app);
  const nomDe = Object.fromEntries(projet.services.map((s) => [s.app, s.nom]));
  const fenetres = fenetresReference(mep.fin, toutes.map((m) => m.fin));
  const connues = new Set();
  const incompletes = [];

  await parPaquets(
    fenetres.map((f) => async () => {
      try {
        const r = await lignes(loki, apps, ns(f.debut), f.fin);
        for (const l of r.lignes) connues.add(cle(nomDe[l.app] ?? l.app, normalise(l.texte)));
        if (r.pleine) incompletes.push(f.nom);
      } catch {
        incompletes.push(f.nom);
      }
    }),
    REFERENCES_EN_PARALLELE,
  );

  /** Volume habituel : l'heure avant et la même heure à J-7, ramenées à l'heure. */
  const volumes = Object.fromEntries(projet.services.map((s) => [s.nom, []]));
  for (const nom of ["avant", "j7"]) {
    const f = fenetres.find((x) => x.nom === nom);
    if (!f || f.fin - f.debut < 5 * MINUTE) continue;
    try {
      const c = await comptes(loki, apps, f.debut, f.fin);
      for (const s of projet.services) volumes[s.nom].push(parHeure(c[s.app] ?? 0, f.fin - f.debut));
    } catch {
      incompletes.push(`volume-${nom}`);
    }
  }
  return { connues: [...connues], volumes, incompletes };
}

// ——— Tri : bug probable ou erreur attendue ———

function claude(systeme, prompt, timeout = 120_000) {
  return new Promise((resolve, reject) => {
    const p = execFile(
      "claude",
      [
        "-p",
        "--model", MODELE_TRI,
        "--tools", "",
        "--strict-mcp-config",
        "--setting-sources", "",
        "--no-session-persistence",
        "--system-prompt", systeme,
        "--output-format", "json",
      ],
      { timeout, maxBuffer: 4 * 1024 * 1024, cwd: os.tmpdir() },
      (erreur, stdout, stderr) => {
        let r = null;
        try {
          r = JSON.parse(stdout);
        } catch {}
        if (r && !r.is_error && typeof r.result === "string") return resolve(r.result);
        reject(new Echec(`claude : ${(r?.result || stderr || erreur?.message || "réponse vide").trim().slice(0, 200)}`));
      },
    );
    p.stdin.end(prompt);
  });
}

/**
 * Trie les nouvelles erreurs. Les règles d'abord ; les cas ambigus partent à
 * Claude en une seule question, et son avis est gardé (tri.json, toutes MEP
 * confondues). Sans avis, une erreur compte comme un bug, sans être gardée :
 * elle sera reposée au relevé suivant.
 * @returns {Promise<Map<string, import("./src/tri.js").Tri>>}
 */
async function trie(nouvelles, { ecrire }) {
  const gardes = lisJson("tri.json", {});
  const tris = new Map();
  const aDemander = [];
  for (const m of nouvelles) {
    const k = cle(m.service, m.message);
    const t = gardes[k] ?? regle(m);
    if (t) tris.set(k, t);
    else aDemander.push(m);
  }
  if (aDemander.length) {
    let avis = aDemander.map(() => null);
    try {
      const { systeme, question } = promptTri(aDemander);
      avis = lisTri(await claude(systeme, question), aDemander.length);
    } catch {}
    aDemander.forEach((m, i) => {
      const k = cle(m.service, m.message);
      if (avis[i]) gardes[k] = avis[i];
      tris.set(k, avis[i] ?? PAR_DEFAUT);
    });
    if (ecrire && avis.some(Boolean)) ecrisJson("tri.json", gardes);
  }
  return tris;
}

// ——— État ———

/**
 * @param {number | null} rejoue  une heure passée (ms) : on rejoue l'état à cet
 *   instant, sans rien écrire dans le cache.
 */
async function etat(rejoue = null) {
  const config = lisConfig(
    (() => {
      try {
        return fs.readFileSync(path.join(HERDR, CONFIG_FICHIER), "utf8");
      } catch {
        return null;
      }
    })(),
    os.homedir(),
  );

  const maintenant = rejoue ?? Date.now();
  // La MEP la plus récente parmi les projets suivis (déjà finie à l'heure rejouée).
  let choisi = null;
  for (const projet of config.projets) {
    const meps = (await mepsDuProjet(projet)).filter((m) => m.fin <= maintenant);
    if (meps[0] && (!choisi || meps[0].fin > choisi.mep.fin)) choisi = { projet, mep: meps[0], toutes: meps };
  }
  if (!choisi) return { mep: null, lu: Date.now() };

  const { projet, mep, toutes } = choisi;
  const finHeure = mep.fin + HEURE;
  const resume = {
    projet: projet.gitlab.split("/").pop(),
    gitlab: projet.gitlab,
    tag: mep.tag,
    fin: mep.fin,
    depot: projet.depot,
    tagPrecedent: toutes[1]?.tag ?? null,
    dansLHeure: maintenant < finHeure,
  };

  const fichier = `${dossierProjet(projet.gitlab)}/${mep.tag.replace(/[^\w.-]/g, "_")}.json`;
  // Rejouer part des références déjà calculées, s'il y en a, et n'écrit rien.
  const lu = lisJson(fichier, {});
  const valide = lu.version === VERSION_CACHE ? lu : { version: VERSION_CACHE };
  const cache = rejoue ? { version: VERSION_CACHE, refs: valide.refs } : valide;
  const enregistre = () => rejoue || ecrisJson(fichier, cache);
  // Le verdict final est écrit une fois, sur [MEP, MEP + 1 h] : on ne relit plus Loki.
  if (cache.final) return { ...cache.final, mep: { ...resume, dansLHeure: false }, compte: 0, lu: Date.now() };

  const loki = clientLoki(config);
  if (!cache.refs) {
    cache.refs = await references(loki, projet, mep, toutes);
    enregistre();
  }

  const apps = projet.services.map((s) => s.app);
  const nomDe = Object.fromEntries(projet.services.map((s) => [s.app, s.nom]));
  const jusqua = Math.min(maintenant, finHeure);

  // Les lignes depuis le dernier relevé, page par page.
  cache.vu ??= {};
  cache.curseur ??= ns(mep.fin);
  let retard = false;
  for (let page = 0; page < PAGES_PAR_RELEVE; page++) {
    if (BigInt(cache.curseur) >= BigInt(ns(jusqua))) break;
    const r = await lignes(loki, apps, cache.curseur, jusqua);
    for (const l of r.lignes) ajoute(cache.vu, { service: nomDe[l.app] ?? l.app, texte: l.texte, ts: l.ts });
    if (r.lignes.length) cache.curseur = String(BigInt(r.lignes.at(-1).tns) + 1n);
    retard = r.pleine;
    if (!r.pleine) {
      cache.curseur = ns(jusqua);
      break;
    }
  }

  const [nombres, series] = await Promise.all([comptes(loki, apps, mep.fin, jusqua), tranches(loki, apps, mep.fin, jusqua)]);
  const { nouvelles, connues } = classe(cache.vu, new Set(cache.refs.connues));
  const ecouleMin = (jusqua - mep.fin) / MINUTE;

  const tris = await trie(nouvelles, { ecrire: !rejoue });
  const triee = (m) => ({ ...m, ...tris.get(cle(m.service, m.message)) });
  const bugs = nouvelles.map(triee).filter((m) => m.genre === "bug");
  const attendues = nouvelles.map(triee).filter((m) => m.genre === "attendue");

  const services = projet.services.map((s) => {
    const n = nombres[s.app] ?? 0;
    const a = attendu(cache.refs.volumes[s.nom] ?? [], ecouleMin);
    const premieres = bugs.filter((m) => m.service === s.nom).map((m) => m.premier);
    return {
      nom: s.nom,
      app: s.app,
      n,
      attendu: a,
      pic: estPic(n, a),
      barres: barres(series[s.app] ?? new Map(), mep.fin, jusqua, premieres),
    };
  });

  const avecLien = (m) => ({
    ...m,
    lien: urlExplore(config.grafana, config.loki, projet.services.find((s) => s.nom === m.service)?.app ?? m.service, m.message, mep.fin, jusqua),
  });

  const v = verdict(services, bugs.length, attendues.length);
  const sortie = {
    mep: resume,
    verdict: v,
    services,
    bugs: bugs.map(avecLien),
    attendues: attendues.map(avecLien),
    connues: connues.map(avecLien),
    compte: compteOnglet(v, bugs.length, resume.dansLHeure),
    incomplet: cache.refs.incompletes.length > 0,
    retard,
    lu: Date.now(),
  };

  if (maintenant >= finHeure && !retard) cache.final = { ...sortie, mep: { ...resume, dansLHeure: false }, compte: 0 };
  enregistre();
  return sortie;
}

// ——— Entrée ———

async function execute(commande, argument) {
  if (commande === "etat") {
    try {
      menage();
    } catch {}
    return etat();
  }
  if (commande === "rejouer") {
    const t = Date.parse(argument ?? "");
    if (!Number.isFinite(t)) throw new Echec("rejouer : une date ISO, par exemple 2026-12-28T10:00:00Z");
    return etat(t);
  }
  throw new Echec(`commande inconnue : ${commande ?? "(aucune)"}`);
}

const [commande, argument] = process.argv.slice(2);
let sortie;
try {
  sortie = await execute(commande, argument);
} catch (e) {
  const message = e?.name === "TimeoutError" ? "Grafana ne répond pas" : String(e?.message ?? e);
  sortie = { erreur: message, ...(e instanceof Echec ? e.extra : {}) };
  process.exitCode = 1;
}
// Pas de process.exit : Node attend que tout soit écrit avant de s'arrêter.
process.stdout.write(JSON.stringify(sortie));
