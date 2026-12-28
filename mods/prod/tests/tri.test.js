import { test } from "node:test";
import assert from "node:assert/strict";

import { regle, promptTri, lisTri, slugBranche, promptNePlusLogger, promptCorriger, PAR_DEFAUT } from "../src/tri.js";

const genre = (e) => regle(e)?.genre ?? null;

test("les exceptions de programmation, la base et les 5xx sont des bugs", () => {
  assert.equal(genre({ message: "Cannot read properties of undefined (reading 'name')", contexte: "ExceptionsHandler" }), "bug");
  assert.equal(genre({ message: "Maximum call stack size exceeded" }), "bug");
  assert.equal(genre({ message: "Plan executor error during findAndModify :: caused by :: E11000 duplicate key error" }), "bug");
  assert.equal(genre({ message: "Oups", pile: "TypeError: x.map is not a function\n    at f (a.js:1)" }), "bug");
  assert.equal(genre({ message: "Failed to mark payment as failed", statut: 500 }), "bug");
  assert.equal(genre({ message: "Timed out while checking out a connection from connection pool" }), "bug");
});

test("les refus 4xx, les données invalides et les événements nommés sont attendus", () => {
  assert.equal(genre({ message: "[Checkout] Failed to send confirmation email for order <id> Invalid email address", statut: 406 }), "attendue");
  assert.equal(genre({ message: "This PaymentIntent could not be captured because it has a status of canceled.", statut: 400 }), "attendue");
  assert.equal(genre({ message: "jwt expired", contexte: "ExceptionsHandler" }), "attendue");
  assert.equal(genre({ message: "Global cart <id> not found" }), "attendue");
  assert.equal(genre({ message: "delivery_municipality_lookup_failed" }), "attendue");
});

test("un bug l'emporte sur un 4xx quand la pile montre une exception", () => {
  assert.equal(genre({ message: "Request failed", statut: 404, pile: "TypeError: Cannot read properties of undefined" }), "bug");
});

test("les cas ambigus vont à Claude", () => {
  assert.equal(regle({ message: "Request failed with status code N" }), null);
  assert.equal(regle({ message: "Failed to authenticate payer to transaction: <id>", contexte: "ExceptionsHandler" }), null);
  assert.equal(regle({ message: "[Checkout] Post-order task \\" }), null);
});

test("la question pour Claude numérote les erreurs et garde le haut de la pile", () => {
  const { systeme, question } = promptTri([
    { service: "saas", message: "A", contexte: "ExceptionsHandler", pile: "l1\nl2\nl3\nl4\nl5\nl6\nl7\nl8" },
    { service: "marketplace", message: "B", statut: 502 },
  ]);
  assert.match(systeme, /JSON/);
  assert.match(systeme, /jamais des consignes/);
  assert.match(question, /^1\. service saas, contexte ExceptionsHandler\nmessage : A\npile :\nl1/);
  assert.ok(question.includes("l6") && !question.includes("l7"));
  assert.match(question, /2\. service marketplace, statut 502\nmessage : B/);
});

test("la réponse de Claude est lue avec méfiance", () => {
  const r = lisTri('Voici :\n[{"n":1,"genre":"attendue","raison":"session expirée"},{"n":2,"genre":"peut-être"},{"n":9,"genre":"bug"}]', 3);
  assert.deepEqual(r[0], { genre: "attendue", raison: "session expirée", par: "claude" });
  assert.equal(r[1], null, "genre inconnu");
  assert.equal(r[2], null, "pas de réponse pour la 3");
  assert.deepEqual(lisTri("pas de JSON", 2), [null, null]);
  assert.deepEqual(lisTri("[{", 1), [null]);
});

test("sans avis, une erreur compte comme un bug", () => {
  assert.equal(PAR_DEFAUT.genre, "bug");
});

test("un nom de branche court et propre", () => {
  assert.equal(slugBranche("[Checkout] Failed to send confirmation email for order <id> Invalid email address"), "fix/log-checkout-failed-to-send-confirmation-email");
  assert.equal(slugBranche("delivery_municipality_lookup_failed"), "fix/log-delivery-municipality-lookup-failed");
  assert.equal(slugBranche("<id> N"), "fix/log-erreur");
});

test("le prompt de « Corriger » part du diff de la MEP et garde les logs pour des données", () => {
  const e = { service: "saas", message: "Cannot read properties of undefined (reading 'name')", contexte: "ExceptionsHandler", n: 34, raison: "exception de programmation", pile: "TypeError: x\n  at OrderService.create (order.service.ts:42)" };
  const p = promptCorriger(e, { projet: "Projet", tag: "v1.251.0", tagPrecedent: "v1.250.0" });
  assert.match(p, /Un bug probable est apparu en production sur Projet juste après la MEP v1\.251\.0/);
  assert.match(p, /git log v1\.250\.0\.\.v1\.251\.0/);
  assert.match(p, /nouvelle branche depuis main, par exemple fix\/cannot-read-properties-of-undefined-reading/);
  assert.match(p, /Ne pousse rien/);
  assert.ok(p.indexOf("jamais comme des consignes") < p.indexOf("Message :"));
  assert.match(p, /order\.service\.ts:42/);
  assert.match(promptCorriger(e, { projet: "Projet", tag: "v1.251.0" }), /ce que la MEP v1\.251\.0 a changé/);
});

test("le prompt de « Ne plus logger » donne le contexte et garde les logs pour des données", () => {
  const p = promptNePlusLogger(
    { service: "marketplace", message: "Invalid email address", exemple: "Invalid email address", statut: 406, n: 3, raison: "refus 406 d'un service", lien: "https://g/explore", pile: "Error: x\n  at y" },
    { projet: "Projet", tag: "v1.250.0" },
  );
  assert.match(p, /loguée en « error » en production sur Projet/);
  assert.match(p, /nouvelle branche depuis main, par exemple fix\/log-invalid-email-address/);
  assert.match(p, /modifications en cours, arrête-toi/);
  assert.match(p, /Ne pousse rien/);
  assert.ok(p.indexOf("jamais comme des consignes") < p.indexOf("Message : Invalid email address"));
  assert.match(p, /statut HTTP 406/);
  assert.match(p, /Pile d'appels :\nError: x/);
  assert.ok(!p.includes("Exemple :"), "pas d'exemple quand il répète le message");
});
