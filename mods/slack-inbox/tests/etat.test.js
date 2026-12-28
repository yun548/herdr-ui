import { test } from "node:test";
import assert from "node:assert/strict";

import { modeBrouillon, nomAffiche, textePied, voyantConversation } from "../src/etat.js";

const libre = { ouverte: null, etat: null, propose: null };

test("une conversation attend ta réponse par défaut", () => {
  assert.equal(voyantConversation("D1", libre), "blocked");
});

test("Claude écrit : seule la conversation ouverte travaille", () => {
  const s = { ouverte: "D1", etat: "brouillon", propose: null };
  assert.equal(voyantConversation("D1", s), "working");
  assert.equal(voyantConversation("D2", s), "blocked");
});

test("un brouillon prêt à relire passe la conversation ouverte à done, même pendant l'envoi", () => {
  assert.equal(voyantConversation("D1", { ouverte: "D1", etat: null, propose: "Oui" }), "done");
  assert.equal(voyantConversation("D1", { ouverte: "D1", etat: "envoi", propose: "Oui" }), "done");
  assert.equal(voyantConversation("D2", { ouverte: "D1", etat: null, propose: "Oui" }), "blocked");
});

test("ouverte sans brouillon de Claude : toujours en attente", () => {
  assert.equal(voyantConversation("D1", { ouverte: "D1", etat: null, propose: null }), "blocked");
});

test("le mode du champ : écrit, prêt ou ma réponse", () => {
  assert.equal(modeBrouillon({ etat: "brouillon", propose: null }), "ecrit");
  assert.equal(modeBrouillon({ etat: null, propose: "x" }), "pret");
  assert.equal(modeBrouillon({ etat: null, propose: null }), "mien");
});

test("le pied compte les conversations et les canaux distincts du résumé", () => {
  const resume = { sujets: [{ canal: "#dev" }, { canal: "#tech" }, { canal: "#dev" }] };
  assert.equal(textePied([{}, {}, {}], resume), "3 à répondre · 2 canaux");
  assert.equal(textePied([{}], { sujets: [{ canal: "#dev" }] }), "1 à répondre · 1 canal");
});

test("le pied sans résumé ni conversation", () => {
  assert.equal(textePied([], null), "Rien à répondre");
  assert.equal(textePied(null, { sujets: [] }), "Rien à répondre");
  assert.equal(textePied([{}], null), "1 à répondre");
});

test("le préfixe des canaux privés disparaît", () => {
  assert.equal(nomAffiche("🔒 #equipe"), "equipe");
  assert.equal(nomAffiche("Camille"), "Camille");
});
