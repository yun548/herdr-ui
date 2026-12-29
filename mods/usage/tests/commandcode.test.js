import { test } from "node:test";
import assert from "node:assert/strict";

import { cleDansAuth, creditsDuForfait, readingFromCommandCode } from "../src/commandcode.js";
import { bande } from "../src/usage.js";

const MAINTENANT = Date.parse("2026-12-29T11:00:00Z");

const credits = {
  credits: { monthlyCredits: 7, purchasedCredits: 0, freeCredits: 0, planId: "individual-go-v1" },
  windowLimits: {
    limited: true,
    fiveHour: { used: 1.2, cap: 3, resetAt: Date.parse("2026-12-29T15:51:00Z") },
    weekly: { used: 0.9, cap: 6, resetAt: Date.parse("2027-01-04T00:00:00Z") },
  },
};
const abonnement = {
  data: { status: "active", planId: "individual-go-v1", currentPeriodEnd: "2027-01-29T10:39:31.000Z" },
};

test("5 h, semaine et mois, dans l'ordre", () => {
  const r = readingFromCommandCode({ credits, abonnement }, MAINTENANT);
  assert.equal(r.at, MAINTENANT);
  assert.equal(r.session, null);
  assert.deepEqual(r.jauges.map((j) => [j.cle, j.titre, Math.round(j.pourcent)]), [
    ["cinqHeures", "Fenêtre 5 h", 40],
    ["semaine", "Semaine", 15],
    ["mois", "Mois", 30],
  ]);
  assert.equal(r.jauges[0].remiseA, "2026-12-29T15:51:00.000Z");
});

test("bande() l'affiche comme le relevé Claude", () => {
  const vue = bande(readingFromCommandCode({ credits, abonnement }, MAINTENANT), new Date(MAINTENANT));
  assert.deepEqual(vue.jauges.map((j) => [j.titre, j.texte, j.remise]), [
    ["Fenêtre 5 h", "40 % utilisés", "16:51"],
    ["Semaine", "15 % utilisés", "04/01"],
    ["Mois", "30 % utilisés", "29/01"],
  ]);
});

test("le mois compte les crédits achetés ou offerts dans la réserve, comme /usage", () => {
  const c = { credits: { monthlyCredits: 5, purchasedCredits: 10, freeCredits: 0 } };
  const r = readingFromCommandCode({ credits: c, abonnement }, MAINTENANT);
  // Réserve 10 + 10 = 20, reste 15 : 25 % utilisés.
  assert.equal(r.jauges.find((j) => j.cle === "mois").pourcent, 25);
});

test("sans fenêtres limitées, seulement le mois", () => {
  const c = { ...credits, windowLimits: { ...credits.windowLimits, limited: false } };
  assert.deepEqual(readingFromCommandCode({ credits: c, abonnement }, MAINTENANT).jauges.map((j) => j.cle), ["mois"]);
});

test("sans abonnement actif, pas de mois", () => {
  const r = readingFromCommandCode({ credits, abonnement: { data: { ...abonnement.data, status: "canceled" } } }, MAINTENANT);
  assert.deepEqual(r.jauges.map((j) => j.cle), ["cinqHeures", "semaine"]);
});

test("une fenêtre au-delà de son plafond plafonne à 100 %", () => {
  const c = { windowLimits: { limited: true, fiveHour: { used: 4, cap: 3, resetAt: MAINTENANT + 1 } } };
  assert.equal(readingFromCommandCode({ credits: c }, MAINTENANT).jauges[0].pourcent, 100);
});

test("rien de lisible : pas de relevé", () => {
  assert.equal(readingFromCommandCode({}, 0), null);
  assert.equal(readingFromCommandCode({ credits: null, abonnement: null }, 0), null);
  assert.equal(readingFromCommandCode({ credits: { windowLimits: { limited: true, fiveHour: { used: 1, cap: 0 } } } }, 0), null);
});

test("le forfait d'un planId, par préfixe", () => {
  assert.equal(creditsDuForfait("individual-pro-v1"), 80);
  assert.equal(creditsDuForfait("INDIVIDUAL_PRO_2026"), 30);
  assert.equal(creditsDuForfait("individual-go-v1-annual"), 10);
  assert.equal(creditsDuForfait("inconnu"), null);
  assert.equal(creditsDuForfait(null), null);
});

test("la clé dans auth.json", () => {
  assert.equal(cleDansAuth('{"apiKey":"user_abc","userName":"j"}'), "user_abc");
  assert.equal(cleDansAuth('{"apiKey":""}'), null);
  assert.equal(cleDansAuth("pas du json"), null);
});
