import { test } from "node:test";
import assert from "node:assert/strict";

import {
  normalise,
  cle,
  ajoute,
  classe,
  parHeure,
  attendu,
  estPic,
  verdict,
  barres,
  compteOnglet,
  urlExplore,
  details,
  finDeTranche,
  SEUIL_PIC,
} from "../src/erreurs.js";

// ——— Normalisation ———

test("un JSON : le champ message, puis msg, puis err.message", () => {
  assert.equal(normalise('{"level":50,"message":"Paiement refusé"}'), "Paiement refusé");
  assert.equal(normalise('{"msg":"Timeout"}'), "Timeout");
  assert.equal(normalise('{"err":{"message":"Boom"}}'), "Boom");
});

test("un JSON sans champ connu reste la ligne entière", () => {
  assert.equal(normalise('{"a":1}'), '{"a":N}');
});

test("codes ANSI et horodatage en tête retirés", () => {
  assert.equal(normalise("\x1b[31m2026-12-28T09:12:44.123Z Erreur grave\x1b[0m"), "Erreur grave");
  assert.equal(normalise("2026-12-28 09:12:44,123 Erreur grave"), "Erreur grave");
});

test("UUID, identifiants et nombres remplacés", () => {
  assert.equal(
    normalise("order 3f2b8c1e-1a2b-4c3d-9e8f-0a1b2c3d4e5f failed for company 65a1b2c3d4e5f6a7b8c9d0e1 after 3 tries"),
    "order <uuid> failed for company <id> after N tries",
  );
});

test("deux occurrences du même message donnent la même clé", () => {
  const a = normalise('{"message":"Payment 123 not found for order 3f2b8c1e-1a2b-4c3d-9e8f-0a1b2c3d4e5f"}');
  const b = normalise('{"message":"Payment 98765 not found for order 00000000-1111-2222-3333-444444444444"}');
  assert.equal(a, b);
});

test("un identifiant qui mêle chiffres et lettres est remplacé", () => {
  assert.equal(
    normalise("Failed to create pre-transaction (sessionId: 4c2e-9b1f-77aa, payer hpgwbwNhj3)"),
    normalise("Failed to create pre-transaction (sessionId: a81f0-2c3d-e4, payer qqzx81Kd0)"),
  );
  assert.equal(normalise("status code 404"), "status code N", "un nombre seul reste N");
});

test("details : contexte NestJS, statut HTTP et haut de la pile, dans raw_message", () => {
  const ligne = JSON.stringify({
    message: "Boom",
    raw_message: JSON.stringify({ context: "ExceptionsHandler", stack: ["TypeError: x", "    at a", "    at b"], response: { status: 406 } }),
  });
  assert.deepEqual(details(ligne), { contexte: "ExceptionsHandler", statut: 406, pile: "TypeError: x\n    at a\n    at b" });
  assert.deepEqual(details("du texte"), { contexte: null, statut: null, pile: null });
  assert.deepEqual(details(JSON.stringify({ message: "x", statusCode: 502 })), { contexte: null, statut: 502, pile: null });
});

test("un message coupé à 200 caractères", () => {
  assert.equal(normalise("x".repeat(500)).length, 200);
});

test("même message, autre service : autre clé", () => {
  assert.notEqual(cle("saas", "Boom"), cle("marketplace", "Boom"));
});

// ——— Classement ———

const T = Date.parse("2026-12-28T10:00:00Z");
const min = 60_000;

test("ajoute compte les occurrences et retient la première", () => {
  const vu = {};
  ajoute(vu, { service: "saas", texte: "Boom 1", ts: T + 5 * min });
  ajoute(vu, { service: "saas", texte: "Boom 2", ts: T + 2 * min });
  assert.deepEqual(Object.values(vu), [
    { service: "saas", message: "Boom N", n: 2, premier: T + 2 * min, exemple: "Boom 1", contexte: null, statut: null, pile: null },
  ]);
});

test("l'exemple garde le message tel qu'il a été écrit, identifiants compris", () => {
  const vu = {};
  ajoute(vu, { service: "saas", texte: '{"message":"Payment 42 not found","level":"error"}', ts: T });
  assert.equal(Object.values(vu)[0].exemple, "Payment 42 not found");
  assert.equal(Object.values(vu)[0].message, "Payment N not found");
});

test("classe sépare nouvelles et connues, les plus fréquentes d'abord", () => {
  const vu = {};
  for (let i = 0; i < 3; i++) ajoute(vu, { service: "saas", texte: "Connu", ts: T + i * min });
  for (let i = 0; i < 5; i++) ajoute(vu, { service: "marketplace", texte: "Jamais vu", ts: T + (4 + i) * min });
  ajoute(vu, { service: "saas", texte: "Autre nouveau", ts: T + min });
  const connues = new Set([cle("saas", "Connu")]);
  const r = classe(vu, connues);
  assert.deepEqual(r.nouvelles.map((x) => [x.message, x.n]), [["Jamais vu", 5], ["Autre nouveau", 1]]);
  assert.deepEqual(r.connues.map((x) => [x.message, x.n]), [["Connu", 3]]);
});

// ——— Pic ———

test("parHeure ramène un nombre à l'heure", () => {
  assert.equal(parHeure(10, 30 * min), 20);
  assert.equal(parHeure(10, 0), 0);
});

test("attendu : moyenne des références, ramenée au temps écoulé", () => {
  assert.equal(attendu([12, 6], 30), 4.5);
  assert.equal(attendu([0, 0], 30), 0);
  assert.equal(attendu([], 30), 0);
  assert.equal(attendu([120], 60), 120);
});

test("pic : au moins 10 erreurs et 3 fois l'attendu", () => {
  assert.equal(SEUIL_PIC.minimum, 10);
  assert.equal(estPic(41, 1), true);
  assert.equal(estPic(9, 1), false, "trop peu pour parler de pic");
  assert.equal(estPic(29, 10), false, "moins de 3 fois l'habitude");
  assert.equal(estPic(30, 10), true);
  assert.equal(estPic(10, 0), true, "un service d'habitude muet : l'attendu compte pour 1");
  assert.equal(estPic(10, 0.5), true);
});

// ——— Verdict ———

test("verdict : pic sur un service", () => {
  const v = verdict([{ nom: "marketplace", n: 41, attendu: 1, pic: true }, { nom: "saas", n: 3, attendu: 2, pic: false }], 1);
  assert.equal(v.genre, "pic");
  assert.equal(v.titre, "Pic sur marketplace");
  assert.deepEqual(v.lignes, ["41 erreurs, 1 d'habitude à cette heure", "dont 1 bug probable"]);
});

test("verdict : pic sur deux services", () => {
  const v = verdict([{ nom: "marketplace", n: 41, attendu: 1, pic: true }, { nom: "saas", n: 30, attendu: 2, pic: true }], 0);
  assert.equal(v.titre, "Pic sur marketplace et saas");
  assert.deepEqual(v.lignes, ["71 erreurs, 3 d'habitude à cette heure"]);
});

test("verdict : pas de pic mais des bugs probables", () => {
  const v = verdict([{ nom: "saas", n: 3, attendu: 2, pic: false }], 2);
  assert.equal(v.genre, "bugs");
  assert.equal(v.titre, "2 bugs probables");
  assert.deepEqual(v.lignes, ["3 erreurs, 2 d'habitude à cette heure"]);
  assert.equal(verdict([{ nom: "saas", n: 1, attendu: 1, pic: false }], 1).titre, "1 bug probable");
});

test("verdict : des erreurs attendues seules ne lèvent pas d'alerte, mais sont citées", () => {
  const v = verdict([{ nom: "marketplace", n: 3, attendu: 1, pic: false }], 0, 2);
  assert.equal(v.genre, "rien");
  assert.equal(v.titre, "Rien d'anormal");
  assert.deepEqual(v.lignes, ["3 erreurs, 1 d'habitude à cette heure", "2 erreurs attendues, à faire taire"]);
});

test("verdict : rien d'anormal", () => {
  const v = verdict([{ nom: "saas", n: 0, attendu: 1.4, pic: false }], 0);
  assert.equal(v.genre, "rien");
  assert.equal(v.titre, "Rien d'anormal");
  assert.deepEqual(v.lignes, ["0 erreur, 1 d'habitude à cette heure"]);
});

// ——— Onglet ———

test("le compteur de l'onglet : les nouvelles, au moins 1 sur un pic, rien hors de l'heure", () => {
  assert.equal(compteOnglet({ genre: "bugs" }, 2, true), 2);
  assert.equal(compteOnglet({ genre: "pic" }, 0, true), 1);
  assert.equal(compteOnglet({ genre: "pic" }, 3, true), 3);
  assert.equal(compteOnglet({ genre: "rien" }, 0, true), 0);
  assert.equal(compteOnglet({ genre: "pic" }, 3, false), 0);
});

// ——— Barres ———

test("une MEP en milieu de tranche : sa tranche compte après, la précédente avant", () => {
  const mep = Date.parse("2026-12-28T10:02:00Z");
  const comptes = new Map([
    [Date.parse("2026-12-28T10:00:00Z"), 3],
    [Date.parse("2026-12-28T10:05:00Z"), 7],
  ]);
  const b = barres(comptes, mep, mep + 30 * min, [Date.parse("2026-12-28T10:03:00Z")]);
  assert.deepEqual([b[11].v, b[11].apres], [3, false]);
  assert.deepEqual([b[12].v, b[12].apres, b[12].nouvelle], [7, true, true]);
  assert.equal(finDeTranche(mep), Date.parse("2026-12-28T10:05:00Z"));
  assert.equal(finDeTranche(T), T + 5 * min, "une MEP pile sur l'horloge ouvre sa tranche");
});

test("24 tranches de 5 min, 12 avant et 12 après, les tranches à venir vides", () => {
  // Les comptes de Loki : la valeur à t couvre ]t − 5 min, t].
  const comptes = new Map([
    [T - 55 * min, 2],
    [T, 1],
    [T + 5 * min, 10],
    [T + 10 * min, 5],
  ]); // tranches de ]T − 60, T − 55] à ]T + 55, T + 60] : la MEP (pile à T) ouvre ]T, T + 5]
  const b = barres(comptes, T, T + 12 * min, [T + 7 * min]);
  assert.equal(b.length, 24);
  assert.equal(b.filter((x) => !x.apres).length, 12);
  assert.deepEqual(b[0], { v: 2, h: 0.2, apres: false, avenir: false, nouvelle: false });
  assert.equal(b[1].v, 0);
  assert.equal(b[11].v, 1);
  assert.deepEqual(b[12], { v: 10, h: 1, apres: true, avenir: false, nouvelle: false });
  assert.deepEqual(b[13], { v: 5, h: 0.5, apres: true, avenir: false, nouvelle: true });
  assert.equal(b[14].avenir, false, "la tranche en cours est montrée");
  assert.equal(b[15].avenir, true);
  assert.equal(b[23].avenir, true);
});

// ——— Grafana ———

test("le lien Explore filtre sur le service et le début littéral du message", () => {
  const url = urlExplore("https://grafana.exemple.com/", "loki-prod", "api-saas", "Payment N not found", T, T + HEURE_MS);
  assert.ok(url.startsWith("https://grafana.exemple.com/explore?"));
  const panes = JSON.parse(new URL(url).searchParams.get("panes"));
  const q = panes.a.queries[0];
  assert.equal(q.datasource.uid, "loki-prod");
  assert.equal(q.expr, '{app="api-saas"} | detected_level=~"error|fatal" |= `Payment `');
  assert.deepEqual(panes.a.range, { from: String(T), to: String(T + HEURE_MS) });
});

test("sans début littéral assez long, pas de filtre de texte", () => {
  const url = urlExplore("https://g", "loki", "app", "<id> N", T, T + 1);
  const q = JSON.parse(new URL(url).searchParams.get("panes")).a.queries[0];
  assert.equal(q.expr, '{app="app"} | detected_level=~"error|fatal"');
});

const HEURE_MS = 3_600_000;
