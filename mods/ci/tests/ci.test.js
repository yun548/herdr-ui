import { test } from "node:test";
import assert from "node:assert/strict";

import { affichage, agrege, dedoublonne, depotDe, duree, etatPartage, filtreMoi, lisConfig, masterRecent, mediane, nomGroupe, normalise, percentile, promptJob, resumeProjet, resumeQarth, tauxReussite, tranches, verdict, verdictMoi } from "../src/ci.js";

const noeud = (iid, status, ref, extra = {}) => ({
  iid, status, ref, source: "push", duration: 600, createdAt: new Date(Date.UTC(2026, 11, 1, 0, iid)).toISOString(), mergeRequest: null, jobs: { nodes: [] }, ...extra,
});
const mr = (iid) => ({ iid, title: `MR ${iid}`, author: { name: "A" } });
const job = (name, extra = {}) => ({ name, stage: { name: "test" }, allowFailure: false, retried: false, ...extra });

test("nomGroupe regroupe les shards", () => {
  assert.equal(nomGroupe("test:e2e:frontend 3/4"), "test:e2e:frontend (shards)");
  assert.equal(nomGroupe("build:frontend:preview"), "build:frontend:preview");
  assert.equal(nomGroupe("lint 10/12"), "lint (shards)");
});

test("lisConfig : pipelines.json, surchargé par ci.json, ~ remplacé", () => {
  const p = JSON.stringify({ projets: ["a/b", "a/c"], depots: "~/Documents" });
  assert.deepEqual(lisConfig(p, null, "/Users/x"), { projets: ["a/b", "a/c"], depots: "/Users/x/Documents", periode: 7, qarth: null, moi: null });
  const c = JSON.stringify({ projets: ["z/y"], periode: 14, qarth: { url: "https://q.exemple.com/", org: "lokki" } });
  const r = lisConfig(p, c, "/Users/x");
  assert.deepEqual(r.projets, ["z/y"]);
  assert.equal(r.periode, 14);
  assert.deepEqual(r.qarth, { url: "https://q.exemple.com", org: "lokki" });
  assert.equal(lisConfig(null, JSON.stringify({ periode: 5, qarth: { url: "x" } }), "/h").qarth, null);
  assert.equal(lisConfig(null, JSON.stringify({ periode: 5 }), "/h").periode, 7);
  assert.throws(() => lisConfig("{", null, "/h"), /illisible/);
  assert.equal(lisConfig(null, JSON.stringify({ moi: " jordi42 " }), "/h").moi, "jordi42");
  assert.equal(lisConfig(null, JSON.stringify({ moi: 3 }), "/h").moi, null);
});

test("normalise écarte les jobs allowFailure et retried", () => {
  const p = normalise(noeud(1, "FAILED", "m", { jobs: { nodes: [job("a"), job("b", { allowFailure: true }), job("c", { retried: true })] } }), "p/x");
  assert.deepEqual(p.jobs.map((j) => j.nom), ["a"]);
});

test("médiane et p95", () => {
  assert.equal(mediane([3, 1, 2]), 2);
  assert.equal(mediane([1, 2, 3, 4]), 2.5);
  assert.equal(mediane([]), null);
  const v = Array.from({ length: 20 }, (_, i) => i + 1);
  assert.equal(percentile(v, 95), 19);
  assert.equal(percentile([5], 95), 5);
});

test("taux de réussite : annulés et manuels hors compte", () => {
  const ps = ["SUCCESS", "SUCCESS", "SUCCESS", "FAILED", "CANCELED", "MANUAL", "RUNNING"].map((s, i) => normalise(noeud(i, s, "m"), "p"));
  assert.equal(tauxReussite(ps), 0.75);
  assert.equal(tauxReussite([]), null);
});

test("durée lisible", () => {
  assert.equal(duree(42), "42 s");
  assert.equal(duree(67 * 60), "67 min");
  assert.equal(duree(4020 + 7 * 60), "74 min");
  assert.equal(duree(130 * 60), "2 h 10");
  assert.equal(duree(null), "—");
});

const jeu = () => {
  const noeuds = [
    noeud(1, "SUCCESS", "master"),
    noeud(2, "FAILED", "master", { jobs: { nodes: [job("test:e2e:frontend 1/4"), job("test:e2e:frontend 2/4")] } }),
    noeud(3, "FAILED", "feat", { mergeRequest: mr(10), jobs: { nodes: [job("test:e2e:frontend 3/4"), job("build:frontend:preview")] } }),
    noeud(4, "FAILED", "feat2", { mergeRequest: mr(11), jobs: { nodes: [job("test:e2e:frontend 1/4")] } }),
    noeud(5, "SUCCESS", "feat", { mergeRequest: mr(10), duration: 3000 }),
    noeud(6, "SUCCESS", "feat3", { mergeRequest: mr(12), duration: 4200 }),
    noeud(7, "CANCELED", "feat3", { mergeRequest: mr(12) }),
  ];
  return resumeProjet("g/app", "master", noeuds);
};

test("agrège : jobs groupés, un compte par pipeline", () => {
  const a = agrege([jeu()]);
  assert.equal(a.total, 7);
  assert.equal(a.nMaster, 2);
  assert.equal(a.nMr, 5);
  assert.equal(a.echecs, 3);
  assert.equal(a.jobs[0].nom, "test:e2e:frontend (shards)");
  assert.equal(a.jobs[0].compte, 3);
  assert.equal(a.jobs[0].master, 1);
  assert.deepEqual(a.jobs[0].mr.map((m) => m.iid), [10, 11]);
  assert.equal(a.jobs[1].nom, "build:frontend:preview");
  assert.equal(a.mediane, 3600);
  assert.equal(a.masterReussis, 1);
  assert.equal(a.masterTermines, 2);
});

test("master : 12 derniers, du plus ancien au plus récent ; rouge si le dernier terminé a échoué", () => {
  const r = jeu();
  assert.deepEqual(r.cases.map((c) => c.genre), ["ok", "echec"]);
  assert.equal(r.masterRouge, true);
  const beaucoup = Array.from({ length: 15 }, (_, i) => normalise(noeud(i + 1, "SUCCESS", "master"), "p"));
  const c = masterRecent(beaucoup, "master");
  assert.equal(c.length, 12);
  assert.equal(c[11].iid, 15);
  const enCours = resumeProjet("p", "master", [noeud(1, "SUCCESS", "master"), noeud(2, "RUNNING", "master")]);
  assert.equal(enCours.masterRouge, false);
  assert.equal(enCours.masterEnCours, true);
  const manuel = resumeProjet("p", "master", [noeud(1, "SUCCESS", "master"), noeud(2, "MANUAL", "master")]);
  assert.equal(manuel.cases[1].genre, "attend");
  assert.equal(manuel.masterRouge, false);
});

test("état partagé", () => {
  assert.equal(etatPartage([jeu()]), "blocked");
  assert.equal(etatPartage([resumeProjet("p", "master", [noeud(1, "RUNNING", "master")])]), "working");
  assert.equal(etatPartage([resumeProjet("p", "master", [noeud(1, "SUCCESS", "master")])]), "done");
  // seul le projet principal (le premier) peut bloquer
  assert.equal(etatPartage([resumeProjet("p", "master", [noeud(1, "SUCCESS", "master")]), jeu()]), "done");
});

test("verdict en une phrase", () => {
  const vert = resumeProjet("p", "master", [
    noeud(1, "SUCCESS", "master"),
    noeud(2, "FAILED", "f", { mergeRequest: mr(1), jobs: { nodes: [job("test:e2e:frontend 1/4")] } }),
  ]);
  const v = verdict([vert], agrege([vert]), 7);
  assert.equal(v.marque, "done");
  assert.match(v.titre, /^master est vert — test:e2e:frontend \(shards\) casse les MR$/);
  assert.match(v.faits, /7 j · master 1\/1 réussis · 1 pipeline en échec, surtout test:e2e:frontend/);
  const rouge = jeu();
  assert.equal(verdict([rouge], agrege([rouge]), 14).marque, "blocked");
  const calme = resumeProjet("p", "master", [noeud(1, "SUCCESS", "master")]);
  assert.equal(verdict([calme], agrege([calme]), 7).titre, "master est vert");
});

test("Qarth : la réponse devient la carte", () => {
  const r = resumeQarth({ total: 31, items: [{ project: { slug: "app", name: "App" }, file: "e2e/a.spec.ts", titlePath: ["Suite", "cas"], flakeRate: 0.2, flakes: 4, runsInWindow: 20, likelyFixed: false }] });
  assert.equal(r.total, 31);
  assert.deepEqual(r.items[0], { projet: "App", fichier: "e2e/a.spec.ts", nom: "Suite › cas", taux: 0.2, flakes: 4, runs: 20, corrige: false });
  assert.deepEqual(resumeQarth({}), { etat: "ok", total: 0, items: [] });
});

test("dépôt et prompt", () => {
  assert.equal(depotDe("lokki-app/LokkiApp", "/Users/x/Documents/"), "/Users/x/Documents/LokkiApp");
  const a = agrege([jeu()]);
  const p = promptJob(a.jobs[0], "lokki-app/LokkiApp", 7);
  assert.match(p, /« test:e2e:frontend \(shards\) »/);
  assert.match(p, /3 pipelines en échec sur 7 jours, dont 1 sur la branche par défaut/);
  assert.match(p, /!10 « MR 10 »/);
  assert.match(p, /glab/);
});

const mrDe = (iid, login) => ({ iid, title: `MR ${iid}`, author: { name: login.toUpperCase(), username: login } });

test("normalise garde le login de l'auteur de la MR", () => {
  assert.equal(normalise(noeud(1, "FAILED", "f", { mergeRequest: mrDe(3, "jordi42") }), "p").mr.login, "jordi42");
  assert.equal(normalise(noeud(1, "FAILED", "f", { mergeRequest: mr(3) }), "p").mr.login, null);
});

test("tranches de 2 jours : contiguës, la dernière ouverte", () => {
  const J = 86_400_000;
  const d = Date.UTC(2026, 11, 1);
  const t = tranches(d, d + 7 * J);
  assert.equal(t.length, 4);
  assert.equal(t[0].apres, new Date(d).toISOString());
  assert.equal(t[0].avant, new Date(d + 2 * J).toISOString());
  for (let i = 1; i < t.length; i++) assert.equal(t[i].apres, t[i - 1].avant);
  assert.equal(t[3].avant, null);
  assert.equal(tranches(d, d + 30 * J).length, 15);
  assert.equal(tranches(d, d + 2 * J).length, 1);
  assert.deepEqual(tranches(d, d + 2 * J)[0].avant, null);
  assert.equal(tranches(d, d).length, 1);
});

test("dédoublonnage par iid", () => {
  const r = dedoublonne([{ iid: 1, status: "RUNNING" }, { iid: 2 }, { iid: "1", status: "SUCCESS" }]);
  assert.equal(r.length, 2);
  assert.equal(r.find((n) => String(n.iid) === "1").status, "SUCCESS");
});

const jeuMoi = () => resumeProjet("g/app", "master", [
  noeud(1, "SUCCESS", "master"),
  // !10 (moi) : échoue puis passe → verte
  noeud(2, "FAILED", "a", { mergeRequest: mrDe(10, "Jordi42"), jobs: { nodes: [job("test:unit:api 1/3")] } }),
  noeud(3, "SUCCESS", "a", { mergeRequest: mrDe(10, "Jordi42"), duration: 3000 }),
  // !11 (moi) : dernier pipeline terminé en échec → rouge (le 6 est encore en cours)
  noeud(4, "SUCCESS", "b", { mergeRequest: mrDe(11, "jordi42") }),
  noeud(5, "FAILED", "b", { mergeRequest: mrDe(11, "jordi42"), jobs: { nodes: [job("test:unit:api 2/3")] } }),
  noeud(6, "RUNNING", "b", { mergeRequest: mrDe(11, "jordi42") }),
  // !12 (autre) : rouge mais pas à moi
  noeud(7, "FAILED", "c", { mergeRequest: mrDe(12, "autre"), jobs: { nodes: [job("build:api")] } }),
]);

test("agrégats « moi » : seulement mes pipelines de MR", () => {
  const moi = filtreMoi([jeuMoi()], "JORDI42");
  const a = agrege(moi);
  assert.equal(a.total, 5);
  assert.equal(a.nMaster, 0);
  assert.equal(a.nMr, 5);
  assert.equal(a.nbMr, 2);
  assert.equal(a.echecs, 2);
  assert.equal(a.jobs[0].nom, "test:unit:api (shards)");
  assert.equal(agrege([jeuMoi()]).nbMr, 3);
  assert.equal(agrege(filtreMoi([jeuMoi()], null)).total, 0);
});

test("verdict « moi » : MR rouge = dernier pipeline terminé en échec", () => {
  const moi = filtreMoi([jeuMoi()], "jordi42");
  const v = verdictMoi(moi, agrege(moi), 7);
  assert.equal(v.marque, "blocked");
  assert.equal(v.titre, "1 de tes MR est rouge — test:unit:api (shards) casse");
  assert.equal(v.faits, "7 j · 2 MR · 5 pipelines · 2 en échec");
  const vertes = filtreMoi([resumeProjet("p", "master", [noeud(1, "FAILED", "a", { mergeRequest: mrDe(1, "x") }), noeud(2, "SUCCESS", "a", { mergeRequest: mrDe(1, "x") })])], "x");
  const vv = verdictMoi(vertes, agrege(vertes), 14);
  assert.equal(vv.marque, "done");
  assert.equal(vv.titre, "tes MR passent");
  const aucune = filtreMoi([jeuMoi()], "inconnu");
  assert.equal(verdictMoi(aucune, agrege(aucune), 30).titre, "aucune MR de toi sur la période");
  const deux = filtreMoi([resumeProjet("p", "master", [1, 2].map((i) => noeud(i, "FAILED", `f${i}`, { mergeRequest: mrDe(i, "x"), jobs: { nodes: [job("build:api")] } })))], "x");
  assert.equal(verdictMoi(deux, agrege(deux), 7).titre, "2 de tes MR sont rouges — build:api casse");
});

test("cache par période : quoi afficher, faut-il relire", () => {
  const cache = new Map([[7, { etat: { periode: 7 }, lu: 1_000_000 }]]);
  const cadence = 180_000;
  assert.deepEqual(affichage(cache, 30, 1_000_100, cadence), { donnees: null, relire: true, attente: true });
  assert.deepEqual(affichage(cache, 7, 1_000_000 + cadence - 1, cadence), { donnees: { periode: 7 }, relire: false, attente: false });
  assert.deepEqual(affichage(cache, 7, 1_000_000 + cadence, cadence), { donnees: { periode: 7 }, relire: true, attente: false });
});
