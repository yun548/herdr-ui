#!/usr/bin/env node
/**
 * L'onglet Claukki, côté réseau. Le mod l'appelle ; la commande imprime un
 * objet JSON sur stdout.
 *
 *   node releve.mjs etat  → { bloques, enCours, enTest, compte,
 *                             depot, acteur, dashboard, lu }
 *                           ou { erreur } (code 1)
 *
 * Les tickets ouverts viennent de l'API Claukki (`GET /tickets`, tous les
 * états sauf done), le pipeline de tête, les conflits et les labels de leur MR
 * de GitLab (`glab api`), pour les bloqués et ceux encore en CI.
 *
 * L'adresse de l'API et son jeton sont lus dans le dépôt claukki-dashboard
 * (`dashboard/.env.local` : CLAUKKI_API_URL, CLAUKKI_API_TOKEN), comme le fait
 * le skill ; les variables d'environnement du même nom les remplacent. Rien de
 * personnel ici : le dépôt, l'identité admin et l'adresse du dashboard
 * viennent de ~/.config/herdr-app/claukki.json, facultatif.
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { CONFIG_FICHIER, EN_CI, ETATS_OUVERTS, classe, lisConfig, lisEnv, mrDeUrl, resumeMr } from "./src/tickets.js";

const DELAI_API_MS = 20_000;
const DELAI_GLAB_MS = 20_000;

function lis(fichier) {
  try {
    return fs.readFileSync(fichier, "utf8");
  } catch {
    return null;
  }
}

function glab(chemin) {
  return new Promise((resolve) => {
    execFile("glab", ["api", chemin], { timeout: DELAI_GLAB_MS, maxBuffer: 8 << 20 }, (err, stdout) => {
      if (err) return resolve(null);
      try {
        resolve(JSON.parse(stdout));
      } catch {
        resolve(null);
      }
    });
  });
}

async function tickets(api, jeton) {
  const q = new URLSearchParams({ limit: "500" });
  for (const s of ETATS_OUVERTS) q.append("state", s);
  const r = await fetch(`${api}/tickets?${q}`, {
    headers: { Authorization: `Bearer ${jeton}` },
    signal: AbortSignal.timeout(DELAI_API_MS),
  });
  if (r.status === 401 || r.status === 403) throw new Error(`API Claukki : jeton refusé (${r.status})`);
  if (!r.ok) throw new Error(`API Claukki : HTTP ${r.status}`);
  return r.json();
}

async function etat() {
  const home = os.homedir();
  const cfg = lisConfig(lis(path.join(home, ".config/herdr-app", CONFIG_FICHIER)), home);
  const env = lisEnv(lis(path.join(cfg.depot, "dashboard/.env.local")));
  const jeton = process.env.CLAUKKI_API_TOKEN || env.CLAUKKI_API_TOKEN;
  const api = (process.env.CLAUKKI_API_URL || cfg.api || env.CLAUKKI_API_URL || "").replace(/\/+$/, "");
  if (!jeton || !api) throw new Error("sans-jeton");

  const liste = await tickets(api, jeton);
  // Les MR qui comptent : celles des bloqués (conflits, labels) et des tickets
  // encore en CI (leur pipeline, montré dans « En cours »).
  const aLire = liste
    .filter((t) => t.state === "blocked" || EN_CI.includes(t.state))
    .map((t) => mrDeUrl(t.mr_url))
    .filter(Boolean);
  const lues = await Promise.all(
    aLire.map(({ projet, iid }) => glab(`projects/${encodeURIComponent(projet)}/merge_requests/${iid}`)),
  );
  /** @type {Record<number, any>} */
  const mrs = {};
  lues.forEach((mr, i) => {
    const r = resumeMr(mr);
    if (r) mrs[aLire[i].iid] = r;
  });

  return { ...classe(liste, mrs), depot: cfg.depot, acteur: cfg.acteur, dashboard: cfg.dashboard, lu: Date.now() };
}

const commande = process.argv[2];
if (commande !== "etat") {
  process.stderr.write("usage : node releve.mjs etat\n");
  process.exit(2);
}
try {
  process.stdout.write(JSON.stringify(await etat()));
} catch (e) {
  process.stdout.write(JSON.stringify({ erreur: String(e?.message ?? e) }));
  process.exit(1);
}
