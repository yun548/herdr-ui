import { test } from "node:test";
import assert from "node:assert/strict";

import { pastille } from "../src/pastille.js";

test("rien quand le compte est 0, null, absent ou invalide", () => {
  for (const v of [0, null, undefined, "3", NaN, -1]) {
    assert.equal(pastille({}, v, "working"), null);
    assert.equal(pastille({ vif: true }, v, null), null);
  }
});

test("onglet vif : LED bloquée et compte en alerte", () => {
  assert.deepEqual(pastille({ vif: true }, 4, "done"), { etat: "blocked", compte: 4, vif: true });
});

test("onglet normal : l'état partagé, idle par défaut", () => {
  assert.deepEqual(pastille({}, 2, "working"), { etat: "working", compte: 2, vif: false });
  assert.deepEqual(pastille({}, 2, "done"), { etat: "done", compte: 2, vif: false });
  assert.equal(pastille({}, 2, undefined).etat, "idle");
  assert.equal(pastille({}, 2, "bizarre").etat, "idle");
});
