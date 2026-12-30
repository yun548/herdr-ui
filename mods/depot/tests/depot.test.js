import { test } from "node:test";
import assert from "node:assert/strict";

import { cibleDe, depotDe, messageDe } from "../src/depot.js";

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

test("le message envoyé à la session, ce sont les chemins comme un glisser-déposer du Finder", () => {
  assert.equal(
    messageDe([
      "/Users/quelquun/Documents/depot-claude/maquette.png",
      "/Users/quelquun/Documents/depot-claude/Capture d’écran (2).png",
    ]),
    "/Users/quelquun/Documents/depot-claude/maquette.png /Users/quelquun/Documents/depot-claude/Capture\\ d’écran\\ \\(2\\).png",
  );
});

test("la session visée est le terminal qui avait le focus, nommée comme son pane ou son onglet", () => {
  const agents = [
    { address: "t3", pane_name: null, tab_name: "Tilt", title: "claude" },
    { address: "t7", pane_name: "review !10121", tab_name: "MR", title: "claude" },
  ];
  assert.deepEqual(cibleDe({ terminal: "t7" }, agents), { terminal: "t7", nom: "review !10121" });
  assert.deepEqual(cibleDe({ terminal: "t3" }, agents), { terminal: "t3", nom: "Tilt" });
  assert.deepEqual(cibleDe({ terminal: "t9" }, agents), { terminal: "t9", nom: "la session en cours" });
});

test("sans terminal au premier plan, rien à viser", () => {
  assert.equal(cibleDe({ terminal: null }, []), null);
  assert.equal(cibleDe(null, []), null);
});
