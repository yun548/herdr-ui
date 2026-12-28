/**
 * Les erreurs après une MEP : reconnaître un message, séparer les connues des
 * nouvelles, dire s'il y a un pic, et ce que le panneau en montre. Pur : ni
 * réseau ni Herdr.
 */

const MINUTE = 60_000;
const HEURE = 60 * MINUTE;
const TRANCHE = 5 * MINUTE;

/** Pic : au moins `minimum` erreurs et `facteur` fois l'attendu. */
export const SEUIL_PIC = { minimum: 10, facteur: 3 };

const LONGUEUR_MAX = 200;

/** Longueur gardée d'un exemple de message, tel qu'il a été écrit. */
const LONGUEUR_EXEMPLE = 600;

/**
 * Le message d'une ligne de log, tel qu'il a été écrit : le champ `message`
 * (sinon `msg`, `err.message`) d'une ligne JSON, sinon la ligne, sans codes
 * ANSI ni horodatage en tête.
 * @param {string} ligne
 */
export function extrait(ligne) {
  let texte = String(ligne ?? "");
  if (texte.trimStart().startsWith("{")) {
    try {
      const j = JSON.parse(texte);
      const m = j?.message ?? j?.msg ?? j?.err?.message;
      if (typeof m === "string" && m) texte = m;
    } catch {}
  }
  return texte
    .replace(/\x1b\[[0-9;]*m/g, "")
    .replace(/^\s*\[?\d{4}-\d\d-\d\d[T ][\d:.,]+(?:Z|[+-]\d\d:?\d\d)?\]?\s*/, "")
    .trim();
}

/**
 * Ramène une ligne de log à son message, sans ce qui change d'une fois sur
 * l'autre (identifiants, nombres) : deux occurrences d'une même erreur
 * donnent le même texte.
 * @param {string} ligne
 */
export function normalise(ligne) {
  return extrait(ligne)
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/\b[0-9a-f]{24,}\b/gi, "<id>")
    // Un jeton qui mêle chiffres et lettres (identifiant de session, de transaction…).
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{8,}\b/gi, "<id>")
    .replace(/\d+/g, "N")
    .trim()
    .slice(0, LONGUEUR_MAX);
}

/** La clé d'un message : le même texte sur un autre service est une autre erreur. */
export function cle(service, message) {
  return `${service}\u0000${message}`;
}

/** Lignes gardées de la pile d'appels. */
const LIGNES_PILE = 12;

/**
 * Ce qu'une ligne JSON dit de plus que son message : le contexte NestJS
 * (`ExceptionsHandler` = exception non rattrapée), le statut HTTP d'un appel
 * sortant, le haut de la pile d'appels. Cherché aussi dans `raw_message`, où
 * l'agent de logs range la ligne d'origine.
 * @param {string} ligne
 * @returns {{ contexte: string | null, statut: number | null, pile: string | null }}
 */
export function details(ligne) {
  const vide = { contexte: null, statut: null, pile: null };
  let o;
  try {
    o = JSON.parse(ligne);
  } catch {
    return vide;
  }
  if (!o || typeof o !== "object") return vide;
  let brut = {};
  if (typeof o.raw_message === "string") {
    try {
      brut = JSON.parse(o.raw_message) ?? {};
    } catch {}
  }
  const champ = (nom) => brut?.[nom] ?? o[nom];
  const contexte = typeof champ("context") === "string" ? champ("context") : null;
  const statuts = [champ("statusCode"), champ("status"), brut?.response?.status, o.response?.status];
  const statut = statuts.map(Number).find((n) => Number.isInteger(n) && n >= 100 && n < 600) ?? null;
  const p = champ("stack");
  const pile = (Array.isArray(p) ? p.join("\n") : typeof p === "string" ? p : "")
    .split("\n")
    .slice(0, LIGNES_PILE)
    .join("\n")
    .slice(0, 2000);
  return { contexte, statut, pile: pile || null };
}

/**
 * @typedef {{ service: string, message: string, n: number, premier: number, exemple?: string,
 *             contexte?: string | null, statut?: number | null, pile?: string | null }} Message
 *   `exemple` : la première occurrence telle qu'elle a été écrite (identifiants compris) ;
 *   `contexte`, `statut`, `pile` : ce qu'elle disait de plus (voir `details`).
 */

/**
 * Ajoute une ligne lue à l'ensemble `vu` (clé → Message).
 * @param {Record<string, Message>} vu
 * @param {{ service: string, texte: string, ts: number }} ligne
 */
export function ajoute(vu, ligne) {
  const message = normalise(ligne.texte);
  const k = cle(ligne.service, message);
  const m = vu[k];
  if (m) {
    m.n += 1;
    if (ligne.ts < m.premier) m.premier = ligne.ts;
  } else {
    vu[k] = {
      service: ligne.service,
      message,
      n: 1,
      premier: ligne.ts,
      exemple: extrait(ligne.texte).slice(0, LONGUEUR_EXEMPLE),
      ...details(ligne.texte),
    };
  }
}

/**
 * @param {Record<string, Message>} vu
 * @param {Set<string>} connues
 * @returns {{ nouvelles: Message[], connues: Message[] }}
 */
export function classe(vu, connues) {
  const ordre = (a, b) => b.n - a.n || a.premier - b.premier;
  const tous = Object.entries(vu);
  return {
    nouvelles: tous.filter(([k]) => !connues.has(k)).map(([, m]) => m).sort(ordre),
    connues: tous.filter(([k]) => connues.has(k)).map(([, m]) => m).sort(ordre),
  };
}

/** Un nombre d'erreurs vu sur `duree` ms, ramené à l'heure. */
export function parHeure(n, duree) {
  return duree > 0 ? (n * HEURE) / duree : 0;
}

/**
 * Ce qu'on attend d'habitude sur `ecouleMin` minutes : la moyenne des
 * références (par heure), au prorata.
 * @param {number[]} refsParHeure
 * @param {number} ecouleMin
 */
export function attendu(refsParHeure, ecouleMin) {
  if (!refsParHeure.length) return 0;
  const moyenne = refsParHeure.reduce((a, b) => a + b, 0) / refsParHeure.length;
  return (moyenne * ecouleMin) / 60;
}

/** Un service d'habitude muet compte comme 1 : 3 erreurs ne font pas un pic. */
export function estPic(n, attenduN) {
  return n >= SEUIL_PIC.minimum && n >= SEUIL_PIC.facteur * Math.max(1, attenduN);
}

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/**
 * La phrase du haut, et quelques lignes de chiffres dessous. Seuls les bugs
 * probables comptent pour l'alerte ; les erreurs attendues sont citées.
 * @param {{ nom: string, n: number, attendu: number, pic: boolean }[]} services
 * @param {number} nBugs  nouvelles erreurs classées bugs probables
 * @param {number} [nAttendues]  nouvelles erreurs classées attendues
 * @returns {{ genre: "pic" | "bugs" | "rien", titre: string, lignes: string[] }}
 */
export function verdict(services, nBugs, nAttendues = 0) {
  const enPic = services.filter((s) => s.pic);
  const compte = (liste) => {
    const n = liste.reduce((a, s) => a + s.n, 0);
    const habitude = Math.round(liste.reduce((a, s) => a + s.attendu, 0));
    return `${pluriel(n, "erreur")}, ${habitude} d'habitude à cette heure`;
  };
  const bugs = (n) => `${pluriel(n, "bug")} probable${n > 1 ? "s" : ""}`;
  const attendues = nAttendues ? [`${pluriel(nAttendues, "erreur")} attendue${nAttendues > 1 ? "s" : ""}, à faire taire`] : [];

  if (enPic.length) {
    const noms = enPic.map((s) => s.nom);
    const liste = noms.length > 1 ? `${noms.slice(0, -1).join(", ")} et ${noms.at(-1)}` : noms[0];
    const lignes = [compte(enPic)];
    if (nBugs) lignes.push(`dont ${bugs(nBugs)}`);
    return { genre: "pic", titre: `Pic sur ${liste}`, lignes: [...lignes, ...attendues] };
  }
  if (nBugs) return { genre: "bugs", titre: bugs(nBugs), lignes: [compte(services), ...attendues] };
  return { genre: "rien", titre: "Rien d'anormal", lignes: [compte(services), ...attendues] };
}

/** Le nombre sur l'onglet : les bugs probables (1 au moins sur un pic), seulement dans l'heure. */
export function compteOnglet(v, nBugs, dansLHeure) {
  if (!dansLHeure) return 0;
  if (v.genre === "pic") return Math.max(1, nBugs);
  return nBugs;
}

/**
 * Les 24 barres du mini-histogramme, en tranches de 5 min calées sur
 * l'horloge comme celles de Loki : 12 avant la tranche de la MEP, la tranche
 * de la MEP (comptée après) et 11 après. `comptes` vient d'un
 * `count_over_time(...[5m])` au pas de 5 min : la valeur à t couvre
 * ]t − 5 min, t].
 *
 * @param {Map<number, number>} comptes  fin de tranche (ms) → nombre
 * @param {number} mep
 * @param {number} maintenant
 * @param {number[]} nouvellesTs  premières apparitions des nouvelles
 */
export function barres(comptes, mep, maintenant, nouvellesTs) {
  const finMep = finDeTranche(mep);
  const tranches = Array.from({ length: 24 }, (_, i) => {
    const fin = finMep + (i - 12) * TRANCHE;
    const debut = fin - TRANCHE;
    return {
      v: comptes.get(fin) ?? 0,
      apres: i >= 12,
      avenir: debut >= maintenant,
      nouvelle: nouvellesTs.some((t) => t > debut && t <= fin),
    };
  });
  const max = Math.max(0, ...tranches.map((t) => t.v));
  return tranches.map((t) => ({
    v: t.v,
    h: max ? Math.round((t.v / max) * 100) / 100 : 0,
    apres: t.apres,
    avenir: t.avenir,
    nouvelle: t.nouvelle,
  }));
}

/** La fin de la tranche de 5 min (calée sur l'horloge) qui contient `t`. */
export function finDeTranche(t) {
  return Math.floor(t / TRANCHE) * TRANCHE + TRANCHE;
}

/** Le sélecteur des erreurs d'un ou plusieurs services. */
export function selecteur(apps) {
  const choix = apps.length === 1 ? `app="${apps[0]}"` : `app=~"${apps.join("|")}"`;
  return `{${choix}} | detected_level=~"error|fatal"`;
}

/**
 * Grafana Explore sur Loki, filtré sur le service et le début littéral du
 * message (avant le premier nombre ou identifiant remplacé).
 */
export function urlExplore(grafana, lokiUid, app, message, debut, fin) {
  const litteral = message.split(/N|<uuid>|<id>/)[0].replaceAll("`", "").slice(0, 60);
  const expr = selecteur([app]) + (litteral.trim().length >= 6 ? ` |= \`${litteral}\`` : "");
  const panes = {
    a: {
      datasource: lokiUid,
      queries: [{ refId: "A", expr, datasource: { type: "loki", uid: lokiUid } }],
      range: { from: String(debut), to: String(fin) },
    },
  };
  const base = grafana.replace(/\/+$/, "");
  return `${base}/explore?schemaVersion=1&orgId=1&panes=${encodeURIComponent(JSON.stringify(panes))}`;
}
