/**
 * Panneau CI, un des panneaux principaux (pile « principal », enfant
 * « ci-body ») : l'état global des pipelines GitLab, à la manière de Qarth.
 * De haut en bas : l'en-tête, le verdict en une phrase, quatre chiffres, puis
 * à gauche ce qui casse (jobs en échec, shards regroupés) et à droite master
 * (les 12 derniers pipelines par projet) et les tests instables de Qarth.
 *
 * « Corriger avec Claude » ouvre une session Claude dans le clone du projet
 * avec le job qui casse, les MR concernées et la consigne de lire les logs
 * avec `glab`.
 *
 * Ce fichier ne contient que l'hôte et l'affichage : les règles vivent dans
 * src/ci.js (couvert par `npm test`), GitLab et Qarth dans releve.mjs.
 */

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, knownAgents, run, setShared, spaces, theme, window as win } from "herdr";

import { PERIODES, affichage, duree, promptJob } from "./src/ci.js";

const MOD = "ci";
/** Lu par le rail : blocked | working | done | idle. */
const PARTAGE_ETAT = "ci.etat";
/** Un relevé toutes les 3 min tant que Herdr est visible. */
const CADENCE_MS = 3 * 60_000;
const DELAI_RELEVE_MS = 120_000;

/** Le rouge des pipelines en échec (même rouge que Pipelines, Prod et Claukki). */
const ROUGE = "#f2655f";
/** Le petit texte gris : Fira Code, livrée dans mods/sheet-tree/fonts/. */
const MONO = "Fira Code";
/** Le texte de l'interface en 500 (Medium) ; le petit texte gris en Fira Code se remet à 400. */
const POIDS = 500;
const graisse = (el) => div().size_full().flex().flex_col().font_weight(POIDS).child(el);

async function releve(periode) {
  const args = [`${appHome()}/mods/${MOD}/releve.mjs`, "etat"];
  if (periode) args.push(String(periode));
  const r = await exec("node", args, { timeout: DELAI_RELEVE_MS });
  let sortie = null;
  try {
    sortie = JSON.parse(r.stdout);
  } catch {}
  if (r.code !== 0 || !sortie || sortie.erreur) {
    throw new Error(sortie?.erreur ?? ((r.stderr || "").trim() || `code ${r.code}`));
  }
  return sortie;
}

function ilYa(at, maintenant = Date.now()) {
  if (!at) return "";
  const min = Math.round((maintenant - at) / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  if (min < 48 * 60) return `il y a ${Math.round(min / 60)} h`;
  return `il y a ${Math.round(min / 1440)} j`;
}

function teinte(couleur, alpha) {
  return /^#[0-9a-f]{6}$/i.test(couleur ?? "") ? `${couleur}${alpha}` : couleur;
}

const pct = (x) => (typeof x === "number" ? `${Math.round(x * 100)} %` : "—");

/** Le voyant des autres mods : une alvéole de 12 px, la FORME de la marque dit l'état. */
function led(t, etat) {
  const alveole = h_flex().size(12).flex_none().rounded_full().bg("#0000004d").items_center().justify_center();
  if (etat === "blocked") return alveole.child(div().size(7).rounded(1).bg(t.blocked));
  if (etat === "working") return alveole.child(div().size(8).rounded_full().bg(t.working));
  if (etat === "done") return alveole.child(div().size(8).rounded_full().border(1.5).border_color(t.done));
  return alveole.child(div().size(5).rounded_full().bg(teinte(t.idle ?? t.dim, "80")));
}

/** Un faux état pour `herdr-app check` : de quoi traverser tout le rendu. */
function exemple() {
  const cases = (s) => [...s].map((c, i) => ({ iid: 9000 + i, statut: "X", genre: { o: "ok", e: "echec", a: "attend", c: "cours" }[c] }));
  const job = (nom, compte, master, mr) => ({
    nom, compte, master, projets: ["lokki-app/LokkiApp"],
    mr: mr.map((iid) => ({ iid, titre: `MR d'exemple ${iid}`, auteur: "A", projet: "lokki-app/LokkiApp" })),
    pipelines: [{ projet: "lokki-app/LokkiApp", iid: 1, ref: "feat" }],
  });
  return {
    periode: 7,
    projets: [
      { nom: "lokki-app/LokkiApp", racine: "master", depot: "/tmp/LokkiApp", cases: cases("oooooaooeooc"), pipelines: 178, taux: 0.76 },
      { nom: "lokki-app/claukki-dashboard", racine: "master", depot: "/tmp/claukki-dashboard", cases: cases("ooooo"), pipelines: 21, taux: 0.9 },
      { nom: "lokki-app/lokkansible", racine: "main", depot: "/tmp/lokkansible", cases: [], pipelines: 0, taux: null },
    ],
    agg: {
      total: 199, nMaster: 45, nMr: 141, taux: 0.76, masterReussis: 19, masterTermines: 21, echecs: 35, mediane: 4020, p95: 6560,
      jobs: [job("test:e2e:frontend (shards)", 9, 0, [10069, 10070, 10071]), job("build:frontend:preview", 7, 1, [10065]), job("test:e2e:rental-place (shards)", 4, 0, [10101])],
    },
    moi: { login: "jordi42", nom: "Jordi" },
    aggMoi: {
      total: 12, nMaster: 0, nMr: 12, nbMr: 4, taux: 0.67, masterReussis: 0, masterTermines: 0, echecs: 4, mediane: 3500, p95: 5000,
      jobs: [job("test:unit:api (shards)", 3, 0, [10069, 10070])],
    },
    verdictMoi: { marque: "blocked", titre: "2 de tes MR sont rouges — test:unit:api (shards) casse", faits: "7 j · 4 MR · 12 pipelines · 4 en échec" },
    verdict: { marque: "done", titre: "master est vert — test:e2e:frontend (shards) casse les MR", faits: "7 j · master 19/21 réussis · 35 pipelines en échec, surtout test:e2e:frontend (shards)" },
    etat: "done",
    qarth: { etat: "ok", total: 31, items: [
      { projet: "LokkiApp", fichier: "e2e/rental.spec.ts", nom: "Location › paiement 3DS", taux: 0.22, flakes: 6, runs: 27, corrige: false },
      { projet: "LokkiApp", fichier: "e2e/cart.spec.ts", nom: "Panier › codes promo", taux: 0.11, flakes: 3, runs: 27, corrige: true },
    ] },
    lu: Date.now(),
  };
}

const cle = (p) => String(p ?? "defaut");

export default class Ci extends View {
  init(_props, cx) {
    /** Un relevé gardé par période : { etat, lu }. Revenir sur une période déjà lue l'affiche tout de suite. */
    this.cache = new Map();
    /** Les périodes en cours de lecture (clé `cle(periode)`). */
    this.enCours = new Set();
    /** La dernière erreur, avec la période qu'elle concerne. */
    this.erreur = null;
    /** La période choisie ; null tant qu'on n'a pas choisi : releve.mjs lit ci.json. */
    this.periode = null;
    /** « Mes MR » plutôt que « Toutes les MR » ; persiste quand la période change. */
    this.mesMr = false;
    /** Mon login GitLab, retenu dès qu'un relevé l'a donné. */
    this.moi = null;
    /** Ce qu'une action vient de faire. */
    this.message = null;

    if (checking()) {
      const e = exemple();
      this.cache.set(7, { etat: e, lu: e.lu });
      this.periode = 7;
      this.moi = e.moi;
      return;
    }

    this.relis(cx);
    cx.timer.every(CADENCE_MS, (cx) => {
      if (win()?.visible === false) return;
      this.relis(cx); // relit la période affichée
    });
  }

  /** Le relevé de la période allumée, jamais celui d'une autre. */
  get etat() {
    return this.cache.get(this.periode)?.etat ?? null;
  }

  get chargement() {
    return this.enCours.has(cle(this.periode));
  }

  /** Lit une période (par défaut celle qui est allumée) ; une seule lecture à la fois par période. */
  relis(cx, periode = this.periode) {
    const k = cle(periode);
    if (this.enCours.has(k)) {
      cx.notify();
      return;
    }
    this.enCours.add(k);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const lu = await releve(periode);
        this.cache.set(lu.periode, { etat: lu, lu: Date.now() });
        if (this.periode == null) this.periode = lu.periode;
        if (lu.moi) this.moi = lu.moi;
        if (lu.periode === this.periode) {
          this.erreur = null;
          setShared(PARTAGE_ETAT, lu.etat ?? "idle");
        }
      } catch (e) {
        this.erreur = { periode, texte: String(e?.message ?? e) };
      } finally {
        this.enCours.delete(k);
        cx.notify();
      }
    });
  }

  /** Une erreur ne se montre que sur la période qu'elle concerne. */
  erreurAffichee() {
    return this.erreur && this.erreur.periode === this.periode ? this.erreur.texte : null;
  }

  choisis(p, cx) {
    if (this.periode === p) return;
    this.periode = p;
    this.message = null;
    if (affichage(this.cache, p, Date.now(), CADENCE_MS).relire) this.relis(cx, p);
    cx.notify(); // le bouton s'allume tout de suite, quoi qu'il arrive
  }

  ouvre(url) {
    if (url) exec("open", [url]).catch(() => {});
  }

  /**
   * Ouvre une session Claude dans le clone du projet, dans le space qui le
   * tient déjà, sinon dans un nouveau space.
   */
  confie(job, cx) {
    const projet = job.projets?.[0];
    const depot = this.etat?.projets?.find((p) => p.nom === projet)?.depot;
    if (!depot) return;
    const task = promptJob(job, projet, this.etat.periode);
    const erreur = (e) => String(e?.message ?? e);
    cx.spawn(async (cx) => {
      try {
        const installes = (await knownAgents()).filter((a) => a.installed);
        const agent = installes.find((a) => a.key === "claude") ?? installes[0];
        if (!agent) throw new Error("Aucun agent installé");
        const lancement = { folder: depot, argv: agent.run, task };
        const nom = depot.split("/").pop()?.toLowerCase();
        const ici = spaces().filter((s) => !s.machine);
        const espace =
          ici.find((s) => s.folder?.replace(/\/+$/, "") === depot) ??
          ici.find((s) => s.named && s.name.toLowerCase() === nom);
        if (espace) run("tab.new", { space: espace.id, ...lancement });
        else run("space.new", lancement);
        this.message = `${job.nom} confié à Claude, ${espace ? `onglet dans ${espace.name}` : "nouveau space"}`;
        this.erreur = null;
      } catch (e) {
        this.message = null;
        this.erreur = { periode: this.periode, texte: erreur(e) };
      }
      cx.notify();
    });
  }

  render(cx) {
    return graisse(this.vue(cx));
  }

  vue(cx) {
    const t = theme();
    return v_flex().size_full().min_h(0).bg(t.chrome).text_color(t.foreground).text_size(15)
      .child(this.entete(t))
      .child(this.corps(t));
  }

  /** 46 px : « CI », les projets en Fira Code, la fraîcheur, ↻. */
  entete(t) {
    const e = this.etat;
    const projets = (e?.projets ?? []).map((p) => p.nom.split("/").pop()).join(" · ");
    const fraicheur = this.erreurAffichee() ? "" : this.message ?? (this.chargement ? "lecture de GitLab…" : e?.lu ? `lu ${ilYa(e.lu)}` : "");
    const moi = e?.moi ?? this.moi;
    // pl(44) : les feux macOS recouvrent le début de l'en-tête quand le panneau touche le rail
    return h_flex().flex_none().h(46).pl(44).pr(16).gap(12).items_center().border_b(1).border_color(t.border)
      .child(div().flex_none().text_size(16).font_semibold().child("CI"))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).font_family(MONO).font_weight(400).child(projets))
      .when(Boolean(moi?.login), (el) => el.child(h_flex().flex_none().gap(4)
        .child(this.puce(t, "ci-vue-toutes", !this.mesMr, "Toutes les MR", "Les chiffres de toutes les MR", () => (this.mesMr = false)))
        .child(this.puce(t, "ci-vue-moi", this.mesMr, "Mes MR", `Seulement les MR de ${moi.nom ?? moi.login}`, () => (this.mesMr = true)))))
      .child(div().flex_none().text_size(11.5).text_color(this.message ? t.accent : t.dim).font_family(MONO).font_weight(400).child(fraicheur))
      .child(div().id("ci-relire").w(24).h(22).flex_none().flex().items_center().justify_center().rounded(3)
        .border(1).border_color(t.input).text_size(12).text_color(t.foreground)
        .tooltip("Relire GitLab et Qarth").hover((s) => s.bg(t.hover)).cursor_pointer()
        .on_click((_e, cx) => {
          this.message = null;
          this.relis(cx);
        })
        .child("↻"));
  }

  /** Le relevé à montrer, ses chiffres selon « Toutes les MR » ou « Mes MR » : { e, agg, verdict }. */
  donnees() {
    const e = this.etat;
    if (!e) return null;
    const moi = this.mesMr && e.moi && e.aggMoi && e.verdictMoi;
    return { e, agg: moi ? e.aggMoi : e.agg, verdict: moi ? e.verdictMoi : e.verdict, moi: Boolean(moi) };
  }

  corps(t) {
    const d = this.donnees();
    const erreur = this.erreurAffichee();
    const vide = (texte, couleur) => v_flex().flex_1().p(16).child(div().text_size(13).text_color(couleur ?? t.dim).font_family(MONO).font_weight(400).child(texte));
    if (!d) {
      // rien en cache pour cette période : la carte le dit et garde les boutons de période
      if (erreur) {
        return v_flex().id("ci-corps").flex_1().min_h(0).p(16).gap(14)
          .child(this.carteAttente(t, `Lecture des ${this.periode ?? "derniers"} jours impossible`, "blocked"))
          .child(vide(erreur, t.blocked));
      }
      return v_flex().id("ci-corps").flex_1().min_h(0).p(16).gap(14).child(this.carteAttente(t, this.periode ? `Lecture des ${this.periode} derniers jours…` : "Lecture de GitLab…", "working"));
    }
    const { e, agg } = d;
    return v_flex().id("ci-corps").flex_1().min_h(0).overflow_y_scrollbar().p(16).gap(14)
      .when(Boolean(erreur), (el) => el.child(div().text_size(12).text_color(t.blocked).font_family(MONO).font_weight(400).child(`Dernier relevé gardé : ${erreur}`)))
      .child(this.verdict(t, d))
      .child(this.chiffres(t, e, agg, d.moi))
      .child(h_flex().items_start().gap(16).min_h(0)
        .child(v_flex().flex_1().min_w(0).child(this.casse(t, e, agg)))
        .child(v_flex().w(400).flex_none().gap(14).child(this.master(t, e)).child(this.instables(t, e))));
  }

  /** La carte du haut quand la période allumée n'a encore rien de lu (ou a échoué). */
  carteAttente(t, titre, marque) {
    return h_flex().flex_none().items_center().gap(16).px(16).py(14).rounded(6).bg(t.raised)
      .child(h_flex().flex_1().min_w(0).items_center().gap(10)
        .child(led(t, marque))
        .child(div().flex_1().min_w(0).truncate().text_size(18).font_medium().text_color(marque === "blocked" ? t.blocked : t.muted).child(titre)))
      .child(h_flex().flex_none().gap(4).children(PERIODES.map((p) => this.periodeBouton(t, p))));
  }

  /** La carte du haut : LED, la phrase, la ligne de faits, le sélecteur de période. */
  verdict(t, d) {
    const v = d.verdict;
    const couleur = v.marque === "blocked" ? t.blocked : t.done;
    const relit = this.chargement; // données de cette période, déjà lues, en cours de relecture : on le dit dans l'en-tête
    return h_flex().flex_none().items_center().gap(16).px(16).py(14).rounded(6).bg(t.raised)
      .child(v_flex().flex_1().min_w(0).gap(6)
        .child(h_flex().items_center().gap(10)
          .child(led(t, !d.moi && d.e.etat === "working" && v.marque !== "blocked" ? "working" : v.marque))
          .child(div().flex_1().min_w(0).truncate().text_size(18).font_medium().text_color(couleur).child(v.titre)))
        .child(div().pl(22).text_size(12).text_color(t.muted).font_family(MONO).font_weight(400).child(relit ? `${v.faits} · relecture…` : v.faits)))
      .child(h_flex().flex_none().gap(4).children(PERIODES.map((p) => this.periodeBouton(t, p))));
  }

  /** Une puce de l'en-tête ou de la carte : contour accent 1,5 px quand elle est active, rien d'autre. */
  puce(t, id, actif, libelle, infobulle, action) {
    return div().id(id).flex_none().h(24).px(9).flex().items_center().rounded(3)
      .border(actif ? 1.5 : 1).border_color(actif ? t.accent : t.input)
      .text_size(11.5).text_color(actif ? t.foreground : t.muted)
      .tooltip(infobulle).hover((s) => s.bg(t.hover)).cursor_pointer()
      .on_click((_e, cx) => {
        action(cx);
        cx.notify();
      })
      .child(libelle);
  }

  periodeBouton(t, p) {
    return this.puce(t, `ci-periode-${p}`, this.periode === p, `${p} j`, `Les ${p} derniers jours`, (cx) => this.choisis(p, cx));
  }

  /** Quatre cartes : réussite, volume, durée, tests instables. */
  chiffres(t, e, a, moi) {
    const q = e.qarth;
    const instables = q?.etat === "ok" ? String(q.total) : "—";
    const carte = (titre, valeur, detail, couleur, taille = 26) => v_flex().flex_1().min_w(0).gap(4).px(14).py(12).rounded(6).bg(t.raised)
      .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(titre))
      .child(div().truncate().text_size(taille).font_medium().text_color(couleur ?? t.foreground).child(valeur))
      .child(div().truncate().text_size(11.5).text_color(t.muted).font_family(MONO).font_weight(400).child(detail));
    const tauxCouleur = typeof a.taux === "number" && a.taux < 0.7 ? ROUGE : t.foreground;
    return h_flex().flex_none().gap(12)
      .child(carte("TAUX DE RÉUSSITE", pct(a.taux), "hors annulés et manuels", tauxCouleur))
      .child(carte("PIPELINES", `${a.nbMr ?? 0} MR · ${a.total} pipelines`, moi ? `${a.echecs} en échec` : `${a.nMaster} master · ${a.nMr} MR`, undefined, 20))
      .child(carte("DURÉE MÉDIANE D'UNE MR", duree(a.mediane), `p95 ${duree(a.p95)} · MR réussies`))
      .child(carte("TESTS INSTABLES", instables, q?.etat === "ok" ? `Qarth · ${e.periode} j` : "Qarth", q?.etat === "ok" && q.total > 0 ? t.accent : t.foreground));
  }

  /** Titre encadré façon sérigraphie, effectif, filet. */
  titre(t, libelle, n) {
    return h_flex().flex_none().items_center().gap(8).pb(8)
      .child(div().flex_none().px(5).rounded(2).border(1).border_color(t.muted)
        .text_size(9.5).line_height("14px").font_semibold().text_color(t.foreground).child(libelle))
      .when(n != null, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).font_family(MONO).font_weight(400).child(String(n))))
      .child(div().flex_1().h(1).bg(t.border));
  }

  bouton(t, id, texte, infobulle, action) {
    return h_flex().id(id).flex_none().h(22).px(7).gap(5).items_center().rounded(3)
      .border(1).border_color(t.input).text_size(11.5).text_color(t.foreground)
      .tooltip(infobulle).hover((s) => s.bg(t.hover)).cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action(cx);
      })
      .child(texte);
  }

  /** CE QUI CASSE : les jobs en échec, barre proportionnelle, « Corriger avec Claude » sur le premier. */
  casse(t, e, agg) {
    const jobs = agg.jobs.slice(0, 10);
    const haut = jobs[0]?.compte ?? 1;
    const liste = v_flex().gap(4);
    if (!jobs.length) {
      liste.child(div().py(8).text_size(13).text_color(t.dim).font_family(MONO).font_weight(400).child(`Aucun job en échec sur ${e.periode} j.`));
    }
    jobs.forEach((j, i) => {
      const mrs = j.mr.slice(0, 5).map((m) => `!${m.iid}`).join(" ");
      liste.child(v_flex().gap(5).px(10).py(8).rounded(6).when(i === 0, (el) => el.bg(t.raised))
        .child(h_flex().items_center().gap(10)
          .child(div().flex_1().min_w(0).truncate().text_size(13.5).font_family(MONO).font_weight(400).child(j.nom))
          .child(div().flex_none().text_size(12.5).font_medium().text_color(i === 0 ? ROUGE : t.foreground).child(String(j.compte))))
        .child(div().h(5).rounded(2).bg(teinte(t.border, "99")).child(div().h_full().rounded(2).bg(i === 0 ? ROUGE : teinte(ROUGE, "88")).w(`${Math.max(3, Math.round((j.compte / haut) * 100))}%`)))
        .child(h_flex().items_center().gap(10)
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).font_family(MONO).font_weight(400)
            .child(`${j.mr.length} MR${mrs ? ` · ${mrs}` : ""}${j.master ? ` · ${j.master} sur master` : ""}`))
          .when(i === 0, (el) => el.child(this.bouton(t, "ci-corriger", "✎ Corriger avec Claude",
            "Une session Claude dans le clone du projet : lire les logs avec glab, trouver la cause, proposer un correctif",
            (cx) => this.confie(j, cx))))));
    });
    return v_flex().flex_1().min_w(0)
      .child(this.titre(t, "CE QUI CASSE", agg.echecs ? `${agg.echecs} échecs` : null))
      .child(liste);
  }

  /** MASTER : une ligne par projet, une case par pipeline, du plus ancien au plus récent. */
  master(t, e) {
    const couleur = { ok: t.done, echec: ROUGE, attend: t.accent, cours: t.working, autre: teinte(t.dim, "66") };
    const libelle = { ok: "réussi", echec: "en échec", attend: "attend la MEP", cours: "en cours", autre: "annulé ou ignoré" };
    return v_flex().flex_none()
      .child(this.titre(t, "MASTER"))
      .child(v_flex().gap(8).children(e.projets.map((p) => h_flex().items_center().gap(10)
        .child(div().w(112).flex_none().truncate().text_size(11.5).text_color(t.muted).font_family(MONO).font_weight(400).child(p.nom.split("/").pop()))
        .child(h_flex().gap(3).children(p.cases.length
          ? p.cases.map((c, i) => div().id(`ci-m-${p.nom}-${i}`).size(16).flex_none().rounded(3).bg(couleur[c.genre] ?? couleur.autre)
            .tooltip(`#${c.iid} · ${libelle[c.genre] ?? c.genre}`))
          : [div().text_size(11.5).text_color(t.dim).font_family(MONO).font_weight(400).child("aucun pipeline")]))))
      );
  }

  /** TESTS INSTABLES : la liste de Qarth, ou comment la brancher. */
  instables(t, e) {
    const q = e.qarth ?? { etat: "non-configure" };
    const texte = (s) => div().text_size(12).line_height("18px").text_color(t.dim).font_family(MONO).font_weight(400).child(s);
    const corps = q.etat === "ok"
      ? (q.items.length
        ? v_flex().gap(7).children(q.items.slice(0, 6).map((i) => v_flex().gap(2)
          .child(h_flex().items_center().gap(8)
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(i.nom))
            .child(div().flex_none().text_size(12).font_medium().text_color(i.corrige ? t.done : t.accent).child(pct(i.taux))))
          .child(div().truncate().text_size(11).text_color(t.dim).font_family(MONO).font_weight(400).child(`${i.fichier} · ${i.flakes} instable${i.flakes > 1 ? "s" : ""} sur ${i.runs}${i.corrige ? " · sans doute corrigé" : ""}`))))
        : texte("Aucun test instable détecté par Qarth."))
      : q.etat === "injoignable" ? texte("Qarth injoignable.")
      : q.etat === "refuse" ? texte("Qarth a refusé le jeton (trousseau herdr-qarth).")
      : texte("Qarth pas configuré (ci.json + jeton).");
    return v_flex().flex_none()
      .child(this.titre(t, "TESTS INSTABLES", q.etat === "ok" ? q.total : null))
      .child(corps);
  }
}
