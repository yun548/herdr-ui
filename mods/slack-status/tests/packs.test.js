import { test } from "node:test";
import assert from "node:assert/strict";

import {
  LIGNES,
  MIX,
  PAR_PAGE,
  PACKS,
  STATUT_MAX,
  duree,
  expiration,
  finDeJournee,
  glyphe,
  jusqua,
  packsDuJour,
  profil,
  statutActuel,
  suggestions,
} from "../src/packs.js";

// Des données factices, de la forme de LIGNES.
const lignes = {
  startup: [
    { code: "rocket", texte: "Disruptant le café" },
    { code: "bulb", texte: "Itérant sur la pause" },
    { code: "gem", texte: "Polissant le pitch" },
  ],
  focus: [
    { code: "tomato", texte: "Pomodorisant avec intention", minutes: 25 },
    { code: "brain", texte: "Architecturant", minutes: 90 },
  ],
  food: [{ code: "pizza", texte: "Pivotant nutritionnellement le midi", minutes: 45 }],
  away: [{ code: "palm_tree", texte: "Restant hors ligne" }],
  friday: [{ code: "tada", texte: "Ne déployant rien le vendredi" }],
  xmas: [{ code: "christmas_tree", texte: "Synergisant la fin d'année" }],
};

test("les statuts : chaque pack connu et rempli, durées comprises", () => {
  const ids = PACKS.map((p) => p.id);
  for (const id of ids) assert.ok(LIGNES[id]?.length > 0, id);
  assert.deepEqual(Object.keys(LIGNES).filter((id) => !ids.includes(id)), []);
  const tous = Object.values(LIGNES).flat();
  assert.ok(tous.length > 800);
  assert.ok(tous.some((s) => s.minutes > 0));
  assert.ok(tous.every((s) => s.minutes === undefined || Number.isInteger(s.minutes)));
});

test("les statuts : un émoji Slack connu et un texte au participe présent", () => {
  for (const { code, texte } of Object.values(LIGNES).flat()) {
    assert.notEqual(glyphe(code), "", code);
    assert.ok(texte.length <= STATUT_MAX, texte);
    assert.match(texte.split(/[\s,:]/)[0], /(ant|ent)$|^(Me|M'|Se|S'|Ne|N'|En|Y)$/i, texte);
  }
});

test("le caractère d'un émoji, teinte de peau ignorée", () => {
  assert.equal(glyphe("rocket"), "🚀");
  assert.equal(glyphe("spiral_calendar_pad"), "🗓️");
  assert.equal(glyphe("wave::skin-tone-3"), "👋");
  assert.equal(glyphe("inconnu"), "");
  assert.equal(glyphe(""), "");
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
