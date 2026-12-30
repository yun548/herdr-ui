import { test } from "node:test";
import assert from "node:assert/strict";

import {
  argsLancement, aRetenir, cherche, decoupeNom, dependances, doitDeclencher, duree, estAllumee, etatGlobal,
  etatRessource, famille, filtreErreurs, memoire, memoireAttendue, normalise, promptCorriger, puces,
  rangCorrespondance, replieDocker, sansAnsi, testsEnEchec, texteEtat,
  bornes, texteChoisi,
} from "../src/tilt.js";
import { arbre, mac, octets, parDocker, parRessource, parsePs, parseTop, pics } from "../src/memoire.js";

/** Une uiresource comme `tilt get uiresources -o json` (formes relevées sur Tilt 0.37.8). */
const ui = (name, status = {}, labels = []) => ({
  metadata: { name, labels: Object.fromEntries(labels.map((l) => [l, l])) },
  status: { disableStatus: { state: "Enabled" }, ...status },
});
const serveurPret = (n, l = ["apps.web"]) => ui(n, { runtimeStatus: "ok", updateStatus: "not_applicable", buildHistory: [{ startTime: "2026-12-30T10:00:00Z", finishTime: "2026-12-30T10:00:05Z" }], endpointLinks: [{ url: "http://localhost:3002/" }] }, l);
const appJamaisDemarree = (n) => ui(n, { runtimeStatus: "none", updateStatus: "none", triggerMode: 3 }, ["apps.web"]);
const suiteJamaisLancee = (n, l = ["quality.unit"]) => ui(n, { runtimeStatus: "not_applicable", updateStatus: "none", triggerMode: 2 }, l);
const desactivee = (n, l = ["apps.web"]) => ui(n, { runtimeStatus: "none", updateStatus: "none", disableStatus: { state: "Disabled" } }, l);

test("decoupeNom : préfixe de workspace", () => {
  assert.deepEqual(decoupeNom("ws2:e2e:frontend"), { ws: "ws2", court: "e2e:frontend" });
  assert.deepEqual(decoupeNom("e2e:frontend"), { ws: "principal", court: "e2e:frontend" });
});

test("famille : labels du Principal, nom dans un workspace", () => {
  assert.equal(famille("api", ["apps.api"]), "apps");
  assert.equal(famille("mongo", ["infra.docker"]), "docker");
  assert.equal(famille("agent-monitor", ["infra.workspaces"]), "infra");
  assert.equal(famille("unit:api", ["quality.unit"]), "quality");
  assert.equal(famille("sdk:generate", ["commands.build"]), "commande");
  assert.equal(famille("e2e:report", ["quality.e2e"]), "commande");
  assert.equal(famille("usage", ["commands.tools"]), "cachee");
  assert.equal(famille("(Tiltfile)", []), "cachee");
  assert.equal(famille("ws1:workspace", ["ws1"]), "cachee");
  assert.equal(famille("ws1:e2e:admin", ["ws1"]), "quality");
  assert.equal(famille("ws1:build-deps", ["commands.build"]), "commande");
  assert.equal(famille("ws1:rental-place", ["ws1"]), "apps");
});

test("allumée : jamais démarrée ou jamais lancée = éteinte, même activée", () => {
  assert.equal(estAllumee(serveurPret("frontend")), true);
  assert.equal(estAllumee(appJamaisDemarree("rental-place")), false);
  assert.equal(estAllumee(suiteJamaisLancee("unit:api")), false);
  assert.equal(estAllumee(desactivee("widget")), false);
  // vue allumée dans la session : le reste malgré un rechargement du Tiltfile
  assert.equal(estAllumee(appJamaisDemarree("rental-place"), new Set(["rental-place"])), true);
  assert.equal(estAllumee(desactivee("widget"), new Set(["widget"])), false);
  // en file d'attente : déjà allumée
  assert.equal(estAllumee(ui("unit:api", { updateStatus: "pending", queued: true, triggerMode: 2 })), true);
});

test("état d'une ressource", () => {
  assert.equal(etatRessource(serveurPret("api")), "done");
  assert.equal(etatRessource(ui("api", { runtimeStatus: "error" })), "blocked");
  assert.equal(etatRessource(ui("unit:api", { runtimeStatus: "not_applicable", updateStatus: "error", buildHistory: [{ error: "exit 1" }] })), "blocked");
  assert.equal(etatRessource(ui("rental-place", { runtimeStatus: "pending", updateStatus: "in_progress", currentBuild: { startTime: "2026-12-30T10:00:00Z" } })), "working");
  assert.equal(etatRessource(suiteJamaisLancee("unit:api")), "idle");
  // une suite manuelle aux fichiers modifiés n'est pas « en cours »
  assert.equal(etatRessource(ui("unit:api", { runtimeStatus: "not_applicable", updateStatus: "pending", triggerMode: 2, buildHistory: [{ finishTime: "2026-12-30T10:00:00Z" }] })), "done");
});

test("état global : idle si Tilt arrêté, sinon le pire des allumées", () => {
  const rs = [serveurPret("api"), ui("unit:api", { updateStatus: "error", buildHistory: [{ error: "x" }] }, ["quality.unit"]), appJamaisDemarree("widget")].map((r) => normalise(r));
  assert.equal(etatGlobal(false, rs), "idle");
  assert.equal(etatGlobal(true, rs), "blocked");
  assert.equal(etatGlobal(true, [normalise(serveurPret("api"))]), "done");
  // une app jamais démarrée en erreur ne compte pas : elle n'est pas allumée
  assert.equal(etatGlobal(true, [normalise(serveurPret("api")), normalise(appJamaisDemarree("x"))]), "done");
});

test("normalise : lien, port, serveur", () => {
  const r = normalise(serveurPret("rental-place"));
  assert.deepEqual(r.lien, { url: "http://localhost:3002/", port: ":3002" });
  assert.equal(r.serveur, true);
  assert.equal(normalise(suiteJamaisLancee("unit:api")).serveur, false);
  assert.equal(normalise(appJamaisDemarree("widget")).serveur, true);
});

test("textes : durée, mémoire, état", () => {
  assert.equal(duree(48), "48 s");
  assert.equal(duree(190), "3 min");
  assert.equal(duree(4320), "1 h 12");
  assert.equal(memoire(2.1 * 1024 ** 3), "2,1 Go");
  assert.equal(memoire(640 * 1024 ** 2), "640 Mo");
  assert.equal(memoire(0), "");
  const maintenant = Date.parse("2026-12-30T10:02:00Z");
  const echec = normalise(ui("unit:api", { runtimeStatus: "not_applicable", updateStatus: "error", buildHistory: [{ finishTime: "2026-12-30T10:00:00Z", error: "x" }] }, ["quality.unit"]));
  assert.equal(texteEtat(echec, maintenant, 3), "échec il y a 2 min · 3 tests");
  assert.equal(texteEtat(normalise(serveurPret("api")), maintenant), "prête");
  const compile = normalise(ui("rental-place", { runtimeStatus: "pending", updateStatus: "in_progress", currentBuild: { startTime: "2026-12-30T10:01:48Z" } }, ["apps.web"]));
  assert.equal(texteEtat(compile, maintenant), "compile… 12 s");
  assert.equal(texteEtat(normalise(suiteJamaisLancee("e2e:admin")), maintenant), "jamais lancée");
  assert.equal(texteEtat({ ...normalise(suiteJamaisLancee("e2e:admin")), attend: ["rental-place"] }, maintenant), "attend rental-place…");
});

test("docker replié", () => {
  const ok = (n) => normalise(ui(n, { runtimeStatus: "ok", buildHistory: [{}] }, ["infra.docker"]));
  assert.equal(replieDocker([ok("mongo"), ok("redis")]).texte, "2 conteneurs, tous prêts");
  const ko = normalise(ui("minio", { runtimeStatus: "error", buildHistory: [{}] }, ["infra.docker"]));
  const r = replieDocker([ok("mongo"), ko]);
  assert.equal(r.etat, "blocked");
  assert.equal(r.texte, "minio en erreur");
  assert.equal(replieDocker([normalise(serveurPret("api"))]), null);
});

test("puces de workspace", () => {
  const rs = [serveurPret("api"), serveurPret("ws1:api", ["ws1"]), suiteJamaisLancee("ws2:unit:api", ["ws2"])].map((r) => normalise(r));
  const fichier = { slots: { 1: { worktree: "/w/a", branch: "feat/LOK-1", label: "ws1", status: "ready" }, 2: { worktree: "/w/b", branch: "fix/x", status: "ready" }, 3: null } };
  const p = puces(rs, fichier, "master");
  assert.deepEqual(p.map((x) => x.id), ["principal", "ws1", "ws2"]);
  assert.equal(p[0].branche, "master");
  assert.equal(p[1].branche, "feat/LOK-1");
  assert.equal(p[1].dossier, "/w/a");
  assert.equal(p[1].pause, false);
  assert.equal(p[2].pause, true);
  assert.equal(p[2].etat, "idle");
});

test("Activer… : rang et classement", () => {
  assert.equal(rangCorrespondance("rental-place", "rental"), 0);
  assert.equal(rangCorrespondance("ws1:rental-place", "rental"), 0);
  assert.equal(rangCorrespondance("e2e:rental-place", "rental"), 1);
  assert.equal(rangCorrespondance("rental-place-b2b", "b2b"), 1);
  assert.equal(rangCorrespondance("storybook", "ory"), 2);
  assert.equal(rangCorrespondance("rental-place", "rplc"), 3);
  assert.equal(rangCorrespondance("api", "zz"), null);
  const rs = [
    desactivee("ws1:rental-place", ["ws1"]), suiteJamaisLancee("e2e:rental-place", ["quality.e2e"]), appJamaisDemarree("rental-place"),
    desactivee("rental-place-b2b"), serveurPret("frontend"), suiteJamaisLancee("sdk:generate", ["commands.build"]),
  ].map((r) => normalise(r));
  assert.deepEqual(cherche("rental", rs).map((r) => r.nom), ["rental-place", "rental-place-b2b", "ws1:rental-place", "e2e:rental-place"]);
  // déjà allumée, commande : jamais proposées
  assert.deepEqual(cherche("front", rs), []);
  assert.deepEqual(cherche("sdk", rs), []);
  // le workspace choisi passe devant
  assert.equal(cherche("rental", rs, "ws1")[0].nom, "ws1:rental-place");
});

test("dépendances implicites d'une suite", () => {
  const args = ["sh", "-c", "{ nc -z 127.0.0.1 5000 && nc -z 127.0.0.1 3002; } >/dev/null 2>&1 || { echo 'Start api rental-place first (trigger it in the UI)'; exit 1; }; node lock"];
  assert.deepEqual(dependances(args), ["api", "rental-place"]);
  assert.deepEqual(dependances(["sh", "-c", "yarn test"]), []);
});

test("doitDeclencher : seulement ce qui ne démarre pas seul", () => {
  assert.equal(doitDeclencher(appJamaisDemarree("rental-place")), true);
  assert.equal(doitDeclencher(suiteJamaisLancee("unit:api")), true);
  assert.equal(doitDeclencher(serveurPret("api")), false);
  assert.equal(doitDeclencher(desactivee("widget")), false);
});

test("logs : erreurs, tests en échec, ANSI", () => {
  const lignes = ["a", "b", " ✓ ok.spec.ts", " × computes the deposit", "c", "d", "e", "f", " FAIL  x.spec.ts", "g"];
  assert.deepEqual(filtreErreurs(lignes), lignes.slice(1));
  assert.deepEqual(filtreErreurs(["error 1", "a", "b", "c", "d", "e", "error 2"]), ["error 1", "a", "b", "…", "d", "e", "error 2"]);
  assert.deepEqual(filtreErreurs(["Tests  0 failed | 3 passed"]), []);
  assert.equal(testsEnEchec(["x", "      Tests  3 failed | 1281 passed (1284)", "Duration 4s"]), 3);
  assert.equal(testsEnEchec(["  2 failed", "  12 passed (30s)"]), 2);
  assert.equal(testsEnEchec(["      Tests  12 passed (12)"]), 0);
  assert.equal(testsEnEchec(["rien"]), null);
  assert.equal(sansAnsi("\x1b[31mFAIL\x1b[0m x"), "FAIL x");
});

test("lancer Tilt : arguments et Comme hier", () => {
  assert.deepEqual(argsLancement("defaut"), ["up"]);
  assert.deepEqual(argsLancement("apps"), ["up", "apps"]);
  assert.deepEqual(argsLancement("hier", ["api", "rental-place", "ws1:api"]), ["up", "api", "rental-place"]);
  assert.deepEqual(argsLancement("hier", []), ["up"]);
  const rs = [serveurPret("api", ["apps.api"]), serveurPret("mongo", ["infra.docker"]), serveurPret("ws1:api", ["ws1"]), serveurPret("e2e:report", ["quality.e2e"]), ui("unit:api", { buildHistory: [{}] }, ["quality.unit"])].map((r) => normalise(r));
  assert.deepEqual(aRetenir(rs), ["api", "unit:api"]);
  assert.equal(memoireAttendue(["a", "b", "c"], { a: 100, b: 50 }), 150);
  assert.equal(memoireAttendue(["a"], {}), null);
});

test("prompt Corriger avec Claude", () => {
  const p = promptCorriger({ nom: "unit:api" }, "yarn workspace @lokki/api test:unit:run", ["l1", "l2"]);
  assert.match(p, /`unit:api`/);
  assert.match(p, /tilt trigger unit:api/);
  assert.match(p, /l1\nl2/);
});

test("mémoire : ps, top, arbres, docker, Mac, pics", () => {
  assert.equal(octets("15360M"), 15360 * 1024 ** 2);
  assert.equal(octets("1.5G"), 1.5 * 1024 ** 3);
  assert.equal(octets("512KiB"), 512 * 1024);
  const procs = parsePs("  10     1  1000 tilt\n  20    10  2000 node\n  21    20  3000 next-server\n  30     1  4000 com.apple.Virtualization.VirtualMachine\n");
  assert.equal(procs.length, 4);
  assert.deepEqual(arbre(10, procs).sort(), [10, 20, 21]);
  const top = parseTop("PID MEM\n20 1M\nPID    MEM\n20  10M\n21  20M\n");
  assert.equal(top.get(20), 10 * 1024 ** 2);
  const par = parRessource([{ ressource: "frontend", pid: 20 }], procs, top);
  assert.equal(par.frontend, 30 * 1024 ** 2);
  const stats = '{"Name":"lokki-mongodb-api","MemUsage":"300MiB / 7.6GiB"}\n{"Name":"autre","MemUsage":"1GiB / 7GiB"}';
  const noms = "lokki-mongodb-api\tlokki\tmongo\nautre\tx\ty";
  assert.deepEqual(parDocker(stats, noms), { mongo: 300 * 1024 ** 2 });
  assert.deepEqual(mac("17179869184", "System-wide memory free percentage: 25%", "1"), { total: 17179869184, utilisee: 12884901888, pression: "normale" });
  assert.deepEqual(pics({ a: 5 }, { a: 3, b: 7 }), { a: 5, b: 7 });
});

test("les lignes choisies se copient dans l'ordre, sans les séparateurs", () => {
  const lignes = ["a", "Error: boom", "…", "  at x", "b"];
  assert.equal(bornes(null), null);
  assert.deepEqual(bornes({ a: 3, b: 1 }), [1, 3]);
  assert.equal(texteChoisi(lignes, { a: 3, b: 1 }), "Error: boom\n  at x");
  assert.equal(texteChoisi(lignes, { a: 4, b: 4 }), "b");
  assert.equal(texteChoisi(lignes, null), "");
});
