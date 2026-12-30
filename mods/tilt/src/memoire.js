/**
 * La mémoire de Tilt, de Docker et du Mac, à la manière de
 * LokkiApp/scripts/tilt-usage.mjs : le RSS de `ps` sous-estime sur Mac (mémoire
 * compressée), l'empreinte de `top` est celle du Moniteur d'activité.
 * Pur : les sorties des commandes entrent, des nombres sortent.
 */

/** « 15360M », « 1.2G », « 512K » → octets. */
export function octets(texte) {
  const m = /^([\d.]+)\s*([KMGT]?)i?B?/i.exec(String(texte ?? "").trim());
  if (!m) return 0;
  return Number(m[1]) * 1024 ** "BKMGT".indexOf((m[2] || "B").toUpperCase());
}

/** `ps -A -o pid=,ppid=,rss=,comm=` → [{ pid, ppid, memoire, commande }]. */
export function parsePs(sortie) {
  return String(sortie ?? "")
    .split("\n")
    .map((l) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(l))
    .filter(Boolean)
    .map(([, pid, ppid, rss, commande]) => ({ pid: Number(pid), ppid: Number(ppid), memoire: Number(rss) * 1024, commande }));
}

/** `top -l 2 -s 1 -stats pid,mem` → Map pid → empreinte (le second échantillon). */
export function parseTop(sortie) {
  const bloc = String(sortie ?? "").split(/^PID.*$/m).at(-1) ?? "";
  return new Map(
    bloc.split("\n")
      .filter((l) => /^\s*\d/.test(l))
      .map((l) => l.trim().split(/\s+/))
      .map(([pid, mem]) => [Number(pid), octets(mem)]),
  );
}

/** Les pid d'un arbre de processus, racine comprise. */
export function arbre(pid, procs) {
  const enfants = new Map();
  for (const p of procs) {
    if (!enfants.has(p.ppid)) enfants.set(p.ppid, []);
    enfants.get(p.ppid).push(p.pid);
  }
  const connus = new Set(procs.map((p) => p.pid));
  const pids = connus.has(pid) ? [pid] : [];
  for (let i = 0; i < pids.length; i++) {
    for (const e of enfants.get(pids[i]) ?? []) if (e !== pids[i] && !pids.includes(e)) pids.push(e);
  }
  return pids;
}

/**
 * La mémoire de chaque ressource : la somme de l'arbre de chacun de ses processus.
 * @param {{ ressource: string, pid: number }[]} commandes  les cmd Tilt qui tournent
 * @param {{ pid: number, ppid: number, memoire: number }[]} procs
 * @param {Map<number, number>} empreintes  de `top` ; à défaut le RSS
 */
export function parRessource(commandes, procs, empreintes = new Map()) {
  const parPid = new Map(procs.map((p) => [p.pid, p]));
  const pris = new Set();
  const total = {};
  for (const { ressource, pid } of commandes) {
    for (const p of arbre(pid, procs)) {
      if (pris.has(p)) continue;
      pris.add(p);
      total[ressource] = (total[ressource] ?? 0) + (empreintes.get(p) ?? parPid.get(p)?.memoire ?? 0);
    }
  }
  return total;
}

/** La VM de Docker Desktop (ou équivalent) : tout ce qui tourne dans les conteneurs. */
const VM_DOCKER = /Virtualization\.VirtualMachine|qemu-system|com\.docker\.krun|vfkit|krunkit/;

export function memoireVmDocker(procs, empreintes = new Map()) {
  return procs.filter((p) => VM_DOCKER.test(p.commande)).reduce((a, p) => a + (empreintes.get(p.pid) ?? p.memoire), 0);
}

/**
 * `docker stats --no-stream --format '{{json .}}'` et `docker ps --format '{{.Names}}\t{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.service"}}'`
 * → { <service compose>: octets } pour le projet donné.
 */
export function parDocker(stats, noms, projet = "lokki") {
  const services = new Map(
    String(noms ?? "").trim().split("\n").filter(Boolean)
      .map((l) => l.split("\t"))
      .filter(([, p]) => p === projet)
      .map(([nom, , service]) => [nom, service]),
  );
  const total = {};
  for (const l of String(stats ?? "").trim().split("\n").filter(Boolean)) {
    let c;
    try {
      c = JSON.parse(l);
    } catch {
      continue;
    }
    const service = services.get(c.Name);
    if (service) total[service] = (total[service] ?? 0) + octets(String(c.MemUsage ?? "").split("/")[0]);
  }
  return total;
}

const PRESSION = { 1: "normale", 2: "élevée", 4: "critique" };

/**
 * Le Mac : `sysctl -n hw.memsize`, `memory_pressure -Q`, `sysctl -n kern.memorystatus_vm_pressure_level`.
 * → { total, utilisee, pression: normale | élevée | critique | null }
 */
export function mac(memsize, pressionQ, niveau) {
  const total = Number(String(memsize ?? "").trim()) || 0;
  const libre = Number(/(\d+)%/.exec(String(pressionQ ?? ""))?.[1]);
  return {
    total,
    utilisee: total && Number.isFinite(libre) ? Math.round(total * (1 - libre / 100)) : null,
    pression: PRESSION[String(niveau ?? "").trim()] ?? null,
  };
}

/** Garde le plus haut de chaque ressource. */
export function pics(anciens, mesures) {
  const sortie = { ...(anciens ?? {}) };
  for (const [nom, o] of Object.entries(mesures ?? {})) if (o > (sortie[nom] ?? 0)) sortie[nom] = o;
  return sortie;
}
