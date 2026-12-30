#!/usr/bin/env node
/**
 * L'onglet Slack, côté réseau, disque et Claude. Le mod l'appelle ; chaque
 * commande imprime un objet JSON sur stdout.
 *
 *   node boite.mjs lire                   → { moi, conversations } qui attendent ma réponse (24 h)
 *   node boite.mjs resume [forcer]        → { at, sujets } des canaux publics (cache 30 min)
 *   node boite.mjs brouillon <canal>      → { lecture, reactions, reponses, message, actions, cible }
 *                                           proposés par Claude ; chaque action porte la
 *                                           tâche de l'agent et son dossier
 *   node boite.mjs envoyer '<json>'       → poste { canal, texte } en mon nom ; { ts }.
 *                                           Avec { propose } : la retouche est retenue.
 *   node boite.mjs reagir '<json>'        → ajoute la réaction { canal, ts, nom } en mon nom
 *   node boite.mjs style [refaire]        → { chemin, cree } ma fiche de style (créée si absente),
 *                                           écrite sur jusqu'à 5000 de mes messages de l'année
 *   node boite.mjs traiter '<json>'       → { canal, dernier } masqué jusqu'au message suivant
 *
 * Le jeton Slack (jeton utilisateur xoxp-) vit dans le trousseau macOS, au même
 * endroit que pour slack-status : service « switchboard-slack », compte
 * « switchboard ». SLACK_TOKEN le remplace quand il est défini. Rien de
 * personnel n'est écrit ici : l'identité vient de `auth.test`, l'état et les
 * caches de ~/.config/herdr-app/data/slack-inbox/.
 *
 * Claude est lancé en `claude -p` sans outils, sans hooks des réglages, sans
 * MCP et sans garder de session : il ne fait que lire le texte qu'on lui
 * donne et répondre du texte.
 */

import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  SYSTEME_BROUILLON,
  SYSTEME_RESUME,
  aTraiter,
  conversation,
  cible,
  lienMessage,
  lisPropositions,
  promptAgent,
  MOTIFS_IGNORES,
  enAttente,
  SYSTEME_STYLE,
  ajouteCorrection,
  mesMessages,
  promptStyle,
  humains,
  ignore,
  lisResume,
  nonLus,
  promptBrouillon,
  promptResume,
  pourBrouillon,
} from "./src/boite.js";
import { aSonder } from "./src/planning.js";

const DONNEES = path.join(
  process.env.HERDR_APP_HOME ?? path.join(os.homedir(), ".config", "herdr-app"),
  "data",
  "slack-inbox",
);

const TROUSSEAU = { service: "switchboard-slack", compte: "switchboard" };
const COMMANDE_TROUSSEAU = `security add-generic-password -U -a ${TROUSSEAU.compte} -s ${TROUSSEAU.service} -w`;

const MINUTE = 60_000;
const JOUR = 1440 * MINUTE;
/** Le résumé coûte un appel à Claude : pas plus d'une fois par demi-heure, sauf demande. */
const RESUME_VALIDITE = 30 * MINUTE;
/** Un canal public qu'on n'a pas ouvert depuis un mois : on ne remonte pas plus loin qu'un jour. */
const RESUME_FENETRE_S = 86_400;
const RESUME_MAX_MESSAGES = 250;
/** Une conversation attend ma réponse depuis au plus un jour ; au-delà, elle sort de la liste. */
const ATTENTE_FENETRE_S = 86_400;

/**
 * Les réglages de la personne, hors du dépôt : ~/.config/herdr-app/slack-inbox.json
 *   { "ignorer": ["log", "logs", "alert", …] }   mots de nom de canal à écarter
 */
function reglages() {
  const chemin = path.join(path.dirname(path.dirname(DONNEES)), "slack-inbox.json");
  try {
    return JSON.parse(fs.readFileSync(chemin, "utf8")) ?? {};
  } catch {
    return {};
  }
}
const MOTIFS = Array.isArray(reglages().ignorer) ? reglages().ignorer : MOTIFS_IGNORES;

/**
 * Les dépôts où une action « code » peut lancer un agent, par nom : réglage
 * `depots` (chemins), sinon les dépôts git rangés dans ~/Documents.
 */
function depots() {
  const regles = reglages().depots;
  const chemins = Array.isArray(regles)
    ? regles.map((c) => String(c).replace(/^~(?=\/|$)/, os.homedir()))
    : (() => {
        const racine = path.join(os.homedir(), "Documents");
        try {
          return fs.readdirSync(racine, { withFileTypes: true })
            .filter((d) => d.isDirectory() && fs.existsSync(path.join(racine, d.name, ".git")))
            .map((d) => path.join(racine, d.name));
        } catch {
          return [];
        }
      })();
  return Object.fromEntries(chemins.map((c) => [path.basename(c), c]));
}

/** Ma fiche de style : un réglage que je relis et retouche, pas un cache. */
const FICHE_STYLE = path.join(path.dirname(path.dirname(DONNEES)), "slack-inbox-style.md");
const MODELE = process.env.SLACK_INBOX_MODELE || "sonnet";
/** La fiche de style ne s'écrit qu'une fois : on prend un modèle qui observe mieux. */
const MODELE_STYLE = process.env.SLACK_INBOX_MODELE_STYLE || "sonnet";
/** La fiche s'écrit sur mes messages des 12 derniers mois, 5000 au plus. */
const CORPUS_MAX = Number(process.env.SLACK_INBOX_CORPUS) || 5000;
const CORPUS_FENETRE_S = 365 * 86_400;
/** Un canal très bavard ne doit pas manger tout le budget d'appels : 5 pages de 999. */
const CORPUS_PAGES_PAR_CANAL = 5;
/** Le corpus sert à réécrire la fiche ; on ne le refait pas avant un mois, sauf `refaire`. */
const CORPUS_VALIDITE = 30 * JOUR;
/** Les retouches jointes à chaque brouillon. */
const CORRECTIONS_JOINTES = 8;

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
  fs.mkdirSync(DONNEES, { recursive: true });
  const chemin = path.join(DONNEES, nom);
  const provisoire = `${chemin}.${process.pid}`;
  fs.writeFileSync(provisoire, JSON.stringify(valeur));
  fs.renameSync(provisoire, chemin);
}

/** Une valeur calculée gardée `validite` ms sur disque. */
async function enCache(nom, validite, calcule) {
  const c = lisJson(nom, null);
  if (c && Date.now() - c.at < validite) return c.valeur;
  const valeur = await calcule();
  ecrisJson(nom, { at: Date.now(), valeur });
  return valeur;
}

// ——— Slack ———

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

const TOKEN = jeton();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** SLACK_INBOX_DEBUG=1 : le nombre d'appels par méthode, sur stderr, pour régler le budget. */
const appels = {};
if (process.env.SLACK_INBOX_DEBUG) process.on("exit", () => process.stderr.write(`appels Slack : ${JSON.stringify(appels)}\n`));

async function slack(methode, parametres = {}, { essais = 2 } = {}, essai = 0) {
  if (!TOKEN) throw new Echec("sans-jeton", { commande: COMMANDE_TROUSSEAU });
  appels[methode] = (appels[methode] ?? 0) + 1;
  const r = await fetch(`https://slack.com/api/${methode}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
    },
    body: new URLSearchParams(parametres),
    signal: AbortSignal.timeout(15_000),
  });
  // Trop d'appels : Slack dit combien attendre. On attend, `essais` fois au plus.
  if (r.status === 429 && essai < essais) {
    await pause((Number(r.headers.get("retry-after")) || 2) * 1000);
    return slack(methode, parametres, { essais }, essai + 1);
  }
  const reponse = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  if (!reponse.ok) {
    const e = new Echec(reponse.error ?? "réponse inattendue", reponse.needed ? { manque: reponse.needed } : {});
    throw e;
  }
  return reponse;
}

/** Toutes les pages d'une méthode à curseur. */
async function pages(methode, parametres, cle) {
  const tout = [];
  let cursor = "";
  do {
    const r = await slack(methode, { ...parametres, limit: "200", ...(cursor ? { cursor } : {}) });
    tout.push(...(r[cle] ?? []));
    cursor = r.response_metadata?.next_cursor ?? "";
  } while (cursor);
  return tout;
}

/** `travail` sur chaque élément, `largeur` à la fois : Slack compte les appels par minute. */
async function parLots(elements, largeur, travail) {
  const resultats = new Array(elements.length);
  let suivant = 0;
  await Promise.all(
    Array.from({ length: Math.min(largeur, elements.length) }, async () => {
      while (suivant < elements.length) {
        const i = suivant++;
        try {
          resultats[i] = await travail(elements[i]);
        } catch (e) {
          resultats[i] = { erreur: e };
        }
      }
    }),
  );
  return resultats;
}

async function identite() {
  return enCache("identite.json", JOUR, async () => {
    const a = await slack("auth.test");
    const u = await slack("users.info", { user: a.user_id });
    const p = u.user?.profile ?? {};
    return {
      id: a.user_id,
      nom: p.display_name || p.real_name || u.user?.name || a.user,
      equipe: a.team_id,
      url: a.url,
    };
  });
}

/** Les noms d'affichage, par identifiant. Une journée de cache ; un inconnu est demandé à part. */
async function noms(ids = []) {
  const connus = await enCache("noms.json", JOUR, async () => {
    const membres = await pages("users.list", {}, "members");
    return Object.fromEntries(
      membres.map((u) => [u.id, u.profile?.display_name || u.profile?.real_name || u.real_name || u.name]),
    );
  });
  const inconnus = [...new Set(ids)].filter((id) => id && !connus[id]).slice(0, 20);
  if (inconnus.length) {
    await parLots(inconnus, 3, async (id) => {
      const u = await slack("users.info", { user: id });
      connus[id] = u.user?.profile?.display_name || u.user?.real_name || u.user?.name;
    });
    ecrisJson("noms.json", { at: lisJson("noms.json", { at: Date.now() }).at, valeur: connus });
  }
  return connus;
}

/** Les conversations dont je suis membre, d'un ou plusieurs types. 10 min de cache. */
function mesConversations(types) {
  return enCache(`conversations-${types.replace(/,/g, "-")}.json`, 10 * MINUTE, () =>
    pages("users.conversations", { types, exclude_archived: "true" }, "channels"),
  );
}

const plusRecent = (a, b) => b != null && Number(a ?? 0) <= Number(b);

/**
 * Sonde une conversation au moindre coût et rend sa nouvelle entrée d'état :
 * { activite (ts du dernier message), lastRead, vu, verifie, nonLu, messages?, info? }.
 *
 * - DM : `conversations.info` dit tout (non-lu et dernier message), 1 appel.
 * - DM de groupe, canal : `conversations.info` n'y donne que `last_read`. On
 *   demande d'abord le dernier message (1 appel) ; rien de neuf depuis le
 *   dernier passage complet → on s'arrête là. Sinon `last_read`, puis
 *   l'historique non lu.
 *
 * Une conversation déjà non lue est toujours revue en entier : on doit voir
 * qu'elle a été lue dans Slack, même sans nouveau message.
 */
async function sonde(conv, e = {}, moiId, { depuis = 0, limite = 20, sansBots = false } = {}) {
  const filtreBots = typeof sansBots === "function" ? sansBots(conv) : sansBots;
  const verifie = Date.now();
  let info = {};
  let lastRead;
  let latest;
  if (conv.is_im) {
    info = (await slack("conversations.info", { channel: conv.id })).channel ?? {};
    lastRead = info.last_read ?? "0";
    latest = info.latest?.ts ?? e.activite ?? "0";
    if (!info.unread_count_display) return { activite: latest, lastRead, vu: latest, verifie, nonLu: false };
  } else {
    const h1 = await slack("conversations.history", { channel: conv.id, limit: "1" });
    latest = h1.messages?.[0]?.ts ?? "0";
    if (!e.nonLu && plusRecent(latest, e.vu)) return { ...e, activite: latest, verifie, nonLu: false };
    info = (await slack("conversations.info", { channel: conv.id })).channel ?? {};
    lastRead = info.last_read ?? "0";
    if (plusRecent(latest, lastRead)) return { activite: latest, lastRead, vu: latest, verifie, nonLu: false };
  }
  const oldest = String(Math.max(Number(lastRead), depuis));
  const h = await slack("conversations.history", { channel: conv.id, oldest, limit: String(limite) });
  const lus = nonLus(h.messages, lastRead, moiId);
  const messages = filtreBots ? humains(lus) : lus;
  return {
    activite: latest,
    lastRead,
    // Rien d'autre que mes messages ou des événements : inutile de revenir avant le prochain.
    vu: latest,
    verifie,
    nonLu: messages.length > 0,
    ...(messages.length ? { messages, info: { ...conv, ...info } } : {}),
  };
}

/**
 * DM, groupes, canaux privés : ce qui attend ma réponse, en un appel. Les
 * derniers messages suffisent à savoir qui a eu le dernier mot ; lu ou non
 * dans Slack n'y change rien.
 */
async function sondeAttente(conv, _e, moiId) {
  const h = await slack("conversations.history", { channel: conv.id, limit: "15" });
  const messages = h.messages ?? [];
  const activite = messages[0]?.ts ?? "0";
  const depuis = Date.now() / 1000 - ATTENTE_FENETRE_S;
  // Un bot n'attend jamais de réponse : alertes, agenda, notifications d'apps.
  const attente = enAttente(messages, moiId, depuis, { sansBots: true });
  return {
    activite,
    verifie: Date.now(),
    enAttente: attente.length > 0,
    ...(attente.length ? { messages: attente, info: conv } : {}),
  };
}

/**
 * Sonde les conversations choisies et met l'état à jour. Une sonde en échec
 * garde l'ancienne entrée ; si toutes échouent, l'erreur remonte.
 */
async function sonder(choisies, etat, moiId, options, sondeur = sonde) {
  const resultats = await parLots(choisies, 3, (c) => sondeur(c, etat[c.id], moiId, options));
  premiereErreurSiToutEchoue(resultats);
  choisies.forEach((c, i) => {
    if (!resultats[i]?.erreur) etat[c.id] = resultats[i];
  });
}

/**
 * Une conversation en erreur ne doit pas cacher les autres. Mais si toutes
 * échouent (jeton sans le bon droit, typiquement), une liste vide mentirait.
 */
function premiereErreurSiToutEchoue(resultats) {
  const erreurs = resultats.filter((r) => r?.erreur);
  if (resultats.length && erreurs.length === resultats.length) throw erreurs[0].erreur;
}

// ——— Claude ———

function claude(systeme, prompt, timeout = 120_000, modele = MODELE) {
  return new Promise((resolve, reject) => {
    const p = execFile(
      "claude",
      [
        "-p",
        "--model", modele,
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
        const detail = r?.result || (stderr || "").trim() || erreur?.message || "réponse vide";
        reject(new Echec(`claude : ${detail.slice(0, 200)}`));
      },
    );
    p.stdin.end(prompt);
  });
}

// ——— Commandes ———

/** Ce qu'une sonde a trouvé, rendu affichable : la vue se garde dans l'état, les messages bruts non. */
async function avecVues(etat, moiId) {
  const neufs = Object.values(etat).filter((e) => e.messages);
  if (!neufs.length) return;
  const n = await noms(neufs.flatMap((e) => [e.info.user, ...e.messages.map((m) => m.user)]));
  for (const e of neufs) {
    e.vue = conversation(e.info, e.messages, n, null, moiId);
    delete e.messages;
    delete e.info;
  }
}

async function lire() {
  const moi = await identite();
  const convs = await mesConversations("im,mpim,private_channel");
  // Un DM avec un compte supprimé ne recevra plus rien ; un canal de logs n'est pas pour moi.
  const vivantes = convs.filter((c) => !c.is_user_deleted && !(c.is_private && !c.is_mpim && ignore(c.name, MOTIFS)));
  const etat = lisJson("etat.json", {});
  await sonder(aSonder(vivantes, etat), etat, moi.id, {}, sondeAttente);
  await avecVues(etat, moi.id);

  // On oublie les conversations quittées.
  const presentes = new Set(vivantes.map((c) => c.id));
  for (const id of Object.keys(etat)) if (!presentes.has(id)) delete etat[id];
  ecrisJson("etat.json", etat);

  const toutes = Object.values(etat).filter((e) => e.enAttente && e.vue).map((e) => e.vue);
  return { moi, conversations: aTraiter(toutes, lisJson("traites.json", {})) };
}

async function resume(forcer) {
  const cache = lisJson("resume.json", null);
  if (!forcer && cache && Date.now() - cache.at < RESUME_VALIDITE) return cache;

  const moi = await identite();
  const publics = (await mesConversations("public_channel")).filter((c) => !ignore(c.name, MOTIFS));
  const etat = lisJson("etat-publics.json", {});
  const depuis = Date.now() / 1000 - RESUME_FENETRE_S;
  await sonder(publics, etat, moi.id, { depuis, limite: 30, sansBots: true });
  await avecVues(etat, moi.id);
  ecrisJson("etat-publics.json", etat);

  const nonLues = publics.map((c) => etat[c.id]).filter((e) => e?.nonLu && e.vue);
  // Les mêmes messages non lus qu'au dernier résumé : pas de nouvel appel à Claude.
  const signature = nonLues.map((e) => `${e.vue.canal}:${e.vue.dernier}`).sort().join(",");
  let sujets = [];
  if (!forcer && cache && cache.signature === signature) sujets = cache.sujets;
  else if (nonLues.length) {
    let reste = RESUME_MAX_MESSAGES;
    const canaux = nonLues
      .sort((a, b) => b.vue.compte - a.vue.compte)
      .map(({ vue }) => {
        const garde = vue.messages.slice(-Math.max(0, Math.min(reste, vue.messages.length)));
        reste -= garde.length;
        return { nom: vue.titre.replace(/^#/, ""), messages: garde };
      })
      .filter((c) => c.messages.length);
    if (canaux.length) sujets = lisResume(await claude(SYSTEME_RESUME, promptResume(canaux, moi)));
  }

  const r = { at: Date.now(), signature, sujets };
  ecrisJson("resume.json", r);
  return r;
}

async function brouillon(canal) {
  if (!canal) throw new Echec("canal manquant");
  const moi = await identite();
  const info = (await slack("conversations.info", { channel: canal })).channel ?? { id: canal };
  const h = await slack("conversations.history", { channel: canal, limit: "30" });
  const messages = pourBrouillon(h.messages);
  const n = await noms([info.user, ...messages.map((m) => m.user)]);
  const conv = conversation(info, messages, n, null, moi.id);
  const style = (await fiche(moi)).texte;
  const corrections = lisJson("corrections.json", []).slice(-CORRECTIONS_JOINTES);
  const lieux = depots();
  const nomsDepots = Object.keys(lieux);
  const p = lisPropositions(
    await claude(SYSTEME_BROUILLON, promptBrouillon(conv, conv.messages, moi, { style, corrections, depots: nomsDepots }), 120_000),
    nomsDepots,
  );
  if (!p) throw new Echec("Claude n'a rien proposé");
  const ts = cible(messages, moi.id);
  const lien = lienMessage(moi.url, canal, ts);
  return {
    ...p,
    cible: ts,
    actions: p.actions.map((a) => ({
      ...a,
      // Sans dépôt (ticket, comptoir, recherche, ou dépôt inconnu) : l'agent part de mon dossier.
      dossier: (a.depot && lieux[a.depot]) || os.homedir(),
      tache: promptAgent(a, conv, lien),
    })),
  };
}

async function reagir(argument) {
  const { canal, ts, nom, dernier } = JSON.parse(argument ?? "null") ?? {};
  if (!canal || !ts || !nom) throw new Echec("réaction incomplète");
  try {
    await slack("reactions.add", { channel: canal, timestamp: ts, name: nom });
  } catch (e) {
    // Déjà mise (dans Slack, ou un double clic) : c'est ce qu'on voulait.
    if (e.message !== "already_reacted") throw e;
  }
  if (dernier) marqueTraite(canal, dernier);
  return { ok: true };
}

/**
 * Ma fiche de style : lue si elle existe, sinon écrite par Claude à partir de
 * mes messages récents dans les conversations les plus actives. Je peux la
 * retoucher à la main ; `refaire` l'écrase.
 */
async function fiche(moi, refaire = false) {
  if (!refaire) {
    try {
      return { chemin: FICHE_STYLE, texte: sansEntete(fs.readFileSync(FICHE_STYLE, "utf8")), cree: false };
    } catch {}
  }
  const textes = (await corpus(moi, refaire)).map((m) => m.texte);
  if (textes.length < 10) throw new Echec("pas assez de messages de toi pour écrire une fiche de style");
  const texte = (await claude(SYSTEME_STYLE, promptStyle(textes, moi), 900_000, MODELE_STYLE)).trim();
  // Une fiche que j'ai peut-être retouchée à la main : on la garde à côté avant de l'écraser.
  if (fs.existsSync(FICHE_STYLE)) fs.copyFileSync(FICHE_STYLE, `${FICHE_STYLE}.bak`);
  fs.writeFileSync(FICHE_STYLE, `${ENTETE_FICHE}\n${texte}\n`);
  return { chemin: FICHE_STYLE, texte, cree: true, messages: textes.length };
}

/**
 * Mes messages des douze derniers mois, du plus récent au plus ancien, gardés
 * sur disque (mes-messages.json). Sans le droit search:read, on parcourt
 * l'historique de chaque conversation, les plus actives d'abord, jusqu'à
 * CORPUS_MAX messages de moi. Ce que j'ai posté via une app (un brouillon de
 * Claude envoyé d'ici, par exemple) n'est pas ma plume : écarté.
 */
async function corpus(moi, refaire = false) {
  const garde = lisJson("mes-messages.json", null);
  if (!refaire && garde && Date.now() - garde.at < CORPUS_VALIDITE) return garde.messages;

  const etat = { ...lisJson("etat-publics.json", {}), ...lisJson("etat.json", {}) };
  const activite = (c) => Number(etat[c.id]?.activite ?? (c.updated ?? 0) / 1000);
  const convs = [
    ...(await mesConversations("im,mpim,private_channel")),
    ...(await mesConversations("public_channel")),
  ]
    .filter((c) => !c.is_user_deleted && !(!c.is_im && !c.is_mpim && ignore(c.name, MOTIFS)))
    .sort((a, b) => activite(b) - activite(a));

  const oldest = String(Date.now() / 1000 - CORPUS_FENETRE_S);
  const bruts = [];
  await parLots(convs, 3, async (c) => {
    let cursor = "";
    for (let page = 0; page < CORPUS_PAGES_PAR_CANAL && bruts.length < CORPUS_MAX * 1.1; page++) {
      const h = await slack(
        "conversations.history",
        { channel: c.id, oldest, limit: "999", ...(cursor ? { cursor } : {}) },
        { essais: 6 },
      );
      for (const m of h.messages ?? []) if (m.user === moi.id && !m.bot_id && !m.app_id) bruts.push(m);
      cursor = h.response_metadata?.next_cursor ?? "";
      if (!cursor) break;
    }
  });

  const n = await noms([]);
  const messages = bruts
    .sort((a, b) => Number(b.ts) - Number(a.ts))
    .map((m) => ({ ts: m.ts, texte: mesMessages([m], moi.id, n)[0] }))
    .filter((m) => m.texte)
    .slice(0, CORPUS_MAX);
  ecrisJson("mes-messages.json", { at: Date.now(), messages });
  return messages;
}

const ENTETE_FICHE = [
  "<!--",
  "  Ta fiche de style pour l'onglet Slack de Herdr : Claude la suit pour proposer",
  "  tes réponses. Retouche-la librement. Supprime ce fichier pour que Claude la",
  "  réécrive depuis tes messages récents (ce commentaire n'est pas envoyé à Claude).",
  "-->",
].join("\n");

const sansEntete = (texte) => texte.replace(/^<!--[\s\S]*?-->\s*/, "").trim();

function marqueTraite(canal, dernier) {
  const traites = lisJson("traites.json", {});
  traites[canal] = dernier;
  ecrisJson("traites.json", traites);
}

async function envoyer(argument) {
  const { canal, texte, dernier, propose } = JSON.parse(argument ?? "null") ?? {};
  if (!canal || !texte?.trim()) throw new Echec("message vide");
  const r = await slack("chat.postMessage", { channel: canal, text: texte.trim() });
  if (dernier) marqueTraite(canal, dernier);
  // Un brouillon de Claude retouché avant l'envoi : la retouche apprend aux suivants.
  if (propose) ecrisJson("corrections.json", ajouteCorrection(lisJson("corrections.json", []), propose, texte));
  return { ts: r.ts };
}

async function traiter(argument) {
  const { canal, dernier } = JSON.parse(argument ?? "null") ?? {};
  if (!canal || !dernier) throw new Echec("conversation manquante");
  marqueTraite(canal, dernier);
  return { ok: true };
}

async function execute(commande, argument) {
  if (commande === "lire") return lire();
  if (commande === "resume") return resume(argument === "forcer");
  if (commande === "brouillon") return brouillon(argument);
  if (commande === "envoyer") return envoyer(argument);
  if (commande === "reagir") return reagir(argument);
  if (commande === "traiter") return traiter(argument);
  if (commande === "style") {
    const r = await fiche(await identite(), argument === "refaire");
    return { chemin: r.chemin, cree: r.cree, ...(r.messages ? { messages: r.messages } : {}) };
  }
  throw new Echec(`commande inconnue : ${commande ?? "(aucune)"}`);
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
