import { test } from "node:test";
import assert from "node:assert/strict";

import { PANNEAUX, panneauActif, badgeEtat, badgeCompte, badgeAgents, badge } from "../src/rail.js";

const arbre = (active) => ({ id: "root", children: [{ id: "rail" }, { id: "principal", type: "stack", active, children: [] }] });

test("le panneau actif se lit dans le stack principal", () => {
  assert.equal(panneauActif(arbre("ci-body")), "ci-body");
  assert.equal(panneauActif(arbre("comptoir-body")), "comptoir-body");
});

test("par défaut : Agents (stack absent, actif inconnu, arbre vide)", () => {
  assert.equal(panneauActif(arbre("autre")), "agents");
  assert.equal(panneauActif({ id: "root" }), "agents");
  assert.equal(panneauActif(null), "agents");
});

test("badgeEtat : une LED pour blocked / working / done, rien sinon", () => {
  for (const e of ["blocked", "working", "done"]) assert.deepEqual(badgeEtat(e), { type: "led", etat: e });
  for (const e of ["idle", undefined, null, "bizarre"]) assert.equal(badgeEtat(e), null);
});

test("badgeCompte : masqué à 0, absent ou invalide ; 99+ au-delà", () => {
  for (const v of [0, -1, null, undefined, "3", NaN, 0.4]) assert.equal(badgeCompte(v), null);
  assert.deepEqual(badgeCompte(3), { type: "pastille", compte: 3, texte: "3" });
  assert.equal(badgeCompte(100).texte, "99+");
});

test("badgeAgents : l'agent le plus urgent", () => {
  const a = (...s) => s.map((status) => ({ status }));
  assert.equal(badgeAgents(a("idle", "working", "blocked")).etat, "blocked");
  assert.equal(badgeAgents(a("working", "done")).etat, "done");
  assert.equal(badgeAgents(a("idle", "working")).etat, "working");
  assert.equal(badgeAgents(a("idle")), null);
  assert.equal(badgeAgents([]), null);
  assert.equal(badgeAgents(undefined), null);
});

test("badge : aiguille chaque panneau vers sa source", () => {
  const source = { shared: (k) => ({ "ci.etat": "blocked", "comptoir.compte": 2, "tilt.etat": "working" })[k], agents: () => [{ status: "working" }] };
  const [agents, ci, comptoir, tilt] = PANNEAUX;
  assert.deepEqual(badge(tilt, source), { type: "led", etat: "working" });
  assert.equal(badge(tilt, { ...source, shared: () => "idle" }), null);
  assert.deepEqual(badge(agents, source), { type: "led", etat: "working" });
  assert.deepEqual(badge(ci, source), { type: "led", etat: "blocked" });
  assert.equal(badge(comptoir, source).texte, "2");
  assert.equal(badge(comptoir, { ...source, shared: () => 0 }), null);
});
