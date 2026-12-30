# Panneau principal Tilt

Maquettes validées : https://claude.ai/artifact/GmaV8c76s2pwm4rTsdCTMX,
section « Panneau Tilt » (trois vues : en marche, arrêté, Activer…). Tout ce
qu'elles montrent est retenu.

## Intention

Jordi surveille son environnement local (`tilt up` dans LokkiApp) et n'aime
pas l'interface web de Tilt :

- elle n'est pas belle ;
- la commande `usage` est un détour : la mémoire doit être affichée en
  permanence, pas sur demande ;
- la liste est très longue, et retrouver la ressource qu'on veut allumer
  prend trop de temps ;
- Tilt se lance depuis un terminal, il veut le lancer depuis Herdr.

Le panneau doit montrer ce qui tourne et ce que ça coûte en mémoire, et
permettre d'allumer n'importe quoi en deux secondes, au thème de Herdr.

**Objectifs**
- Un 4e panneau principal, `tilt`, dans le rail (`⌘⌥4`), avec une LED.
- Ne montrer que ce qui tourne (ou a tourné dans la session) ; le reste ne se
  trouve que par la recherche « Activer… » (`⌘K`).
- La mémoire en direct : par ressource, le total Tilt + Docker, le Mac.
- Lancer et arrêter Tilt depuis Herdr.
- Les boutons personnalisés du Tiltfile (Run matching, Reset DB, DB
  local/staging, workspaces) rendus nativement, avec leurs champs.

**Non-objectifs**
- Remplacer tout Tilt web (vue des dépendances, historique complet des
  builds) ; modifier le Tiltfile de LokkiApp ; piloter Kubernetes ou un
  autre Tilt que celui de LokkiApp ; `tilt down`.

**Anti-objectifs** (raté même si ça marche)
- Le panneau lui-même pèse sur la machine (16 Go, gels déjà vécus) : pas de
  relevé lourd en continu, pas de processus qui s'accumulent.
- La liste redevient longue : les suites de tests jamais lancées, les
  commandes et les apps listées mais pas démarrées n'apparaissent pas dans
  « Actives ».
- Un clic démarre quelque chose de lourd sans que ce soit dit.

## Approches

1. **Retenue : relevé par la CLI `tilt`** (`tilt get … -o json`, `tilt
   logs`, `tilt enable/disable/trigger`), lancée par `releve.mjs` comme les
   mods CI et Comptoir, toutes les 3 s. Simple, testable, même structure
   que les autres panneaux.
2. Flux temps réel de Tilt (websocket `/ws/view` de l'interface web) : plus
   réactif, mais un processus long à tenir dans un mod et un format interne
   non documenté. 3 s suffisent pour une liste de ressources.
3. Afficher Tilt web dans Herdr : pas de thème, pas d'ergonomie à nous.

## Navigation

- `layout/ancrer-panneaux.py` : `CORPS` gagne
  `{"id": "tilt-body", "type": "block", "content": {"mod": "tilt"}}`
  (4e enfant de la pile `principal`). Idempotent comme aujourd'hui.
- `mods/rail` : 4e entrée de `PANNEAUX` (`tilt-body`), icône
  `icons/tilt.svg` (deux serveurs empilés, celle de la maquette), badge LED
  lu dans `shared("tilt.etat")`.
- `~/.config/herdr-app/keys.json`, section `layout:pilotage` :
  `cmd-alt-4` → `layout.select` `{stack: "principal", child: "tilt-body"}`,
  et `cmd-k` → `rail.tilt-activer`. Une commande de mod ne parvient qu'aux
  copies affichées : `⌘K` passe donc par le rail (toujours affiché), qui montre
  le panneau Tilt et pose `shared("tilt.palette")` (un horodatage) ; le panneau
  le surveille (150 ms) et ouvre « Activer… ».

## Données

Config facultative `~/.config/herdr-app/tilt.json` :
`{ "depot": "~/Documents/LokkiApp", "port": 10350 }` (ces valeurs par
défaut).

`releve.mjs` (Node, lancé par `exec`) expose des sous-commandes qui
renvoient du JSON :

- `etat` — `tilt get uiresources -o json` et `tilt get uibuttons -o json`
  (`--port` si configuré), plus `.tilt-workspaces.json` et `.tilt-db` du
  dépôt. Tilt injoignable → `{ "tourne": false }`. Toutes les 3 s tant que
  Herdr est visible, que le panneau soit affiché ou non (la LED du rail en
  dépend ; la commande est légère).
- `memoire` — seulement quand le panneau Tilt est affiché : toutes les 10 s,
  toutes les 30 s quand la pression est `warning` ou pire, jamais panneau
  masqué.
  Même méthode que `LokkiApp/scripts/tilt-usage.mjs` : `tilt get cmd -o
  json` (pid de chaque ressource), arbre des processus par `ps`, empreinte
  par `top -l 2 -s 1 -stats pid,mem,cpu` (le RSS de `ps` sous-estime sur
  Mac), `docker stats --no-stream` pour les conteneurs du projet compose
  `lokki` ; le Mac par `hw.memsize`, `memory_pressure -Q` et
  `kern.memorystatus_vm_pressure_level`. Les deux relevés ne se chevauchent
  jamais (un seul en vol par type).
- `logs <ressource>` — les 400 dernières lignes de `tilt logs <ressource>`
  (qui sort tout le log de la ressource, vérifié ; `releve.mjs` coupe),
  pour la ressource sélectionnée seulement, toutes les 3 s.
- Actions : `enable`, `disable`, `trigger` (CLI `tilt`), `bouton <nom>
  [entrées]`, `stop`, `db <local|staging>`.

### Ce qu'on tire d'une ressource (règles dans `src/tilt.js`)

- **Workspace** : préfixe `wsN:` du nom (sinon « Principal ») ; branche,
  dossier et statut lus dans `.tilt-workspaces.json` :
  `{"slots": {"<N>": {"worktree", "branch", "label", "status"}}}` (un slot
  vide vaut `null` ; `status` ∈ `creating | failed | ready`).
- **Famille**, d'après les labels Tilt : `apps.*` → apps ; `infra.docker`
  (services compose et `infra-init`) → docker ; autres `infra.*` → infra ;
  `quality.*` → quality ; `commands.*` → commande. Dans un workspace, le label
  est le nom du workspace : la famille se déduit alors du nom
  (`unit:`/`integration:`/`e2e:`/`lint`/`prettier` → quality, `workspace`,
  `build-deps`, `sdk:generate` → commande, sinon apps).
- **Allumée** = `disableStatus.state == "Enabled"` ET (`buildHistory` non
  vide, ou `currentBuild.startTime`, ou `queued`, ou `runtimeStatus` ∈
  `ok | pending | error`), OU allumée depuis le panneau. Une app listée mais
  jamais démarrée (`auto_init=False`) et une suite jamais lancée sont
  **éteintes** pour le panneau, même activées dans Tilt : vérifié sur Tilt
  0.37.8, elles ont `updateStatus: "none"`, `buildHistory` vide et
  `runtimeStatus` `none` (serveur) ou `not_applicable` (commande).
  Contre le clignotement après un rechargement du Tiltfile (bouton DB,
  workspaces), une ressource vue allumée le reste jusqu'à ce qu'elle soit
  désactivée ou que Tilt redémarre : l'ensemble est gardé dans le fichier
  d'état du mod, rattaché à la session Tilt (heure de démarrage de
  `tilt get session`), avec les ressources allumées depuis le panneau.
- **État** (LED partagée) : `blocked` si `runtimeStatus` ou le dernier build
  est en erreur, `working` si build en cours / en attente / `runtimeStatus`
  pending, `done` sinon, `idle` si jamais lancée.
- **Dépendances implicites** : une suite e2e ou integration attend des
  serveurs sans `resource_deps` (le Tiltfile les vérifie par `nc -z` et
  affiche `Start <noms> first`). On lit ces noms dans la commande de la
  ressource : `tilt get cmd -o json`, objet `<nom>:update`, `spec.args`
  (vérifié), motif `Start (.+?) first`.
- **Lien** : `endpointLinks` (le premier, son port affiché `:3002`).

`shared("tilt.etat")` : `idle` si Tilt ne tourne pas, sinon le pire état des
ressources allumées (`blocked` > `working` > `done`).

## Vues

Thème, LED, typographie et en-tête : comme les panneaux CI et Comptoir
(`theme()`, texte en 500, petit texte gris en Fira Code 400, titres de
section encadrés suivis d'un filet, 44 px laissés aux feux).

### Tilt arrêté

Carte centrée : « Tilt ne tourne pas », la dernière session (début, fin,
lus dans le fichier « Comme hier »), et trois choix de démarrage :

- **Par défaut** → `tilt up` (infra · API · frontend).
- **Comme hier** → `tilt up <ressources allumées à la fin de la dernière
  session, Principal seulement, commandes exclues>`. Masqué s'il n'y a pas
  de session enregistrée.
- **Toutes les apps** → `tilt up apps`, avec la mémoire attendue si on la
  connaît, sinon le nombre d'apps. Le relevé `memoire` garde le pic de
  chaque ressource dans le fichier d'état du mod, d'une session à l'autre ;
  la même valeur donne la « mémoire connue » d'Activer….

Puis le choix DB local/staging (écrit `.tilt-db`), et « Lancer Tilt » :
`run("tab.new", { space, folder: depot, argv: ["tilt", "up", …] })` dans le
space qui tient le dépôt, sinon `space.new` (même recherche de space que
`mods/claukki` `confie`). La sortie brute de Tilt reste lisible dans cet
onglet.

« Comme hier » : à chaque relevé `etat`, la liste des ressources allumées
du Principal est écrite dans un fichier d'état du mod (avec l'heure de début
et du dernier relevé).

### Tilt en marche

**En-tête** : « Tilt », « LokkiApp · en marche depuis N min », puis
« Tilt + Docker » et le total, une barre de la mémoire du Mac (part Tilt +
Docker en accent, le reste en gris), « Mac U / T Go · pression <niveau> »
(pression en corail si `warning`/`critical`) ; le sélecteur DB local /
staging ; « Arrêter ».

- **DB** : le bouton Tilt `db-switch` s'il existe (sinon écrire `.tilt-db`,
  Tilt recharge le Tiltfile). Passer en staging demande une confirmation
  (second clic « Confirmer : API sur staging »). Désactivé quand le bouton
  Tilt l'est (forcé par `--staging-db`).
- **Arrêter** : SIGINT au processus qui écoute le port de Tilt (`lsof -nP
  -iTCP:<port> -sTCP:LISTEN -t`), comme un Ctrl-C dans l'onglet ; vérifié :
  Tilt s'arrête et ses `serve_cmd` avec lui. Jamais `tilt down`. Fermer
  l'onglet `tilt up` arrête aussi Tilt, c'est voulu.

**Barre sous l'en-tête** : une puce par workspace (Principal + chaque
`wsN`), sélection unique, filtre la liste. Puce = LED du pire état de ses
ressources allumées, nom, branche (ou « en pause » si aucun serveur
allumé). Quand un workspace `wsN` est choisi, ses boutons Tilt (Resume,
Pause, Open in VS Code, Remove workspace) s'affichent sous les puces. À
droite des puces, un « ＋ » rend le bouton global `workspace-new` avec ses
champs (branche, base) — *mon ajout, absent de la maquette*. À droite, le
champ « Activer une ressource… » `⌘K`.

**À gauche, « ACTIVES »** (compte « N sur M · mémoire totale ») : les
ressources allumées du workspace choisi.
- **APPS** : ligne = LED, nom, état (« prête », « compile… 12 s » en bleu,
  l'erreur en corail), mémoire (valeur + barre fine, à l'échelle de la plus
  grosse), lien du port (ouvre l'URL), Relancer (`trigger`), Éteindre
  (`disable`).
- **INFRA** : les services Docker repliés en une ligne « docker · N
  conteneurs, tous prêts » (ou le nom de celui qui ne va pas), mémoire
  cumulée ; un clic déplie les lignes. Les autres ressources `infra.*`
  allumées (ex. `agent-monitor`) sont des lignes normales.
- **QUALITY** : suites allumées ; état (« échec il y a 2 min · 3 tests »,
  « réussi il y a 1 h », « jamais lancée »), Lancer, Éteindre. Le nombre de
  tests en échec se lit dans les logs (résumé vitest `Tests N failed`,
  Playwright `N failed`) ; absent s'il n'est pas trouvé.
- **COMMANDES** (pied de carte) : une rangée de boutons pour les ressources
  `commands.*` (`sdk:generate`, `build-deps`, `ds:variables`,
  `emails:preview`, `e2e:report`…) ; un clic = `trigger`, la commande
  devient sélectionnée pour voir sa sortie. `usage` et `workspaces` sont
  masquées (le panneau les remplace) ; `yarn-install` aussi.
- Un clic sur une ligne la sélectionne (contour accent) ; la première en
  `blocked` est sélectionnée par défaut, sinon la première.

**À droite, la ressource sélectionnée** : LED, nom, ligne de faits (état,
durée du dernier build, tests en échec, « lancé à la main » / « auto »),
labels Tilt. Boutons : Relancer ; « Corriger avec Claude » (si `blocked`) ;
« Logs complets » (onglet `tilt logs -f <nom>` dans le space du dépôt).
Puis chaque bouton Tilt de la ressource (uibutton dont la location vise la
ressource), rendu avec ses champs (texte, choix, case), confirmation par
second clic si `requiresConfirmation`. Puis « DERNIÈRES LIGNES », filtre
« tout / erreurs » (erreurs par défaut si `blocked` : lignes qui
correspondent à `error|fail|✗|×|exception|ERR!`, avec 2 lignes de contexte),
lignes en Fira Code, erreurs en corail, collé en bas.

- **Corriger avec Claude** : session Claude (`knownAgents`, comme mods/ci)
  dans le dossier du workspace de la ressource (dépôt ou worktree `wsN`).
  Premier message : la ressource, sa commande, les ~150 dernières lignes de
  log, demander la cause et un correctif, relancer avec `tilt trigger
  <nom>` plutôt qu'en direct, ne pas lancer de suite complète en parallèle.

### Activer… (`⌘K`)

Fenêtre flottante sur le panneau. Champ de recherche ; résultats = les
ressources **éteintes** de tous les workspaces, par pertinence (préfixe du
nom > début d'un segment après `:`/`-` > sous-chaîne ; à égalité le
workspace choisi d'abord, puis apps avant quality), chacune avec : nom,
« famille · workspace · mémoire connue », port, et pour une suite avec
dépendances implicites éteintes « allume aussi X, qu'il attend ». Compte
« N éteintes ». `↵` active, `⌘↵` active et sélectionne, `↑↓`, `Échap`.

**Activer** = `tilt enable` si `disableStatus.state == "Disabled"`, puis
`tilt trigger` si `updateStatus == "none"` et `buildHistory` vide (vérifié :
`tilt enable` ne démarre pas une ressource `auto_init=False`, et une
ressource activée qui n'a jamais tourné a cet état). Une ressource
désactivée avec `auto_init=True` démarre seule à l'activation : on relit
l'état après `enable` avant de décider du `trigger`. Pour une
suite qui attend des serveurs : activer d'abord ces serveurs, déclencher la
suite quand ils sont prêts (`runtimeStatus` ok), avec « attend
rental-place… » dans son état en attendant.

## Actions sur les boutons Tilt

Tilt n'a pas de commande CLI pour « cliquer » un uibutton (`tilt patch` n'a
pas `--subresource`). On fait comme l'interface web, **vérifié sur Tilt
0.37.8** avec un bouton à champ texte :

1. `GET http://localhost:<port>/` : la réponse pose le cookie
   `Tilt-Token=<jeton>` (le relire à chaque clic, il change avec la session).
2. `tilt get uibutton <nom> -o json` : l'objet entier.
3. `PUT http://localhost:<port>/proxy/apis/tilt.dev/v1alpha1/uibuttons/<nom>/status`,
   en-têtes `Content-Type: application/json`, `Cookie: Tilt-Token=<jeton>`,
   `X-CSRF-Token: <jeton>` (sans eux : 403), corps = l'objet avec
   `status.lastClickedAt` (RFC 3339 en microsecondes, UTC) et
   `status.inputs` (`[{name, text: {value}} | {name, bool: {value}} |
   {name, choice: {value}}]`). La commande liée part, ses entrées en
   variables d'environnement.

Les boutons sont donc une étape du plan comme les autres, pas une option.

## Commun

- Mêmes conventions que mods/ci et mods/comptoir : `main.js` (hôte et
  affichage), `releve.mjs` (Tilt, ps, docker), règles pures dans
  `src/tilt.js` couvertes par `npm test` (`node --test tests/*.test.js`) ;
  `mod.json`, `package.json`, `jsconfig.json`, `gpui-kit.d.ts` copiés de
  mods/ci ; données d'exemple pour `herdr-app check` (`checking()`) ;
  relevés seulement si la fenêtre est visible ; dernier état gardé en cas
  d'erreur ; erreurs de commande affichées dans le panneau, pas avalées.
- `src/tilt.js` couvre : famille, workspace, allumée/éteinte, état d'une
  ressource et global, repli docker, recherche et classement d'« Activer… »,
  dépendances implicites (`Start … first`), filtre des erreurs, tests en
  échec tirés des logs, arguments de « Comme hier », formats (Go/Mo, « il y
  a »).
- Rien de personnel dans le dépôt : chemins et ports dans
  `~/.config/herdr-app/tilt.json`.

## Laissé au constructeur

- L'ordre exact des lignes dans chaque famille (ordre de Tilt par défaut).
- Les seuils de couleur de la pression mémoire et de la barre du Mac.
- Le nom et l'emplacement du fichier d'état « Comme hier » dans le mod.
- La forme exacte des réponses JSON de `releve.mjs`.
