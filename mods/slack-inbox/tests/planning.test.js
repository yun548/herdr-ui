import { test } from "node:test";
import assert from "node:assert/strict";

import { aSonder, CHAUD_MS, FROID_MS } from "../src/planning.js";

const maintenant = Date.parse("2026-12-22T12:00:00Z");
const ts = (ms) => String(ms / 1000);
const ids = (r) => r.map((c) => c.id);

test("une conversation active cette semaine est sondée à chaque passage", () => {
  const convs = [{ id: "A" }];
  const etat = { A: { activite: ts(maintenant - 2 * 86_400_000), verifie: maintenant - 60_000 } };
  assert.deepEqual(ids(aSonder(convs, etat, maintenant)), ["A"]);
});

test("une conversation non lue est sondée à chaque passage, même vieille", () => {
  const convs = [{ id: "A" }];
  const etat = { A: { activite: ts(maintenant - 90 * 86_400_000), verifie: maintenant - 60_000, enAttente: true } };
  assert.deepEqual(ids(aSonder(convs, etat, maintenant)), ["A"]);
});

test("une conversation dormante attend son tour de 30 min", () => {
  const convs = [{ id: "A" }, { id: "B" }];
  const vieux = ts(maintenant - CHAUD_MS - 86_400_000);
  const etat = {
    A: { activite: vieux, verifie: maintenant - FROID_MS + 60_000 },
    B: { activite: vieux, verifie: maintenant - FROID_MS - 60_000 },
  };
  assert.deepEqual(ids(aSonder(convs, etat, maintenant)), ["B"]);
});

test("les inconnues passent d'abord, les plus récemment touchées en tête", () => {
  const convs = [{ id: "A", updated: 1 }, { id: "B", updated: 3 }, { id: "C", updated: 2 }];
  assert.deepEqual(ids(aSonder(convs, {}, maintenant)), ["B", "C", "A"]);
});

test("le budget borne le passage : chaudes d'abord, puis les dormantes les plus anciennement vérifiées", () => {
  const vieux = ts(maintenant - CHAUD_MS - 86_400_000);
  const convs = [{ id: "F1" }, { id: "F2" }, { id: "C1" }, { id: "C2" }];
  const etat = {
    F1: { activite: vieux, verifie: maintenant - 2 * FROID_MS },
    F2: { activite: vieux, verifie: maintenant - 5 * FROID_MS },
    C1: { activite: ts(maintenant - 1000), verifie: maintenant - 120_000 },
    C2: { activite: ts(maintenant - 1000), verifie: maintenant - 240_000 },
  };
  assert.deepEqual(ids(aSonder(convs, etat, maintenant, { budget: 3 })), ["C2", "C1", "F2"]);
});
