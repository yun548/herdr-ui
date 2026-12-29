#!/usr/bin/env node
/**
 * Le relevé des limites Command Code, côté réseau : imprime `{ releve, etat }`
 * en JSON pour le mod. `etat` dit pourquoi il n'y a pas de relevé (« pas
 * connecté » tant que `cmd login` n'a pas été lancé).
 *
 * La clé vient de $COMMAND_CODE_API_KEY, sinon de ~/.commandcode/auth.json :
 * c'est celle du CLI. Elle ne quitte la machine que vers api.commandcode.ai, et
 * n'est jamais écrite ni imprimée. Les routes sont celles de `/usage` dans le CLI.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { cleDansAuth, readingFromCommandCode } from "./src/commandcode.js";

const API = process.env.COMMANDCODE_API_URL ?? "https://api.commandcode.ai";
const AUTH = path.join(os.homedir(), ".commandcode", "auth.json");

function cle() {
  if (process.env.COMMAND_CODE_API_KEY) return process.env.COMMAND_CODE_API_KEY;
  try {
    return cleDansAuth(fs.readFileSync(AUTH, "utf8"));
  } catch {
    return null;
  }
}

const sortie = (o) => process.stdout.write(JSON.stringify(o));

const k = cle();
if (!k) {
  sortie({ releve: null, etat: "pas connecté" });
  process.exit(0);
}

async function lis(route, params = {}) {
  const url = new URL(route, API);
  for (const [n, v] of Object.entries(params)) if (v != null) url.searchParams.set(n, v);
  const r = await fetch(url, {
    headers: { authorization: `Bearer ${k}` },
    signal: AbortSignal.timeout(8_000),
  });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error("session expirée"), { etat: "session expirée" });
  if (!r.ok) throw new Error(`Command Code répond ${r.status} sur ${route}`);
  return r.json();
}

try {
  const moi = await lis("/v1/whoami", { limits: "1" });
  const orgId = moi?.org?.id ?? null;
  const [credits, abonnement] = await Promise.all([
    lis("/v1/billing/credits", { orgId }),
    lis("/v1/billing/subscriptions", { orgId }).catch(() => null),
  ]);
  const releve = readingFromCommandCode({ credits, abonnement }, Date.now());
  sortie({ releve, etat: releve ? null : "pas de limite" });
} catch (e) {
  if (e.etat) {
    sortie({ releve: null, etat: e.etat });
  } else {
    process.stderr.write(String(e?.message ?? e));
    process.exit(1);
  }
}
