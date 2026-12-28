/**
 * Les statuts Slack proposés, tirés des packs français de switchboard
 * (github.com/Henrixounez/switchboard, src/slack/packs.fr.ts et packs.ts).
 *
 * Ces fichiers ne sont pas recopiés dans ce dépôt : statut.mjs les télécharge
 * et les met en cache. Ici on les lit comme des données (expressions
 * régulières, jamais d'exécution du code téléchargé), puis on choisit quoi
 * proposer. Rien ici ne connaît Herdr ni le réseau : tout est testé par
 * `npm test`.
 */

/** Slack refuse un texte de statut plus long. */
import { EMOJIS } from "./emojis.js";

export const STATUT_MAX = 100;

/** Combien de lignes une page de suggestions montre. */
export const PAR_PAGE = 9;

/**
 * Les packs, dans l'ordre de switchboard, avec leurs jours. Les mois comptent
 * à partir de 0, comme Date#getMonth.
 */
const entre = (d, m1, j1, m2, j2) => {
  const k = d.getMonth() * 100 + d.getDate();
  const a = m1 * 100 + j1;
  const b = m2 * 100 + j2;
  return a <= b ? k >= a && k <= b : k >= a || k <= b;
};
/** Les dix derniers jours d'un trimestre. */
const finDeTrimestre = (d) =>
  [2, 5, 8, 11].includes(d.getMonth()) &&
  d.getDate() >= new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - 9;

export const PACKS = [
  { id: "focus", titre: "focus" },
  { id: "meeting", titre: "réunion" },
  { id: "food", titre: "repas" },
  { id: "away", titre: "absent" },
  { id: "ship", titre: "ship" },
  { id: "startup", titre: "startup" },
  { id: "monday", titre: "lundi", quand: (d) => d.getDay() === 1 },
  { id: "tuesday", titre: "mardi", quand: (d) => d.getDay() === 2 },
  { id: "wednesday", titre: "mercredi", quand: (d) => d.getDay() === 3 },
  { id: "thursday", titre: "jeudi", quand: (d) => d.getDay() === 4 },
  { id: "friday", titre: "vendredi", quand: (d) => d.getDay() === 5 },
  { id: "weekend", titre: "week-end", quand: (d) => d.getDay() === 0 || d.getDay() === 6 },
  { id: "quarterend", titre: "fin de trimestre", quand: finDeTrimestre },
  { id: "newyear", titre: "nouvel an", quand: (d) => entre(d, 0, 2, 0, 20) },
  { id: "winter", titre: "hiver", quand: (d) => entre(d, 0, 21, 2, 19) },
  { id: "spring", titre: "printemps", quand: (d) => entre(d, 2, 20, 5, 20) },
  { id: "summer", titre: "été", quand: (d) => entre(d, 5, 21, 7, 31) },
  { id: "rentree", titre: "rentrée", quand: (d) => entre(d, 8, 1, 8, 25) },
  { id: "autumn", titre: "automne", quand: (d) => entre(d, 8, 26, 10, 19) },
  { id: "halloween", titre: "halloween", quand: (d) => entre(d, 9, 18, 9, 31) },
  { id: "blackfriday", titre: "black friday", quand: (d) => entre(d, 10, 20, 10, 30) },
  { id: "xmas", titre: "noël", quand: (d) => entre(d, 11, 1, 0, 6) },
];

export const MIX = "mix";

/**
 * Une chaîne JS entre guillemets doubles ou simples, échappements compris.
 * Capture 1 : guillemets doubles, capture 2 : simples.
 */
const CHAINE = String.raw`(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')`;

function deschaine(double, simple) {
  const brut = double ?? simple ?? "";
  return brut.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|.)/g, (_, e) => {
    if (e.startsWith("u{")) return String.fromCodePoint(parseInt(e.slice(2, -1), 16));
    if (e.length === 5 && e[0] === "u") return String.fromCharCode(parseInt(e.slice(1), 16));
    return { n: "\n", t: "\t" }[e] ?? e;
  });
}

/**
 * Les lignes de packs.fr.ts : `{ focus: [{ code, texte, minutes }], … }`.
 * Ne lit que l'objet FR_ROWS ; une ligne qui n'a pas la forme
 * `["code", "texte", 90?]` est ignorée plutôt que de tout faire échouer.
 */
export function lisLignes(source) {
  const debut = source.indexOf("FR_ROWS");
  if (debut < 0) return {};
  const corps = source.slice(debut);
  const fin = corps.search(/\n\};/);
  const bloc = fin < 0 ? corps : corps.slice(0, fin);

  const packs = {};
  let courant = null;
  const ligne = new RegExp(String.raw`^\s*\[\s*${CHAINE}\s*,\s*${CHAINE}\s*(?:,\s*(\d+)\s*)?\]`);
  for (const texte of bloc.split("\n")) {
    const tete = /^\s{2}([a-z_]+)\s*:\s*\[/.exec(texte);
    if (tete) {
      courant = tete[1];
      packs[courant] = [];
      continue;
    }
    if (!courant) continue;
    const m = ligne.exec(texte);
    if (!m) continue;
    const code = deschaine(m[1], m[2]);
    const t = deschaine(m[3], m[4]).slice(0, STATUT_MAX);
    if (!/^[a-z0-9_+'-]+$/i.test(code) || !t) continue;
    const item = { code, texte: t };
    if (m[5] !== undefined) item.minutes = Number(m[5]);
    packs[courant].push(item);
  }
  return packs;
}

/** La table des émojis de packs.ts (`const E = { rocket: '🚀', … }`) : code → glyphe. */
export function lisGlyphes(source) {
  const debut = source.search(/const E\s*:[^=]*=\s*\{/);
  if (debut < 0) return {};
  const corps = source.slice(debut);
  const fin = corps.search(/\n\};/);
  const bloc = fin < 0 ? corps : corps.slice(0, fin);
  const paire = new RegExp(String.raw`([a-z0-9_+-]+|${CHAINE})\s*:\s*${CHAINE}`, "gi");
  const glyphes = {};
  for (const m of bloc.slice(bloc.indexOf("{") + 1).matchAll(paire)) {
    const code = m[2] !== undefined || m[3] !== undefined ? deschaine(m[2], m[3]) : m[1];
    glyphes[code] = deschaine(m[4], m[5]);
  }
  return glyphes;
}

/** Les packs à proposer ce jour-là : « mix » d'abord, puis ceux de toujours et ceux du jour. */
export function packsDuJour(lignes, date) {
  const presents = PACKS.filter((p) => (lignes[p.id]?.length ?? 0) > 0 && (!p.quand || p.quand(date)));
  return [{ id: MIX, titre: "mix" }, ...presents.map(({ id, titre }) => ({ id, titre }))];
}

/** « 2026-12-21 » en heure locale : la graine d'une journée. */
export function jour(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Un générateur pseudo-aléatoire à graine : la même journée montre les mêmes lignes. */
export function hasard(graine) {
  let h = 1779033703 ^ graine.length;
  for (let i = 0; i < graine.length; i++) {
    h = Math.imul(h ^ graine.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = (h ^= h >>> 16) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function melange(liste, rnd) {
  const a = [...liste];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Les suggestions d'un pack pour une journée. `tour` compte les « autres » :
 * chaque tour rebat les cartes. Le mix prend deux lignes startup puis une par
 * pack, ceux du jour en premier.
 */
export function suggestions(lignes, pack, date, tour = 0) {
  const rnd = hasard(`${jour(date)}:${pack}:${tour}`);
  const avecPack = (id) => (item) => ({ ...item, pack: id });
  if (pack !== MIX) return melange(lignes[pack] ?? [], rnd).slice(0, PAR_PAGE).map(avecPack(pack));

  const dispo = packsDuJour(lignes, date).filter((p) => p.id !== MIX);
  const startup = melange(lignes.startup ?? [], rnd).slice(0, 2).map(avecPack("startup"));
  const autres = dispo.filter((p) => p.id !== "startup");
  const duJour = autres.filter((p) => PACKS.find((q) => q.id === p.id)?.quand);
  const toujours = melange(autres.filter((p) => !duJour.includes(p)), rnd);
  const uns = [...duJour, ...toujours].map((p) => avecPack(p.id)(melange(lignes[p.id], rnd)[0]));
  return [...startup, ...uns].slice(0, PAR_PAGE);
}

/** Fin de la journée locale, en secondes unix : la durée d'un statut sans durée. */
export function finDeJournee(date) {
  const fin = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59);
  return Math.floor(fin.getTime() / 1000);
}

/** Quand le statut expire, en secondes unix (ce que Slack attend dans status_expiration). */
export function expiration(minutes, date) {
  if (!minutes) return finDeJournee(date);
  return Math.floor(date.getTime() / 1000) + minutes * 60;
}

/** « 45 min », « 1 h 30 », « journée » : la durée affichée à côté d'une suggestion. */
export function duree(minutes) {
  if (!minutes) return "journée";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

/** Le glyphe d'un code, sinon « :code: » — Slack, lui, saura le dessiner. */
export function glyphe(glyphes, code) {
  if (!code) return "";
  // « wave::skin-tone-2 » : la teinte est ignorée, le geste reste.
  const base = code.split("::")[0];
  // Les packs d'abord, puis le jeu standard de Slack ; un émoji maison (une
  // image propre à l'espace Slack) n'a pas de caractère : rien plutôt que « :code: ».
  return glyphes[code] ?? glyphes[base] ?? EMOJIS[base] ?? "";
}

/** Le profil Slack d'un statut ; un statut vide l'efface. */
export function profil(item, date) {
  if (!item) return { status_text: "", status_emoji: "", status_expiration: 0 };
  return {
    status_text: item.texte.slice(0, STATUT_MAX),
    status_emoji: item.code ? `:${item.code}:` : "",
    status_expiration: expiration(item.minutes, date),
  };
}

/** Ce que Slack renvoie (users.profile.get) ramené à ce que la bande affiche. */
export function statutActuel(profile, now) {
  const texte = profile?.status_text ?? "";
  const code = (profile?.status_emoji ?? "").replace(/^:|:$/g, "");
  const expireA = profile?.status_expiration || 0;
  if ((!texte && !code) || (expireA && expireA * 1000 <= now)) return null;
  return { texte, code, expireA: expireA || null };
}

/** « jusqu'à 18:30 », « jusqu'à demain » : quand le statut affiché tombera. */
export function jusqua(expireA, date) {
  if (!expireA) return null;
  const fin = new Date(expireA * 1000);
  if (jour(fin) !== jour(date)) {
    return `jusqu'au ${String(fin.getDate()).padStart(2, "0")}/${String(fin.getMonth() + 1).padStart(2, "0")}`;
  }
  if (fin.getHours() === 23 && fin.getMinutes() === 59) return "jusqu'à ce soir";
  return `jusqu'à ${String(fin.getHours()).padStart(2, "0")}:${String(fin.getMinutes()).padStart(2, "0")}`;
}
