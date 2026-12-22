# Mod Pipelines — confier la correction à un agent

Petite évolution du mod `pipelines` (livré ce matin). Reprend la tâche « ✎ Corriger »,
reportée par la spec `2026-12-21-herdr-mod-desktop-design.md` § 5 faute d'un chemin
pour envoyer un prompt à un agent dans l'app.

## Intention

Sur une ligne de pipeline en échec, pouvoir envoyer la correction à un **agent neuf**,
avec le log du job raté déjà dans son premier message. Aujourd'hui la seule action est
`↻` (relancer le job), qui ne sert qu'aux échecs d'infrastructure.

## Le pourquoi

Inchangé depuis le 20/12 : une bonne partie des échecs de CI de l'utilisateur ne sont pas des
bugs de code (lock Terraform orphelin, nœud préempté, test flaky). Le déclenchement
reste **manuel** — c'est la seconde de jugement qui sépare « c'est le runner, je
relance » de « c'est mon code, j'envoie un agent ». Le gain visé est de ne plus avoir à
ouvrir GitLab, copier le log, ouvrir un terminal et rédiger le prompt à la main.

## Objectifs

- Deux façons de confier la correction, choisies au clic : **dans le dépôt principal**,
  ou **dans une worktree neuve** sur la branche.
- Le prompt part avec le log du job raté, sans copier-coller.
- L'agent démarre déjà au bon endroit.

## Non-objectifs

- Le déclenchement automatique (inchangé depuis le 20/12).
- Viser un agent **existant** : on en ouvre toujours un neuf.
- Les pipelines des collègues, les agents distants.

## Anti-objectifs

- Créer des fichiers sans que l'utilisateur l'ait demandé. Ici le clic *est* la demande : le
  bouton worktree dit ce qu'il fait, il n'y a pas de confirmation en plus.
- Écraser le travail d'un agent en cours.

## Contraintes

- Le mod ne tourne dans aucun dépôt : tout passe par l'API GitLab (`glab api`), comme
  `retryJob` déjà livré.
- La logique pure vit dans `src/`, testée par `node --test` ; la vue ne fait qu'appeler.
- Le panneau est étroit : trois boutons sur une ligne en échec, pas davantage.

## Approches considérées

| | Ce que ça donne | Pourquoi pas |
|---|---|---|
| **Un onglet dans l'espace courant** (`tab.new`) | L'agent apparaît à côté du panneau | Son dossier n'a rien à voir avec celui de l'espace : trois corrections et l'espace devient un fourre-tout |
| **Un espace par correction** (`space.new`) — *retenu* | Chaque correction a son espace, au dossier cohérent, rangé sous son dépôt | — |
| **Ouvrir un terminal puis y taper le prompt** (`terminal.open` + `send_key`) | — | Fragile pour un résultat identique : `space.new` prend déjà `argv` et `task` |

Et, sur le **lieu** de la correction : le choix n'est pas tranché à l'écriture mais
**au clic**, à la demande de l'utilisateur — deux boutons plutôt qu'une règle de repli.

## Ce qui est décidé

**Deux boutons**, à gauche du `↻` existant, sur les lignes en échec seulement :

- `✎` — **corriger dans le dépôt principal.** `~/Documents/<dernier segment du projet>`
  (`groupe/projet` → `~/Documents/projet`). L'agent fait son `git checkout`
  lui-même ; le prompt le lui demande.
- `⑂` — **corriger dans une worktree neuve.** Reprend telle quelle la convention du mod
  `worktree` livré avec Herdr : `git fetch` de la branche, puis
  `git worktree add <racine>/<dépôt>/<slug(branche)> <branche>`, la racine étant
  `settings.json → worktrees.directory` (défaut `~/.herdr/worktrees`).

Les deux terminent par `run("space.new", { folder, argv, task })`, **sans nom** — comme
le mod `worktree` : l'espace suit alors son dossier et se range sous son dépôt.

**L'agent** : Claude Code via `knownAgents()`, son `run` passé en `argv`. Absent ou non
installé, les deux boutons restent éteints.

**Le prompt**, fabriqué dans `src/` et testé :

```
Le pipeline de la branche <branche> a échoué sur <projet>.
Job en échec : <nom> (étape <stage>)
Pipeline : <url>

<Place-toi sur la branche <branche> dans ce dépôt. | Tu es déjà sur la branche <branche>.>
Trouve la cause de cet échec et corrige-la. Ne pousse rien sans me le dire.

Fin du log du job :
---
<150 dernières lignes de la trace>
```

Le log vient de `projects/:id/jobs/:id/trace`, rendu en texte brut : il ne passe pas par
`apiJson`. Les séquences ANSI sont retirées.

**Pendant et après.** Le pied du panneau dit « correction confiée à un agent » comme il
dit déjà « <job> relancé ». Une erreur (fetch impossible, worktree déjà là, agent
absent) s'affiche à la place, et rien n'est lancé.

## Laissé au constructeur

- Les glyphes exacts et la place qu'ils prennent quand la branche est longue.
- Le découpage précis entre `src/gitlab.js` (récupération) et un nouveau module de
  fabrication du prompt.
- La taille de troncature du log, si 150 lignes se révèle mauvais à l'usage.

## Connu, non traité

Deux corrections lancées d'affilée **dans le dépôt principal** mettent deux agents dans
le même répertoire de travail : leurs `git checkout` se marchent dessus. C'est
exactement ce que le second bouton évite. Pas de garde-fou dans cette version.
