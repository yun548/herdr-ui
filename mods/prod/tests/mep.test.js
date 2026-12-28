import { test } from "node:test";
import assert from "node:assert/strict";

import { finDeMep, fenetresReference, HEURE, JOUR } from "../src/mep.js";

const JOB = "notify:deployment:prod:end";

test("la MEP finit avec le job de fin réussi", () => {
  const jobs = [
    { name: "deploy:api:prod", status: "success", finished_at: "2026-12-28T09:30:00.000Z" },
    { name: JOB, status: "success", finished_at: "2026-12-28T09:39:21.876Z" },
  ];
  assert.equal(finDeMep(jobs, JOB), Date.parse("2026-12-28T09:39:21.876Z"));
});

test("pas de MEP sans job de fin, ou s'il n'a pas réussi", () => {
  assert.equal(finDeMep([{ name: "lint", status: "success", finished_at: "2026-12-28T09:00:00Z" }], JOB), null);
  assert.equal(finDeMep([{ name: JOB, status: "failed", finished_at: "2026-12-28T09:00:00Z" }], JOB), null);
  assert.equal(finDeMep([{ name: JOB, status: "running", finished_at: null }], JOB), null);
  assert.equal(finDeMep(null, JOB), null);
});

test("un job relancé : la dernière réussite compte", () => {
  const jobs = [
    { name: JOB, status: "success", finished_at: "2026-12-28T09:00:00Z" },
    { name: JOB, status: "success", finished_at: "2026-12-28T10:00:00Z" },
  ];
  assert.equal(finDeMep(jobs, JOB), Date.parse("2026-12-28T10:00:00Z"));
});

const T = Date.parse("2026-12-28T10:00:00Z");
const min = 60_000;

test("références d'une MEP isolée : heure avant, J-7, l'heure après les 5 MEP précédentes", () => {
  const precedentes = [1, 2, 3, 4, 5, 6].map((j) => T - j * JOUR);
  const f = fenetresReference(T, [T, ...precedentes]);
  assert.deepEqual(f.find((x) => x.nom === "avant"), { nom: "avant", debut: T - HEURE, fin: T });
  assert.deepEqual(f.find((x) => x.nom === "j7"), { nom: "j7", debut: T - 7 * JOUR, fin: T - 7 * JOUR + HEURE });
  const apres = f.filter((x) => x.nom.startsWith("mep"));
  assert.equal(apres.length, 5);
  assert.deepEqual(apres[0], { nom: "mep1", debut: T - JOUR, fin: T - JOUR + HEURE });
  assert.equal(apres.at(-1).debut, T - 5 * JOUR);
});

test("un correctif 20 min après une MEP : l'heure avant s'arrête à cette MEP, qui ne sert pas de référence", () => {
  const mep = T - 20 * min;
  const f = fenetresReference(T, [T, mep, T - JOUR]);
  assert.deepEqual(f.find((x) => x.nom === "avant"), { nom: "avant", debut: T - HEURE, fin: mep });
  const apres = f.filter((x) => x.nom.startsWith("mep"));
  assert.deepEqual(apres, [{ nom: "mep1", debut: T - JOUR, fin: T - JOUR + HEURE }]);
});

test("deux MEP dans l'heure d'avant : l'heure avant s'arrête à la plus ancienne", () => {
  const f = fenetresReference(T, [T, T - 10 * min, T - 40 * min]);
  assert.deepEqual(f.find((x) => x.nom === "avant"), { nom: "avant", debut: T - HEURE, fin: T - 40 * min });
});

test("l'heure après une MEP précédente est coupée à la MEP suivante", () => {
  const a = T - 3 * HEURE;
  const b = a + 30 * min;
  const f = fenetresReference(T, [T, b, a]);
  const apres = f.filter((x) => x.nom.startsWith("mep"));
  assert.deepEqual(apres, [
    { nom: "mep1", debut: b, fin: b + HEURE },
    { nom: "mep2", debut: a, fin: b },
  ]);
});

test("l'ordre des MEP données ne compte pas, et la MEP courante n'est pas sa propre référence", () => {
  const f = fenetresReference(T, [T - JOUR, T, T - 2 * JOUR]);
  assert.deepEqual(f.filter((x) => x.nom.startsWith("mep")).map((x) => x.debut), [T - JOUR, T - 2 * JOUR]);
});
