import { test } from "node:test";
import assert from "node:assert/strict";

import { planEveil } from "../src/eveil.js";

const mod = (id, nom = id) => ({ id, type: "block", content: { mod: nom } });

/** La mise en page pilotage, réduite à ses stacks. */
const pilotage = (principal, droite) => ({
  id: "root", type: "row", children: [
    mod("rail"),
    { id: "principal", type: "stack", active: principal, children: [
      { id: "agents", type: "row", children: [
        mod("tree", "sheet-tree"),
        { id: "panel", type: "column", hidden: true, children: [
          { id: "panel-body", type: "stack", active: "files", children: [mod("files"), mod("changes")] },
        ] },
        { id: "pipelines", type: "column", children: [
          mod("droite-onglets", "onglets"),
          { id: "droite-corps", type: "stack", active: droite, children: [
            mod("pipelines-body", "pipelines"), mod("slack-body", "slack-inbox"), mod("prod-body", "prod"),
          ] },
        ] },
      ] },
      mod("ci-body", "ci"),
      mod("comptoir-body", "comptoir"),
    ] },
  ],
});

const sel = (stack, child) => ({ stack, child });

test("sur Agents : la colonne de droite, puis les panneaux du rail, puis retour", () => {
  assert.deepEqual(planEveil(pilotage("agents", "pipelines-body")), [
    sel("droite-corps", "slack-body"),
    sel("droite-corps", "prod-body"),
    sel("droite-corps", "pipelines-body"),
    sel("principal", "ci-body"),
    sel("principal", "comptoir-body"),
    sel("principal", "agents"),
  ]);
});

test("sur CI : passe par Agents pour réveiller la colonne de droite, puis revient sur CI", () => {
  assert.deepEqual(planEveil(pilotage("ci-body", "slack-body")), [
    sel("principal", "agents"),
    sel("droite-corps", "pipelines-body"),
    sel("droite-corps", "prod-body"),
    sel("droite-corps", "slack-body"),
    sel("principal", "comptoir-body"),
    sel("principal", "ci-body"),
  ]);
});

test("ignore les blocs cachés et les stacks sans mod", () => {
  const arbre = { id: "root", type: "row", children: [
    { id: "s", type: "stack", active: "a", children: [mod("a"), { id: "vide", type: "row", children: [] }, { ...mod("b"), hidden: true }] },
  ] };
  assert.deepEqual(planEveil(arbre), []);
});

test("sans actif connu, le premier enfant est celui qu'on retrouve", () => {
  const arbre = { id: "s", type: "stack", active: "inconnu", children: [mod("a"), mod("b")] };
  assert.deepEqual(planEveil(arbre), [sel("s", "b"), sel("s", "a")]);
});

test("arbre absent ou invalide : rien à faire", () => {
  assert.deepEqual(planEveil(null), []);
  assert.deepEqual(planEveil({}), []);
  assert.deepEqual(planEveil({ id: "s", type: "stack", children: [] }), []);
});
