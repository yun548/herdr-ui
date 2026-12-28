import { test } from "node:test";
import assert from "node:assert/strict";
import { racineDepot, identite, cible } from "../regroupe.js";

const MAISON = "/u";
const APP = "/u/Documents/app";
const WT = "/u/.herdr/worktrees/app/fix-x";

const sp = (over) => ({ id: "s", name: "app", named: false, folder: APP, machine: null, ...over });
// Les deux dossiers sont dans le même dépôt ; /u/Documents/autre n'en est pas un.
const depots = new Map([[APP, `${APP}/.git`], [WT, `${APP}/.git`], [`${APP}/front`, `${APP}/.git`], ["/u/Documents/autre", null]]);

test("racineDepot : .git, dépôt nu, .bare caché", () => {
  assert.equal(racineDepot("/a/app/.git"), "/a/app");
  assert.equal(racineDepot("/a/app/.git/"), "/a/app");
  assert.equal(racineDepot("/a/app.git"), "/a/app.git");
  assert.equal(racineDepot("/a/app/.bare"), "/a/app");
});

test("identite : le dossier personnel et l'absence de dossier sont exempts", () => {
  assert.deepEqual(identite(sp({ folder: "" }), depots, MAISON), { exempt: true });
  assert.deepEqual(identite(sp({ folder: "/u/" }), depots, MAISON), { exempt: true });
});

test("identite : une worktree a celle de son dépôt", () => {
  assert.deepEqual(identite(sp({ folder: WT }), depots, MAISON), identite(sp(), depots, MAISON));
});

test("identite : git pas encore regardé", () => {
  assert.deepEqual(identite(sp({ folder: "/u/x" }), depots, MAISON), { inconnu: true });
  assert.ok(identite(sp({ folder: "/u/x" }), depots, MAISON, { inconnuVautNul: true }).cle);
});

test("cible : rien pour un dossier qui n'a pas encore de space", () => {
  assert.equal(cible(sp({ id: "n", folder: "/u/Documents/autre" }), [sp({ id: "a" })], depots, MAISON), null);
});

test("cible : le space du même dossier, sans attendre git", () => {
  const n = sp({ id: "n" });
  assert.equal(cible(n, [sp({ id: "a" })], new Map(), MAISON)?.space?.id, "a");
});

test("cible : une worktree se replie dans le space du dépôt", () => {
  assert.equal(cible(sp({ id: "n", folder: WT, name: "fix-x" }), [sp({ id: "a" })], depots, MAISON)?.space?.id, "a");
});

test("cible : un sous-dossier du dépôt aussi", () => {
  assert.equal(cible(sp({ id: "n", folder: `${APP}/front` }), [sp({ id: "a" })], depots, MAISON)?.space?.id, "a");
});

test("cible : attend git quand le dossier du nouveau est inconnu", () => {
  assert.deepEqual(cible(sp({ id: "n", folder: "/u/x" }), [sp({ id: "a" })], depots, MAISON), { attendre: true });
});

test("cible : attend git quand un ancien est inconnu", () => {
  const anciens = [sp({ id: "a", folder: "/u/inconnu" })];
  assert.deepEqual(cible(sp({ id: "n", folder: WT }), anciens, depots, MAISON), { attendre: true });
  assert.equal(cible(sp({ id: "n", folder: WT }), anciens, depots, MAISON, { inconnuVautNul: true }), null);
});

test("cible : un space renommé compte aussi", () => {
  assert.equal(cible(sp({ id: "n" }), [sp({ id: "t", named: true, name: "T" })], depots, MAISON)?.space?.id, "t");
});

test("cible : préfère le space au nom du dossier à un space renommé autrement", () => {
  const anciens = [sp({ id: "t", named: true, name: "T" }), sp({ id: "a" })];
  assert.equal(cible(sp({ id: "n" }), anciens, depots, MAISON)?.space?.id, "a");
});

test("cible : depuis une worktree, préfère le space du dossier du dépôt à une autre worktree", () => {
  const anciens = [sp({ id: "w", folder: `${APP}/front`, name: "front" }), sp({ id: "t", named: true, name: "T" })];
  assert.equal(cible(sp({ id: "n", folder: WT }), anciens, depots, MAISON)?.space?.id, "t");
});

test("cible : un space renommé du nom du dépôt passe avant un renommé autrement", () => {
  const anciens = [sp({ id: "t", named: true, name: "T" }), sp({ id: "r", named: true, name: "App", folder: `${APP}/front` })];
  assert.equal(cible(sp({ id: "n", folder: WT }), anciens, depots, MAISON)?.space?.id, "r");
});

test("cible : un nouveau space du dossier personnel reste", () => {
  assert.equal(cible(sp({ id: "n", folder: MAISON }), [sp({ id: "a", folder: MAISON })], depots, MAISON), null);
});

test("cible : une autre machine n'est pas la même", () => {
  assert.equal(cible(sp({ id: "n", machine: "srv" }), [sp({ id: "a" })], depots, MAISON), null);
  assert.equal(cible(sp({ id: "n", machine: "srv" }), [sp({ id: "a", machine: "srv" })], depots, MAISON)?.space?.id, "a");
});

test("cible : un dossier voisin au nom proche n'est pas le même", () => {
  const d = new Map([...depots, [`${APP}-v2`, `${APP}-v2/.git`]]);
  assert.equal(cible(sp({ id: "n", folder: `${APP}-v2` }), [sp({ id: "a" })], d, MAISON), null);
});
