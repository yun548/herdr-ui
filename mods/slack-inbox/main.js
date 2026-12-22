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
import { appHome, checking, exec, layout, notify, setShared, theme, window as win } from "herdr";

import { quand, tronque } from "./src/boite.js";

const MOD = "slack-inbox";
/** Le compteur que lit la barre d'onglets. */
const PARTAGE_COMPTE = "slack-inbox.compte";

/** Lister le non-lu ne coûte rien côté Claude : toutes les 2 min. */
const CADENCE_MS = 2 * 60_000;
/** boite.mjs garde le résumé 30 min : demander plus souvent ne recalcule rien. */
const CADENCE_RESUME_MS = 5 * 60_000;

/** Les genres qui font sonner une notification quand un nouveau message arrive. */
const NOTIFIER = new Set(["dm", "groupe"]);

/** En dessous, « Proposer une réponse » ne tient plus avec les icônes : on écrit « Proposer ». */
const LARGEUR_ETROITE = 330;

function trouve(noeud, id) {
  if (noeud?.id === id) return noeud;
  for (const enfant of noeud?.children ?? []) {
    const r = trouve(enfant, id);
    if (r) return r;
  }
  return null;
}

const GENRES = { dm: "Message direct", groupe: "Groupe", prive: "Canal privé", public: "Canal" };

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
    }
    cx.notify();
    this.champ(cx, nouvelle ? "" : undefined);
  }

  ferme(cx) {
    this.ouverte = null;
    this.etat = null;
    this.erreurReponse = null;
    this.propose = null;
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
        const r = await boite(["brouillon", c.canal], 150_000);
        // On a pu changer de conversation pendant que Claude écrivait.
        if (this.ouverte === c.canal) {
          this.propose = r.texte;
          this.champ(cx, r.texte);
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
    const t = theme();
    return v_flex().size_full().min_h(0).bg(t.chrome).text_color(t.foreground)
      .child(
        v_flex().id("slack-inbox-corps").flex_1().min_h(0).overflow_y_scrollbar().p(12).gap(10)
          .child(this.ligneEtat(t, cx))
          .child(this.section(t, "CANAUX PUBLICS", this.etatResume(t, cx)))
          .child(this.blocResume(t))
          .child(this.section(t, "À RÉPONDRE", null))
          .child(this.liste(t, cx)),
      );
  }

  ligneEtat(t, cx) {
    const texte = this.erreur ?? (this.chargement ? "Lecture de Slack…" : `Mis à jour ${ilYa(this.lu)}`);
    return h_flex().flex_none().items_center().gap(4).px(2)
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(this.erreur ? t.blocked : t.dim)
        .when(Boolean(this.commande), (el) => el.tooltip(`À ranger dans le trousseau :\n${this.commande}`))
        .child(texte))
      .child(this.icone(t, "slack-fiche", this.ficheEnCours ? "…" : "Aa",
        "Ta fiche de style : comment Claude écrit à ta place", (cx) => this.ouvreFiche(cx)))
      .child(this.icone(t, "slack-relire", "↻", "Relire Slack", (cx) => this.relis(cx)));
  }

  section(t, titre, droite) {
    return h_flex().flex_none().items_center().gap(8).px(2).pt(4)
      .child(div().flex_none().text_size(11).font_semibold().text_color(t.dim).child(titre))
      .child(div().flex_1().h(1).bg(t.border))
      .when(Boolean(droite), (el) => el.child(droite));
  }

  etatResume(t, cx) {
    const texte = this.resumeEnCours ? "résumé en cours…" : this.erreurResume ?? (this.resume ? ilYa(this.resume.at) : "");
    return h_flex().flex_none().items_center().gap(2)
      .child(div().text_size(11).text_color(this.erreurResume ? t.blocked : t.dim).child(texte))
      .child(this.icone(t, "slack-resumer", "↻", "Refaire le résumé (un appel à Claude)", (cx) => this.resumer(cx, true)));
  }

  blocResume(t) {
    const r = this.resume;
    const carte = v_flex().flex_none().px(12).py(10).gap(8).rounded(10)
      .bg(t.canvas ?? t.background).border_1().border_color(t.border);
    if (!r?.sujets?.length) {
      return carte.child(div().text_size(12.5).text_color(t.dim)
        .child(r ? "Rien sur la tech, le dev ou toi." : "Résumé en cours…"));
    }
    return carte.children(r.sujets.map((s, i) =>
      h_flex().id(`slack-sujet-${i}`).items_start().gap(8)
        .child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).text_size(11).font_semibold()
          .bg(s.moi ? t.accent : teinte(t.accent, "1f")).text_color(s.moi ? t.accent_foreground : t.accent)
          .child(s.canal || "#"))
        .child(div().flex_1().min_w(0).whitespace_normal().text_size(12.5).line_height("18px")
          .text_color(s.moi ? t.foreground : t.muted).child(s.resume)),
    ));
  }

  liste(t, cx) {
    if (this.conversations == null) return div();
    if (!this.conversations.length) {
      return div().px(2).py(4).text_size(12.5).text_color(t.dim).child("Personne n'attend de réponse de toi.");
    }
    return v_flex().gap(10).children(this.conversations.map((c) => this.carte(c, t, cx)));
  }

  avatar(t, c) {
    if (c.genre === "prive" || c.genre === "public") {
      return div().size(30).flex_none().rounded(8).bg(t.raised).flex().items_center().justify_center()
        .text_size(14).text_color(t.muted).child(c.genre === "prive" ? "🔒" : "#");
    }
    const fond = c.genre === "groupe" ? t.raised : couleur(t, c.canal);
    return div().size(30).flex_none().rounded(15).bg(fond).flex().items_center().justify_center()
      .text_size(12).font_semibold().text_color(c.genre === "groupe" ? t.muted : t.accent_foreground)
      .child(initiales(c.titre));
  }

  carte(c, t, cx) {
    const ouverte = this.ouverte === c.canal;
    const titre = c.titre.replace(/^🔒 #/, "");
    return v_flex().id(`slack-conv-${c.canal}`).flex_none().p(12).gap(10).rounded(12)
      .bg(t.canvas ?? t.background).border_1().border_color(ouverte ? t.accent : t.border)
      .child(
        h_flex().items_center().gap(10)
          .child(this.avatar(t, c))
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(div().truncate().text_size(14).font_semibold().text_color(t.foreground).child(titre))
            .child(div().text_size(11.5).text_color(t.dim).child(GENRES[c.genre] ?? "")))
          .child(h_flex().flex_none().items_center().gap(6)
            .child(div().text_size(11.5).text_color(t.dim).child(quand(c.dernier)))
            .when(c.compte > 1, (el) => el.child(
              h_flex().h(18).min_w(18).px(5).justify_center().items_center().rounded(9)
                .bg(t.raised).text_size(11).font_semibold().text_color(t.muted).child(String(c.compte)),
            ))),
      )
      .child(this.fil(t, c))
      .child(ouverte ? this.reponse(t, c, cx) : this.actions(t, c, cx));
  }

  /** Les derniers messages, décalés derrière un filet : le plus récent en entier, les autres sur une ligne. */
  fil(t, c) {
    const visibles = c.messages.slice(-3);
    const lignes = [];
    visibles.forEach((m, i) => {
      const dernier = i === visibles.length - 1;
      if (c.genre !== "dm" && m.auteur !== visibles[i - 1]?.auteur) {
        lignes.push(div().text_size(13).font_semibold().text_color(t.muted).child(m.auteur));
      }
      lignes.push(
        div().id(`slack-msg-${c.canal}-${i}`).tooltip(m.texte)
          .when(dernier, (el) => el.whitespace_normal().text_size(14).line_height("20px").text_color(t.foreground)
            .child(tronque(m.texte, 320)))
          .when(!dernier, (el) => el.truncate().text_size(13.5).text_color(t.muted).child(tronque(m.texte, 120))),
      );
    });
    return h_flex().items_stretch().gap(10).ml(14)
      .child(div().w(2).flex_none().rounded(1).bg(t.border))
      .child(v_flex().flex_1().min_w(0).gap(4).children(lignes));
  }

  actions(t, c, cx) {
    const largeur = trouve(layout(), "pipelines")?.size?.px ?? 300;
    const libelle = largeur < LARGEUR_ETROITE ? "✦ Proposer" : "✦ Proposer une réponse";
    return h_flex().items_center().gap(4)
      .child(this.bouton(t, `slack-proposer-${c.canal}`, "ia", libelle, "Claude écrit un brouillon, tu le relis", (cx) => this.proposeReponse(c, cx)))
      .child(div().flex_1())
      .child(this.icone(t, `slack-repondre-${c.canal}`, "✎", "Répondre toi-même", (cx) => this.ouvre(c, cx)))
      .child(this.icone(t, `slack-traite-${c.canal}`, "✓", "Traité : masquer jusqu'au prochain message", (cx) => this.traite(c, cx)))
      .child(this.icone(t, `slack-ouvrir-${c.canal}`, "↗", "Ouvrir dans Slack", (cx) => this.ouvreDansSlack(c)));
  }

  reponse(t, c, cx) {
    const ecrit = this.etat === "brouillon";
    const etiquette = ecrit ? "✦ Claude écrit…" : this.propose ? "✦ Brouillon de Claude" : "Ta réponse";
    return v_flex().gap(8)
      .child(h_flex().items_center().gap(6).text_size(11.5)
        .child(div().text_color(this.propose || ecrit ? t.accent : t.muted).child(etiquette))
        .when(Boolean(this.propose) && !ecrit, (el) => el.child(div().text_color(t.dim).child("· relis avant d'envoyer"))))
      .child(
        Input.new(this.input).h(36).px(10).rounded(8).border_1().border_color(t.input).bg(t.background)
          .text_size(13).text_color(t.foreground),
      )
      .child(
        h_flex().items_center().gap(6).flex_wrap()
          .child(this.bouton(t, `slack-envoyer-${c.canal}`, "plein", this.etat === "envoi" ? "Envoi…" : "Envoyer ↵", "Poster en ton nom (Entrée)", (cx) => this.envoie(cx)))
          .child(this.bouton(t, `slack-autre-${c.canal}`, "fantome", "↻ Autre", "Un autre brouillon de Claude", (cx) => this.proposeReponse(c, cx)))
          .child(div().flex_1())
          .child(this.bouton(t, `slack-annuler-${c.canal}`, "fantome", "Annuler", "Fermer sans rien envoyer", (cx) => this.ferme(cx))),
      )
      .when(Boolean(this.erreurReponse), (el) => el.child(
        div().text_size(11.5).text_color(t.blocked).whitespace_normal().child(this.erreurReponse),
      ));
  }

  /** genre : « ia » (l'action de Claude, teintée), « plein » (la seule action pleine), « fantome ». */
  bouton(t, id, genre, texte, aide, action) {
    const b = h_flex().id(id).flex_none().h(28).px(11).items_center().rounded(8).text_size(12.5).font_medium()
      .cursor_pointer().tooltip(aide)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      // `action` reçoit le cx du clic : celui du rendu ne vaut plus rien ici.
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action(cx);
        cx.notify();
      })
      .child(texte);
    if (genre === "ia") {
      return b.bg(teinte(t.accent, "24")).border_1().border_color(teinte(t.accent, "47")).text_color(t.accent)
        .hover((s) => s.bg(teinte(t.accent, "38")));
    }
    if (genre === "plein") return b.bg(t.accent).text_color(t.accent_foreground).hover((s) => s.opacity(0.88));
    return b.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground));
  }

  icone(t, id, texte, aide, action) {
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .text_size(13).text_color(t.dim).cursor_pointer().tooltip(aide)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      // `action` reçoit le cx du clic : celui du rendu ne vaut plus rien ici.
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action(cx);
        cx.notify();
      })
      .child(texte);
  }
}
