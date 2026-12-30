#!/usr/bin/env node
/**
 * Le panneau Comptoir, côté réseau. Le mod l'appelle ; la commande imprime un
 * objet JSON sur stdout.
 *
 *   node releve.mjs etat       → { ouvertes, recentes, moi, depot, base, lu }
 *                                ou { erreur } (code 1)
 *   node releve.mjs connecter  → { ok: true, workspace } ou { erreur }
 *
 * Deux requêtes sur l'API Notion (`POST /v1/databases/{base}/query`, paginées
 * par 100) : les demandes ouvertes (Status ≠ Done et ≠ Rejected) et celles
 * créées sur les 11 dernières semaines (histogramme, délais).
 *
 * Deux façons de s'authentifier, OAuth d'abord :
 *  - OAuth (intégration publique) : `connecter` ouvre le navigateur, reçoit le
 *    callback sur http://localhost:8723/notion/callback et range la réponse
 *    (JSON) dans le trousseau, service herdr-notion-oauth. Le client ID et le
 *    secret sont dans le trousseau (herdr-notion-client-id / -client-secret),
 *    rangés par l'utilisateur. Le jeton se rafraîchit seul.
 *  - Jeton d'une intégration interne : trousseau `herdr-notion`, ou NOTION_TOKEN.
 *
 * La base, « moi » (email Notion ; avec OAuth, celui de la personne qui a
 * autorisé la connexion si comptoir.json ne le donne pas) et le dépôt viennent de
 * ~/.config/herdr-app/comptoir.json, facultatif. Rien de personnel ici.
 */

import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { depuisIso } from "./src/demandes.js";
import { CONFIG_FICHIER, lisConfig, lisPage, requeteOuvertes, requeteRecentes } from "./src/notion.js";
import {
  CHEMIN_CALLBACK, PORT, TOKEN_URL, choisisJeton, corpsEchange, corpsRafraichi, enregistrement, enteteBasic, lisCallback, lisOauth,
  pageReponse, urlAutorisation,
} from "./src/oauth.js";

const API = "https://api.notion.com/v1";
const VERSION = "2022-06-28";
const DELAI_MS = 20_000;
const PAGES_MAX = 30;
const ATTENTE_CONNEXION_MS = 5 * 60_000;

function lis(fichier) {
  try {
    return fs.readFileSync(fichier, "utf8");
  } catch {
    return null;
  }
}

function trousseau(service) {
  return new Promise((resolve) => {
    execFile("security", ["find-generic-password", "-a", "herdr", "-s", service, "-w"], { timeout: 10_000 }, (err, stdout) => {
      resolve(err ? null : stdout.trim() || null);
    });
  });
}

/** Range une chaîne dans le trousseau (machine perso : passée en argument, jamais imprimée). */
function range(service, valeur) {
  return new Promise((resolve, reject) => {
    execFile("security", ["add-generic-password", "-U", "-a", "herdr", "-s", service, "-w", valeur], { timeout: 10_000 }, (err) => {
      if (err) reject(new Error("trousseau : écriture impossible"));
      else resolve();
    });
  });
}

async function identifiantsClient() {
  const [id, secret] = await Promise.all([trousseau("herdr-notion-client-id"), trousseau("herdr-notion-client-secret")]);
  return id && secret ? { id, secret } : null;
}

/** POST /oauth/token (échange ou rafraîchissement) → la réponse JSON, ou une erreur. */
async function appelToken(client, corps) {
  const r = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { Authorization: enteteBasic(client.id, client.secret), "Content-Type": "application/json", "Notion-Version": VERSION },
    body: JSON.stringify(corps),
    signal: AbortSignal.timeout(DELAI_MS),
  });
  let j = null;
  try {
    j = await r.json();
  } catch {}
  if (!r.ok || !j?.access_token) throw new Error(`Notion : ${j?.error_description ?? j?.error ?? `HTTP ${r.status}`}`);
  return j;
}

/**
 * La session : le jeton courant, et de quoi le renouveler. Un seul
 * rafraîchissement à la fois (le refresh_token tourne : deux en parallèle
 * en invalideraient un).
 */
function ouvreSession(choix, oauth) {
  const session = { type: choix.type, jeton: choix.jeton, oauth, enCours: null };
  session.rafraichis = () => {
    session.enCours ??= (async () => {
      const refresh = session.oauth?.refresh_token;
      if (!refresh) throw new Error("oauth-expire");
      const client = await identifiantsClient();
      if (!client) throw new Error("oauth-expire");
      let reponse;
      try {
        reponse = await appelToken(client, corpsRafraichi(refresh));
      } catch {
        throw new Error("oauth-expire");
      }
      session.oauth = enregistrement(reponse, Date.now(), session.oauth);
      session.jeton = session.oauth.access_token;
      await range("herdr-notion-oauth", JSON.stringify(session.oauth)).catch(() => {});
    })().finally(() => {
      session.enCours = null;
    });
    return session.enCours;
  };
  return session;
}

async function interroge(base, session, corps) {
  const pages = [];
  let curseur;
  for (let i = 0; i < PAGES_MAX; i++) {
    const requete = () =>
      fetch(`${API}/databases/${base}/query`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.jeton}`, "Notion-Version": VERSION, "Content-Type": "application/json" },
        body: JSON.stringify(curseur ? { ...corps, start_cursor: curseur } : corps),
        signal: AbortSignal.timeout(DELAI_MS),
      });
    let r = await requete();
    if (r.status === 401 && session.type === "oauth") {
      await session.rafraichis();
      r = await requete();
      if (r.status === 401) throw new Error("oauth-expire");
    }
    if (r.status === 401) throw new Error("Notion : jeton refusé (401)");
    if (r.status === 404) {
      throw new Error(session.type === "oauth" ? "base-non-partagee" : "Notion : base introuvable — connecte l'intégration à Backlog Comptoir (Connexions)");
    }
    if (!r.ok) {
      let detail = "";
      try {
        detail = (await r.json()).message ?? "";
      } catch {}
      throw new Error(`Notion : HTTP ${r.status}${detail ? ` — ${detail}` : ""}`);
    }
    const j = await r.json();
    pages.push(...(j.results ?? []));
    if (!j.has_more || !j.next_cursor) break;
    curseur = j.next_cursor;
  }
  return pages.map(lisPage).filter(Boolean);
}

async function etat() {
  const home = os.homedir();
  const cfg = lisConfig(lis(path.join(home, ".config/herdr-app", CONFIG_FICHIER)), home);
  const oauth = lisOauth(await trousseau("herdr-notion-oauth"));
  const interne = process.env.NOTION_TOKEN || (await trousseau("herdr-notion"));
  const choix = choisisJeton({ oauth, interne, maintenant: Date.now() });
  if (!choix) throw new Error("sans-jeton");
  const session = ouvreSession(choix, oauth);
  if (choix.rafraichir) await session.rafraichis();

  const [ouvertes, recentes] = await Promise.all([
    interroge(cfg.base, session, requeteOuvertes()),
    interroge(cfg.base, session, requeteRecentes(depuisIso())),
  ]);
  const moi = cfg.moi ?? (session.type === "oauth" ? await emailProprietaire(session) : null);
  return { ouvertes, recentes, moi, depot: cfg.depot, base: cfg.base, lu: Date.now() };
}

/**
 * Avec OAuth, « moi » se déduit sans config : `GET /v1/users/me` rend le bot
 * de la connexion, dont `owner.user` est la personne qui l'a autorisée.
 */
async function emailProprietaire(session) {
  try {
    const r = await fetch(`${API}/users/me`, {
      headers: { Authorization: `Bearer ${session.jeton}`, "Notion-Version": VERSION },
      signal: AbortSignal.timeout(DELAI_MS),
    });
    if (!r.ok) return null;
    return (await r.json())?.bot?.owner?.user?.person?.email ?? null;
  } catch {
    return null;
  }
}

/** `connecter` : le serveur de callback, le navigateur, l'échange du code. */
async function connecter() {
  const client = await identifiantsClient();
  if (!client) {
    throw new Error(
      "client ID / secret absents du trousseau : security add-generic-password -U -a herdr -s herdr-notion-client-id -w, puis … -s herdr-notion-client-secret -w",
    );
  }
  const state = crypto.randomBytes(16).toString("hex");
  const code = await new Promise((resolve, reject) => {
    const serveurs = [];
    let fini = false;
    const termine = (err, valeur) => {
      if (fini) return;
      fini = true;
      clearTimeout(minuterie);
      // Laisse la réponse partir avant de fermer.
      setTimeout(() => {
        for (const s of serveurs) {
          s.close();
          s.closeAllConnections?.();
        }
        err ? reject(err) : resolve(valeur);
      }, 100);
    };
    const minuterie = setTimeout(() => termine(new Error("délai dépassé : aucune autorisation reçue")), ATTENTE_CONNEXION_MS);
    const gere = (req, res) => {
      const lu = lisCallback(req.url ?? "", state);
      if (lu.ignore) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(lu.erreur ? 400 : 200, { "Content-Type": "text/html; charset=utf-8" }).end(pageReponse(!lu.erreur, lu.erreur));
      termine(lu.erreur ? new Error(lu.erreur) : null, lu.code);
    };
    let ecoutes = 0;
    let essais = 0;
    const lance = (hote) => {
      const s = http.createServer(gere);
      serveurs.push(s);
      s.on("error", (e) => {
        if (++essais === 2 && ecoutes === 0) termine(new Error(e.code === "EADDRINUSE" ? `le port ${PORT} est déjà pris` : `serveur local : ${e.message}`));
      });
      s.listen(PORT, hote, () => {
        ecoutes++;
        if (ecoutes === 1) {
          execFile("open", [urlAutorisation(client.id, state)], (err) => {
            if (err) termine(new Error("navigateur : `open` a échoué"));
          });
        }
      });
    };
    lance("127.0.0.1");
    lance("::1");
  });
  const reponse = await appelToken(client, corpsEchange(code));
  const enr = enregistrement(reponse, Date.now());
  await range("herdr-notion-oauth", JSON.stringify(enr));
  return { ok: true, workspace: enr.workspace_name };
}

const commande = process.argv[2];
if (commande !== "etat" && commande !== "connecter") {
  process.stderr.write("usage : node releve.mjs etat|connecter\n");
  process.exit(2);
}
/**
 * Écrit puis quitte une fois stdout vidé : dans un tube, `process.exit()`
 * juste après `write()` coupe la sortie à 64 Ko (le JSON devient illisible).
 * La sortie explicite reste nécessaire : `connecter` laisse des serveurs.
 */
function sors(objet, code) {
  process.stdout.write(JSON.stringify(objet), () => process.exit(code));
}

try {
  sors(commande === "etat" ? await etat() : await connecter(), 0);
} catch (e) {
  sors({ erreur: String(e?.message ?? e) }, 1);
}
