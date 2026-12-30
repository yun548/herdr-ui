import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ageCourt, chiffres, comptes, depuisIso, estImportantePasPrise, filtre, formatDelai, lundi, parSemaine,
  personnes, promptDemande, semaineIso, trie,
} from "../src/demandes.js";
import { lisPage } from "../src/notion.js";
import { ouvertes34, page, personne } from "./fixtures.js";

const ouvertes = ouvertes34().map(lisPage);
const MAINTENANT = Date.UTC(2026, 11, 30, 10, 0);

test("fixture du 30/12 : 34 ouvertes par statut", () => {
  const c = chiffres(ouvertes, [], MAINTENANT);
  assert.equal(c.ouvertes, 34);
  assert.equal(c.sandbox, 14);
  assert.equal(c.enCours, 4);
  assert.deepEqual(c.parStatut.map((s) => s.n), [14, 2, 14, 4]);
});

test("fixture du 30/12 : importantes pas prises #534 (urgente), #538, #512", () => {
  const c = chiffres(ouvertes, [], MAINTENANT);
  assert.deepEqual(c.importantes.map((d) => d.id), [534, 512, 538]); // critique d'abord, puis la plus ancienne (#512 avant #538)
  assert.equal(c.importantes[0].urgent, true);
  assert.equal(c.importantes.length, ouvertes.filter(estImportantePasPrise).length);
});

test("fixture du 30/12 : par type Other 14, Technical Question 13, Devops 5, Database Update 2", () => {
  const c = chiffres(ouvertes, [], MAINTENANT);
  assert.deepEqual(c.parType, [
    { libelle: "Autre", n: 14 },
    { libelle: "Question technique", n: 13 },
    { libelle: "Devops", n: 5 },
    { libelle: "Mise à jour de base", n: 2 },
  ]);
});

test("une critique hors Sandbox n'est pas « pas prise »", () => {
  const d = lisPage(page({ id: 1, statut: "progress", prio: "critique" }));
  assert.equal(estImportantePasPrise(d), false);
});

test("tri : priorité puis ancienneté", () => {
  const l = [
    page({ id: 1, statut: "sandbox", prio: "low", cree: "2026-11-01T00:00:00Z" }),
    page({ id: 2, statut: "sandbox", prio: "critique", cree: "2026-12-20T00:00:00Z" }),
    page({ id: 3, statut: "sandbox", prio: "critique", cree: "2026-12-01T00:00:00Z" }),
    page({ id: 4, statut: "sandbox", prio: "important", cree: "2026-12-10T00:00:00Z" }),
    page({ id: 5, statut: "sandbox", prio: "nonprio", cree: "2026-10-01T00:00:00Z" }),
  ].map(lisPage);
  assert.deepEqual(trie(l).map((d) => d.id), [3, 2, 4, 1, 5]);
});

test("affectation : toutes, moi, non affectées, une personne", () => {
  const moi = "alice@exemple.com";
  const toutes = filtre(ouvertes, { mode: "toutes" }, moi);
  const m = filtre(ouvertes, { mode: "moi" }, moi);
  const non = filtre(ouvertes, { mode: "non" }, moi);
  const bob = filtre(ouvertes, { mode: "personne", cle: "bob@exemple.com" }, moi);
  assert.equal(toutes.length, 34);
  assert.ok(m.length > 0 && m.every((d) => d.assignes.some((p) => p.email === moi)));
  assert.ok(non.length > 0 && non.every((d) => d.assignes.length === 0));
  assert.ok(bob.every((d) => d.assignes.some((p) => p.email === "bob@exemple.com")));
  const c = comptes(ouvertes, moi);
  assert.deepEqual([c.toutes, c.moi, c.non], [34, m.length, non.length]);
});

test("« moi » : sans moi la puce n'a pas de compte ; sans email on compare le nom", () => {
  assert.equal(comptes(ouvertes, null).moi, 0);
  assert.equal(filtre(ouvertes, { mode: "moi" }, null).length, 0);
  const sansEmail = lisPage(page({ id: 9, statut: "sandbox", assignes: [personne("Alice Martin", undefined)] }));
  assert.equal(filtre([sansEmail], { mode: "moi" }, "alice martin").length, 1);
  assert.equal(filtre([sansEmail], { mode: "moi" }, "alice@exemple.com").length, 0);
});

test("personnes : une puce par personne affectée, comptée, la plus chargée d'abord", () => {
  const p = personnes(ouvertes);
  assert.deepEqual(p.map((x) => x.prenom).sort(), ["Alice", "Bob"]);
  assert.ok(p[0].n >= p[1].n);
  assert.equal(p.reduce((s, x) => s + x.n, 0), ouvertes.reduce((s, d) => s + d.assignes.length, 0));
});

test("le filtre s'applique aux chiffres", () => {
  const non = filtre(ouvertes, { mode: "non" });
  const c = chiffres(non, [], MAINTENANT);
  assert.equal(c.ouvertes, non.length);
  assert.ok(c.ouvertes < 34);
});

test("délais : moyenne des demandes créées sur les 4 dernières semaines seulement", () => {
  const r = [
    page({ id: 1, statut: "done", prise: 2, resolution: 10, cree: "2026-12-20T00:00:00Z" }),
    page({ id: 2, statut: "done", prise: 4, resolution: null, cree: "2026-12-10T00:00:00Z" }),
    page({ id: 3, statut: "done", prise: 100, resolution: 100, cree: "2026-10-30T00:00:00Z" }),
    page({ id: 4, statut: "sandbox", prise: null, resolution: null, cree: "2026-12-28T00:00:00Z" }),
  ].map(lisPage);
  const c = chiffres([], r, MAINTENANT);
  assert.equal(c.delaiPrise, 3);
  assert.equal(c.delaiResolution, 10);
  assert.equal(chiffres([], [], MAINTENANT).delaiPrise, null);
});

test("semaines ISO : lundi, numéro, bascule d'année", () => {
  assert.equal(new Date(lundi(MAINTENANT)).toISOString(), "2026-12-28T00:00:00.000Z");
  assert.deepEqual(semaineIso(MAINTENANT), { annee: 2026, semaine: 53 });
  assert.deepEqual(semaineIso(Date.UTC(2027, 0, 4)), { annee: 2027, semaine: 1 });
  assert.deepEqual(semaineIso(Date.UTC(2026, 0, 1)), { annee: 2026, semaine: 1 });
  assert.deepEqual(semaineIso(Date.UTC(2025, 11, 29)), { annee: 2026, semaine: 1 });
  assert.equal(depuisIso(MAINTENANT), "2026-10-19T00:00:00.000Z");
});

test("parSemaine : 11 semaines, créées et déjà closes", () => {
  const r = [
    page({ id: 1, statut: "done", cree: "2026-12-29T08:00:00Z" }),
    page({ id: 2, statut: "sandbox", cree: "2026-12-30T08:00:00Z" }),
    page({ id: 3, statut: "rejected", cree: "2026-12-22T08:00:00Z" }),
    page({ id: 4, statut: "sandbox", cree: "2026-10-20T08:00:00Z" }),
    page({ id: 5, statut: "sandbox", cree: "2026-10-10T08:00:00Z" }),
  ].map(lisPage);
  const s = parSemaine(r, MAINTENANT);
  assert.equal(s.length, 11);
  assert.equal(s[10].creees, 2);
  assert.equal(s[10].closes, 1);
  assert.equal(s[9].creees, 1);
  assert.equal(s[9].closes, 1);
  assert.equal(s[0].creees, 1);
  assert.equal(s.reduce((n, x) => n + x.creees, 0), 4);
});

test("âge et délais lisibles", () => {
  assert.equal(ageCourt({ cree: MAINTENANT - 5 * 3_600_000 }, MAINTENANT), "5 h");
  assert.equal(ageCourt({ cree: MAINTENANT - 6 * 86_400_000 }, MAINTENANT), "6 j");
  assert.equal(ageCourt({ cree: null }, MAINTENANT), "");
  assert.equal(formatDelai(null), "—");
  assert.equal(formatDelai(7.54), "7,5 h");
  assert.equal(formatDelai(20), "2,5 j");
});

test("prompt Claude : n°, titre, type, priorité, demandeur, description, liens, garde-fou", () => {
  const d = lisPage(page({ id: 534, titre: "Export cassé", statut: "sandbox", prio: "critique", type: "Technical Question", urgent: true, description: "Le CSV est vide", slack: "https://slack.exemple/p1" }));
  const p = promptDemande(d);
  for (const x of ["#534", "Export cassé", "Question technique", "Critique", "urgente", "Camille Durand", "camille@exemple.com", "Le CSV est vide", "https://www.notion.so/Demande-534", "https://slack.exemple/p1", "sans mon accord"]) {
    assert.ok(p.includes(x), x);
  }
  assert.ok(!promptDemande(lisPage(page({ id: 1, statut: "ack" }))).includes("Fil Slack"));
});

test("personnes : une personne sans nom ni email s'appelle « Inconnu », pas son identifiant", async () => {
  const { personnes } = await import("../src/demandes.js");
  const [p] = personnes([{ assignes: [{ id: "025134c4-e062", nom: "", email: null }] }]);
  assert.equal(p.nom, "Inconnu");
  assert.equal(p.prenom, "Inconnu");
});

test("estATraiter : « vue pas priorisée » reste ouverte mais sort de la liste « À traiter »", async () => {
  const { estATraiter, estOuverte } = await import("../src/demandes.js");
  assert.equal(estATraiter({ statut: "ack" }), false);
  assert.equal(estOuverte({ statut: "ack" }), true);
  for (const statut of ["sandbox", "info", "progress"]) assert.equal(estATraiter({ statut }), true);
  for (const statut of ["done", "rejected"]) assert.equal(estATraiter({ statut }), false);
});
