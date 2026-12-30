/**
 * Onglet Slack, à côté des Pipelines : les messages directs, DM de groupe et
 * canaux privés qui attendent ma réponse (24 h, lus ou non), un résumé des canaux publics (tech, dev, ou moi), et
 * de quoi répondre sans ouvrir Slack. Conception :
 * docs/superpowers/specs/2026-12-22-slack-inbox-design.md
 *
 * Ce fichier ne contient que l'hôte et l'affichage : les règles vivent dans
 * src/ (couvertes par `npm test`), le réseau et Claude dans boite.mjs. Rien ne
 * part sur Slack sans un clic sur Envoyer (ou Entrée dans le champ).
 */

import { View, div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { appHome, checking, exec, knownAgents, layout, notify, run, setShared, spaces, theme, window as win } from "herdr";

import { quand, tronque } from "./src/boite.js";
import { modeBrouillon, nomAffiche, textePied, voyantConversation } from "./src/etat.js";

const MOD = "slack-inbox";
/** Le petit texte gris (âges, compteurs, détails) : Fira Code, livrée dans mods/sheet-tree/fonts/. */
const MONO = "Fira Code";
/** Le texte de l'interface en 500 (Medium) ; le petit texte gris en Fira Code se remet à 400. */
const POIDS = 500;
const graisse = (el) => div().size_full().flex().flex_col().font_weight(POIDS).child(el);
/** Le compteur que lit la barre d'onglets. */
const PARTAGE_COMPTE = "slack-inbox.compte";

/** Lister le non-lu ne coûte rien côté Claude : toutes les 2 min. */
const CADENCE_MS = 2 * 60_000;
/** boite.mjs garde le résumé 30 min : demander plus souvent ne recalcule rien. */
const CADENCE_RESUME_MS = 5 * 60_000;

/** Les genres qui font sonner une notification quand un nouveau message arrive. */
const NOTIFIER = new Set(["dm", "groupe"]);

/** Le glyphe d'une action, selon son genre (src/boite.js → GENRES_ACTION). */
const GLYPHES = { code: "{ }", ticket: "▤", comptoir: "⚑", recherche: "◎" };
/** L'espace des agents lancés hors d'un dépôt (ticket, comptoir, recherche) : un seul, réutilisé. */
const ESPACE_SLACK = "Slack";

/** En dessous, « Proposer une suite » ne tient plus avec les icônes : on écrit « Proposer ». */
const LARGEUR_ETROITE = 330;

function trouve(noeud, id) {
  if (noeud?.id === id) return noeud;
  for (const enfant of noeud?.children ?? []) {
    const r = trouve(enfant, id);
    if (r) return r;
  }
  return null;
}

async function boite(args, timeout = 60_000) {
  const r = await exec("node", [`${appHome()}/mods/${MOD}/boite.mjs`, ...args], { timeout });
  let sortie = null;
  try {
    sortie = JSON.parse(r.stdout);
  } catch {}
  if (r.code !== 0 || !sortie) {
    const e = new Error(sortie?.erreur ?? ((r.stderr || "").trim() || `code ${r.code}`));
    e.commande = sortie?.commande;
    e.manque = sortie?.manque;
    throw e;
  }
  return sortie;
}

/** Le voyant des autres mods : une alvéole de 12 px, la FORME de la marque dit l'état. Rien ne clignote. */
function led(t, etat) {
  const alveole = h_flex().size(12).flex_none().rounded_full().bg("#0000004d").items_center().justify_center();
  if (etat === "working") return alveole.child(div().size(8).rounded_full().bg(t.working));
  if (etat === "blocked") return alveole.child(div().size(7).rounded(1).bg(t.blocked));
  if (etat === "done") return alveole.child(div().size(8).rounded_full().border(1.5).border_color(t.done));
  return alveole.child(div().size(5).rounded_full().bg((t.idle ?? t.dim) + "80"));
}

/** Le séparateur à graduations : un filet, 17 crans de 4 px dessous. */
function reglette(t) {
  return h_flex().flex_none().h(6).mx(4).border_t(1).border_color(t.border).justify_between()
    .children(Array.from({ length: 17 }, () => div().w(1).h(4).bg(t.border)));
}

function messageErreur(e) {
  if (e.message === "sans-jeton") return "Pas de jeton Slack";
  if (e.message === "missing_scope") return `Droit manquant sur le jeton${e.manque ? ` : ${e.manque}` : ""}`;
  if (e.message === "invalid_auth" || e.message === "token_revoked") return "Jeton Slack refusé";
  return e.message;
}

function ilYa(at, maintenant = Date.now()) {
  if (!at) return "";
  const min = Math.round((maintenant - at) / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  return `il y a ${Math.round(min / 60)} h`;
}

/** Une couleur du thème avec de la transparence : `#rrggbb` + `aa`. */
function teinte(couleur, alpha) {
  return /^#[0-9a-f]{6}$/i.test(couleur ?? "") ? `${couleur}${alpha}` : couleur;
}

function initiales(nom) {
  const mots = String(nom ?? "").split(/[\s,]+/).filter(Boolean);
  return (mots.length > 1 ? mots[0][0] + mots[1][0] : (mots[0] ?? "?").slice(0, 2)).toUpperCase();
}

/** Toujours la même couleur pour la même conversation. */
function couleur(t, cle) {
  const palette = [t.ansi3, t.ansi4, t.ansi5, t.ansi6, t.ansi2, t.ansi1].filter(Boolean);
  if (!palette.length) return t.accent;
  let h = 0;
  for (const c of String(cle)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

/**
 * Lance un agent Claude Code sur la tâche d'une action : un onglet dans
 * l'espace de son dossier s'il existe (ou dans l'espace « Slack » hors dépôt),
 * sinon un nouvel espace.
 */
async function lanceAgent(action) {
  const installes = (await knownAgents()).filter((a) => a.installed);
  const agent = installes.find((a) => a.key === "claude") ?? installes[0];
  if (!agent) throw new Error("Aucun agent installé");
  const lancement = { folder: action.dossier, argv: agent.run, task: action.tache };
  const ici = spaces().filter((s) => !s.machine);
  const nom = action.depot ? action.depot.toLowerCase() : ESPACE_SLACK.toLowerCase();
  const espace =
    (action.depot && ici.find((s) => s.folder?.replace(/\/+$/, "") === action.dossier)) ??
    ici.find((s) => s.named && s.name.toLowerCase() === nom);
  if (espace) run("tab.new", { space: espace.id, ...lancement });
  else run("space.new", action.depot ? lancement : { name: ESPACE_SLACK, ...lancement });
}

export default class SlackInbox extends View {
  init(_props, cx) {
    this.moi = null;
    this.conversations = null;
    this.lu = 0;
    this.erreur = null;
    this.commande = null;
    this.chargement = false;

    this.resume = null;
    this.resumeEnCours = false;
    this.erreurResume = null;

    /** La conversation dont le champ de réponse est ouvert, et ce qu'on y fait. */
    this.ouverte = null;
    this.etat = null; // "brouillon" | "envoi" | null
    this.erreurReponse = null;
    /** Le dernier brouillon de Claude dans le champ : s'il est retouché, la retouche est retenue. */
    this.propose = null;
    /** Ce que Claude propose pour la conversation ouverte : { lecture, reactions, reponses, message, actions, cible }. */
    this.propositions = null;
    this.input = InputState.new({ placeholder: "Ta réponse…" });
    this.input.on("submit", (_e, cx) => this.envoie(cx));

    this.ficheEnCours = false;

    /** Ce qu'on a déjà vu passer, pour ne notifier que le nouveau. */
    this.vus = null;

    if (checking()) {
      // `herdr-app check` exécute init pour de vrai : pas de réseau, mais de
      // quoi traverser le rendu peint, champ de réponse compris.
      const maintenant = String(Date.now() / 1000);
      this.moi = { id: "U0", nom: "Moi", equipe: "T0" };
      this.lu = Date.now();
      this.conversations = [
        {
          canal: "D1", genre: "dm", titre: "Une Collègue", compte: 2, dernier: maintenant,
          messages: [
            { ts: "1", auteur: "Une Collègue", texte: "Tu as vu mon message ?" },
            { ts: "2", auteur: "Une Collègue", texte: "Tu peux valider la MR avant midi ?" },
          ],
        },
        {
          canal: "G1", genre: "prive", titre: "🔒 #equipe", compte: 1, dernier: maintenant,
          messages: [{ ts: "3", auteur: "Paul", texte: "Quelqu'un regarde la 500 ?" }],
        },
      ];
      this.resume = { at: Date.now(), sujets: [{ canal: "#dev", resume: "Migration prévue jeudi", moi: true }] };
      this.ouverte = "D1";
      this.propose = "Oui je regarde";
      this.propositions = {
        lecture: "Une Collègue demande une validation de MR avant midi.",
        reactions: [{ nom: "eyes", emoji: "👀" }],
        reponses: ["Je regarde"],
        message: "Oui je regarde",
        actions: [{ genre: "code", libelle: "Relire la MR", message: "Je regarde", dossier: "/tmp", tache: "Relis la MR." }],
        cible: "2",
      };
      return;
    }

    this.relis(cx);
    this.resumer(cx, false);
    cx.timer.every(CADENCE_MS, (cx) => {
      if (win()?.visible === false) return;
      this.relis(cx);
    });
    cx.timer.every(CADENCE_RESUME_MS, (cx) => {
      if (win()?.visible === false) return;
      this.resumer(cx, false);
    });
  }

  // ——— Données ———

  relis(cx) {
    if (this.chargement) return;
    this.chargement = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await boite(["lire"], 120_000);
        this.moi = r.moi;
        this.annonce(r.conversations);
        this.conversations = r.conversations;
        this.lu = Date.now();
        this.erreur = null;
        this.commande = null;
        setShared(PARTAGE_COMPTE, r.conversations.length);
      } catch (e) {
        this.erreur = messageErreur(e);
        this.commande = e.commande ?? null;
      } finally {
        this.chargement = false;
        cx.notify();
      }
    });
  }

  /** Une notification par message direct nouveau depuis la dernière lecture. Rien au premier chargement. */
  annonce(conversations) {
    const cle = (c) => `${c.canal}:${c.dernier}`;
    if (this.vus) {
      for (const c of conversations) {
        if (!NOTIFIER.has(c.genre) || this.vus.has(cle(c))) continue;
        const m = c.messages.at(-1);
        notify({ title: c.titre, body: tronque(m?.texte ?? "", 140), level: "info" });
      }
    }
    this.vus = new Set(conversations.map(cle));
  }

  resumer(cx, forcer) {
    if (this.resumeEnCours) return;
    this.resumeEnCours = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.resume = await boite(forcer ? ["resume", "forcer"] : ["resume"], 240_000);
        this.erreurResume = null;
      } catch (e) {
        this.erreurResume = messageErreur(e);
      } finally {
        this.resumeEnCours = false;
        cx.notify();
      }
    });
  }

  /** Ouvre ma fiche de style dans l'éditeur de texte ; Claude l'écrit d'abord si elle n'existe pas. */
  ouvreFiche(cx) {
    if (this.ficheEnCours) return;
    this.ficheEnCours = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await boite(["style"], 240_000);
        await exec("open", ["-t", r.chemin]);
      } catch (e) {
        notify({ title: "Fiche de style", body: messageErreur(e), level: "error" });
      } finally {
        this.ficheEnCours = false;
        cx.notify();
      }
    });
  }

  // ——— Actions ———

  /** Remplit le champ et lui donne le clavier, une fois le champ dessiné. */
  champ(cx, valeur) {
    cx.timer.after(30, () => {
      if (valeur !== undefined) this.input.set_value(valeur);
      this.input.focus();
    });
  }

  ouvre(c, cx) {
    const nouvelle = this.ouverte !== c.canal;
    if (nouvelle) {
      this.ouverte = c.canal;
      this.etat = null;
      this.erreurReponse = null;
      this.propose = null;
      this.propositions = null;
    }
    cx.notify();
    this.champ(cx, nouvelle ? "" : undefined);
  }

  ferme(cx) {
    this.ouverte = null;
    this.etat = null;
    this.erreurReponse = null;
    this.propose = null;
    this.propositions = null;
    cx.notify();
  }

  proposeReponse(c, cx) {
    if (this.etat) return;
    this.ouvre(c, cx);
    this.etat = "brouillon";
    this.erreurReponse = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await boite(["brouillon", c.canal], 180_000);
        // On a pu changer de conversation pendant que Claude écrivait.
        if (this.ouverte === c.canal) {
          this.propositions = r;
          this.propose = r.message || null;
          this.champ(cx, r.message || "");
        }
      } catch (e) {
        if (this.ouverte === c.canal) this.erreurReponse = messageErreur(e);
      } finally {
        if (this.ouverte === c.canal) this.etat = null;
        cx.notify();
      }
    });
  }

  envoie(cx) {
    const c = this.conversations?.find((x) => x.canal === this.ouverte);
    const texte = this.input.value().trim();
    if (!c || !texte || this.etat) return;
    this.etat = "envoi";
    this.erreurReponse = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await boite(["envoyer", JSON.stringify({ canal: c.canal, texte, dernier: c.dernier, propose: this.propose })]);
        this.retire(c);
        this.ferme(cx);
        notify({ title: "Slack", body: `Envoyé à ${c.titre}`, level: "success", timeout: 3000 });
      } catch (e) {
        this.erreurReponse = messageErreur(e);
        this.etat = null;
      } finally {
        cx.notify();
      }
    });
  }

  /**
   * Une suite choisie d'un clic : `faire` part en tâche de fond, puis la
   * conversation sort de la liste. En échec, la carte reste ouverte avec l'erreur.
   */
  suite(c, cx, faire, succes) {
    if (this.etat) return;
    this.etat = "envoi";
    this.erreurReponse = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await faire();
        this.retire(c);
        this.ferme(cx);
        notify({ title: "Slack", body: succes, level: "success", timeout: 3000 });
      } catch (e) {
        this.erreurReponse = messageErreur(e);
        this.etat = null;
      } finally {
        cx.notify();
      }
    });
  }

  /** Une réaction emoji au dernier message des autres. */
  reagis(c, reaction, cx) {
    const ts = this.propositions?.cible;
    this.suite(c, cx,
      () => boite(["reagir", JSON.stringify({ canal: c.canal, ts, nom: reaction.nom, dernier: c.dernier })]),
      `${reaction.emoji || `:${reaction.nom}:`} sur le message de ${c.titre}`);
  }

  /** Une réponse courte, envoyée telle qu'affichée. */
  envoieCourt(c, texte, cx) {
    this.suite(c, cx,
      () => boite(["envoyer", JSON.stringify({ canal: c.canal, texte, dernier: c.dernier })]),
      `Envoyé à ${c.titre}`);
  }

  /** Lance l'agent de l'action, puis envoie son message (ou marque traité s'il n'en a pas). */
  agit(c, action, cx) {
    this.suite(c, cx, async () => {
      await lanceAgent(action);
      try {
        if (action.message) await boite(["envoyer", JSON.stringify({ canal: c.canal, texte: action.message, dernier: c.dernier })]);
        else await boite(["traiter", JSON.stringify({ canal: c.canal, dernier: c.dernier })]);
      } catch (e) {
        throw new Error(`Agent lancé, mais message non envoyé : ${messageErreur(e)}`);
      }
    }, `Agent lancé : ${action.libelle}`);
  }

  traite(c, cx) {
    this.retire(c);
    if (this.ouverte === c.canal) this.ferme(cx);
    cx.notify();
    cx.spawn(async () => {
      try {
        await boite(["traiter", JSON.stringify({ canal: c.canal, dernier: c.dernier })]);
      } catch (e) {
        notify({ title: "Slack", body: messageErreur(e), level: "error" });
      }
    });
  }

  retire(c) {
    this.conversations = (this.conversations ?? []).filter((x) => x.canal !== c.canal);
    setShared(PARTAGE_COMPTE, this.conversations.length);
  }

  ouvreDansSlack(c) {
    const equipe = this.moi?.equipe;
    const url = equipe ? `slack://channel?team=${equipe}&id=${c.canal}` : "slack://open";
    exec("open", [url]).catch(() => {});
  }

  // ——— Affichage ———

  render(cx) {
    return graisse(this.vue(cx));
  }

  vue(cx) {
    const t = theme();
    return v_flex().size_full().min_h(0).bg(t.chrome).text_color(t.foreground)
      .child(
        v_flex().id("slack-inbox-corps").flex_1().min_h(0).overflow_y_scrollbar().p(12).gap(10)
          .child(this.section(t, "CANAUX PUBLICS", null, this.etatResume(t, cx)))
          .child(this.blocResume(t))
          .child(reglette(t))
          .child(this.section(t, "À RÉPONDRE", this.conversations?.length ?? null, null))
          .child(this.liste(t, cx)),
      )
      .child(this.pied(t, cx));
  }

  /** Le pied, épinglé sous la liste qui défile : compteurs, âge de la lecture (ou l'erreur), Aa et ↻. */
  pied(t, cx) {
    const texte = this.erreur ?? (this.chargement ? "lecture de Slack…" : this.lu ? `lu ${ilYa(this.lu)}` : "");
    return h_flex().flex_none().h(34).px(12).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5)
      .child(div().flex_none().font_family(MONO).font_weight(400).text_color(t.muted).child(textePied(this.conversations, this.resume)))
      .child(div().flex_1().min_w(0).truncate().text_right().font_family(MONO).font_weight(400).text_color(this.erreur ? t.blocked : t.dim)
        .when(Boolean(this.commande), (el) => el.tooltip(`À ranger dans le trousseau :\n${this.commande}`))
        .child(texte))
      .child(this.touche(t, "slack-fiche", this.ficheEnCours ? "…" : "Aa", 28,
        "Ta fiche de style : comment Claude écrit à ta place", (cx) => this.ouvreFiche(cx)))
      .child(this.touche(t, "slack-relire", "↻", 24, "Relire Slack", (cx) => this.relis(cx)));
  }

  /** Titre encadré façon sérigraphie, nombre facultatif, filet, puis l'élément de droite. */
  section(t, titre, nombre, droite) {
    return h_flex().flex_none().items_center().gap(8).px(2)
      .child(div().flex_none().px(5).rounded(2).border_1().border_color(t.muted)
        .text_size(9.5).line_height("14px").font_semibold().text_color(t.foreground).child(titre.toUpperCase()))
      .when(nombre != null, (el) => el.child(div().flex_none().font_family(MONO).font_weight(400).text_size(11).text_color(t.dim).child(String(nombre))))
      .child(div().flex_1().h(1).bg(t.border))
      .when(Boolean(droite), (el) => el.child(droite));
  }

  etatResume(t, cx) {
    const texte = this.resumeEnCours ? "résumé en cours…" : this.erreurResume ?? (this.resume ? ilYa(this.resume.at) : "");
    return h_flex().flex_none().items_center().gap(2)
      .child(div().font_family(MONO).font_weight(400).text_size(11).text_color(this.erreurResume ? t.blocked : t.dim).child(texte))
      .child(this.icone(t, "slack-resumer", "↻", "Refaire le résumé (un appel à Claude)", (cx) => this.resumer(cx, true)));
  }

  /** Les sujets, à plat : un voyant (corail si ça te concerne), le canal en étiquette, le texte. */
  blocResume(t) {
    const r = this.resume;
    const bloc = v_flex().flex_none().gap(10).px(2);
    if (!r?.sujets?.length) {
      return bloc.child(div().font_family(MONO).font_weight(400).text_size(12.5).text_color(t.dim)
        .child(r ? "Rien sur la tech, le dev ou toi." : "Résumé en cours…"));
    }
    return bloc.children(r.sujets.map((s, i) =>
      h_flex().id(`slack-sujet-${i}`).items_start().gap(8)
        .child(div().flex_none().mt(3).child(led(t, s.moi ? "blocked" : "idle")))
        .child(div().flex_none().h(18).px(5).flex().items_center().rounded(3).border_1().border_color(t.input)
          .text_size(11).font_semibold().text_color(t.foreground).child(s.canal || "#"))
        .child(div().flex_1().min_w(0).whitespace_normal().text_size(12.5).line_height("18px")
          .text_color(s.moi ? t.foreground : t.muted).child(s.resume)),
    ));
  }

  liste(t, cx) {
    if (this.conversations == null) return div();
    if (!this.conversations.length) {
      return div().px(2).py(4).font_family(MONO).font_weight(400).text_size(12.5).text_color(t.dim).child("Personne n'attend de réponse de toi.");
    }
    return v_flex().gap(10).children(this.conversations.map((c) => this.carte(c, t, cx)));
  }

  /** Une touche carrée de 24 px : initiales (message direct, groupe) ou glyphe (canal). */
  avatar(t, c) {
    const touche = () => div().size(24).flex_none().rounded(4).flex().items_center().justify_center();
    if (c.genre === "public") {
      return touche().bg(t.raised).text_size(13).font_bold().text_color(t.muted).child("#");
    }
    if (c.genre === "prive") {
      // Un cadenas dessiné : anse en arc au-dessus d'un corps plein.
      return touche().bg(t.raised).child(
        v_flex().items_center()
          .child(div().w(6).h(5).rounded_t(3).border(1.5).border_color(t.muted))
          .child(div().w(10).h(7).rounded(1.5).bg(t.muted)),
      );
    }
    const groupe = c.genre === "groupe";
    return touche().bg(groupe ? t.raised : couleur(t, c.canal))
      .text_size(10.5).font_bold().text_color(groupe ? t.muted : t.accent_foreground)
      .child(initiales(c.titre));
  }

  carte(c, t, cx) {
    const ouverte = this.ouverte === c.canal;
    const voyant = voyantConversation(c.canal, { ouverte: this.ouverte, etat: this.etat, propose: this.propose });
    return v_flex().id(`slack-conv-${c.canal}`).flex_none().p(10).gap(8).rounded(8)
      .border_1().border_color(ouverte ? t.accent : t.border)
      .child(
        h_flex().items_center().gap(9)
          .child(led(t, voyant))
          .child(this.avatar(t, c))
          .child(div().flex_1().min_w(0).truncate().text_size(13.5).font_semibold().text_color(t.foreground)
            .child(nomAffiche(c.titre)))
          .child(h_flex().flex_none().items_center().gap(6)
            .child(div().font_family(MONO).font_weight(400).text_size(11.5).text_color(t.dim).child(quand(c.dernier)))
            .when(c.compte > 1, (el) => el.child(
              h_flex().h(18).min_w(18).px(5).justify_center().items_center().rounded(9)
                .bg(t.raised).font_family(MONO).font_weight(400).text_size(11).font_semibold().text_color(t.muted).child(String(c.compte)),
            ))),
      )
      .child(this.fil(t, c))
      .child(ouverte ? this.reponse(t, c, cx) : this.actions(t, c, cx));
  }

  /** Les derniers messages en arbre, comme la barre latérale : ├ pour les anciens (une ligne), └ pour le dernier (en entier). */
  fil(t, c) {
    const visibles = c.messages.slice(-3);
    const lignes = visibles.map((m, i) => {
      const dernier = i === visibles.length - 1;
      const auteur = c.genre !== "dm" && m.auteur !== visibles[i - 1]?.auteur;
      const trait = dernier
        ? div().w(9).h(12).flex_none().border_l(1).border_b(1).border_color(t.input).rounded_bl(3)
        : div().w(9).flex_none().border_l(1).border_color(t.input);
      return h_flex().items_stretch().gap(6)
        .child(trait)
        .child(v_flex().flex_1().min_w(0).py(3)
          .when(auteur, (el) => el.child(
            div().font_family(MONO).font_weight(400).text_size(9.5).font_semibold().text_color(t.dim).child(String(m.auteur ?? "").toUpperCase())))
          .child(
            div().id(`slack-msg-${c.canal}-${i}`).tooltip(m.texte)
              .when(dernier, (el) => el.whitespace_normal().text_size(13.5).line_height("19px").text_color(t.foreground)
                .child(tronque(m.texte, 320)))
              .when(!dernier, (el) => el.truncate().text_size(12.5).text_color(t.muted).child(tronque(m.texte, 120))),
          ));
    });
    return v_flex().ml(20).children(lignes);
  }

  actions(t, c, cx) {
    const largeur = trouve(layout(), "pipelines")?.size?.px ?? 300;
    const libelle = largeur < LARGEUR_ETROITE ? "✦ Proposer" : "✦ Proposer une suite";
    return h_flex().items_center().gap(8)
      .child(this.bouton(t, `slack-proposer-${c.canal}`, "ia", libelle, "Claude propose : une réaction, une réponse ou une action", (cx) => this.proposeReponse(c, cx)))
      .child(div().flex_1())
      // Trois cellules jointes par des filets d'1 px.
      .child(h_flex().flex_none().rounded(4).border_1().border_color(t.input).overflow_hidden()
        .child(this.cellule(t, `slack-repondre-${c.canal}`, "✎", false, "Répondre toi-même", (cx) => this.ouvre(c, cx)))
        .child(this.cellule(t, `slack-traite-${c.canal}`, "✓", true, "Traité : masquer jusqu'au prochain message", (cx) => this.traite(c, cx)))
        .child(this.cellule(t, `slack-ouvrir-${c.canal}`, "↗", true, "Ouvrir dans Slack", (cx) => this.ouvreDansSlack(c))));
  }

  reponse(t, c, cx) {
    const mode = modeBrouillon({ etat: this.etat, propose: this.propose || this.propositions });
    const ecrit = mode === "ecrit";
    const etiquette = { ecrit: "✦ Claude réfléchit", pret: "✦ Claude propose", mien: "Ta réponse" }[mode];
    const voyant = { ecrit: "working", pret: "done", mien: "idle" }[mode];
    const aide = { ecrit: "quelques secondes", pret: "un clic suffit", mien: "" }[mode];
    return v_flex().gap(10)
      .child(h_flex().items_center().gap(8)
        .child(h_flex().flex_none().h(20).pl(4).pr(7).gap(6).items_center().rounded(4).text_size(11.5).font_semibold()
          .when(ecrit, (el) => el.bg(t.accent).text_color(t.accent_foreground))
          .when(!ecrit, (el) => el.border_1().border_color(t.input).text_color(t.foreground))
          .child(led(t, voyant))
          .child(etiquette))
        .when(Boolean(aide), (el) => el.child(div().font_family(MONO).font_weight(400).text_size(11.5).text_color(t.dim).child(aide))))
      .when(Boolean(this.propositions) && !ecrit, (el) => el.child(this.propositionsVue(t, c)))
      .child(
        Input.new(this.input).h(38).px(10).rounded(6).border_1().border_color(ecrit ? t.accent : t.input).bg(t.background)
          .text_size(13).text_color(t.foreground),
      )
      .child(
        h_flex().items_center().gap(6).flex_wrap().opacity(ecrit ? 0.45 : 1)
          .child(this.bouton(t, `slack-envoyer-${c.canal}`, "plein", this.etat === "envoi" ? "Envoi…" : "Envoyer ↵", "Poster en ton nom (Entrée)", (cx) => this.envoie(cx)))
          .child(this.bouton(t, `slack-autre-${c.canal}`, "boite", "↻ Autres", "D'autres propositions de Claude", (cx) => this.proposeReponse(c, cx)))
          .child(div().flex_1())
          .child(this.bouton(t, `slack-annuler-${c.canal}`, "boite", "Annuler", "Fermer sans rien envoyer", (cx) => this.ferme(cx), true)),
      )
      .when(Boolean(this.erreurReponse), (el) => el.child(
        div().text_size(11.5).text_color(t.blocked).whitespace_normal().child(this.erreurReponse),
      ));
  }

  /**
   * Ce que Claude propose, au-dessus du champ : sa lecture du message, les
   * réactions et réponses courtes (un clic les envoie), puis les actions (un
   * clic lance l'agent et envoie le message qui l'accompagne).
   */
  propositionsVue(t, c) {
    const p = this.propositions;
    const occupe = Boolean(this.etat);
    const pastille = (id, contenu, aide, action, grand = false) =>
      this.clic(
        h_flex().id(id).flex_none().h(24).px(grand ? 6 : 9).items_center().rounded(12)
          .border_1().border_color(t.input).bg(t.background)
          .text_size(grand ? 14 : 12).text_color(t.foreground)
          .hover((s) => s.bg(t.hover).border_color(t.accent)),
        aide, action,
      ).child(contenu);
    const courts = [
      ...p.reactions.map((r, i) => pastille(`slack-reaction-${c.canal}-${i}`, r.emoji || `:${r.nom}:`,
        `Réagir :${r.nom}: au dernier message`, (cx) => this.reagis(c, r, cx), Boolean(r.emoji))),
      ...p.reponses.map((texte, i) => pastille(`slack-court-${c.canal}-${i}`, texte,
        "Envoyer tel quel", (cx) => this.envoieCourt(c, texte, cx))),
    ];
    return v_flex().gap(8).opacity(occupe ? 0.45 : 1)
      .when(Boolean(p.lecture), (el) => el.child(
        div().whitespace_normal().text_size(12).line_height("17px").text_color(t.muted).child(p.lecture)))
      .when(courts.length > 0, (el) => el.child(h_flex().flex_wrap().gap(6).children(courts)))
      .children(p.actions.map((a, i) => this.actionVue(t, c, a, i)));
  }

  /** Une action : glyphe du genre, libellé, et dessous où l'agent travaille et ce qui part sur Slack. */
  actionVue(t, c, a, i) {
    const lieu = a.depot ?? "hors dépôt";
    const dessous = a.message ? `${lieu} · répond « ${a.message} »` : `${lieu} · sans message`;
    return this.clic(
      h_flex().id(`slack-action-${c.canal}-${i}`).items_start().gap(8).p(8).rounded(6)
        .border_1().border_color(teinte(t.accent, "47")).bg(teinte(t.accent, "14"))
        .hover((s) => s.bg(teinte(t.accent, "2e"))),
      `Lancer un agent Claude :\n${tronque(a.consigne ?? a.tache, 300)}`,
      (cx) => this.agit(c, a, cx),
    )
      .child(div().flex_none().w(22).font_family(MONO).font_weight(400).text_size(11).text_color(t.accent).child(GLYPHES[a.genre] ?? "✦"))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().whitespace_normal().text_size(12.5).font_semibold().text_color(t.foreground).child(a.libelle))
        .child(div().whitespace_normal().font_family(MONO).font_weight(400).text_size(11).text_color(t.dim).child(dessous)));
  }

  /** Branche le clic : `action` reçoit le cx du clic, celui du rendu ne vaut plus rien ici. */
  clic(el, aide, action) {
    return el.cursor_pointer().tooltip(aide)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action(cx);
        cx.notify();
      });
  }

  /** genre : « ia » (l'action de Claude, teintée), « plein » (la seule action pleine), « boite » (cadre d'1 px). */
  bouton(t, id, genre, texte, aide, action, discret = false) {
    const boite = genre === "boite";
    const b = this.clic(
      h_flex().id(id).flex_none().h(boite ? 24 : 26).px(boite ? 9 : 11).items_center().rounded(boite ? 4 : 6)
        .text_size(12).font_medium(),
      aide, action,
    ).child(texte);
    if (genre === "ia") {
      return b.bg(teinte(t.accent, "24")).border_1().border_color(teinte(t.accent, "47")).text_color(t.accent)
        .hover((s) => s.bg(teinte(t.accent, "38")));
    }
    if (genre === "plein") return b.font_semibold().bg(t.accent).text_color(t.accent_foreground).hover((s) => s.opacity(0.88));
    return b.border_1().border_color(t.input).text_color(discret ? t.muted : t.foreground)
      .hover((s) => s.bg(t.hover).text_color(t.foreground));
  }

  /** Une cellule 26×24 de la bande ✎ ✓ ↗ ; les suivantes portent un filet à gauche. */
  cellule(t, id, texte, filet, aide, action) {
    return this.clic(
      div().id(id).w(26).h(24).flex_none().flex().items_center().justify_center().text_size(12).text_color(t.foreground)
        .when(filet, (el) => el.border_l(1).border_color(t.input))
        .hover((s) => s.bg(t.hover)),
      aide, action,
    ).child(texte);
  }

  /** Une touche encadrée du pied : largeur au choix, 22 px de haut. */
  touche(t, id, texte, largeur, aide, action) {
    return this.clic(
      div().id(id).w(largeur).h(22).flex_none().flex().items_center().justify_center().rounded(3)
        .border_1().border_color(t.input).text_size(11.5).text_color(t.foreground)
        .hover((s) => s.bg(t.hover)),
      aide, action,
    ).child(texte);
  }

  icone(t, id, texte, aide, action) {
    return this.clic(
      div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(4)
        .text_size(13).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)),
      aide, action,
    ).child(texte);
  }
}
