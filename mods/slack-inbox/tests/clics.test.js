/**
 * Chaque bouton de l'onglet réagit au clic tout de suite : il change l'état
 * et redessine avec le `cx` du clic, pas avec celui, périmé, du rendu.
 * (Sans cela, ✎, Annuler, Proposer et ↻ attendaient le rendu suivant d'un
 * autre mod — jusqu'à 30 s — et Proposer ne lançait jamais Claude.)
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { clique, contexte, dessine } from "./faux/hote.mjs";

const VUE = process.env.VUE_A_TESTER ?? "../main.js";
const { default: SlackInbox } = await import(VUE);

function vueFermee() {
  const vue = new SlackInbox();
  vue.init({}, contexte("init"));
  vue.ouverte = null;
  vue.propose = null;
  dessine(vue);
  return vue;
}

test("✎ ouvre le champ de réponse et redessine aussitôt", () => {
  const vue = vueFermee();
  const cx = clique("slack-repondre-D1");
  assert.equal(vue.ouverte, "D1");
  assert.ok(cx.notifications > 0, "pas de redessin au clic");
});

test("Annuler ferme le champ et redessine aussitôt", () => {
  const vue = vueFermee();
  clique("slack-repondre-D1");
  dessine(vue);
  const cx = clique("slack-annuler-D1");
  assert.equal(vue.ouverte, null);
  assert.ok(cx.notifications > 0, "pas de redessin au clic");
});

test("✦ Proposer ouvre la carte, affiche « Claude écrit… » et lance Claude", () => {
  const vue = vueFermee();
  const cx = clique("slack-proposer-D1");
  assert.equal(vue.ouverte, "D1");
  assert.equal(vue.etat, "brouillon");
  assert.ok(cx.notifications > 0, "pas de redessin au clic");
  assert.ok(cx.taches.length > 0, "Claude n'a pas été lancé");
});

test("✓ Traité retire la conversation et redessine aussitôt", () => {
  const vue = vueFermee();
  const cx = clique("slack-traite-D1");
  assert.ok(!vue.conversations.some((c) => c.canal === "D1"));
  assert.ok(cx.notifications > 0, "pas de redessin au clic");
});

test("↻ relit Slack et affiche « Lecture… » aussitôt", () => {
  const vue = vueFermee();
  const cx = clique("slack-relire");
  assert.equal(vue.chargement, true);
  assert.ok(cx.notifications > 0, "pas de redessin au clic");
});

test("↗ (dernière cellule de la bande) ouvre Slack avec le cx du clic", () => {
  const vue = vueFermee();
  const cx = clique("slack-ouvrir-D1");
  assert.ok(cx.notifications > 0, "pas de redessin au clic");
  assert.ok(globalThis.__faux.executions.some((e) => e[0] === "open"), "Slack n'a pas été ouvert");
  assert.ok(vue);
});

test("Aa (pied) lance l'ouverture de la fiche de style et redessine aussitôt", () => {
  const vue = vueFermee();
  const cx = clique("slack-fiche");
  assert.equal(vue.ficheEnCours, true);
  assert.ok(cx.notifications > 0, "pas de redessin au clic");
});

test("↻ du résumé relance le résumé depuis la section", () => {
  const vue = vueFermee();
  const cx = clique("slack-resumer");
  assert.equal(vue.resumeEnCours, true);
  assert.ok(cx.notifications > 0, "pas de redessin au clic");
});

test("une proposition de Claude se choisit d'un clic : réaction, réponse courte ou action", async () => {
  const vue = vueFermee();
  vue.ouverte = "D1";
  vue.propositions = {
    lecture: "x", cible: "2", message: "",
    reactions: [{ nom: "eyes", emoji: "👀" }],
    reponses: ["Je regarde"],
    actions: [{ genre: "code", libelle: "Relire", depot: "LokkiApp", dossier: "/d", tache: "t", message: "Je regarde" }],
  };
  for (const id of ["slack-reaction-D1-0", "slack-court-D1-0", "slack-action-D1-0"]) {
    vue.etat = null;
    dessine(vue);
    const cx = clique(id);
    assert.equal(vue.etat, "envoi", id);
    assert.ok(cx.notifications > 0, `${id} : pas de redessin au clic`);
    assert.ok(cx.taches.length > 0, `${id} : rien n'est parti`);
  }
});
