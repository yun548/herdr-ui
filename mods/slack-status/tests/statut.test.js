import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "statut.mjs");

/** Lance statut.mjs comme le fait Herdr : stdout est un tuyau, lu jusqu'au bout. */
function lance(args, env) {
  return new Promise((resolve, reject) => {
    const enfant = spawn(process.execPath, [SCRIPT, ...args], {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    enfant.stdout.on("data", (d) => (stdout += d));
    enfant.on("error", reject);
    enfant.on("close", (code) => resolve({ code, stdout }));
  });
}

/** Un dossier Herdr factice dont le cache est frais : aucun appel réseau. */
function dossierAvecCache(lignes) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "slack-status-"));
  const cache = path.join(home, "data", "slack-status");
  fs.mkdirSync(cache, { recursive: true });
  const rangs = Array.from({ length: lignes }, (_, i) => `    ["rocket", "Statut factice numéro ${i}, assez long pour peser"],`);
  fs.writeFileSync(path.join(cache, "packs.fr.ts"), `export const FR_ROWS = {\n  startup: [\n${rangs.join("\n")}\n  ],\n};\n`);
  fs.writeFileSync(path.join(cache, "packs.ts"), "const E: Record<string, string> = {\n  rocket: '🚀',\n};\n");
  return home;
}

test("packs : une sortie de plus de 64 Ko arrive entière par un tuyau", async () => {
  const home = dossierAvecCache(3000);
  try {
    const { code, stdout } = await lance(["packs"], { HERDR_APP_HOME: home });
    assert.ok(stdout.length > 65_536, `sortie de ${stdout.length} octets seulement`);
    const { lignes } = JSON.parse(stdout);
    assert.equal(lignes.startup.length, 3000);
    assert.equal(code, 0);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("une erreur sort en JSON avec un code non nul", async () => {
  const { code, stdout } = await lance(["inconnue"], {});
  assert.notEqual(code, 0);
  assert.match(JSON.parse(stdout).erreur, /commande inconnue/);
});
