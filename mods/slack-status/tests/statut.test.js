import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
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

test("une erreur sort en JSON avec un code non nul", async () => {
  const { code, stdout } = await lance(["inconnue"], {});
  assert.notEqual(code, 0);
  assert.match(JSON.parse(stdout).erreur, /commande inconnue/);
});
