# Poste de pilotage Herdr — conception

**Date :** 2026-12-20
**Auteur :** Claude, avec l'utilisateur
**Cible :** Herdr TUI 0.9.5
**État :** en attente de validation

---

## 1. Intention

L'utilisateur fait tourner plusieurs agents de code en parallèle sur son Mac — surtout Claude Code,
parfois opencode — répartis sur des dizaines de worktrees. En parallèle, ses branches
déclenchent des pipelines GitLab qu'il doit aller surveiller ailleurs.

Il veut **une seule fenêtre** qui réponde à deux questions sans qu'il ait à en changer :

1. Qu'est-ce que font mes agents, et lequel attend quelque chose de moi ?
2. Où en sont mes pipelines, et comment j'agis sur ceux qui ont échoué ?

Le besoin est dit en une phrase : *« surveiller tous mes agents sans changer de fenêtre,
et également suivre mes pipelines sur GitLab — statut des jobs, pouvoir les relancer ou
voir les erreurs »*.

La réalisation prend la forme d'un **plugin Herdr** pour le TUI, plus une configuration de
la colonne latérale et du thème.

---

## 2. Objectifs

- Voir d'un coup d'œil l'état de tous les agents locaux, rangés par dépôt.
- Repérer **immédiatement** un agent qui attend une réponse.
- Connaître l'état des pipelines des branches de l'utilisateur sans ouvrir GitLab.
- Sur un pipeline en échec : identifier le job fautif, le relancer, ou **confier la
  correction à un agent**.
- Dicter ses prompts à la voix.
- Une interface en mauve, rose et pêche pâles, sur fond clair.

## 3. Non-objectifs

- **Les agents distants.** Hors périmètre, décision explicite de l'utilisateur.
- **Les pipelines des collègues**, et la vue CI globale d'un projet.
- **La correction automatique sans intervention.** La plomberie est prévue pour, mais le
  déclencheur reste manuel (§ 7.3).
- **Un moteur de transcription local.** Claude Code fait déjà la dictée (§ 8).
- **Une pastille CI sur chaque ligne d'espace.** Proposée, écartée par l'utilisateur au profit d'un
  panneau séparé.
- **Des dossiers nommés et repliables** à la space-folders. Techniquement hors de portée du
  TUI (§ 5), et accepté par l'utilisateur en connaissance de cause.

## 4. Anti-objectifs

Ce qui ferait de ce projet un échec même s'il fonctionne techniquement :

- **Un agent lancé sur un échec qui n'est pas un bug de code** — lock Terraform orphelin,
  nœud préempté, test flaky — qui modifie des fichiers au hasard. C'est le risque numéro un,
  et il dicte le § 7.3.
- **Une deuxième fenêtre à surveiller.**
- **Devoir entrer dans un pane pour savoir ce qui s'y passe.**
- **Une action qui crée des fichiers sans prévenir** — typiquement une worktree fabriquée en
  douce par le bouton « corriger ».

---

## 5. Contraintes

### État de la machine (vérifié le 2026-12-20)

| Élément | État |
|---|---|
| Herdr TUI | **Installé**, `herdr 0.9.5`, dans `~/.local/bin/herdr` |
| `~/.config/herdr/` | N'existe pas encore — créé au premier lancement |
| Application de bureau, `hc` | Non installés, et désormais sans objet |
| Agents présents | Claude Code (CLI 2.1.267, extension VS Code 2.1.353), `opencode`. **Codex absent.** |
| `glab` | Installé, authentifié sur gitlab.com en tant que `<ton-identifiant>` |
| Projets GitLab | `groupe/projet`, `groupe/autre-projet`, `groupe/troisieme-projet` |
| Projet principal | des centaines de branches distantes, des dizaines de worktrees locales |
| `/voice` | Fonctionne sur 2.1.267. Langue réglée sur `en`, mode `hold` |

### Ce que le TUI ne sait pas faire

- **Pas de dossiers.** Les dossiers nommés, colorés, repliables n'existent pas, et aucun
  point d'extension ne permet de les ajouter : un plugin ouvre des panneaux qui sont des
  terminaux à part, jamais un morceau de la colonne. Le rangement vient du **regroupement
  automatique des worktrees sous leur dépôt d'origine**, qui couvre le besoin réel puisque
  les dossiers envisagés étaient de toute façon par projet.
- **Le repli est global**, pas par groupe. Les nombreuses worktrees du projet principal resteront dépliées.
  C'est le prix accepté du choix TUI.
- **Pas de fond de ligne.** La mise en forme d'une ligne se limite à couleur, gras, estompé
  par jeton. Le « a besoin de toi » sera une couleur de texte, pas une bande rose.
- **Pas de widget ni de bouton** dans l'interface de Herdr. Une action se déclenche par
  raccourci clavier, ou dans un programme de panneau qui gère sa propre souris.

### Ce que le TUI sait faire, vérifié sur le binaire installé

`herdr api schema --json` confirme la présence de :

| Méthode | Usage dans ce projet |
|---|---|
| `agent.prompt` | Le cœur de « corriger ». **Refuse avec `agent_blocked` si l'agent est déjà occupé, sans rien envoyer.** |
| `agent.send_keys`, `pane.send_keys` | Envoi de frappes, si besoin |
| `agent.wait` | Attendre qu'un agent change d'état |
| `agent.view.set` | Filtrer et trier la liste des agents |

Le thème expose 19 jetons de couleur en hexadécimal, avec une couche `[theme.custom.light]`
distincte. Parmi les thèmes intégrés figure `rose-pine`, déjà mauve et rose.

---

## 6. Ce que l'on voit

### 6.1 La colonne latérale

Configurée en TOML dans `~/.config/herdr/config.toml`, pas écrite en code.

```
┌────────────────────────┐
│ SPACES                 │
│  projet                │   ← dépôt
│   ◍ TICKET-42          │     mauve : travaille
│     claude · corrige…  │
│   ! rollback-dup  41min│     rose : attend l'utilisateur, durée affichée
│     claude             │
│   ● bump-deps          │     pêche : a fini
│   ❄ place-search       │     gris estompé : au repos
│  troisieme-projet      │
│   ◍ terraform-s3       │
├────────────────────────┤
│ AGENTS                 │
│  …                     │
└────────────────────────┘
```

Les worktrees apparaissent indentées sous leur dépôt, automatiquement.

**Décision de l'utilisateur :** il avait demandé la suppression du panneau Agents, l'arbre des
espaces suffisant. *Sur le TUI, je le conserve* — et c'est mon choix, à corriger s'il ne
convient pas. La raison : sans fond de ligne ni repli par groupe, des dizaines de worktrees toujours
dépliées noient le signal que le panneau Agents, lui, trie par état. Ce qui faisait doublon
sur l'application devient le rattrapage du principal manque du TUI. Si l'usage le dément,
`ui.sidebar.agents` se vide en une ligne de configuration.

### 6.2 La langue des états

| État | Couleur | Marque | Ligne |
|---|---|---|---|
| **A besoin de toi** | rose | `!` | gras, **durée d'attente affichée** |
| **Travaille** | mauve | `◍` | normale |
| **A fini** | pêche | `●` | normale |
| **Au repos** | gris | `❄` | estompée |

Obtenu par styles de jeton en ligne et `rules` conditionnelles sur `state_icon` et
`state_text` : chaque règle teste une valeur et applique `fg`, `bold`, `dim` ou `hide`.
Ni expressions régulières, ni scripts — la première règle qui correspond gagne.

**La durée d'attente** passe par un jeton `$waiting`, alimenté par le plugin via
`herdr workspace report-metadata`, et masqué par une règle sur les lignes qui ne sont pas
en attente. C'est la compensation de la perte du tri par urgence.

### 6.3 Le thème

**Fond clair**, choisi par l'utilisateur après comparaison à l'écran.

Base `rose-pine` — déjà mauve et rose — puis surcharge de chaque jeton en hexadécimal dans
`[theme.custom.light]`. Les valeurs validées en maquette :

| Rôle | Valeur |
|---|---|
| Fond de colonne (`sidebar_bg`) | `#f7f2f8` |
| Fond de panneau (`panel_bg`) | `#fdfbfd` |
| Ligne active (`active_row_bg`) | `#f1e9f3` |
| Travaille (`mauve`) | `#a06fc4` |
| A besoin de toi (`red`) | `#e68ba4` |
| A fini (`peach`) | `#ea9f70` |
| Pipeline passé (`green`) | `#6bb389` |
| Accent (`accent`) | `#a06fc4` |

**Une entorse à la palette, et c'est mon choix :** le vert du pipeline passé. Rouge et vert
sur de la CI sont un réflexe acquis ; le rose fait un bon rouge pâle pour l'échec, mais le
vert n'a pas d'équivalent dans mauve/rose/pêche sans perdre en lisibilité. L'utilisateur a retenu la
maquette qui le contient.

Le terminal reste sombre par nature : l'interface vit avec un contraste fort au centre.
Accepté.

---

## 7. Les pipelines

### 7.1 Ce qui entre dans la liste

**Règle fixée par l'utilisateur**, et elle borne tout le reste :

> Les pipelines **en cours**, ou **terminés depuis moins de 4 heures**.
> **Uniquement le dernier pipeline de chaque branche.**

Portée : ses propres pipelines, sur les trois projets GitLab. L'appartenance se lit comme
**les pipelines déclenchés par `<ton-identifiant>`** — avec des centaines de branches distantes sur le projet principal, tout
filtre fondé sur un nom d'auteur git serait plus fragile.

Cette règle ne dépend pas des espaces ouverts : une branche poussée puis refermée reste
visible pendant 4 heures, ce qui couvre le cas qui fait le plus mal — l'échec qui arrive
après qu'on soit passé à autre chose.

### 7.2 Le panneau

Un **onglet Herdr**, pas une colonne : il ne prend pas la largeur du terminal, et l'utilisateur
bascule dessus quand il veut. Techniquement, un `[[panes]]` du plugin avec
`placement = "tab"`, qui lance un petit programme de rendu écrit pour l'occasion.

| Statut | Affichage |
|---|---|
| Passé | `✓` vert, nom de branche |
| En cours | `◍` pêche, job en cours et avancement (`build 3/7`) |
| Échoué | `✕` rose, **nom du job fautif**, puis deux actions |

### 7.3 Les deux actions sur un échec

**↻ Relancer** — relance le job via `glab`. Pour les échecs qui ne viennent pas du code.

**✎ Corriger** — récupère le log du job raté, le met en forme en prompt, et l'envoie à
l'agent de cette branche via **`agent.prompt`**.

**Pourquoi un déclenchement manuel.** L'utilisateur a demandé « une automatisation pour affecter la
correction à un agent ». Trois formes étaient possibles : manuel, automatique dans l'espace
existant, automatique dans une worktree neuve. **L'utilisateur a choisi le manuel.**

La raison est structurante : **une bonne partie de ses échecs de CI ne sont pas des bugs de
code** — lock Terraform orphelin bloquant un déploiement, nœud Kubernetes préempté en plein
`apply`, test flaky. Un agent envoyé corriger cela patauge et modifie des fichiers sans
rapport. Le déclenchement manuel préserve la seconde de jugement qui distingue « c'est le
runner, je relance » de « c'est mon code, j'envoie l'agent ».

**Trois points que je tranche ici, à corriger s'ils ne conviennent pas :**

1. **Agent occupé.** `agent.prompt` renvoie `agent_blocked` sans rien envoyer si l'agent
   travaille déjà. Le panneau affiche le refus et ne réessaie pas tout seul. C'est le bon
   comportement : écraser le travail en cours d'un agent serait pire que ne rien faire.
2. **Branche sans espace ouvert.** La règle des 4 heures fait entrer des branches qui n'ont
   plus de worktree. Dans ce cas, « corriger » **demande confirmation avant de créer la
   worktree** et de lancer l'agent. Créer des fichiers sans prévenir est un anti-objectif.
3. **Un seul chemin de code.** Récupération du log, fabrication du prompt et envoi forment
   une fonction unique, indépendante de son déclencheur. Le passage en automatique devra
   rester un interrupteur, pas une réécriture — mais il n'est **pas** livré ici (§ 3).

---

## 8. La dictée

**Il n'y a rien à construire.**

Claude Code embarque déjà la dictée, et c'est meilleur que ce qui serait assemblé localement :
transcription entraînée sur du vocabulaire de développement, **sans consommation de tokens**,
sans modèle à charger en mémoire. `/voice` répond sur la version installée.

Deux réglages, et c'est tout :

1. **Passer la langue de dictée sur le français.** Elle est aujourd'hui sur `en`.
2. **Passer `/voice` en mode `tap`.** Une frappe d'Espace démarre l'écoute, une seconde
   envoie.

**Le « bouton » disparaît, et ce n'est pas une perte.** Il n'avait été envisagé que parce que
le mode `hold` exige une touche maintenue, qu'un bouton ne peut pas simuler. En mode `tap`,
la touche *est* le déclencheur, et elle existe déjà. Rien à coder, aucun plugin.

Limite assumée : `/voice` est propre à Claude Code. Un pane `opencode` restera sans dictée.

Le projet **abandonne** la piste whisper.cpp / `ffmpeg` évoquée en cours de discussion, et
avec elle la question de la mémoire disponible.

---

## 9. Approches considérées

L'**application de bureau Herdr** et son mod `jankeesvw/herdr-space-folders` étaient
l'approche retenue dans la première version de ce document. **L'utilisateur a choisi le TUI**, après
avoir vu ce que ce choix coûte (les dossiers) et ce qu'il rapporte. Cette piste est donc
abandonnée, et avec elle la dérivation de space-folders, qui ne tourne pas sur le TUI.

| | Ce que c'est | Pourquoi pas |
|---|---|---|
| **Plugin TUI** *(retenue)* | `herdr-plugin.toml` + configuration TOML + un programme de panneau | — |
| Mod de l'application de bureau | Dériver space-folders | L'utilisateur a choisi le TUI |
| Application web à côté | Liberté totale sur le look | **Une deuxième fenêtre** — l'anti-objectif |

Le plugin est la seule forme possible sur le TUI, et elle suffit : *« il n'y a pas de SDK de
plugin séparé ni de jeu de commandes restreint — toute la ligne de commande Herdr est l'API
de plugin »*. Un plugin déclare ses panneaux, ses actions, ses raccourcis et ses crochets
d'événement dans un manifeste, et lance les commandes de son choix.

---

## 10. Récapitulatif des décisions

### Prises par l'utilisateur

1. Les agents distants sont hors périmètre.
2. Panneau pipelines séparé, limité à ses branches.
3. Thème clair, mauve/rose/pêche pâles.
4. Dictée **dans la session** où il travaille, pas depuis la liste.
5. La correction est confiée à un agent **manuellement**, pas automatiquement.
6. **Le TUI**, en sachant que les dossiers n'y existent pas.
7. Le panneau Pipelines en **onglet**.
8. Entrent dans la liste : les pipelines en cours ou terminés depuis moins de 4 h, un seul
   par branche.

### Prises par moi, à corriger si elles ne conviennent pas

1. Le panneau Agents est **conservé** sur le TUI, à rebours de la décision prise pour
   l'application (§ 6.1).
2. Vert conservé pour un pipeline passé, malgré la palette.
3. Appartenance d'un pipeline = déclenché par `<ton-identifiant>`.
4. Durée d'attente via un jeton `$waiting` alimenté par le plugin.
5. `/voice` passé en mode `tap`, et abandon du bouton micro, devenu inutile.
6. « Corriger » sur une branche sans espace demande confirmation avant de créer la worktree.
7. Base de thème `rose-pine`.
8. Le projet vit dans `~/Documents/herdr-ui/`.

---

## 11. Laissé au constructeur

- Le langage du programme de panneau, et sa bibliothèque de rendu.
- La cadence d'interrogation de GitLab et la façon d'éviter les limites d'API.
- La forme exacte du prompt de correction : quelle portion du log, quel contexte de branche.
- Le cache des statuts et des logs entre deux rafraîchissements.
- Le comportement en cas d'erreur réseau ou de jeton `glab` expiré.
- La correspondance entre une branche GitLab et l'espace Herdr qui la porte.
- L'organisation des fichiers du plugin.

---

## 12. Premières étapes

1. Lancer `herdr` une première fois pour qu'il crée `~/.config/herdr/`, et vérifier qu'une
   session Claude Code y tourne normalement — `/voice` en mode `tap` compris.
2. Régler le thème et les lignes de la colonne. C'est de la configuration, pas du code : le
   résultat se juge à l'œil avant d'écrire quoi que ce soit.
3. Seulement ensuite, le plugin et son panneau.
