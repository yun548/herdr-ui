/**
 * Panneau Pipelines : les pipelines GitLab de mes branches, dans l'application
 * Herdr. Conception : docs/superpowers/specs/2026-12-21-herdr-mod-desktop-design.md
 *
 * Ce fichier ne contient que l'hôte et l'affichage. Les règles (ce qui entre
 * dans la liste, ce qu'une ligne montre) vivent dans src/, sans rien savoir de
 * Herdr, et sont couvertes par `npm test`.
 */

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Progress, ProgressTrack, ProgressIndicator } from "gpui-base";
import {
  exec,
  theme,
  window as win,
  checking,
  knownAgents,
  readTextFile,
  home,
  appHome,
  run,
  setShared,
} from "herdr";

import { selectVisible } from "./src/select.js";
import { needsJobs, buildRow, markOf } from "./src/rows.js";
import { fetchPipelines, fetchJobs, retryJob, fetchTrace, fetchUsername, fetchOpenMrs } from "./src/gitlab.js";
import { etatLed, pireEtat } from "./src/etat.js";
import { construireMrs } from "./src/mrs.js";
import { lireConfig, CONFIG_FICHIER } from "./src/config.js";
import {
  buildFixPrompt,
  mainCheckout,
  repoName,
  worktreeRoot,
  worktreePath,
  worktreeAddArgs,
  peutCorriger,
} from "./src/fix.js";

/*
 * Rien de personnel ici : les projets suivis et le dossier des clones viennent
 * de ~/.config/herdr-app/pipelines.json (src/config.js), l'identifiant GitLab
 * du compte connecté à glab (fetchUsername).
 */

/** Assez souvent pour suivre un pipeline, assez rare pour ne pas fâcher l'API. */
const CADENCE_MS = 30_000;

/** Lu par la barre d'onglets, qui affiche le nombre de pipelines à côté du titre. */
const COMPTE_PARTAGE = "pipelines.compte";

/** Pire état des lignes visibles ("blocked"|"working"|"done"|"idle", null sans ligne) : la LED de l'onglet. */
const ETAT_PARTAGE = "pipelines.etat";

/** { [branche source]: { iid, url, ci, review, draft } } : les MR ouvertes, pour les pastilles de la barre latérale. */
const MRS_PARTAGE = "pipelines.mrs";

/**
 * Lanceur réel : `glab api …`, stdout rendu tel quel.
 *
 * `exec` de l'hôte tourne avec le vrai environnement de la personne — HOME, PATH,
 * authentification comprise. C'est ce qui rend inutile la résolution explicite
 * du binaire qu'imposait le TUI, dont le PATH était amputé.
 *
 * @type {import('./src/gitlab.js').Runner}
 */
async function glab(args) {
  const r = await exec("glab", args, { timeout: 20_000 });
  if (r.code !== 0) {
    const detail = (r.stderr || "").trim() || `code ${r.code}`;
    throw new Error(`glab ${args.join(" ")} — ${detail}`);
  }
  return r.stdout;
}

export default class Pipelines extends View {
  init(_props, cx) {
    /** @type {import('./src/rows.js').Row[]} */
    this.rows = [];
    this.error = null;
    this.message = null;
    this.chargement = true;
    this.vuA = null;
    /** @type {import('./src/config.js').Config | null} */
    this.config = null;
    /** Lu une fois sur le compte glab : il ne change pas en cours de route. */
    this.utilisateur = null;
    /** Branches des MR dont la personne n'est pas l'autrice, lues une fois chacune. */
    this.mrConnues = new Map();

    // `herdr-app check` exécute init pour de vrai : pas de minuterie ni d'appel
    // réseau sous vérification.
    if (checking()) {
      this.chargement = false;
      return;
    }

    this.refresh(cx);
    cx.timer.every(CADENCE_MS, (cx) => {
      // Fenêtre cachée : rien à montrer, donc rien à demander à GitLab.
      if (win()?.visible === false) return;
      this.refresh(cx);
    });
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      try {
        // Relue à chaque tour : une modification du fichier se voit sans
        // redémarrer Herdr.
        const config = lireConfig(
          await readTextFile(`${appHome()}/${CONFIG_FICHIER}`),
          home(),
        );
        this.config = config;
        this.utilisateur ??= await fetchUsername(glab);

        const bruts = [];
        for (const projet of config.projets) {
          bruts.push(...(await fetchPipelines(projet, this.utilisateur, glab, this.mrConnues)));
        }

        // Les MR ouvertes : un appel de liste par projet. Un échec garde la
        // dernière carte connue et ne bloque pas les pipelines.
        try {
          const mrs = [];
          for (const projet of config.projets) {
            mrs.push(...(await fetchOpenMrs(projet, this.utilisateur, glab)));
          }
          // Les pipelines déjà lus (triés du plus récent au plus ancien) servent de repli pour le CI.
          const statuts = new Map();
          for (const p of bruts) if (!statuts.has(p.branch)) statuts.set(p.branch, p.status);
          setShared(MRS_PARTAGE, construireMrs(mrs, statuts));
        } catch {
          /* dernière carte conservée */
        }

        const visibles = selectVisible(bruts, new Date());

        const rows = [];
        for (const p of visibles) {
          // Un pipeline passé n'a ni job fautif ni avancement à montrer :
          // on s'épargne une requête par ligne.
          const jobs = needsJobs(p) ? await fetchJobs(p.project, p.id, glab) : null;
          rows.push(buildRow(p, jobs));
        }

        this.rows = rows;
        // Le nombre s'affiche dans l'onglet « Pipelines » (mods/onglets) : plus de titre ici.
        setShared(COMPTE_PARTAGE, rows.length);
        setShared(ETAT_PARTAGE, pireEtat(rows));
        this.error = null;
        this.vuA = new Date();
      } catch (e) {
        // On garde la dernière liste connue : un jeton expiré ou le réseau
        // coupé ne doit pas vider le panneau sous les yeux de la personne.
        this.error = String(e?.message ?? e);
      } finally {
        this.chargement = false;
        cx.notify();
      }
    });
  }

  ouvrir(url) {
    // Aucune commande de l'app n'ouvre une URL : on passe par le système.
    exec("open", [url]).catch(() => {});
  }

  relancer(row, cx) {
    if (!row.failed) return;
    const nom = row.failed.name;
    this.message = `relance de ${nom}…`;
    cx.notify();

    cx.spawn(async (cx) => {
      try {
        await retryJob(row.pipeline.project, row.failed.id, glab);
        this.message = `${nom} relancé`;
      } catch (e) {
        this.message = null;
        this.error = String(e?.message ?? e);
      }
      cx.notify();
      this.refresh(cx);
    });
  }

  /**
   * Claude Code de préférence, sinon le premier agent installé. `null` si la
   * machine n'en a aucun : les boutons de correction n'ont alors rien à lancer.
   */
  async agentChoisi() {
    const installes = (await knownAgents()).filter((a) => a.installed);
    return installes.find((a) => a.key === "claude") ?? installes[0] ?? null;
  }

  /**
   * Confie la correction à un agent neuf : le log du job raté devient son
   * premier message. `worktree` choisit entre le dépôt principal — où l'agent
   * se place lui-même sur la branche — et une worktree neuve, déjà dessus.
   */
  corriger(row, { worktree }, cx) {
    if (!row.failed) return;

    cx.spawn(async (cx) => {
      try {
        const agent = await this.agentChoisi();
        if (!agent) throw new Error("Aucun agent installé.");

        this.message = "récupération du log…";
        this.error = null;
        cx.notify();

        const p = row.pipeline;
        const principal = mainCheckout(p.project, this.config.depots);
        // Un job sans trace (tué tôt, log expiré) ne doit pas empêcher la
        // correction : buildFixPrompt sait partir sans section log.
        const trace = await fetchTrace(p.project, row.failed.id, glab).catch(() => "");
        const dossier = worktree ? await this.creerWorktree(p, principal) : principal;

        // Sans `name`, l'espace suit son dossier et se range sous son dépôt —
        // c'est ce que fait le mod worktree livré avec Herdr.
        run("space.new", {
          folder: dossier,
          argv: agent.run,
          task: buildFixPrompt(row, trace, { surLaBranche: worktree }),
        });
        this.message = "correction confiée à un agent";
      } catch (e) {
        this.message = null;
        this.error = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  /**
   * Une worktree sur la branche fautive, au même endroit et sous le même nom
   * que celles du mod worktree. Rend son chemin ; lève si git refuse, et rien
   * n'est lancé.
   */
  async creerWorktree(p, principal) {
    const git = async (args, timeout) => exec("git", args, { cwd: principal, timeout });
    const echec = (r, quoi) => new Error((r.stderr || "").trim() || `git ${quoi} — code ${r.code}`);

    const amont = await git(["fetch", "origin", p.branch]);
    if (amont.code !== 0) throw echec(amont, "fetch");

    const local = await git(["show-ref", "--verify", "--quiet", `refs/heads/${p.branch}`]);
    const racine = worktreeRoot(await readTextFile(`${appHome()}/settings.json`), home());
    const chemin = worktreePath(racine, repoName(p.project), p.branch);

    // Une worktree neuve recopie tout l'arbre : la minute par défaut ne suffit pas.
    const ajout = await git(worktreeAddArgs(chemin, p.branch, local.code === 0), 600_000);
    if (ajout.code !== 0) throw echec(ajout, "worktree add");

    return chemin;
  }

  render(cx) {
    const t = theme();

    return v_flex()
      .size_full()
      .bg(t.chrome)
      .text_size(15)
      .child(this.corps(t, cx))
      .child(this.pied(t));
  }

  corps(t, cx) {
    if (this.chargement && this.rows.length === 0) {
      return v_flex().p(10).child(div().text_color(t.dim).child("Lecture de GitLab…"));
    }

    // L'erreur s'affiche en pied : « aucun pipeline » mentirait.
    if (this.rows.length === 0 && this.error) return v_flex();

    if (this.rows.length === 0) {
      return v_flex()
        .p(10)
        .child(div().text_color(t.dim).child("Aucun pipeline des 4 dernières heures."));
    }

    return v_flex()
      .p(6)
      .gap(2)
      .children(this.rows.map((row) => this.ligne(row, t, cx)));
  }

  /** Une ligne : la marque d'état, la branche, puis ce qu'il faut en dire. */
  ligne(row, t, cx) {
    const p = row.pipeline;
    const echoue = p.status === "failed";

    const ligne = h_flex()
      .id(`p-${p.id}`)
      .px(8)
      .py(7)
      .gap(10)
      .rounded(5)
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.ouvrir(p.webUrl))
      .child(this.marque(p, t))
      .child(
        // flex_1 + min_w_0 : un nom de branche long se tronque au lieu de
        // pousser le bouton Relancer hors du panneau.
        v_flex()
          .flex_1()
          .min_w_0()
          .gap(1)
          .child(div().truncate().text_color(t.foreground).child(p.branch))
          .child(div().truncate().text_color(t.dim).text_size(13).child(this.detail(row)))
          .child(this.barre(row, t)),
      );

    // Relancer n'a de sens que sur un échec dont on connaît le job fautif.
    if (!echoue || !row.failed) return ligne;

    // Corriger ici, corriger ailleurs, relancer : les trois serrés ensemble,
    // pour que le grand écart de la ligne reste entre la branche et eux.
    // Relancer marche sur l'identifiant du job, donc toujours ; corriger a
    // besoin d'une vraie branche où envoyer l'agent.
    const actions = h_flex().gap(2).flex_none();
    if (peutCorriger(row)) {
      actions
        .child(this.bouton(`f-${p.id}`, "✎", (_e, cx) => this.corriger(row, { worktree: false }, cx), t))
        .child(this.bouton(`w-${p.id}`, "⑂", (_e, cx) => this.corriger(row, { worktree: true }, cx), t));
    }

    return ligne.child(
      actions.child(this.bouton(`r-${p.id}`, "↻", (_e, cx) => this.relancer(row, cx), t)),
    );
  }

  /** Un bouton d'action de ligne : tous la même forme, seul le glyphe change. */
  bouton(id, glyphe, onClick, t) {
    return div()
      .id(id)
      .px(7)
      .py(3)
      .rounded(5)
      .text_size(17)
      .flex_none()
      .text_color(t.muted)
      .hover((s) => s.bg(t.raised).text_color(t.accent))
      .on_click(onClick)
      .child(glyphe);
  }

  /**
   * Une barre fine sous le détail, pour ce qui tourne : la part des jobs
   * terminés. Rien sinon — un pipeline fini ou en attente n'avance pas.
   */
  barre(row, t) {
    if (markOf(row.pipeline.status) !== "tourne" || row.ratio === null) return div();
    const pct = Math.round(row.ratio * 100);

    return Progress.new(`b-${row.pipeline.id}`)
      .value(pct)
      .mt(4)
      .child(
        ProgressTrack.new()
          .w_full()
          .h(3)
          .rounded(2)
          .overflow_hidden()
          .bg(t.border)
          .child(
            ProgressIndicator.new()
              .h_full()
              .w(`${pct}%`)
              .rounded(2)
              .bg(t.working)
              .transition("width", 400),
          ),
      );
  }

  /** La LED d'état (même code dans chaque mod) : douille de 12 px et un repère par état. */
  marque(p, t) {
    const etat = etatLed(p.status);
    const socle = div().size(12).flex_none().flex().items_center().justify_center().rounded_full().bg("#0000004d");
    if (etat === "working") return socle.child(div().size(8).rounded_full().bg(t.working));
    if (etat === "blocked") return socle.child(div().size(7).rounded(1).bg(t.blocked));
    if (etat === "done") return socle.child(div().size(8).rounded_full().border(1.5).border_color(t.done));
    return socle.child(div().size(5).rounded_full().bg(t.idle + "80"));
  }

  detail(row) {
    if (row.failed) return row.failed.name;
    if (markOf(row.pipeline.status) === "attend") return "attend un déclenchement";
    if (row.progress) return row.progress;
    return row.pipeline.project.split("/").pop() ?? "";
  }

  pied(t) {
    if (this.error) {
      return v_flex()
        .px(10)
        .py(6)
        .border_t_1()
        .border_color(t.border)
        .child(div().text_color(t.ansi1).text_size(13).child(this.error));
    }
    if (this.message) {
      return v_flex()
        .px(10)
        .py(6)
        .child(div().text_color(t.accent).text_size(13).child(this.message));
    }
    return div();
  }
}
