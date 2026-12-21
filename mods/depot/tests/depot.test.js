import { test } from "node:test";
import assert from "node:assert/strict";

import { depotDe } from "../src/depot.js";

const DOSSIER = "/Users/quelquun/Documents/depot-claude";

test("le dépôt garde le nom du fichier choisi", () => {
  assert.equal(
    depotDe("/Users/quelquun/Desktop/maquette.png", DOSSIER),
    "/Users/quelquun/Documents/depot-claude/maquette.png",
  );
});

test("les espaces et les accents d'un nom de capture d'écran passent tels quels", () => {
  assert.equal(
    depotDe("/Users/quelquun/Desktop/Capture d’écran 2026-12-21 à 14.33.04.png", DOSSIER),
    "/Users/quelquun/Documents/depot-claude/Capture d’écran 2026-12-21 à 14.33.04.png",
  );
});

test("un chemin qui finit par une barre n'est pas un fichier", () => {
  assert.equal(depotDe("/Users/quelquun/Desktop/", DOSSIER), null);
  assert.equal(depotDe("", DOSSIER), null);
});
