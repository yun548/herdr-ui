import { test } from "node:test";
import assert from "node:assert/strict";
import { etatAffiche, etatsAffiches, compteParEtat, plusUrgent } from "../etat.js";

test("etatAffiche : un tour fini avec un shell de fond → fond", () => {
  assert.equal(etatAffiche("working", { app: "claude-code", state: "working", msg: "1 shell still running" }), "fond");
  assert.equal(etatAffiche("working", { msg: "2 shells still running" }), "fond");
  assert.equal(etatAffiche("working", "1 shell still running"), "fond");
});

test("etatAffiche : un tour actif reste working, les autres états passent tels quels", () => {
  assert.equal(etatAffiche("working", { app: "claude-code", state: "working" }), "working");
  assert.equal(etatAffiche("working", null), "working");
  assert.equal(etatAffiche("done", { msg: "1 shell still running" }), "done");
  assert.equal(etatAffiche("blocked", undefined), "blocked");
  assert.equal(etatAffiche("idle", undefined), "idle");
});

test("etatsAffiches : lit le rapport dans terminals()", () => {
  const list = [{ address: "t1", status: "working" }, { address: "t2", status: "working" }, { address: "t3", status: "done" }];
  const terminaux = [{ address: "t1", report: { msg: "1 shell still running" } }, { address: "t2", report: null }];
  assert.deepEqual([...etatsAffiches(list, terminaux)], [["t1", "fond"], ["t2", "working"], ["t3", "done"]]);
});

test("compteParEtat et plusUrgent : blocked > done > working > fond > idle", () => {
  assert.deepEqual(compteParEtat(["working", "fond", "fond", "blocked", "x"]), { blocked: 1, done: 0, working: 1, fond: 2, idle: 0 });
  assert.equal(plusUrgent(["idle", "fond"]), "fond");
  assert.equal(plusUrgent(["fond", "working"]), "working");
  assert.equal(plusUrgent(["working", "done", "blocked"]), "blocked");
  assert.equal(plusUrgent([]), null);
});
