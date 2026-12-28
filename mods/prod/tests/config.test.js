import { test } from "node:test";
import assert from "node:assert/strict";

import { lisConfig } from "../src/config.js";

const ok = {
  grafana: "https://grafana.exemple.com",
  loki: "loki-prod",
  projets: [
    {
      gitlab: "groupe/projet",
      services: [{ nom: "saas", app: "api-saas" }],
    },
  ],
};

test("une config complète, job de fin par défaut", () => {
  const c = lisConfig(JSON.stringify(ok));
  assert.equal(c.grafana, "https://grafana.exemple.com");
  assert.equal(c.loki, "loki-prod");
  assert.equal(c.projets[0].jobFin, "notify:deployment:prod:end");
  assert.deepEqual(c.projets[0].services, [{ nom: "saas", app: "api-saas" }]);
});

test("le dépôt : ~/Documents/<projet> par défaut, ~ remplacé", () => {
  assert.equal(lisConfig(JSON.stringify(ok), "/Users/moi").projets[0].depot, "/Users/moi/Documents/projet");
  const autre = { ...ok, projets: [{ ...ok.projets[0], depot: "~/code/projet/" }] };
  assert.equal(lisConfig(JSON.stringify(autre), "/Users/moi").projets[0].depot, "/Users/moi/code/projet");
});

test("le / final de l'URL Grafana est retiré", () => {
  assert.equal(lisConfig(JSON.stringify({ ...ok, grafana: "https://g.exemple.com/" })).grafana, "https://g.exemple.com");
});

test("une config absente ou invalide dit quoi corriger", () => {
  assert.throws(() => lisConfig(null), /prod\.json/);
  assert.throws(() => lisConfig("{"), /prod\.json/);
  assert.throws(() => lisConfig(JSON.stringify({ ...ok, grafana: "" })), /grafana/);
  assert.throws(() => lisConfig(JSON.stringify({ ...ok, loki: "" })), /loki/);
  assert.throws(() => lisConfig(JSON.stringify({ ...ok, projets: [] })), /projets/);
  assert.throws(
    () => lisConfig(JSON.stringify({ ...ok, projets: [{ gitlab: "g/p", services: [] }] })),
    /services/,
  );
  assert.throws(
    () => lisConfig(JSON.stringify({ ...ok, projets: [{ gitlab: "g/p", services: [{ nom: "x" }] }] })),
    /app/,
  );
});
