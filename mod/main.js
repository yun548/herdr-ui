/**
 * Panneau Pipelines : les pipelines GitLab de mes branches, dans l'application
 * Herdr. Conception : docs/superpowers/specs/2026-12-21-herdr-mod-desktop-design.md
 *
 * Ce fichier ne contient que l'hôte et l'affichage. Les règles (ce qui entre
 * dans la liste, ce qu'une ligne montre) vivent dans src/, sans rien savoir de
 * Herdr, et sont couvertes par `npm test`.
 */

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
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
  shared,
  agents,
  panes,
  spaces,
} from "herdr";

import { selectVisible } from "./src/select.js";
import { needsJobs, buildRow } from "./src/rows.js";
import { fetchPipelines, fetchJobs, fetchStages, retryJob, fetchTrace, fetchUsername } from "./src/gitlab.js";
import { etatLed, pireEtat } from "./src/etat.js";
import { grouperParEtat, compterParEtat } from "./src/groupes.js";
import { ageLabel, luIlYA } from "./src/age.js";
import { agentSurBranche, couleurEspace } from "./src/agents.js";
import { lireConfig, CONFIG_FICHIER } from "./src/config.js";
import {
  buildFixPrompt,
  mainCheckout,
  repoName,
  worktreeRoot,
  worktreePath,
  worktreeAddArgs,
  peutCorriger,
  espaceDuDepot,
} from "./src/fix.js";

/**
 * Le rouge des échecs (cases et job fautif). Le `blocked` du thème est un
 * corail qui se confond avec l'orange des avertissements de GitLab, et son
 * `ansi1` tire vers le rose : un rouge franc, aussi clair que la palette.
 */
const ROUGE_ECHEC = "#f2655f";

/** Le petit texte gris (âges, compteurs, détails) : Fira Code, livrée dans mods/sheet-tree/fonts/. */
const MONO = "Fira Code";
/** Le texte de l'interface en 500 (Medium) ; le petit texte gris en Fira Code se remet à 400. */
const POIDS = 500;
const graisse = (el) => div().size_full().flex().flex_col().font_weight(POIDS).child(el);

/*
 * Rien de personnel ici : les projets suivis et le dossier des clones viennent
 * de ~/.config/herdr-app/pipelines.json (src/config.js), l'identifiant GitLab
 * du compte connecté à glab (fetchUsername).
 */

/** Le « lu il y a … » du pied se rafraîchit sans attendre la lecture suivante. */
const AGE_MS = 10_000;

/** Assez souvent pour suivre un pipeline, assez rare pour ne pas fâcher l'API. */
const CADENCE_MS = 30_000;

/** Lu par la barre d'onglets, qui affiche le nombre de pipelines à côté du titre. */
const COMPTE_PARTAGE = "pipelines.compte";

/** Pire état des lignes visibles ("blocked"|"working"|"done"|"idle", null sans ligne) : la LED de l'onglet. */
const ETAT_PARTAGE = "pipelines.etat";

/** { [branche source]: { iid, url, ci, review, draft } } : les MR ouvertes, pour les pastilles de la barre latérale. */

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
    cx.timer.every(AGE_MS, (cx) => {
      if (win()?.visible === false) return;
      cx.notify();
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

        const visibles = selectVisible(bruts, new Date());

        const rows = [];
        for (const p of visibles) {
          // Un pipeline passé n'a ni job fautif ni avancement à montrer :
          // on s'épargne une requête par ligne.
          // Les jobs donnent le fautif et l'avancement ; les stages, les cases
          // telles que GitLab les dessine.
          const [jobs, stages] = needsJobs(p)
            ? await Promise.all([fetchJobs(p.project, p.id, glab), fetchStages(p.project, p.id, glab)])
            : [null, null];
          rows.push(buildRow(p, jobs, stages));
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

        const reglages = await readTextFile(`${appHome()}/settings.json`).catch(() => null);
        const ou = this.lancerDansLeDepot(p, principal, reglages, {
          folder: dossier,
          argv: agent.run,
          task: buildFixPrompt(row, trace, { surLaBranche: worktree }),
        });
        this.message = `correction confiée à un agent, ${ou}`;
      } catch (e) {
        this.message = null;
        this.error = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  /**
   * Un seul space par dépôt : l'agent ouvre un onglet dans le space qui tient
   * déjà le dépôt, qu'il travaille dans le dépôt principal ou dans une worktree.
   * Sans space pour ce dépôt, on en crée un sur le dossier du dépôt — jamais sur
   * celui d'une worktree, qui passerait sinon pour un second space du dépôt.
   * Rend où l'agent est parti, pour le message du pied.
   */
  lancerDansLeDepot(p, principal, reglages, lancement) {
    // Lue sans exiger un settings.json valide : ici elle ne sert qu'à
    // reconnaître un space ouvert dans une worktree du dépôt.
    let racineDepot = "";
    try {
      racineDepot = `${worktreeRoot(reglages, home())}/${repoName(p.project)}`;
    } catch {}

    const espace = espaceDuDepot(spaces(), principal, racineDepot);
    if (espace) {
      run("tab.new", { space: espace.id, ...lancement });
      return `onglet dans ${espace.name}`;
    }

    if (lancement.folder === principal) {
      run("space.new", lancement);
      return "nouveau space";
    }

    // Worktree sans space du dépôt : le space prend le dossier du dépôt, l'agent
    // un onglet dans la worktree. Le nouveau space prend le focus, donc un
    // tab.new sans `space` y atterrit aussi si la liste n'est pas encore à jour.
    const avant = new Set(spaces().map((s) => s.id));
    run("space.new", { folder: principal });
    const neuf = spaces().find((s) => !avant.has(s.id));
    run("tab.new", neuf ? { space: neuf.id, ...lancement } : lancement);
    return "nouveau space";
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
    return graisse(this.vue(cx));
  }

  vue(cx) {
    const t = theme();

    return v_flex()
      .size_full()
      .bg(t.chrome)
      .text_size(15)
      .child(this.corps(t, cx))
      .child(this.pied(t, cx));
  }

  corps(t, cx) {
    if (this.chargement && this.rows.length === 0) {
      return v_flex().flex_1().p(10).child(div().font_family(MONO).font_weight(400).text_color(t.dim).child("Lecture de GitLab…"));
    }

    // L'erreur s'affiche en pied : « aucun pipeline » mentirait.
    if (this.rows.length === 0 && this.error) return v_flex().flex_1();

    if (this.rows.length === 0) {
      return v_flex()
        .flex_1()
        .p(10)
        .child(div().font_family(MONO).font_weight(400).text_color(t.dim).child("Aucun pipeline des 4 dernières heures."));
    }

    // Lus une fois par rendu : tous les agents et leurs panes, pour toutes les lignes.
    const contexte = {
      now: new Date(),
      agents: agents(),
      panes: panes(),
      couleurs: shared("space.colors") ?? {},
    };

    return v_flex()
      .id("pipelines-liste")
      .flex_1()
      .min_h_0()
      .overflow_y_scroll()
      .px(8)
      .py(10)
      .gap(10)
      .children(
        grouperParEtat(this.rows).map((g) =>
          v_flex()
            .gap(2)
            .child(this.titre(g.titre, g.rows.length, t))
            .children(g.rows.map((row) => this.ligne(row, g.cle, t, contexte))),
        ),
      );
  }

  /** Titre de section façon sérigraphie : libellé encadré, effectif, puis un filet. */
  titre(libelle, n, t) {
    return h_flex()
      .items_center()
      .gap(8)
      .px(6)
      .pt(4)
      .pb(6)
      .child(
        div()
          .flex_none()
          .px(5)
          .rounded(2)
          .border(1)
          .border_color(t.muted)
          .text_size(9.5)
          .line_height("14px")
          .font_semibold()
          .text_color(t.foreground)
          .child(libelle.toUpperCase()),
      )
      .child(div().font_family(MONO).font_weight(400).text_color(t.dim).text_size(11).child(String(n)))
      .child(div().flex_1().h(1).bg(t.border));
  }

  /**
   * Une ligne. Première ligne : LED, branche, âge. En dessous — sauf pour les
   * pipelines terminés ou en attente, qui tiennent sur une seule ligne — l'agent
   * qui travaille sur la branche, les cellules de jobs, puis le détail et les
   * clés d'action.
   */
  ligne(row, section, t, ctx) {
    const p = row.pipeline;
    const echoue = p.status === "failed";

    const ligne = v_flex()
      .id(`p-${p.id}`)
      .px(8)
      .py(7)
      .gap(5)
      .rounded(6)
      // Toujours une bordure, transparente au repos : le survol n'a rien à décaler.
      .border(1)
      .border_color("#00000000")
      .hover((s) => s.border_color(t.border))
      .on_click(() => this.ouvrir(p.webUrl))
      .child(
        h_flex()
          .items_center()
          .gap(9)
          .child(this.marque(p, t))
          // flex_1 + min_w_0 : un nom de branche long se tronque au lieu de
          // pousser l'âge hors du panneau.
          .child(div().flex_1().min_w_0().truncate().text_size(13.5).text_color(t.foreground).child(p.branch))
          .child(
            div().flex_none().font_family(MONO).font_weight(400).text_size(11.5).text_color(t.dim).child(ageLabel(p.status, p.updatedAt, ctx.now)),
          ),
      );

    if (section === "termine") return ligne;

    const dessous = v_flex().gap(5).pl(21);
    const agent = agentSurBranche(p.branch, ctx.agents, ctx.panes);
    if (agent) dessous.child(this.agent(agent, t, ctx));
    if (row.cells.length > 0) dessous.child(this.cellules(row.cells, t));

    const detail = h_flex()
      .items_center()
      .gap(6)
      .child(
        div()
          .flex_1()
          .min_w_0()
          .truncate()
          .font_family(MONO).font_weight(400)
          .text_size(12)
          .text_color(echoue ? ROUGE_ECHEC : t.dim)
          .child(this.detail(row)),
      );

    // Relancer n'a de sens que sur un échec dont on connaît le job fautif.
    // Relancer marche sur l'identifiant du job, donc toujours ; corriger a
    // besoin d'une vraie branche où envoyer l'agent.
    if (echoue && row.failed) {
      const actions = h_flex().gap(4).flex_none();
      if (peutCorriger(row)) {
        actions
          .child(this.cle(`f-${p.id}`, "✎", "Corriger ici", (_e, cx) => this.corriger(row, { worktree: false }, cx), t))
          .child(
            this.cle(`w-${p.id}`, "⑂", "Corriger dans un worktree", (_e, cx) => this.corriger(row, { worktree: true }, cx), t),
          );
      }
      actions.child(this.cle(`r-${p.id}`, "↻", "Relancer le job", (_e, cx) => this.relancer(row, cx), t));
      detail.child(actions);
    }

    return ligne.child(dessous.child(detail));
  }

  /** Une clé d'action : 24×22, filet, glyphe. Le clic ne remonte pas à la ligne. */
  cle(id, glyphe, infobulle, onClick, t) {
    return div()
      .id(id)
      .w(24)
      .h(22)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(3)
      .border(1)
      .border_color(t.input)
      .text_size(12)
      .text_color(t.foreground)
      .tooltip(infobulle)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      // Le cx du clic, jamais celui du rendu : il serait périmé.
      .on_click((e, cx) => {
        cx.stop_propagation();
        onClick(e, cx);
      })
      .child(glyphe);
  }

  /** L'agent de la branche : marque du space, LED d'état, nom de l'onglet. Un clic le met au premier plan. */
  agent(a, t, ctx) {
    return h_flex()
      .id(`a-${a.pane}`)
      .self_start()
      .items_center()
      .gap(6)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("pane.focus", { pane: a.pane });
      })
      .child(div().size(8).flex_none().rounded(2).bg(couleurEspace(t, ctx.couleurs, a.space, t.accent)))
      .child(this.led(a.status, t, 10))
      .child(div().truncate().font_family(MONO).font_weight(400).text_size(12).text_color(t.muted).child(a.tab_name || a.title));
  }

  /** Un stage, une case, comme le graphe de GitLab : passé, avec avertissements, en cours, en échec, à venir, sauté. */
  cellules(cells, t) {
    const fond = {
      done: t.done,
      warning: t.ansi3 ?? t.working,
      running: t.working,
      failed: ROUGE_ECHEC,
      pending: t.raised,
      skipped: t.raised + "80",
    };
    return h_flex()
      .gap(2)
      .children(cells.map((c) => div().flex_1().h(6).rounded(1).bg(fond[c])));
  }

  /** La LED d'état (même code dans chaque mod) : douille de `taille` px et un repère par état. */
  led(etat, t, taille = 12) {
    const k = taille / 12;
    const socle = div()
      .size(taille)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded_full()
      .bg("#0000004d");
    if (etat === "working") return socle.child(div().size(8 * k).rounded_full().bg(t.working));
    if (etat === "blocked") return socle.child(div().size(7 * k).rounded(1).bg(t.blocked));
    if (etat === "done") return socle.child(div().size(8 * k).rounded_full().border(1.5).border_color(t.done));
    return socle.child(div().size(5 * k).rounded_full().bg((t.idle ?? t.dim) + "80"));
  }

  marque(p, t) {
    return this.led(etatLed(p.status), t);
  }

  detail(row) {
    if (row.failed) return row.failed.name;
    if (row.progress) return row.progress;
    return row.pipeline.project.split("/").pop() ?? "";
  }

  /** Le pied : les effectifs par état, puis l'erreur / le message / la fraîcheur, puis ↻. */
  pied(t, cx) {
    const droite = this.error
      ? h_flex().flex_1().min_w_0().justify_end().text_size(11.5).text_color(t.blocked).child(div().truncate().child(this.error))
      : h_flex()
          .flex_1()
          .min_w_0()
          .justify_end()
          .text_size(11.5)
          .text_color(this.message ? t.accent : t.dim)
          .child(div().truncate().child(this.message ?? luIlYA(this.vuA, new Date())));

    return h_flex()
      .flex_none()
      .h(34)
      .px(12)
      .gap(9)
      .items_center()
      .border_t(1)
      .border_color(t.border)
      .font_family(MONO).font_weight(400)
      .text_size(11.5)
      .text_color(t.muted)
      .children(
        compterParEtat(this.rows).map(({ etat, n }) =>
          h_flex().items_center().gap(4).child(this.led(etat, t, 10)).child(String(n)),
        ),
      )
      .child(droite)
      .child(this.cle("pied-refresh", "↻", "Relire GitLab", (_e, cx) => this.refresh(cx), t));
  }
}
