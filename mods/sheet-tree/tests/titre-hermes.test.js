import { test } from "node:test";
import assert from "node:assert/strict";
import { titleFromScreen } from "../titre-hermes.js";

const bar = "──────────────────────────────────────────\n ☤ GLM-5.3 · 8% · ◎ 94% · ● live 29m";

test("titleFromScreen : le titre au bout de la règle au-dessus de l'invite", () => {
  const screen = `réponse\n─ 2m47s · read 4 files · 3:11 PM\n──────────── Corriger et tester la config modèles Hermes ─\n❯ suite  Tab\n${bar}`;
  assert.equal(titleFromScreen(screen), "Corriger et tester la config modèles Hermes");
});

test("titleFromScreen : pendant un tour, le titre suit le spinner", () => {
  const screen = `x\n── ⠼ Working… · 3m ──────── Vérifier que deepseek est appelé ─\n↳ ❯ type to redirect this turn\n${bar}`;
  assert.equal(titleFromScreen(screen), "Vérifier que deepseek est appelé");
});

test("titleFromScreen : règle nue sous l'invite → pas de titre", () => {
  assert.equal(titleFromScreen(`x\n──────────────────────────\n❯ \n${bar}`), "");
});

test("titleFromScreen : tour sans titre visible → on ne tranche pas", () => {
  assert.equal(titleFromScreen(`x\n── ⠦ 💻 /Users/jordi/.hermes/tools/python...\n☤ ❯ type to redirect\n${bar}`), null);
  assert.equal(titleFromScreen(""), null);
});

test("titleFromScreen : une règle titrée loin dans le fil ne compte pas", () => {
  const old = "──────────── Vieux titre ─\n" + "ligne\n".repeat(20);
  assert.equal(titleFromScreen(old + `── ⠦ Working… · 3m ──────\n❯ type\n${bar}`), null);
});
