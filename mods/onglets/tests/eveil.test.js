import { test } from "node:test";
import assert from "node:assert/strict";

import { aEveiller } from "../src/eveil.js";

const onglets = [{ id: "pipelines-body" }, { id: "slack-body" }, { id: "prod-body" }];

test("montre chaque onglet caché une fois, puis revient à l'onglet affiché", () => {
  assert.deepEqual(aEveiller(onglets, "slack-body"), ["pipelines-body", "prod-body", "slack-body"]);
  assert.deepEqual(aEveiller(onglets, "pipelines-body"), ["slack-body", "prod-body", "pipelines-body"]);
});

test("sans actif connu, revient au premier onglet", () => {
  assert.deepEqual(aEveiller(onglets, undefined), ["slack-body", "prod-body", "pipelines-body"]);
  assert.deepEqual(aEveiller(onglets, "inconnu"), ["slack-body", "prod-body", "pipelines-body"]);
});

test("rien à faire avec un seul onglet ou aucun", () => {
  assert.deepEqual(aEveiller([{ id: "a" }], "a"), []);
  assert.deepEqual(aEveiller([], null), []);
});
