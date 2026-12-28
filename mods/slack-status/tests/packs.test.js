import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MIX,
  PAR_PAGE,
  duree,
  expiration,
  finDeJournee,
  glyphe,
  jusqua,
  lisGlyphes,
  lisLignes,
  packsDuJour,
  profil,
  statutActuel,
  suggestions,
} from "../src/packs.js";

// Des données factices, de la même forme que packs.fr.ts et packs.ts.
const FR = `
export type FrRow = [code: string, text: string, minutes?: number];

export const FR_ROWS: Record<string, FrRow[]> = {
  startup: [
    // un commentaire
    ["rocket", "Disrupter le café"],
    ["bulb", "J'itère sur la pause"],
    ['gem', 'Polir le \\'pitch\\''],
  ],
  focus: [
    ["tomato", "Pomodoriser avec intention",25],
    ["brain", "Architecturer", 90],
  ],
  food: [
    ["pizza", "Pivot nutritionnel du midi", 45],
  ],
  away: [
    ["palm_tree", "Hors ligne"],
  ],
  friday: [
    ["tada", "Vendredi, déploiement interdit"],
  ],
  xmas: [
    ["christmas_tree", "Synergies de fin d'année"],
  ],
  weird: [
    ["pas une ligne"],
  ],
};

const VERBS = ["Optimiser"];
`;

const EN = `
const E: Record<string, string> = {
  rocket: '🚀', bulb: '💡', gem: '💎',
  tomato: '🍅', 'palm_tree': '🌴',
};
export const GLYPHS: Record<string, string> = {};
`;

const lignes = lisLignes(FR);

test("lit chaque pack et ses lignes, durées comprises", () => {
  assert.deepEqual(Object.keys(lignes), ["startup", "focus", "food", "away", "friday", "xmas", "weird"]);
  assert.equal(lignes.startup.length, 3);
  assert.deepEqual(lignes.focus[0], { code: "tomato", texte: "Pomodoriser avec intention", minutes: 25 });
  assert.deepEqual(lignes.away[0], { code: "palm_tree", texte: "Hors ligne" });
});

test("comprend les guillemets simples et les échappements", () => {
  assert.equal(lignes.startup[2].texte, "Polir le 'pitch'");
});

test("ignore une ligne mal formée sans tout faire échouer", () => {
  assert.deepEqual(lignes.weird, []);
});

test("rien à lire : aucun pack", () => {
  assert.deepEqual(lisLignes("du texte sans packs"), {});
});

test("lit la table des émojis", () => {
  const g = lisGlyphes(EN);
  assert.equal(g.rocket, "🚀");
  assert.equal(g.palm_tree, "🌴");
  assert.equal(glyphe(g, "rocket"), "🚀");
  assert.equal(glyphe(g, "inconnu"), "");
  // Hors des packs : le jeu standard de Slack, teinte de peau ignorée.
  assert.equal(glyphe(g, "spiral_calendar_pad"), "🗓️");
  assert.equal(glyphe(g, "wave::skin-tone-3"), "👋");
});

test("les packs du jour : mix d'abord, ceux des autres jours absents", () => {
  const vendredi = new Date(2026, 11, 18, 10);
  const ids = packsDuJour(lignes, vendredi).map((p) => p.id);
  assert.equal(ids[0], MIX);
  assert.ok(ids.includes("friday"));
  assert.ok(ids.includes("xmas"));
  const lundi = new Date(2026, 6, 13, 10);
  const idsLundi = packsDuJour(lignes, lundi).map((p) => p.id);
  assert.ok(!idsLundi.includes("friday"));
  assert.ok(!idsLundi.includes("xmas"));
  // Un pack que le fichier ne contient pas n'est pas proposé.
  assert.ok(!idsLundi.includes("meeting"));
});

test("les suggestions sont stables dans la journée et changent au tour suivant", () => {
  const d = new Date(2026, 11, 18, 10);
  const a = suggestions(lignes, "startup", d, 0);
  const b = suggestions(lignes, "startup", new Date(2026, 11, 18, 17), 0);
  assert.deepEqual(a, b);
  assert.ok(a.length <= PAR_PAGE);
  assert.ok(a.every((s) => s.pack === "startup"));
  const tours = new Set([0, 1, 2, 3, 4].map((t) => suggestions(lignes, "startup", d, t)[0].texte));
  assert.ok(tours.size > 1);
});

test("le mix : deux lignes startup, puis une par pack, ceux du jour d'abord", () => {
  const vendredi = new Date(2026, 11, 18, 10);
  const mix = suggestions(lignes, MIX, vendredi);
  assert.deepEqual(mix.slice(0, 2).map((s) => s.pack), ["startup", "startup"]);
  assert.deepEqual(mix.slice(2, 4).map((s) => s.pack).sort(), ["friday", "xmas"]);
  assert.deepEqual(new Set(mix.slice(4).map((s) => s.pack)), new Set(["focus", "food", "away"]));
});

test("un pack inconnu ne propose rien", () => {
  assert.deepEqual(suggestions(lignes, "nope", new Date()), []);
});

test("expiration : la durée, sinon la fin de la journée", () => {
  const d = new Date(2026, 11, 21, 14, 0, 0);
  assert.equal(expiration(45, d), Math.floor(d.getTime() / 1000) + 45 * 60);
  assert.equal(expiration(undefined, d), finDeJournee(d));
  assert.equal(new Date(finDeJournee(d) * 1000).getHours(), 23);
});

test("durée affichée", () => {
  assert.equal(duree(undefined), "journée");
  assert.equal(duree(25), "25 min");
  assert.equal(duree(60), "1 h");
  assert.equal(duree(90), "1 h 30");
});

test("le profil envoyé à Slack", () => {
  const d = new Date(2026, 11, 21, 14, 0, 0);
  assert.deepEqual(profil({ code: "pizza", texte: "Pivot", minutes: 30 }, d), {
    status_text: "Pivot",
    status_emoji: ":pizza:",
    status_expiration: Math.floor(d.getTime() / 1000) + 1800,
  });
  assert.deepEqual(profil(null, d), { status_text: "", status_emoji: "", status_expiration: 0 });
  assert.equal(profil({ code: "x", texte: "a".repeat(150) }, d).status_text.length, 100);
});

test("le statut actuel : vide ou expiré, il n'y en a pas", () => {
  const now = Date.UTC(2026, 11, 21, 13);
  assert.equal(statutActuel({ status_text: "", status_emoji: "" }, now), null);
  assert.equal(statutActuel({ status_text: "x", status_emoji: ":a:", status_expiration: now / 1000 - 10 }, now), null);
  assert.deepEqual(statutActuel({ status_text: "Pivot", status_emoji: ":pizza:", status_expiration: 0 }, now), {
    texte: "Pivot",
    code: "pizza",
    expireA: null,
  });
});

test("jusqu'à quand", () => {
  const d = new Date(2026, 11, 21, 14, 0, 0);
  assert.equal(jusqua(null, d), null);
  assert.equal(jusqua(Math.floor(new Date(2026, 11, 21, 18, 30).getTime() / 1000), d), "jusqu'à 18:30");
  assert.equal(jusqua(finDeJournee(d), d), "jusqu'à ce soir");
  assert.equal(jusqua(Math.floor(new Date(2026, 11, 24, 9, 0).getTime() / 1000), d), "jusqu'au 24/12");
});
