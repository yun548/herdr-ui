# Pipelines GitLab dans l'application Herdr — conception

**Date :** 2026-12-21
**Auteur :** Claude, avec l'utilisateur
**Cible :** Herdr desktop 0.1.21 (`dev.herdr.app`) + herdr-core (`hc`)
**Remplace :** `2026-12-20-herdr-poste-de-pilotage-design.md`, dont le TUI est abandonné
**État :** en attente de validation

---

## 1. Ce qui change depuis hier

Hier, le poste de pilotage a été construit comme un **plugin du TUI Herdr** : un
onglet ANSI lancé par `herdr plugin pane open`. Les tâches 1 à 4 du plan ont été
livrées et commitées.

L'utilisateur a depuis **installé l'application de bureau** et tranché : *« on abandonne [le
TUI] »*. Le besoin n'a pas bougé d'un mot — voir les sections 1, 2 et 7.1 de la spec
d'hier, qui restent la référence pour **ce que le panneau doit montrer**. Seul le
véhicule change.

Ce document ne réécrit donc pas le besoin. Il acte le changement de véhicule, ce
qu'il coûte, ce qu'il rapporte, et ce qui survit du code d'hier.

## 2. Ce qui survit, ce qui meurt

Vérifié sur la machine le 2026-12-21.

| Morceau d'hier | Sort |
|---|---|
| `src/select.ts` — règle des 4 h, dernier par branche, résolution des refs de MR | **Survit.** Logique pure, convertie en JS. |
| `src/rows.ts` — construction des lignes, restriction N+1, avancement | **Survit.** Idem. |
| `src/gitlab.ts` — appels `glab` | **Survit en partie.** Le runtime d'un mod n'est pas Node : `child_process` disparaît au profit de `exec()` fourni par l'hôte. |
| `src/glab-path.ts` — résolution du binaire `glab` | **Meurt.** Il corrigeait un PATH restreint propre au TUI. À reconfirmer dans l'app avant de le jeter pour de bon. |
| `src/render.ts` — rendu ANSI écrit à la main | **Meurt.** Remplacé par une vue déclarative. |
| `src/panel.ts` — boucle clavier, `↑`/`↓`/`q`/`r` | **Meurt.** L'app a la souris, le focus et le thème. |
| `config/herdr-config.toml` — thème et colonne du TUI | **Meurt.** L'app a son propre thème. |
| Les 58 tests | **Survivent** pour la part pure ; ceux du rendu ANSI partent avec lui. |

## 3. Contraintes du runtime des mods

Toutes vérifiées sur le binaire installé, pas supposées.

- L'interface de l'app **est** faite de mods : `workspace-chrome`, `files`, `changes`
  en sont. Un mod à soi se dépose dans `~/.config/herdr-app/mods/`.
- `mod.json` déclare `place` (`right` / `left` / `top` / `bottom` / `none`) et `size`.
- `main.js` exporte par défaut une classe qui étend `View`, avec `init(props, cx)` et
  `render(cx)`. `render` est rappelé après `cx.notify()` **et** à chaque changement
  des données vives de Herdr — espaces, agents, terminaux, focus, thème.
- **Pas de TypeScript.** Vérifié : un fichier `.ts` importé fait échouer le
  chargement sur `Unexpected token ':'`. Les imports relatifs de `.js`, eux, passent.
- **Pas Node.** Ni `child_process`, ni `setTimeout` (c'est `cx.timer`), ni `await` au
  niveau du module (c'est `cx.spawn`).
- **`exec()` et `fetch` sont sans restriction** — les mods sont du code de confiance.
  C'est ce qui permet de garder `glab`.
- `herdr-app check <dossier>` charge le mod et rend sa vue une fois. Il sort en
  erreur avec le message exact. **Attention :** son code de sortie vaut 0 même quand
  la vérification échoue — lire la sortie, pas `$?`.
- Un mod se recharge à chaud pendant qu'on l'écrit.

## 4. Décisions

### Prises par l'utilisateur

1. **Le TUI est abandonné.** Son plugin et sa configuration quittent le dépôt.
2. Le besoin, lui, ne change pas : les pipelines de ses branches, en cours ou
   terminés depuis moins de 4 h, un seul par branche, sur ses trois projets.

### Prises par moi, à corriger si elles ne conviennent pas

1. **Colonne fixe à droite**, toujours visible — pas un panneau qu'on ouvre et
   qu'on perd. L'utilisateur a tranché ce point en cours de route : *« c'est capital
   qu'il soit fixé quelque part »*.

   Le chemin n'est pas celui que j'avais annoncé. `place: "right"` dans
   `mod.json` n'ancre rien : la mise en page `main` est livrée avec l'app,
   remplacée à chaque démarrage, et n'accepte aucun ajout de structure. Le mod
   s'ouvrait donc en popup flottant. La seule voie est de **cloner `main`** en
   mise en page personnelle et d'y greffer une colonne qui pointe sur le mod —
   c'est ce que fait `layout/ancrer-pipelines.py`, pour que l'opération
   survive à une mise à jour de l'app. `mod.json` passe donc à `place: "none"`,
   comme tous les mods livrés : la mise en page décide, pas le mod.
2. **Le mod vit dans le dépôt**, lié par lien symbolique dans
   `~/.config/herdr-app/mods/`. Le dépôt reste la source ; l'app voit les
   modifications à chaud.
3. **On garde `glab`** via `exec()`, plutôt que d'appeler l'API GitLab en direct avec
   un jeton à gérer. `glab` est déjà authentifié, et toute la logique d'hier tient.
4. **Le code pur devient du `.js` avec types JSDoc**, importé tel quel par le mod
   *et* par `node --test`. Une seule source, aucune étape de compilation — c'est la
   continuité du choix d'hier de ne pas compiler.

## 5. Ce qui reste hors périmètre

Inchangé depuis hier : les agents distants, les pipelines des collègues,
et le déclenchement **automatique** de la correction.

**« Confier la correction à un agent »** (tâche 5 d'hier) était reportée ici, faute
d'un chemin pour envoyer un prompt à un agent de l'app. Le report est levé : voir
`2026-12-21-pipelines-corriger-design.md`, qui ouvre un agent **neuf** par
`space.new` plutôt que de viser un agent existant.

## 6. Laissé au constructeur

- La disposition exacte d'une ligne, et ce qu'on montre quand la place manque.
- La cadence d'interrogation de GitLab, et la mise en pause quand la fenêtre est
  cachée (`window()?.visible`).
- Le cache des statuts entre deux rafraîchissements.
- Le rechargement à chaud ne traverse pas le lien symbolique : après une
  modification, il faut rouvrir le panneau (vérifié).
- Le comportement quand `glab` échoue ou que le jeton a expiré — la règle d'hier
  tient : afficher l'erreur **et garder la dernière liste connue**.

## 7. Hors de ce document

Le signal d'état des agents (OSC 7501) est traité à part : Claude Code ne l'émet pas,
trois crochets le posent à sa place. Rien à voir avec ce mod, et déjà livré.
