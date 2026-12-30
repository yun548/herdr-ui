/**
 * Les règles du panneau CI, sans réseau ni écran : lecture de la config,
 * agrégats des pipelines GitLab, regroupement des shards, durées, verdict,
 * état partagé, Qarth et prompt pour Claude. Couvert par `npm test`.
 */

export const PERIODES = [7, 14, 30];
export const PERIODE_DEFAUT = 7;
export const NB_MASTER = 12;

const TERMINES = ["SUCCESS", "FAILED"];
const EN_COURS = ["RUNNING", "PENDING", "CREATED", "WAITING_FOR_RESOURCE", "PREPARING", "SCHEDULED"];

const sans = (s) => String(s ?? "").replace(/\/+$/, "");

/** Remplace un `~` de tête par le dossier personnel. */
export function developpe(chemin, home) {
  const c = String(chemin ?? "");
  return c === "~" ? home : c.startsWith("~/") ? `${home}/${c.slice(2)}` : c;
}

/**
 * La config : pipelines.json (projets, depots) surchargé par ci.json
 * (projets, periode, qarth, moi). Tout est facultatif.
 * @param {string|null} pipelines  contenu de pipelines.json
 * @param {string|null} ci         contenu de ci.json
 */
export function lisConfig(pipelines, ci, home) {
  const lire = (txt, nom) => {
    if (txt == null || txt === "") return {};
    try {
      const o = JSON.parse(txt);
      return o && typeof o === "object" ? o : {};
    } catch {
      throw new Error(`${nom} illisible`);
    }
  };
  const p = lire(pipelines, "pipelines.json");
  const c = lire(ci, "ci.json");
  const liste = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()) : []);
  const projets = liste(c.projets).length ? liste(c.projets) : liste(p.projets);
  const periode = PERIODES.includes(Number(c.periode)) ? Number(c.periode) : PERIODE_DEFAUT;
  const q = c.qarth && typeof c.qarth === "object" ? c.qarth : null;
  const qarth = q && typeof q.url === "string" && q.url && typeof q.org === "string" && q.org ? { url: sans(q.url), org: q.org } : null;
  const moi = typeof c.moi === "string" && c.moi.trim() ? c.moi.trim() : null;
  return { projets, depots: sans(developpe(p.depots || "~/Documents", home)), periode, qarth, moi };
}

/** `test:e2e:frontend 3/4` → `test:e2e:frontend (shards)` ; sans shard, le nom tel quel. */
export function nomGroupe(nom) {
  const m = /^(.*\S)\s+\d+\/\d+$/.exec(String(nom ?? "").trim());
  return m ? `${m[1]} (shards)` : String(nom ?? "").trim();
}

/** Un pipeline GraphQL → ce qu'on garde. */
export function normalise(n, projet) {
  return {
    projet,
    iid: Number(n.iid),
    statut: String(n.status ?? "").toUpperCase(),
    ref: n.ref ?? "",
    source: n.source ?? null,
    duree: typeof n.duration === "number" ? n.duration : null,
    cree: n.createdAt ?? null,
    mr: n.mergeRequest ? { iid: Number(n.mergeRequest.iid), titre: n.mergeRequest.title ?? "", auteur: n.mergeRequest.author?.name ?? null, login: n.mergeRequest.author?.username ?? null } : null,
    jobs: (n.jobs?.nodes ?? [])
      .filter((j) => !j.allowFailure && !j.retried)
      .map((j) => ({ nom: j.name, etape: j.stage?.name ?? null })),
  };
}

export function mediane(valeurs) {
  const v = valeurs.filter((x) => typeof x === "number").sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Percentile par rang (plus proche rang) : p95 d'une liste de 20 = le 19e. */
export function percentile(valeurs, p) {
  const v = valeurs.filter((x) => typeof x === "number").sort((a, b) => a - b);
  if (!v.length) return null;
  return v[Math.min(v.length - 1, Math.max(0, Math.ceil((p / 100) * v.length) - 1))];
}

/** Taux de réussite 0..1 : succès / (succès + échecs), annulés et manuels exclus. */
export function tauxReussite(pipelines) {
  const ok = pipelines.filter((p) => p.statut === "SUCCESS").length;
  const ko = pipelines.filter((p) => p.statut === "FAILED").length;
  return ok + ko ? ok / (ok + ko) : null;
}

/** Les jobs en échec regroupés par nom (shards ensemble), du plus fréquent au moins fréquent. */
export function jobsQuiCassent(pipelines, racines = {}) {
  const groupes = new Map();
  for (const p of pipelines) {
    if (p.statut !== "FAILED") continue;
    for (const nom of new Set(p.jobs.map((j) => nomGroupe(j.nom)))) {
      const g = groupes.get(nom) ?? { nom, compte: 0, mr: [], master: 0, projets: new Set(), pipelines: [] };
      g.compte += 1;
      g.projets.add(p.projet);
      if (p.ref === racines[p.projet]) g.master += 1;
      if (p.mr && !g.mr.some((m) => m.iid === p.mr.iid && m.projet === p.projet)) g.mr.push({ ...p.mr, projet: p.projet });
      g.pipelines.push({ projet: p.projet, iid: p.iid, ref: p.ref });
      groupes.set(nom, g);
    }
  }
  return [...groupes.values()]
    .map((g) => ({ ...g, projets: [...g.projets] }))
    .sort((a, b) => b.compte - a.compte || a.nom.localeCompare(b.nom));
}

/** La case d'un pipeline master : ok, echec, attend (manuel, MEP), cours, autre. */
export function genreCase(statut) {
  if (statut === "SUCCESS") return "ok";
  if (statut === "FAILED") return "echec";
  if (statut === "MANUAL") return "attend";
  if (EN_COURS.includes(statut)) return "cours";
  return "autre";
}

/** Les N derniers pipelines de la branche par défaut, du plus ancien au plus récent. */
export function masterRecent(pipelines, racine, n = NB_MASTER) {
  return pipelines
    .filter((p) => p.ref === racine)
    .sort((a, b) => String(b.cree).localeCompare(String(a.cree)) || b.iid - a.iid)
    .slice(0, n)
    .reverse()
    .map((p) => ({ iid: p.iid, statut: p.statut, genre: genreCase(p.statut) }));
}

/** Master est rouge si le dernier pipeline terminé (ou en attente de MEP) a échoué. */
export function masterRouge(cases) {
  const dernier = [...cases].reverse().find((c) => c.genre !== "cours" && c.genre !== "autre");
  return dernier?.genre === "echec";
}

/**
 * Le relevé d'un projet.
 * @param {any[]} noeuds  les `pipelines.nodes` GraphQL
 */
export function resumeProjet(projet, racine, noeuds) {
  const pipelines = noeuds.map((n) => normalise(n, projet));
  const cases = masterRecent(pipelines, racine);
  return { projet, racine, pipelines, cases, masterRouge: masterRouge(cases), masterEnCours: cases.some((c) => c.genre === "cours") };
}

/** Durée en secondes → « 67 min », « 1 h 07 », « 42 s ». */
export function duree(s) {
  if (typeof s !== "number") return "—";
  if (s < 90) return `${Math.round(s)} s`;
  const min = Math.round(s / 60);
  if (min < 120) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}

/** Les agrégats de tous les projets. */
export function agrege(resumes) {
  const racines = Object.fromEntries(resumes.map((r) => [r.projet, r.racine]));
  const pipelines = resumes.flatMap((r) => r.pipelines);
  const estMaster = (p) => p.ref === racines[p.projet];
  const master = pipelines.filter(estMaster);
  const mr = pipelines.filter((p) => !estMaster(p) && p.mr);
  const reussisMr = mr.filter((p) => p.statut === "SUCCESS");
  const durees = reussisMr.map((p) => p.duree);
  const echecs = pipelines.filter((p) => p.statut === "FAILED");
  const masterTermines = master.filter((p) => TERMINES.includes(p.statut));
  return {
    total: pipelines.length,
    nMaster: master.length,
    nMr: mr.length,
    nbMr: new Set(mr.map((p) => `${p.projet}!${p.mr.iid}`)).size,
    taux: tauxReussite(pipelines),
    masterReussis: masterTermines.filter((p) => p.statut === "SUCCESS").length,
    masterTermines: masterTermines.length,
    echecs: echecs.length,
    mediane: mediane(durees),
    p95: percentile(durees, 95),
    jobs: jobsQuiCassent(pipelines, racines),
  };
}

/** Le verdict en une phrase : `{ marque, titre, faits }`. */
export function verdict(resumes, agg, periode) {
  const principal = resumes[0];
  const rouge = Boolean(principal?.masterRouge);
  const haut = agg.jobs[0];
  let cause = "";
  if (haut) {
    const surMaster = haut.master > haut.compte / 2;
    cause = ` — ${haut.nom} casse ${surMaster ? "master" : "les MR"}`;
  }
  const titre = rouge ? `master est rouge${cause}` : `master est vert${cause}`;
  const faits = [`${periode} j`, `master ${agg.masterReussis}/${agg.masterTermines} réussis`];
  faits.push(agg.echecs ? `${agg.echecs} pipeline${agg.echecs > 1 ? "s" : ""} en échec${haut ? `, surtout ${haut.nom}` : ""}` : "aucun pipeline en échec");
  return { marque: rouge ? "blocked" : "done", titre, faits: faits.join(" · ") };
}

/** Les MR (distinctes) d'un jeu de pipelines, avec leur dernier pipeline terminé : rouge s'il a échoué. */
export function mrDeLaListe(pipelines) {
  const parMr = new Map();
  for (const p of pipelines) {
    if (!p.mr) continue;
    const cle = `${p.projet}!${p.mr.iid}`;
    const m = parMr.get(cle) ?? { projet: p.projet, iid: p.mr.iid, titre: p.mr.titre, dernier: null };
    if (TERMINES.includes(p.statut)) {
      const d = m.dernier;
      if (!d || String(p.cree).localeCompare(String(d.cree)) > 0 || (p.cree === d.cree && p.iid > d.iid)) m.dernier = p;
    }
    parMr.set(cle, m);
  }
  return [...parMr.values()].map((m) => ({ projet: m.projet, iid: m.iid, titre: m.titre, rouge: m.dernier?.statut === "FAILED", jobs: m.dernier?.statut === "FAILED" ? [...new Set(m.dernier.jobs.map((j) => nomGroupe(j.nom)))] : [] }));
}

/** Les mêmes relevés, réduits aux pipelines de MR dont l'auteur est `login` (casse ignorée). */
export function filtreMoi(resumes, login) {
  const moi = String(login ?? "").toLowerCase();
  return resumes.map((r) => ({
    ...r,
    pipelines: moi ? r.pipelines.filter((p) => p.mr && p.ref !== r.racine && String(p.mr.login ?? "").toLowerCase() === moi) : [],
  }));
}

/**
 * Le verdict « mes MR » : rouge si au moins une MR a son dernier pipeline terminé en échec.
 * @param {any[]} resumesMoi  sortie de filtreMoi
 */
export function verdictMoi(resumesMoi, aggMoi, periode) {
  const mrs = mrDeLaListe(resumesMoi.flatMap((r) => r.pipelines));
  const rouges = mrs.filter((m) => m.rouge);
  const compte = new Map();
  for (const m of rouges) for (const j of m.jobs) compte.set(j, (compte.get(j) ?? 0) + 1);
  const cause = [...compte.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  const faits = [`${periode} j`, `${aggMoi.nbMr} MR`, `${aggMoi.total} pipeline${aggMoi.total > 1 ? "s" : ""}`, aggMoi.echecs ? `${aggMoi.echecs} en échec` : "aucun échec"].join(" · ");
  if (!mrs.length) return { marque: "done", titre: "aucune MR de toi sur la période", faits };
  if (!rouges.length) return { marque: "done", titre: "tes MR passent", faits };
  const n = rouges.length;
  return { marque: "blocked", titre: `${n} de tes MR ${n > 1 ? "sont rouges" : "est rouge"}${cause ? ` — ${cause} casse` : ""}`, faits };
}

/** Les tranches `{ apres, avant }` (ISO) de `jours` jours entre `debut` et `fin` (ms) ; la dernière est ouverte (avant: null). */
export function tranches(debut, fin, jours = 2) {
  const pas = jours * 86_400_000;
  const res = [];
  for (let d = debut; d < fin; d += pas) {
    const suite = d + pas;
    res.push({ apres: new Date(d).toISOString(), avant: suite < fin ? new Date(suite).toISOString() : null });
  }
  return res.length ? res : [{ apres: new Date(debut).toISOString(), avant: null }];
}

/** Retire les doublons (un pipeline peut changer de tranche en cours de lecture) : le dernier lu gagne, par `iid`. */
export function dedoublonne(noeuds) {
  return [...new Map(noeuds.map((n) => [String(n.iid), n])).values()];
}

/**
 * Que montrer pour une période ? `donnees` : le relevé en cache (ou null),
 * `relire` : faut-il en lancer un (absent ou plus vieux que `cadence`),
 * `attente` : rien à montrer encore pour cette période.
 * @param {Map<number, {etat: any, lu: number}>} cache
 */
export function affichage(cache, periode, maintenant, cadence) {
  const c = cache.get(periode);
  if (!c) return { donnees: null, relire: true, attente: true };
  return { donnees: c.etat, relire: maintenant - c.lu >= cadence, attente: false };
}

/** Ce que lisent les autres mods : `ci.etat`. */
export function etatPartage(resumes) {
  const principal = resumes[0];
  if (principal?.masterRouge) return "blocked";
  if (resumes.some((r) => r.masterEnCours)) return "working";
  return "done";
}

/** La réponse de Qarth `/flaky/tests` → la carte. */
export function resumeQarth(json) {
  const items = Array.isArray(json?.items) ? json.items : [];
  return {
    etat: "ok",
    total: Number.isFinite(json?.total) ? json.total : items.length,
    items: items.slice(0, 8).map((i) => ({
      projet: i.project?.name ?? i.project?.slug ?? "",
      fichier: i.file ?? "",
      nom: Array.isArray(i.titlePath) && i.titlePath.length ? i.titlePath.join(" › ") : (i.file ?? ""),
      taux: Number(i.flakeRate) || 0,
      flakes: Number(i.flakes) || 0,
      runs: Number(i.runsInWindow) || 0,
      corrige: Boolean(i.likelyFixed),
    })),
  };
}

/** Le chemin du clone d'un projet : `depots` + dernier segment du chemin GitLab. */
export function depotDe(projet, depots) {
  return `${sans(depots)}/${projet.split("/").pop()}`;
}

/** Le premier message de la session Claude pour un job qui casse. */
export function promptJob(job, projet, periode) {
  const mrs = job.mr
    .slice(0, 8)
    .map((m) => `!${m.iid}${m.titre ? ` « ${m.titre} »` : ""}`)
    .join(", ");
  const pipes = job.pipelines
    .slice(0, 8)
    .map((p) => `#${p.iid} (${p.ref})`)
    .join(", ");
  return [
    `Le job « ${job.nom} » casse la CI de ${projet} : ${job.compte} pipeline${job.compte > 1 ? "s" : ""} en échec sur ${periode} jours, dont ${job.master} sur la branche par défaut.`,
    mrs ? `MR concernées : ${mrs}.` : null,
    `Pipelines : ${pipes}.`,
    "",
    "Lis les logs des jobs en échec avec `glab` (glab ci trace, glab api), trouve la cause commune (code, flakiness, infra, timeout), puis propose un correctif. Ne pousse rien et ne change rien d'externe sans mon accord.",
  ]
    .filter((l) => l !== null)
    .join("\n");
}
