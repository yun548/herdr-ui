#!/usr/bin/env node
/**
 * Le relevé des limites Claude Code, côté disque. Deux rôles, un fichier :
 *
 *   node releve.mjs lire   → imprime { releve, seuils } en JSON, pour le mod.
 *   node releve.mjs        → status line de Claude Code : lit la charge utile
 *                            sur stdin, enregistre le relevé frais, et imprime
 *                            la ligne que le terminal affiche.
 *
 * Deux sources, et c'est voulu : le status line est frais à chaque tour mais
 * n'existe que si la personne l'a branché ; le cache de ~/.claude.json est toujours
 * là mais ne bouge que quand Claude Code va chercher /usage. On garde le plus
 * plus avancé des deux, fenêtre par fenêtre (voir `fusionne`).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  bande,
  ligneDeStatut,
  fusionne,
  readingFromCache,
  readingFromStatusline,
  seuilsDuCache,
} from "./src/usage.js";

const CACHE = path.join(os.homedir(), ".claude.json");
const COLLECTE = path.join(
  process.env.HERDR_APP_HOME ?? path.join(os.homedir(), ".config", "herdr-app"),
  "data",
  "usage.json",
);

/** Un fichier absent, tronqué ou illisible n'est pas une panne : c'est rien. */
function lisJson(chemin) {
  try {
    return JSON.parse(fs.readFileSync(chemin, "utf8"));
  } catch {
    return null;
  }
}

function courant() {
  const cache = lisJson(CACHE);
  return {
    releve: fusionne(readingFromCache(cache), lisJson(COLLECTE)),
    seuils: seuilsDuCache(cache),
  };
}

function enregistre(releve) {
  const provisoire = `${COLLECTE}.${process.pid}`;
  fs.mkdirSync(path.dirname(COLLECTE), { recursive: true });
  fs.writeFileSync(provisoire, JSON.stringify(releve));
  // Remplacement atomique : le mod ne lit jamais un fichier à moitié écrit.
  fs.renameSync(provisoire, COLLECTE);
}

function lisEntree() {
  try {
    return JSON.parse(fs.readFileSync(0, "utf8"));
  } catch {
    return null;
  }
}

if (process.argv[2] === "lire") {
  process.stdout.write(JSON.stringify(courant()));
} else {
  const frais = readingFromStatusline(lisEntree(), Date.now());
  if (frais) {
    try {
      // Fusionné avec ce qui est déjà écrit : une autre session peut en savoir plus.
      enregistre(fusionne(lisJson(COLLECTE), frais));
    } catch {
      // Le status line ne doit jamais faire échouer un tour de Claude Code.
    }
  }
  const { releve, seuils } = courant();
  process.stdout.write(ligneDeStatut(bande(fusionne(releve, frais), new Date(), seuils)));
}
