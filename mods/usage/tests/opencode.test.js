import { test } from "node:test";
import assert from "node:assert/strict";

import { cleDansEnv, readingFromOpencode } from "../src/opencode.js";
import { bande } from "../src/usage.js";

const reponse = {
  usage: {
    rolling: { status: "ok", percent: 37, resetsAt: "2026-12-29T15:51:43.000Z" },
    weekly: { status: "ok", percent: 15, resetsAt: "2027-01-04T00:00:00.000Z" },
    monthly: { status: "ok", percent: 7, resetsAt: "2027-01-29T10:39:31.000Z" },
  },
};

test("les trois fenêtres d'OpenCode Go, dans l'ordre", () => {
  const r = readingFromOpencode(reponse, 1000);
  assert.equal(r.at, 1000);
  assert.equal(r.session, null);
  assert.deepEqual(r.jauges.map((j) => [j.cle, j.titre, j.pourcent]), [
    ["rolling", "Fenêtre 5 h", 37],
    ["weekly", "Semaine", 15],
    ["monthly", "Mois", 7],
  ]);
  assert.equal(r.jauges[0].remiseA, "2026-12-29T15:51:43.000Z");
});

test("une fenêtre bloquée compte pour 100 %", () => {
  const r = readingFromOpencode({ usage: { rolling: { status: "rate-limited", percent: 98, resetsAt: "x" } } }, 0);
  assert.equal(r.jauges[0].pourcent, 100);
});

test("réponse vide ou sans fenêtre : pas de relevé", () => {
  assert.equal(readingFromOpencode(null, 0), null);
  assert.equal(readingFromOpencode({ usage: {} }, 0), null);
  assert.equal(readingFromOpencode({ error: "forbidden" }, 0), null);
});

test("bande() affiche le relevé OpenCode comme celui de Claude", () => {
  const vue = bande(readingFromOpencode(reponse, Date.parse("2026-12-29T11:00:00Z")), new Date("2026-12-29T11:00:00Z"));
  assert.deepEqual(vue.jauges.map((j) => [j.titre, j.texte, j.remise]), [
    ["Fenêtre 5 h", "37 % utilisés", "16:51"],
    ["Semaine", "15 % utilisés", "04/01"],
    ["Mois", "7 % utilisés", "29/01"],
  ]);
});

test("la clé dans le .env d'Hermes", () => {
  assert.equal(cleDansEnv("A=1\nOPENCODE_GO_API_KEY=sk-abc\n"), "sk-abc");
  assert.equal(cleDansEnv('export OPENCODE_GO_API_KEY="sk-q"'), "sk-q");
  assert.equal(cleDansEnv("# OPENCODE_GO_API_KEY=sk-off\nOPENCODE_GO_API_KEY=\n"), null);
  assert.equal(cleDansEnv(undefined), null);
});
