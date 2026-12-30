/**
 * Donner un fichier à Claude : ouvre l'explorateur de fichiers du système,
 * et dépose une copie de ce qui est choisi dans un dossier que Claude Code a
 * le droit de lire. L'original ne bouge pas.
 *
 * Pourquoi ce détour : macOS refuse à Claude Code l'accès au Bureau et aux
 * Documents partagés (TCC), alors que Herdr, lui, l'a. Herdr fait donc le
 * passe-plat, sans rien déplacer.
 *
 * « Envoyer » colle ensuite les chemins des copies dans la session qui avait le
 * focus à l'ouverture (hc send : coller puis Entrée), et lui rend le focus.
 *
 * Ouvert par `mod.open depot`, en dialogue. Les règles vivent dans src/.
 */

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, checking, closeOverlay, exec, focused, hc, home, pickFiles, props, run, theme } from "herdr";

import { cibleDe, depotDe, messageDe } from "./src/depot.js";

/** Lisible par Claude Code, et assez évident pour s'y retrouver à la main. */
/** Le petit texte gris (âges, compteurs, détails) : Fira Code, livrée dans mods/sheet-tree/fonts/. */
const MONO = "Fira Code";
/** Le texte de l'interface en 500 (Medium) ; le petit texte gris en Fira Code se remet à 400. */
const POIDS = 500;
const graisse = (el) => div().size_full().flex().flex_col().font_weight(POIDS).child(el);
const DOSSIER = () => `${home()}/Documents/depot-claude`;

export default class Depot extends View {
  init(_props, cx) {
    /** @type {{ nom: string, chemin: string }[]} */
    this.deposes = [];
    this.erreur = null;
    this.enCours = false;
    this.envoi = false;
    // La session à qui envoyer, lue avant que l'explorateur ne prenne la main.
    this.cible = checking() ? null : cibleDe(focused(), agents());

    // `herdr-app check` exécute init pour de vrai : pas d'explorateur ouvert
    // au nez de qui vérifie le mod.
    if (checking()) return;

    this.choisis(cx);
  }

  choisis(cx) {
    if (this.enCours) return;
    this.enCours = true;

    cx.spawn(async (cx) => {
      try {
        const choisis = await pickFiles({
          prompt: "Choisir un fichier à donner à Claude",
          multiple: true,
        });

        // Annulé : on laisse le dialogue tel quel, sans rien dire de faux.
        if (choisis && choisis.length > 0) {
          const dossier = DOSSIER();
          await this.lance("mkdir", ["-p", dossier]);

          for (const source of choisis) {
            const cible = depotDe(source, dossier);
            if (!cible) continue;
            await this.lance("cp", [source, cible]);
            this.deposes.push({ nom: cible.split("/").pop(), chemin: cible });
          }
          this.erreur = null;
        }
      } catch (e) {
        this.erreur = String(e?.message ?? e);
      } finally {
        this.enCours = false;
        cx.notify();
      }
    });
  }

  envoie(cx) {
    if (this.envoi || this.enCours || this.deposes.length === 0 || !this.cible) return;
    this.envoi = true;
    this.erreur = null;
    cx.notify();

    const { terminal } = this.cible;
    const texte = messageDe(this.deposes.map((d) => d.chemin));

    cx.spawn(async (cx) => {
      try {
        const r = await hc(["send", terminal, texte]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || "").trim() || `hc send : code ${r.code}`);
        run("pane.focus", { terminal });
        this.ferme();
      } catch (e) {
        this.erreur = String(e?.message ?? e);
        this.envoi = false;
        cx.notify();
      }
    });
  }

  async lance(programme, args) {
    const r = await exec(programme, args, { timeout: 30_000 });
    if (r.code !== 0) {
      throw new Error((r.stderr || "").trim() || `${programme} : code ${r.code}`);
    }
    return r;
  }

  ferme() {
    closeOverlay(props().overlay);
  }

  touche(e, cx) {
    if (e.key === "escape") {
      this.ferme();
      cx.stop_propagation();
    } else if (e.key === "enter") {
      this.envoie(cx);
      cx.stop_propagation();
    }
  }

  render() {
    return graisse(this.vue());
  }

  vue() {
    const t = theme();

    return v_flex()
      .p(18)
      .gap(14)
      .on_key_down((e, cx) => this.touche(e, cx))
      .child(
        div().text_size(15).font_medium().text_color(t.foreground).child("Donner un fichier à Claude"),
      )
      .child(
        div()
          .text_size(12.5)
          .font_family(MONO).font_weight(400)
          .text_color(t.dim)
          .child(
            `Herdr en dépose une copie dans ${DOSSIER().replace(home(), "~")}, que Claude Code peut lire. L'original ne bouge pas.`,
          ),
      )
      .child(this.corps(t))
      .child(this.boutons(t));
  }

  corps(t) {
    const erreur = this.erreur && div().text_size(12.5).text_color(t.blocked).child(this.erreur);
    // Une erreur d'envoi ne doit pas cacher ce qui est déjà déposé.
    if (erreur && this.deposes.length === 0) return erreur;

    if (this.enCours) {
      return h_flex()
        .gap(8)
        .items_center()
        .text_size(12.5)
        .font_family(MONO).font_weight(400)
        .text_color(t.muted)
        .child(svg("mods/workspace-chrome/spinner.svg").size(13).text_color(t.working).spin(900))
        .child("L'explorateur est ouvert…");
    }

    if (this.deposes.length === 0) {
      return div().text_size(12.5).font_family(MONO).font_weight(400).text_color(t.dim).child("Rien de déposé pour l'instant.");
    }

    return v_flex()
      .gap(4)
      .when(!!erreur, (el) => el.child(erreur))
      .children(
        this.deposes.map((d) =>
          h_flex()
            .gap(8)
            .items_center()
            .min_w_0()
            .text_size(12.5)
            .child(div().flex_none().text_color(t.ansi2).child("✓"))
            .child(div().min_w_0().truncate().text_color(t.foreground).child(d.nom)),
        ),
      );
  }

  boutons(t) {
    const bouton = (id, texte, action, premier, actif = true) =>
      div()
        .id(id)
        .px(12)
        .h(28)
        .flex()
        .items_center()
        .rounded(7)
        .border_1()
        .border_color(t.input)
        .text_size(12.5)
        .text_color(premier ? t.foreground : t.muted)
        .when(premier, (el) => el.bg(t.raised))
        .when(actif, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(action))
        .when(!actif, (el) => el.opacity(0.5))
        .child(texte);

    // Une fois un fichier déposé, l'action principale devient « Envoyer ».
    const pret = this.deposes.length > 0;
    let envoi = null;
    if (pret && this.cible) {
      envoi = bouton(
        "depot-envoyer",
        this.envoi ? "Envoi…" : `Envoyer à ${this.cible.nom}`,
        (_e, cx) => this.envoie(cx),
        true,
        !this.envoi && !this.enCours,
      );
    } else if (pret) {
      envoi = div().text_size(12.5).font_family(MONO).font_weight(400).text_color(t.dim).child("Aucune session au premier plan");
    }

    return h_flex()
      .gap(8)
      .justify_end()
      .items_center()
      .child(bouton("depot-fermer", "Fermer", () => this.ferme(), false))
      .child(bouton("depot-encore", pret ? "Ajouter un fichier…" : "Choisir un fichier…", (_e, cx) => this.choisis(cx), !pret))
      .when(!!envoi, (el) => el.child(envoi));
  }
}
