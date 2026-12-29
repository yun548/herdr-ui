#!/usr/bin/env node
/**
 * Le relevé des limites OpenCode Go, côté réseau : imprime `{ releve }` en JSON
 * pour le mod (null si le forfait ne répond pas).
 *
 * La clé vient de $OPENCODE_GO_API_KEY, sinon du .env d'Hermes : c'est la clé
 * avec laquelle Hermes consomme ce forfait. Elle ne quitte la machine que vers
 * opencode.ai, et n'est jamais écrite ni imprimée.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { cleDansEnv, readingFromOpencode } from "./src/opencode.js";

const URL_USAGE = "https://opencode.ai/zen/go/v1/usage";
const ENV_HERMES = path.join(os.homedir(), ".hermes", ".env");

function cle() {
  if (process.env.OPENCODE_GO_API_KEY) return process.env.OPENCODE_GO_API_KEY;
  try {
    return cleDansEnv(fs.readFileSync(ENV_HERMES, "utf8"));
  } catch {
    return null;
  }
}

const k = cle();
if (!k) {
  process.stderr.write("pas de clé OpenCode Go (OPENCODE_GO_API_KEY)");
  process.exit(2);
}

const r = await fetch(URL_USAGE, {
  headers: { authorization: `Bearer ${k}` },
  signal: AbortSignal.timeout(8_000),
});
if (!r.ok) {
  process.stderr.write(`OpenCode Go répond ${r.status}`);
  process.exit(1);
}
process.stdout.write(JSON.stringify({ releve: readingFromOpencode(await r.json(), Date.now()) }));
