/**
 * Les règles du panneau Tilt, sans Herdr ni Tilt : ce qu'on tire d'une
 * ressource (`tilt get uiresources`), ce qu'on montre, ce qu'on cherche.
 * Couvert par tests/tilt.test.js.
 */

/** Ressources que le panneau remplace ou qui n'apportent rien à l'écran. */
export const CACHEES = new Set(["(Tiltfile)", "usage", "workspaces", "yarn-install"]);
/** Toujours dans la rangée COMMANDES, quel que soit leur label. */
const COMMANDES_FORCEES = new Set(["e2e:report"]);

export const PRINCIPAL = "principal";
/** Ordre des familles dans la liste et dans « Activer… ». */
export const FAMILLES = ["apps", "infra", "docker", "quality", "commande"];

/** `ws2:e2e:frontend` → { ws: "ws2", court: "e2e:frontend" } ; sans préfixe : le Principal. */
export function decoupeNom(nom) {
  const m = /^(ws\d+):(.+)$/.exec(nom ?? "");
  return m ? { ws: m[1], court: m[2] } : { ws: PRINCIPAL, court: nom ?? "" };
}

/** La famille d'une ressource : apps | infra | docker | quality | commande | cachee. */
export function famille(nom, labels = []) {
  const { ws, court } = decoupeNom(nom);
  if (CACHEES.has(nom) || (ws !== PRINCIPAL && court === "workspace")) return "cachee";
  if (COMMANDES_FORCEES.has(court)) return "commande";
  if (ws === PRINCIPAL) {
    const l = labels.find((x) => /^(apps|infra|quality|commands)\b/.test(x)) ?? "";
    if (l === "infra.docker") return "docker";
    if (l.startsWith("infra")) return "infra";
    if (l.startsWith("quality")) return "quality";
    if (l.startsWith("commands")) return "commande";
    if (l.startsWith("apps")) return "apps";
  }
  // Un workspace porte un seul label (son nom) : la famille vient du nom
  if (/^(unit|integration|e2e):/.test(court) || court === "lint" || court === "prettier") return "quality";
  if (court === "build-deps" || court === "sdk:generate") return "commande";
  return "apps";
}

const s = (r) => r?.status ?? {};
const historique = (r) => s(r).buildHistory ?? [];
const enCours = (r) => Boolean(s(r).currentBuild?.startTime);
/** Tilt : 1 et 2 = déclenchement manuel (avec ou sans démarrage initial). */
export const manuelle = (r) => [1, 2].includes(s(r).triggerMode);
export const activee = (r) => s(r).disableStatus?.state !== "Disabled";

/** Elle a tourné, tourne ou va tourner. */
export function signeDeVie(r) {
  const st = s(r);
  return historique(r).length > 0 || enCours(r) || Boolean(st.queued) || ["ok", "pending", "error"].includes(st.runtimeStatus);
}

/** Activée mais jamais lancée : une app `auto_init=False`, une suite jamais déclenchée. */
export function jamaisLancee(r) {
  return activee(r) && !signeDeVie(r);
}

/**
 * Allumée pour le panneau : activée ET (a tourné dans la session, ou y a été vue allumée,
 * ou allumée depuis le panneau). `vues` : les noms déjà vus allumés dans cette session Tilt.
 */
export function estAllumee(r, vues = new Set()) {
  if (!activee(r)) return false;
  return signeDeVie(r) || vues.has(r.metadata?.name);
}

/** L'état d'une ressource, celui de la LED partagée : blocked | working | done | idle. */
export function etatRessource(r) {
  const st = s(r);
  const dernier = historique(r)[0];
  if (st.runtimeStatus === "error" || st.updateStatus === "error" || (dernier?.error && !enCours(r))) return "blocked";
  if (enCours(r) || st.queued || st.updateStatus === "in_progress" || st.runtimeStatus === "pending") return "working";
  if (st.updateStatus === "pending" && !manuelle(r)) return "working";
  if (!signeDeVie(r)) return "idle";
  return "done";
}

const RANG = { blocked: 3, working: 2, done: 1, idle: 0 };
/** Le pire de plusieurs états (blocked > working > done > idle). */
export function pire(etats) {
  return etats.reduce((a, b) => (RANG[b] > RANG[a] ? b : a), "idle");
}

/** L'état du rail : idle si Tilt ne tourne pas, sinon le pire des ressources allumées. */
export function etatGlobal(tourne, ressources) {
  if (!tourne) return "idle";
  const allumees = ressources.filter((r) => r.allumee && r.famille !== "cachee");
  return allumees.length ? pire(allumees.map((r) => r.etat)) : "done";
}

/** Le premier lien d'une ressource et son port (« :3002 »). */
export function lien(r) {
  const url = s(r).endpointLinks?.[0]?.url;
  if (!url) return null;
  const port = /:(\d+)(?:\/|$)/.exec(url)?.[1];
  return { url, port: port ? `:${port}` : "" };
}

/** Une ressource Tilt rendue simple pour l'affichage. */
export function normalise(r, vues) {
  const nom = r.metadata?.name ?? "";
  const labels = Object.keys(r.metadata?.labels ?? {});
  const { ws, court } = decoupeNom(nom);
  const st = s(r);
  const dernier = historique(r)[0] ?? null;
  return {
    nom,
    ws,
    court,
    labels,
    famille: famille(nom, labels),
    etat: etatRessource(r),
    allumee: estAllumee(r, vues),
    activee: activee(r),
    jamais: jamaisLancee(r),
    manuelle: manuelle(r),
    // Tilt : un serve_cmd a un runtimeStatus (none avant son premier démarrage), un cmd « not_applicable »
    serveur: st.runtimeStatus != null && st.runtimeStatus !== "not_applicable",
    runtime: st.runtimeStatus ?? null,
    update: st.updateStatus ?? null,
    enFile: Boolean(st.queued),
    debutBuild: st.currentBuild?.startTime ? Date.parse(st.currentBuild.startTime) : null,
    dernier: dernier
      ? {
          debut: Date.parse(dernier.startTime) || null,
          fin: Date.parse(dernier.finishTime) || null,
          erreur: dernier.error ?? null,
        }
      : null,
    lien: lien(r),
  };
}

/** Les noms à retenir comme « vus allumés » : ceux qui le sont, moins ceux qu'on a désactivés. */
export function vuesSuivantes(ressources) {
  return new Set(ressources.filter((r) => r.allumee).map((r) => r.nom));
}

// ---------------------------------------------------------------------------- textes

export function ilYa(at, maintenant = Date.now()) {
  if (!at) return "";
  const min = Math.round((maintenant - at) / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  if (min < 48 * 60) return `il y a ${Math.round(min / 60)} h`;
  return `il y a ${Math.round(min / 1440)} j`;
}

/** 48 → « 48 s », 190 → « 3 min », 4320 → « 1 h 12 ». */
export function duree(secondes) {
  if (secondes == null || !Number.isFinite(secondes)) return "";
  const s_ = Math.max(0, Math.round(secondes));
  if (s_ < 60) return `${s_} s`;
  const min = Math.round(s_ / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}

/** Octets → « 2,1 Go » ou « 640 Mo ». */
export function memoire(octets) {
  if (octets == null || !Number.isFinite(octets) || octets <= 0) return "";
  const go = octets / 1024 ** 3;
  if (go >= 1) return `${go.toFixed(1).replace(".", ",")} Go`;
  return `${Math.max(1, Math.round(octets / 1024 ** 2))} Mo`;
}

/** La phrase d'état d'une ligne. `echecs` : tests en échec lus dans les logs, s'il y en a. */
export function texteEtat(r, maintenant = Date.now(), echecs = null) {
  if (r.attend) return `attend ${r.attend.join(", ")}…`;
  if (r.etat === "blocked") {
    if (r.runtime === "error" && r.serveur) return "en erreur";
    const quand = ilYa(r.dernier?.fin, maintenant);
    const tests = echecs ? ` · ${echecs} test${echecs > 1 ? "s" : ""}` : "";
    return `échec${quand ? ` ${quand}` : ""}${tests}`;
  }
  if (r.etat === "working") {
    if (r.enFile) return "en file";
    if (r.debutBuild) {
      const verbe = r.famille === "apps" ? "compile…" : "en cours…";
      return `${verbe} ${duree((maintenant - r.debutBuild) / 1000)}`;
    }
    return "démarre…";
  }
  if (r.etat === "idle") return "jamais lancée";
  if (r.serveur && r.runtime === "ok") return "prête";
  const quand = ilYa(r.dernier?.fin, maintenant);
  return `réussi${quand ? ` ${quand}` : ""}`;
}

// ---------------------------------------------------------------------------- docker

/** Les services Docker repliés en une ligne : état, nombre, celui qui ne va pas. */
export function replieDocker(ressources) {
  const docker = ressources.filter((r) => r.famille === "docker" && r.allumee);
  if (!docker.length) return null;
  const etat = pire(docker.map((r) => r.etat));
  const fautif = docker.find((r) => r.etat === "blocked") ?? docker.find((r) => r.etat === "working");
  const n = docker.length;
  const texte = fautif
    ? `${fautif.court} ${fautif.etat === "blocked" ? "en erreur" : "démarre…"}`
    : `${n} conteneur${n > 1 ? "s" : ""}, tous prêts`;
  return { etat, n, texte, ressources: docker };
}

// ---------------------------------------------------------------------------- workspaces

/**
 * Les puces : le Principal, puis chaque `wsN` connu de `.tilt-workspaces.json` ou des noms.
 * @param {any[]} ressources normalisées
 * @param {{ slots?: Record<string, any> } | null} fichier
 * @param {string | null} branchePrincipale
 */
export function puces(ressources, fichier, branchePrincipale = null) {
  const slots = fichier?.slots ?? {};
  const ids = new Set([PRINCIPAL]);
  for (const k of Object.keys(slots)) if (slots[k]) ids.add(`ws${k}`);
  for (const r of ressources) ids.add(r.ws);
  return [...ids]
    .sort((a, b) => (a === PRINCIPAL ? -1 : b === PRINCIPAL ? 1 : Number(a.slice(2)) - Number(b.slice(2))))
    .map((id) => {
      const slot = id === PRINCIPAL ? null : slots[id.slice(2)] ?? null;
      const siennes = ressources.filter((r) => r.ws === id && r.allumee && r.famille !== "cachee");
      const serveurs = siennes.filter((r) => r.famille === "apps" && r.serveur && r.runtime !== "none");
      return {
        id,
        nom: id === PRINCIPAL ? "Principal" : id,
        branche: id === PRINCIPAL ? branchePrincipale : slot?.branch ?? null,
        dossier: slot?.worktree ?? null,
        statut: slot?.status ?? "ready",
        etat: siennes.length ? pire(siennes.map((r) => r.etat)) : "idle",
        pause: id !== PRINCIPAL && serveurs.length === 0,
      };
    });
}

// ---------------------------------------------------------------------------- Activer…

/** 0 : le nom commence par la requête ; 1 : un segment ; 2 : sous-chaîne ; 3 : lettres dans l'ordre ; null sinon. */
export function rangCorrespondance(nom, requete) {
  const q = requete.trim().toLowerCase();
  if (!q) return 0;
  const n = nom.toLowerCase();
  const { court } = decoupeNom(n);
  if (n.startsWith(q) || court.startsWith(q)) return 0;
  if (n.split(/[:\-_/.]/).some((seg) => seg.startsWith(q))) return 1;
  if (n.includes(q)) return 2;
  let i = 0;
  for (const c of n) if (c === q[i]) i++;
  return i === q.length ? 3 : null;
}

/** Les ressources éteintes qui répondent à la requête, les meilleures d'abord. */
export function cherche(requete, ressources, wsChoisi = PRINCIPAL) {
  const ordre = (f) => {
    const i = ["apps", "quality", "infra", "docker"].indexOf(f);
    return i < 0 ? 9 : i;
  };
  return ressources
    .filter((r) => !r.allumee && !["cachee", "commande"].includes(r.famille))
    .map((r) => ({ r, rang: rangCorrespondance(r.nom, requete) }))
    .filter((x) => x.rang != null)
    .sort((a, b) =>
      a.rang - b.rang ||
      (a.r.ws === wsChoisi ? 0 : 1) - (b.r.ws === wsChoisi ? 0 : 1) ||
      ordre(a.r.famille) - ordre(b.r.famille) ||
      a.r.nom.localeCompare(b.r.nom))
    .map((x) => x.r);
}

/**
 * Les serveurs qu'une suite attend sans `resource_deps` : le Tiltfile les vérifie par
 * `nc -z` et affiche « Start <noms> first ». On les lit dans sa commande.
 */
export function dependances(args) {
  const texte = (Array.isArray(args) ? args : [args]).filter(Boolean).join(" ");
  const m = /Start (.+?) first/.exec(texte);
  return m ? m[1].split(/\s+/).filter(Boolean) : [];
}

/** Faut-il un `trigger` après l'activation ? Oui si elle ne démarre pas seule. */
export function doitDeclencher(r) {
  return activee(r) && s(r).updateStatus === "none" && historique(r).length === 0 && !enCours(r) && !["ok", "pending"].includes(s(r).runtimeStatus);
}

// ---------------------------------------------------------------------------- logs

const ERREUR = /error|fail|✗|×|exception|ERR!/i;

/** Les lignes choisies à la souris, `{ a, b }` (ancre, fin), dans l'ordre : [début, fin]. */
export function bornes(choix) {
  return choix ? [Math.min(choix.a, choix.b), Math.max(choix.a, choix.b)] : null;
}

/** Le texte à copier : les lignes choisies, sans les « … » qui séparent les blocs d'erreurs. */
export function texteChoisi(lignes, choix) {
  const b = bornes(choix);
  if (!b) return "";
  return lignes.slice(b[0], b[1] + 1).filter((l) => l !== "…").join("\n");
}

/** Les lignes d'erreur et 2 lignes de contexte ; « … » entre deux blocs. */
export function filtreErreurs(lignes, contexte = 2) {
  const garde = new Set();
  lignes.forEach((l, i) => {
    if (!ERREUR.test(l) || /\b0 failed\b/.test(l)) return;
    for (let j = Math.max(0, i - contexte); j <= Math.min(lignes.length - 1, i + contexte); j++) garde.add(j);
  });
  const sortie = [];
  let precedent = -2;
  for (const i of [...garde].sort((a, b) => a - b)) {
    if (sortie.length && i > precedent + 1) sortie.push("…");
    sortie.push(lignes[i]);
    precedent = i;
  }
  return sortie;
}

/** Une ligne de log est-elle une erreur (pour la colorer) ? */
export const estErreur = (ligne) => ERREUR.test(ligne) && !/\b0 failed\b/.test(ligne);

/** Le nombre de tests en échec du dernier résumé vitest ou Playwright, sinon null. */
export function testsEnEchec(lignes) {
  for (let i = lignes.length - 1; i >= 0; i--) {
    const vitest = /^\s*Tests\s+(\d+) failed/.exec(lignes[i]);
    if (vitest) return Number(vitest[1]);
    const pw = /^\s*(\d+) failed\s*$/.exec(lignes[i]);
    if (pw) return Number(pw[1]);
    if (/^\s*Tests\s+\d+ passed/.test(lignes[i])) return 0;
  }
  return null;
}

/** Retire les codes de couleur ANSI. */
export const sansAnsi = (texte) => texte.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");

// ---------------------------------------------------------------------------- lancer Tilt

/** Les arguments de `tilt up` pour un choix de la carte « Tilt arrêté ». */
export function argsLancement(choix, commeHier = []) {
  if (choix === "apps") return ["up", "apps"];
  if (choix === "hier") {
    const noms = commeHier.filter((n) => decoupeNom(n).ws === PRINCIPAL);
    return noms.length ? ["up", ...noms] : ["up"];
  }
  return ["up"];
}

/** Ce que « Comme hier » retient : les allumées du Principal, hors commandes, docker et cachées. */
export function aRetenir(ressources) {
  return ressources
    .filter((r) => r.allumee && r.ws === PRINCIPAL && !["cachee", "commande", "docker"].includes(r.famille))
    .map((r) => r.nom);
}

/** La mémoire attendue de « Toutes les apps », d'après les pics connus ; null si on n'en connaît aucun. */
export function memoireAttendue(noms, pics) {
  const connus = noms.map((n) => pics?.[n]).filter((x) => typeof x === "number" && x > 0);
  return connus.length ? connus.reduce((a, b) => a + b, 0) : null;
}

// ---------------------------------------------------------------------------- Claude

/** Le premier message de « Corriger avec Claude ». */
export function promptCorriger(r, commande, lignes) {
  const extrait = lignes.slice(-150).join("\n");
  return [
    `La ressource Tilt \`${r.nom}\` est en échec dans mon environnement local (Tilt de LokkiApp).`,
    commande ? `Sa commande : \`${commande}\`.` : "",
    "",
    "Ses dernières lignes de log :",
    "```",
    extrait,
    "```",
    "",
    `Trouve la cause et propose un correctif. Pour relancer, utilise \`tilt trigger ${r.nom}\` puis \`tilt logs ${r.nom}\` ;`,
    "ne lance pas de suite complète en direct ni plusieurs processus lourds en parallèle (machine de 16 Go).",
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
}
