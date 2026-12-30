import assert from "node:assert/strict";
import { test } from "node:test";

import { idsOnglets, nomOnglet, trouveSession } from "../src/session.js";

const espaces = [
  { id: "s1", machine: null, tabs: [{ id: "t1", name: "1" }, { id: "t2", name: "Comptoir #512" }] },
  { id: "s2", machine: null, tabs: [{ id: "t3", name: "renommé" }] },
  { id: "m/s3", machine: "serveur", tabs: [{ id: "m/t4", name: "Comptoir #77" }] },
];

test("nomOnglet : « Comptoir #N »", () => {
  assert.equal(nomOnglet(512), "Comptoir #512");
});

test("trouveSession : par l'id retenu, même si l'onglet a été renommé", () => {
  assert.deepEqual(trouveSession(espaces, 600, "t3"), { space: "s2", tab: "t3" });
});

test("trouveSession : par le nom quand l'id retenu n'existe plus ou est inconnu", () => {
  assert.deepEqual(trouveSession(espaces, 512, "disparu"), { space: "s1", tab: "t2" });
  assert.deepEqual(trouveSession(espaces, 512, null), { space: "s1", tab: "t2" });
});

test("trouveSession : onglet fermé → libre ; les autres machines ne comptent pas", () => {
  assert.equal(trouveSession(espaces, 999, null), null);
  assert.equal(trouveSession(espaces, 77, null), null);
  assert.equal(trouveSession(null, 512, null), null);
});

test("idsOnglets : tous les onglets", () => {
  assert.deepEqual([...idsOnglets(espaces)].sort(), ["m/t4", "t1", "t2", "t3"]);
});
