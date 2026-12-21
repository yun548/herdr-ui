import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Bout en bout : le vrai script, de vrais fichiers sur un faux HOME. Ce que la
 * bande de Herdr et le status line affichent doit être le chiffre de /usage.
 */
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "releve.mjs");

function maison(cache) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "usage-releve-"));
  fs.writeFileSync(path.join(home, ".claude.json"), JSON.stringify(cache));
  return home;
}

function lance(home, args, entree) {
  const r = spawnSync("node", [SCRIPT, ...args], {
    input: entree,
    encoding: "utf8",
    env: { ...process.env, HOME: home, HERDR_APP_HOME: path.join(home, "herdr-app") },
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

const dansUneHeure = () => new Date(Date.now() + 3_600_000);
const dansTroisJours = () => new Date(Date.now() + 3 * 86_400_000);

const cache = (session, semaine) => ({
  cachedUsageUtilization: {
    fetchedAtMs: Date.now(),
    utilization: {
      limits: [
        { kind: "session", percent: session[0], percent_precise: session[1], resets_at: dansUneHeure().toISOString() },
        { kind: "weekly_all", percent: semaine[0], percent_precise: semaine[1], resets_at: dansTroisJours().toISOString() },
      ],
      meter: { show_from: 70, warning: 75, critical: 90 },
    },
  },
});

test("`releve.mjs lire` rend le pourcentage utilisé que /usage affiche", () => {
  const home = maison(cache([75, 74.2], [70, 69.6]));

  const { releve } = JSON.parse(lance(home, ["lire"]));

  assert.deepEqual(releve.jauges.map((j) => [j.cle, j.pourcent]), [
    ["session", 75],
    ["semaine", 70],
  ]);
});

test("le status line affiche le pourcentage utilisé, pas le restant", () => {
  const home = maison(cache([75, 74.2], [70, 69.6]));
  const charge = {
    model: { display_name: "Opus 5.5" },
    rate_limits: {
      five_hour: { used_percentage: 75, resets_at: Math.floor(dansUneHeure().getTime() / 1000) },
      seven_day: { used_percentage: 70, resets_at: Math.floor(dansTroisJours().getTime() / 1000) },
    },
  };

  const ligne = lance(home, [], JSON.stringify(charge));

  assert.match(ligne, /^Fenêtre 5 h 75 % utilisés \(.+\) · Semaine 70 % utilisés \(.+\)$/);
  assert.doesNotMatch(ligne, /restant/);
});

test("une session au vieux chiffre ne fait pas redescendre ce que lit la bande", () => {
  const home = maison(cache([75, 74.2], [70, 69.6]));
  const vieille = {
    rate_limits: {
      five_hour: { used_percentage: 40, resets_at: Math.floor(dansUneHeure().getTime() / 1000) },
      seven_day: { used_percentage: 55, resets_at: Math.floor(dansTroisJours().getTime() / 1000) },
    },
  };

  const ligne = lance(home, [], JSON.stringify(vieille));
  const { releve } = JSON.parse(lance(home, ["lire"]));

  assert.match(ligne, /75 % utilisés.*70 % utilisés/);
  assert.deepEqual(releve.jauges.map((j) => j.pourcent), [75, 70]);
});
