#!/usr/bin/env node
/**
 * Ce que le panneau Tilt demande à Tilt, à ps et à Docker. Une sous-commande par
 * appel, une ligne JSON en sortie ; `{ "erreur": "…" }` et code 1 si ça casse.
 *
 *   releve.mjs etat <port> <depot>         ressources, boutons, workspaces, DB, session
 *   releve.mjs memoire <port>              mémoire par ressource, Tilt, VM Docker, le Mac
 *   releve.mjs logs <port> <ressource> [n] les n dernières lignes (400)
 *   releve.mjs cmd <port> <ressource>      la commande d'une ressource (pour Claude)
 *   releve.mjs action <port> enable|disable|trigger <ressource>…
 *   releve.mjs bouton <port> <nom> '<entrées JSON>'
 *   releve.mjs stop <port>                 SIGINT au processus Tilt (jamais tilt down)
 *   releve.mjs db <depot> local|staging    écrit .tilt-db (Tilt recharge le Tiltfile)
 */

import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { promisify } from "node:util";

import { dependances, sansAnsi } from "./src/tilt.js";
import { arbre, mac, memoireVmDocker, parDocker, parRessource, parsePs, parseTop } from "./src/memoire.js";

const lance = promisify(execFile);
// LC_ALL=C : sous une locale française, ps, top et sysctl écrivent « 0,0 » et « 15360,00M »
const ENV = { ...process.env, LC_ALL: "C" };

async function sortie(cmd, args, timeout = 15_000) {
  const r = await lance(cmd, args, { env: ENV, timeout, maxBuffer: 64 * 1024 ** 2 });
  return r.stdout;
}

const tilt = (port, args, timeout) => sortie("tilt", [...args, "--port", String(port)], timeout);
const tiltJson = async (port, args) => JSON.parse(await tilt(port, [...args, "-o", "json"]));

/** Tilt ne tourne pas : pas d'apiserver, ou la connexion est refusée. */
const arrete = (e) => /No tilt apiserver found|connection refused|connect: |dial tcp|EOF/i.test(`${e?.stderr ?? ""} ${e?.message ?? ""}`);

const lisFichier = (chemin) => fs.readFile(chemin, "utf8").catch(() => null);

/** Une uiresource réduite à ce que le panneau lit. */
function reduite(r) {
  const s = r.status ?? {};
  return {
    metadata: { name: r.metadata?.name, labels: r.metadata?.labels ?? {} },
    status: {
      runtimeStatus: s.runtimeStatus,
      updateStatus: s.updateStatus,
      triggerMode: s.triggerMode,
      queued: s.queued,
      disableStatus: s.disableStatus ? { state: s.disableStatus.state } : undefined,
      currentBuild: s.currentBuild?.startTime ? { startTime: s.currentBuild.startTime } : undefined,
      buildHistory: (s.buildHistory ?? []).slice(0, 1).map((b) => ({ startTime: b.startTime, finishTime: b.finishTime, error: b.error })),
      endpointLinks: s.endpointLinks,
      order: s.order,
    },
  };
}

/** Un uibutton réduit : où il s'affiche, ses champs, s'il demande confirmation. */
function bouton(b) {
  const sp = b.spec ?? {};
  return {
    nom: b.metadata?.name,
    texte: sp.text,
    global: sp.location?.componentType === "Global",
    ressource: sp.location?.componentType === "Resource" ? sp.location.componentID : null,
    confirmation: Boolean(sp.requiresConfirmation),
    desactive: Boolean(sp.disabled),
    entrees: (sp.inputs ?? []).map((i) => ({
      nom: i.name,
      libelle: i.label ?? i.name,
      genre: i.text ? "texte" : i.bool ? "case" : i.choice ? "choix" : i.hidden ? "cache" : "texte",
      defaut: i.text?.defaultValue ?? i.bool?.defaultValue ?? i.choice?.choices?.[0] ?? i.hidden?.value ?? "",
      indice: i.text?.placeholder ?? "",
      choix: i.choice?.choices ?? [],
    })),
  };
}

async function etat(port, depot) {
  let ressources;
  try {
    ressources = await tiltJson(port, ["get", "uiresources"]);
  } catch (e) {
    if (arrete(e)) return { tourne: false, ...(await fichiers(depot)) };
    throw e;
  }
  const [boutons, session, cmds, extra] = await Promise.all([
    tiltJson(port, ["get", "uibuttons"]).catch(() => ({ items: [] })),
    tiltJson(port, ["get", "session"]).catch(() => ({ items: [] })),
    tiltJson(port, ["get", "cmd"]).catch(() => ({ items: [] })),
    fichiers(depot),
  ]);
  const s = session.items?.[0]?.status ?? {};
  const attentes = {};
  for (const c of cmds.items ?? []) {
    const nom = c.metadata?.name ?? "";
    if (!nom.endsWith(":update")) continue;
    const deps = dependances(c.spec?.args);
    if (deps.length) attentes[nom.slice(0, -":update".length)] = deps;
  }
  return {
    tourne: true,
    pid: s.pid ?? null,
    debut: s.startTime ?? null,
    ressources: (ressources.items ?? []).map(reduite),
    // Les boutons que Tilt crée lui-même (Disable Resource, Stop Build) : le panneau a les siens
    boutons: (boutons.items ?? []).filter((b) => !b.metadata?.annotations?.["tilt.dev/uibutton-type"]).map(bouton),
    attentes,
    ...extra,
  };
}

/** Ce que le dépôt dit, Tilt arrêté ou pas : workspaces, choix de la DB, branche. */
async function fichiers(depot) {
  const [ws, db, branche] = await Promise.all([
    lisFichier(`${depot}/.tilt-workspaces.json`),
    lisFichier(`${depot}/.tilt-db`),
    sortie("git", ["-C", depot, "branch", "--show-current"]).catch(() => ""),
  ]);
  let workspaces = null;
  try {
    workspaces = ws ? JSON.parse(ws) : null;
  } catch {}
  return { workspaces, db: (db ?? "local").trim() === "staging" ? "staging" : "local", branche: branche.trim() || null };
}

async function memoire(port) {
  const [ps, top, cmds, stats, noms, memsize, pression, niveau, session] = await Promise.all([
    sortie("ps", ["-A", "-o", "pid=,ppid=,rss=,comm="]),
    sortie("top", ["-l", "2", "-s", "1", "-stats", "pid,mem"]).catch(() => ""),
    tiltJson(port, ["get", "cmd"]).catch(() => ({ items: [] })),
    sortie("docker", ["stats", "--no-stream", "--format", "{{json .}}"]).catch(() => ""),
    sortie("docker", ["ps", "--format", '{{.Names}}\t{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.service"}}']).catch(() => ""),
    sortie("sysctl", ["-n", "hw.memsize"]).catch(() => ""),
    sortie("memory_pressure", ["-Q"]).catch(() => ""),
    sortie("sysctl", ["-n", "kern.memorystatus_vm_pressure_level"]).catch(() => ""),
    tiltJson(port, ["get", "session"]).catch(() => ({ items: [] })),
  ]);
  const procs = parsePs(ps);
  const empreintes = parseTop(top);
  const commandes = (cmds.items ?? [])
    .filter((c) => c.status?.running?.pid)
    .map((c) => ({ ressource: c.metadata?.annotations?.["tilt.dev/resource"] ?? c.metadata?.name, pid: c.status.running.pid }));
  const ressources = { ...parDocker(stats, noms), ...parRessource(commandes, procs, empreintes) };
  // Tilt lui-même, avec ce qu'il lance hors des ressources (flux de logs docker compose…)
  const pidTilt = session.items?.[0]?.status?.pid;
  const pris = new Set(commandes.flatMap((c) => arbre(c.pid, procs)));
  const tiltSeul = pidTilt ? arbre(pidTilt, procs).filter((p) => !pris.has(p)) : [];
  const parPid = new Map(procs.map((p) => [p.pid, p]));
  const tiltOctets = tiltSeul.reduce((a, p) => a + (empreintes.get(p) ?? parPid.get(p)?.memoire ?? 0), 0);
  const processus = Object.entries(parRessource(commandes, procs, empreintes)).reduce((a, [, o]) => a + o, 0);
  const vm = memoireVmDocker(procs, empreintes);
  return { ressources, tilt: tiltOctets, vm, total: processus + tiltOctets + vm, mac: mac(memsize, pression, niveau) };
}

async function logs(port, ressource, n = 400) {
  const brut = await tilt(port, ["logs", ressource], 20_000);
  const lignes = sansAnsi(brut).replace(/\r/g, "").split("\n");
  while (lignes.length && lignes.at(-1) === "") lignes.pop();
  return { ressource, lignes: lignes.slice(-Number(n)) };
}

async function cmd(port, ressource) {
  const c = await tiltJson(port, ["get", "cmd", `${ressource}:update`]).catch(() => null);
  const args = c?.spec?.args ?? [];
  // `sh -c "<commande>"` : on rend la commande seule
  const texte = args[0] === "sh" && args[1] === "-c" ? args.slice(2).join(" ") : args.join(" ");
  return { ressource, commande: texte || null, dossier: c?.spec?.dir ?? null };
}

async function action(port, verbe, noms) {
  if (!["enable", "disable", "trigger"].includes(verbe)) throw new Error(`action inconnue : ${verbe}`);
  if (!noms.length) throw new Error("aucune ressource");
  if (verbe === "trigger") {
    for (const n of noms) await tilt(port, ["trigger", n]);
  } else {
    await tilt(port, [verbe, ...noms]);
  }
  return { ok: true };
}

/**
 * « Clique » un uibutton comme l'interface web (vérifié sur Tilt 0.37.8) : le jeton de
 * session vient du cookie Tilt-Token de la page d'accueil, et part en cookie et en
 * X-CSRF-Token ; sans lui, 403.
 */
async function clique(port, nom, entreesJson) {
  const base = `http://localhost:${port}`;
  const accueil = await fetch(`${base}/`);
  const jeton = /Tilt-Token=([^;]+)/.exec(accueil.headers.get("set-cookie") ?? "")?.[1];
  if (!jeton) throw new Error("Tilt n'a pas donné de jeton de session");
  const objet = await tiltJson(port, ["get", "uibutton", nom]);
  const valeurs = JSON.parse(entreesJson || "{}");
  objet.status = {
    ...(objet.status ?? {}),
    lastClickedAt: new Date().toISOString().replace(/\.(\d{3})Z$/, ".$1000Z"),
    inputs: (objet.spec?.inputs ?? []).map((i) => {
      const v = valeurs[i.name];
      if (i.bool) return { name: i.name, bool: { value: v === true || v === "true" } };
      if (i.choice) return { name: i.name, choice: { value: String(v ?? i.choice.choices?.[0] ?? "") } };
      if (i.hidden) return { name: i.name, hidden: { value: i.hidden.value ?? "" } };
      return { name: i.name, text: { value: String(v ?? i.text?.defaultValue ?? "") } };
    }),
  };
  const r = await fetch(`${base}/proxy/apis/tilt.dev/v1alpha1/uibuttons/${encodeURIComponent(nom)}/status`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Cookie: `Tilt-Token=${jeton}`, "X-CSRF-Token": jeton },
    body: JSON.stringify(objet),
  });
  if (!r.ok) throw new Error(`Tilt a refusé le clic (${r.status}) : ${(await r.text()).slice(0, 200)}`);
  return { ok: true };
}

async function stop(port) {
  const session = await tiltJson(port, ["get", "session"]).catch(() => ({ items: [] }));
  let pid = session.items?.[0]?.status?.pid;
  if (!pid) pid = Number((await sortie("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]).catch(() => "")).trim().split("\n")[0]);
  if (!pid) throw new Error("processus Tilt introuvable");
  process.kill(pid, "SIGINT");
  return { ok: true, pid };
}

async function db(depot, cible) {
  if (!["local", "staging"].includes(cible)) throw new Error(`base inconnue : ${cible}`);
  await fs.writeFile(`${depot}/.tilt-db`, `${cible}\n`);
  return { ok: true, db: cible };
}

const [sous, ...args] = process.argv.slice(2);
const SOUS = {
  etat: () => etat(args[0], args[1]),
  memoire: () => memoire(args[0]),
  logs: () => logs(args[0], args[1], args[2]),
  cmd: () => cmd(args[0], args[1]),
  action: () => action(args[0], args[1], args.slice(2)),
  bouton: () => clique(args[0], args[1], args[2]),
  stop: () => stop(args[0]),
  db: () => db(args[0], args[1]),
};

try {
  if (!SOUS[sous]) throw new Error(`sous-commande inconnue : ${sous ?? "(aucune)"}`);
  process.stdout.write(`${JSON.stringify(await SOUS[sous]())}\n`);
} catch (e) {
  process.stdout.write(`${JSON.stringify({ erreur: String(e?.stderr || e?.message || e).trim().slice(0, 500) })}\n`);
  process.exitCode = 1;
}
