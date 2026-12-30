import assert from "node:assert/strict";
import { test } from "node:test";

import { lisConfig, lisDemandeur, lisPage, requeteOuvertes, requeteRecentes } from "../src/notion.js";
import { page, personne } from "./fixtures.js";

test("lisPage lit toutes les propriétés d'une page réelle", () => {
  const d = lisPage(
    page({
      id: 534,
      titre: "Export des factures cassé",
      statut: "sandbox",
      prio: "critique",
      type: "Technical Question",
      assignes: [personne("Alice Martin", "alice@exemple.com")],
      demandeur: "Camille Durand - camille@exemple.com",
      description: "Le CSV est vide",
      urgent: true,
      slack: "https://lokki.slack.com/archives/C1/p123",
      prise: 3.5,
      resolution: 20,
    }),
  );
  assert.equal(d.id, 534);
  assert.equal(d.titre, "Export des factures cassé");
  assert.equal(d.statut, "sandbox");
  assert.equal(d.statutLibelle, "Sandbox");
  assert.equal(d.priorite, "critique");
  assert.equal(d.prioriteLibelle, "Critique");
  assert.equal(d.typeLibelle, "Question technique");
  assert.deepEqual(d.assignes, [{ id: "u-Alice Martin", nom: "Alice Martin", email: "alice@exemple.com" }]);
  assert.equal(d.demandeur, "Camille Durand");
  assert.equal(d.demandeurEmail, "camille@exemple.com");
  assert.equal(d.demandeurPrenom, "Camille");
  assert.equal(d.urgent, true);
  assert.equal(d.slack, "https://lokki.slack.com/archives/C1/p123");
  assert.equal(d.delaiPrise, 3.5);
  assert.equal(d.delaiResolution, 20);
  assert.equal(d.cree, Date.parse("2026-12-01T09:00:00.000Z"));
  assert.equal(d.url, "https://www.notion.so/Demande-534");
});

test("lisPage : les libellés sans émoji, pour tous les statuts et priorités", () => {
  const st = { sandbox: "Sandbox", info: "Besoin d'infos", ack: "Vue pas priorisée", progress: "En cours", done: "Terminée", rejected: "Rejetée" };
  for (const [k, l] of Object.entries(st)) assert.equal(lisPage(page({ id: 1, statut: k })).statutLibelle, l, k);
  const pr = { critique: "Critique", important: "Important", medium: "Medium", low: "Low", triage: "Triage", nonprio: "Non priorisé" };
  for (const [k, l] of Object.entries(pr)) {
    const d = lisPage(page({ id: 1, statut: "sandbox", prio: k }));
    assert.equal(d.priorite, k);
    assert.equal(d.prioriteLibelle, l);
  }
});

test("lisPage : les types en français court, et un type absent", () => {
  const types = { "Database Update": "Mise à jour de base", "Functional Documentation": "Doc fonctionnelle", Other: "Autre", Devops: "Devops", "Code Promo": "Code promo", "Amélioration Comptoir": "Amélioration Comptoir" };
  for (const [t, l] of Object.entries(types)) assert.equal(lisPage(page({ id: 1, statut: "sandbox", type: t })).typeLibelle, l);
  const sans = lisPage(page({ id: 1, statut: "sandbox", type: null }));
  assert.equal(sans.type, null);
  assert.equal(sans.typeLibelle, "Sans type");
});

test("lisPage : propriétés vides ou intégration sans email", () => {
  const d = lisPage(page({ id: 7, statut: "ack", demandeur: "", assignes: [personne("Dana", undefined)], prise: null }));
  assert.equal(d.demandeur, "");
  assert.equal(d.demandeurPrenom, "");
  assert.equal(d.slack, null);
  assert.equal(d.delaiPrise, null);
  assert.equal(d.assignes[0].email, null);
  assert.equal(lisPage({}), null);
});

test("lisDemandeur : « Prénom Nom - email »", () => {
  assert.deepEqual(lisDemandeur("Jean-Paul Martin - jp@exemple.com"), { nom: "Jean-Paul Martin", email: "jp@exemple.com", prenom: "Jean-Paul" });
  assert.deepEqual(lisDemandeur("Sans Email"), { nom: "Sans Email", email: null, prenom: "Sans" });
});

test("requêtes : les ouvertes excluent Done et Rejected, les récentes filtrent la création", () => {
  const o = requeteOuvertes();
  assert.equal(o.page_size, 100);
  assert.deepEqual(o.filter.and.map((f) => f.status.does_not_equal), ["✅ 3 - Done", "🙅🏻‍♂️ 4 - Rejected"]);
  const r = requeteRecentes("2026-10-19T00:00:00.000Z");
  assert.deepEqual(r.filter, { timestamp: "created_time", created_time: { on_or_after: "2026-10-19T00:00:00.000Z" } });
});

test("lisConfig : défauts, ~ développé, JSON cassé", () => {
  const c = lisConfig(null, "/home/x");
  assert.equal(c.base, "2b6686f6af8c80e086b3c4c8383ec272");
  assert.equal(c.depot, "/home/x/Documents/LokkiApp");
  assert.equal(c.moi, null);
  const d = lisConfig('{"base":"abc","moi":"a@b.c","depot":"/srv/app/"}', "/home/x");
  assert.deepEqual(d, { base: "abc", moi: "a@b.c", depot: "/srv/app" });
  assert.equal(lisConfig("{pas du json", "/h").base, c.base);
});
