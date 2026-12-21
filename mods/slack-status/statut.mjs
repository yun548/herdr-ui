#!/usr/bin/env node
/**
 * Le statut Slack, côté disque et réseau. Le mod l'appelle ; chaque commande
 * imprime un objet JSON sur stdout.
 *
 *   node statut.mjs packs           → { lignes, glyphes } (téléchargés puis en cache)
 *   node statut.mjs lire            → { statut } tel que Slack le connaît
 *   node statut.mjs poster '<json>' → pose { code, texte, minutes? } ; { statut }
 *   node statut.mjs effacer         → efface le statut ; { statut: null }
 *
 * Le jeton Slack (un jeton utilisateur xoxp- avec users.profile:read et
 * users.profile:write) vit dans le trousseau macOS, à la même place que celui
 * de switchboard : service « switchboard-slack », compte « switchboard ». Il
 * n'est jamais écrit dans ce dépôt ni dans la config. SLACK_TOKEN le remplace
 * quand il est défini.
 *
 * Les packs viennent de github.com/Henrixounez/switchboard. Ils ne sont pas
 * recopiés ici : on télécharge les deux fichiers, on les garde une semaine,
 * et on les lit comme des données — jamais exécutés.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { lisGlyphes, lisLignes, profil, statutActuel } from "./src/packs.js";

const SOURCE = "https://raw.githubusercontent.com/Henrixounez/switchboard/main/src/slack";
const FICHIERS = { lignes: "packs.fr.ts", glyphes: "packs.ts" };
const UNE_SEMAINE = 7 * 86_400_000;

const CACHE = path.join(
  process.env.HERDR_APP_HOME ?? path.join(os.homedir(), ".config", "herdr-app"),
  "data",
  "slack-status",
);

export const TROUSSEAU = { service: "switchboard-slack", compte: "switchboard" };
const COMMANDE_TROUSSEAU = `security add-generic-password -U -a ${TROUSSEAU.compte} -s ${TROUSSEAU.service} -w`;

/**
 * Une erreur à rendre telle quelle au mod. On la lève au lieu de quitter :
 * `process.exit` couperait la sortie, qu'un tuyau écrit en différé (au-delà
 * de 64 Ko, la liste des packs arrivait tronquée).
 */
class Echec extends Error {
  constructor(erreur, extra = {}) {
    super(erreur);
    this.extra = extra;
  }
}

function echoue(erreur, extra = {}) {
  throw new Echec(erreur, extra);
}

/** Un fichier de switchboard : le cache s'il a moins d'une semaine, sinon GitHub, sinon le vieux cache. */
async function fichier(nom) {
  const chemin = path.join(CACHE, nom);
  let age = Infinity;
  try {
    age = Date.now() - fs.statSync(chemin).mtimeMs;
  } catch {}
  if (age < UNE_SEMAINE) return fs.readFileSync(chemin, "utf8");
  try {
    const r = await fetch(`${SOURCE}/${nom}`, { signal: AbortSignal.timeout(8_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const texte = await r.text();
    fs.mkdirSync(CACHE, { recursive: true });
    const provisoire = `${chemin}.${process.pid}`;
    fs.writeFileSync(provisoire, texte);
    fs.renameSync(provisoire, chemin);
    return texte;
  } catch (e) {
    // Hors ligne : un vieux cache vaut mieux que rien.
    if (age < Infinity) return fs.readFileSync(chemin, "utf8");
    throw new Error(`packs introuvables (${e.message})`);
  }
}

function jeton() {
  if (process.env.SLACK_TOKEN) return process.env.SLACK_TOKEN.trim();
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

async function slack(methode, parametres, token) {
  const corps = new URLSearchParams(parametres);
  const r = await fetch(`https://slack.com/api/${methode}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
    },
    body: corps,
    signal: AbortSignal.timeout(10_000),
  });
  const reponse = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  if (!reponse.ok) throw new Error(reponse.error ?? "réponse inattendue");
  return reponse;
}

function tokenOuEchec() {
  const token = jeton();
  if (!token) echoue("sans-jeton", { commande: COMMANDE_TROUSSEAU });
  return token;
}

async function pose(item) {
  const token = tokenOuEchec();
  const p = profil(item, new Date());
  await slack("users.profile.set", { profile: JSON.stringify(p) }, token);
  return statutActuel(p, Date.now());
}

async function execute(commande, argument) {
  if (commande === "packs") {
    const [lignes, glyphes] = await Promise.all([fichier(FICHIERS.lignes), fichier(FICHIERS.glyphes)]);
    return { lignes: lisLignes(lignes), glyphes: lisGlyphes(glyphes) };
  }
  if (commande === "lire") {
    const r = await slack("users.profile.get", {}, tokenOuEchec());
    return { statut: statutActuel(r.profile, Date.now()) };
  }
  if (commande === "poster") {
    const item = JSON.parse(argument ?? "null");
    if (!item?.texte) echoue("statut vide");
    return { statut: await pose(item) };
  }
  if (commande === "effacer") return { statut: await pose(null) };
  return echoue(`commande inconnue : ${commande ?? "(aucune)"}`);
}

const [commande, argument] = process.argv.slice(2);
let sortie;
try {
  sortie = await execute(commande, argument);
} catch (e) {
  sortie = { erreur: String(e?.message ?? e), ...(e instanceof Echec ? e.extra : {}) };
  process.exitCode = 1;
}
// Pas de process.exit : Node attend que tout soit écrit avant de s'arrêter.
process.stdout.write(JSON.stringify(sortie));
