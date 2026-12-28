import { test } from "node:test";
import assert from "node:assert/strict";

import { classe, lisConfig, lisEnv, mrDeUrl, promptTicket, promptTous, raisonCourte, resumeMr } from "../src/tickets.js";

const ticket = (id, state, extra = {}) => ({
  id,
  title: `Ticket ${id}`,
  state,
  mr_iid: 10000 + id,
  mr_url: `https://gitlab.com/groupe/Projet/-/merge_requests/${10000 + id}`,
  url: `https://notion.so/${id}`,
  updated_at: new Date(Date.UTC(2026, 11, id)).toISOString(),
  blocked_reason: null,
  blocked_from: null,
  ...extra,
});

const mr = (iid, status, extra = {}) =>
  resumeMr({ iid, web_url: `https://gitlab.com/groupe/Projet/-/merge_requests/${iid}`, state: "opened", head_pipeline: status ? { status } : null, labels: [], ...extra });

test("lisConfig : tout est facultatif, ~ remplacé", () => {
  assert.deepEqual(lisConfig(null, "/Users/x"), { depot: "/Users/x/Documents/claukki-dashboard", acteur: null, dashboard: null, api: null });
  const c = lisConfig(JSON.stringify({ depot: "~/code/cd/", acteur: " a@b.c ", dashboard: "https://d.exemple.com/" }), "/Users/x");
  assert.equal(c.depot, "/Users/x/code/cd");
  assert.equal(c.acteur, "a@b.c");
  assert.equal(c.dashboard, "https://d.exemple.com");
  assert.throws(() => lisConfig("{", "/h"), /illisible/);
});

test("lisEnv : dernière occurrence, guillemets, commentaires ignorés", () => {
  const env = lisEnv("# commentaire\nA=1\nexport B=\"deux\"\nA=3\n C = 'x y' \nminuscule=non");
  assert.deepEqual(env, { A: "3", B: "deux", C: "x y" });
});

test("mrDeUrl : projet à plusieurs niveaux", () => {
  assert.deepEqual(mrDeUrl("https://gitlab.com/a/b/C/-/merge_requests/12"), { projet: "a/b/C", iid: 12 });
  assert.equal(mrDeUrl("https://gitlab.com/a/b"), null);
  assert.equal(mrDeUrl(null), null);
});

test("raisonCourte : première ligne utile, sans trace technique", () => {
  assert.equal(raisonCourte("iterate : plafond d'étapes atteint (31 étapes)\n[claude-code:unrecognized_model] {\"model\":\"x\"}"), "iterate : plafond d'étapes atteint (31 étapes)");
  assert.equal(raisonCourte("[claude-code:timeout] {}\nci_fix : timeout"), "ci_fix : timeout");
  assert.equal(raisonCourte(null), "");
});

test("resumeMr : garde les labels de statut et repère les conflits", () => {
  const r = resumeMr({ iid: 1, web_url: "u", state: "opened", detailed_merge_status: "conflict", head_pipeline: { status: "failed", web_url: "p" }, labels: ["IN PROGRESS", "TO FIX", "e2e-frontend", "prio::medium"] });
  assert.deepEqual(r, { iid: 1, url: "u", etat: "opened", pipeline: "failed", pipelineUrl: "p", conflit: true, labels: ["IN PROGRESS", "TO FIX"] });
  assert.equal(resumeMr(null), null);
});

test("classe : bloqués, en cours (même en CI rouge), en test ; done ignoré", () => {
  const tickets = [
    ticket(1, "blocked", { blocked_reason: "CI : pipeline rouge après 3 tentative(s)", blocked_from: "ci_check" }),
    ticket(2, "blocked"),
    ticket(3, "pushed"),
    ticket(4, "pushed"),
    ticket(5, "ci_fixing"),
    ticket(6, "to_test"),
    ticket(7, "implementing", { mr_iid: null, mr_url: null }),
    ticket(8, "done"),
    ticket(9, "recette"),
  ];
  const mrs = { 10003: mr(10003, "failed"), 10004: mr(10004, "running"), 10005: mr(10005, "failed"), 10009: mr(10009, "failed") };
  const c = classe(tickets, mrs);
  assert.deepEqual(c.bloques.map((t) => t.id), [2, 1], "les plus récents d'abord");
  assert.deepEqual(c.enCours.map((t) => t.id), [9, 7, 5, 4, 3], "un pipeline rouge pendant le contrôle CI reste en cours");
  assert.deepEqual(c.enTest.map((t) => t.id), [6]);
  assert.equal(c.compte, 2, "seuls les bloqués comptent");
  assert.equal(c.bloques[1].raisonCourte, "CI : pipeline rouge après 3 tentative(s)");
  assert.equal(c.bloques[1].etape, "ci_check");
  assert.equal(c.enCours[2].mr.pipeline, "failed");
  assert.equal(c.enCours[1].mr, null);
});

test("classe : MR retrouvée par l'URL quand mr_iid manque", () => {
  const c = classe([ticket(1, "pushed", { mr_iid: null })], { 10001: mr(10001, "failed") });
  assert.equal(c.enCours[0].mrIid, 10001);
  assert.equal(c.enCours[0].mr.pipeline, "failed");
});

test("promptTicket : nomme le skill, le ticket, la MR, l'acteur", () => {
  const t = classe([ticket(1, "blocked", { blocked_reason: "iterate : plafond\n[claude-code:x] {}", blocked_from: "iterating" })], { 10001: mr(10001, "failed", { has_conflicts: true, labels: ["TO FIX"] }) }).bloques[0];
  const p = promptTicket(t, "moi@exemple.com");
  assert.match(p, /skill claukki-tickets-bloques/);
  assert.match(p, /#1 « Ticket 1 »/);
  assert.match(p, /étape iterating : « iterate : plafond »/);
  assert.match(p, /MR !10001, pipeline de tête failed, en conflit avec master, labels TO FIX/);
  assert.match(p, /Raison complète :\niterate : plafond\n\[claude-code:x\]/);
  assert.match(p, /X-Claukki-Actor : moi@exemple\.com/);
  assert.match(p, /restart, unblock/);
});

test("promptTicket : sans acteur, demander ; raison d'une ligne pas répétée", () => {
  const t = classe([ticket(1, "blocked", { blocked_reason: "ci_fix : timeout" })]).bloques[0];
  const p = promptTicket(t, null);
  assert.match(p, /Demande-moi quelle identité/);
  assert.doesNotMatch(p, /Raison complète/);
});

test("promptTous : seulement les bloqués, lots de 6", () => {
  const c = classe([ticket(1, "blocked"), ticket(3, "pushed")], { 10003: mr(10003, "failed") });
  const p = promptTous(c, null);
  assert.match(p, /Bloqués \(1\) :\n- #1/);
  assert.doesNotMatch(p, /#3/, "un ticket en CI rouge est laissé à Claukki");
  assert.match(p, /lots de 6/);
});
