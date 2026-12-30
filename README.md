# herdr-ui — poste de pilotage Herdr

Des mods pour Herdr qui transforment la fenêtre en poste de
pilotage pour Claude Code : spaces et agents dans une seule colonne, statut
Slack, limites d'usage Claude et Command Code, et à droite les pipelines GitLab, un onglet
Slack pour traiter tes messages sans ouvrir Slack, un onglet Prod qui
surveille les erreurs dans l'heure qui suit une mise en production, et un
onglet Claukki pour les tickets bloqués. Un rail à gauche bascule la zone de
travail entre Agents, l'état global de la CI, le Comptoir des demandes et
l'environnement local (Tilt).

| Mod | Ce qu'il fait |
| --- | --- |
| `mods/sheet-tree` | Colonne de gauche : chaque space (attaché à son dossier) suivi de ses agents |
| `mods/slack-status` | Carte « Slack » : ton statut du moment, et un sélecteur de statuts au participe présent, d'après les packs français de [switchboard](https://github.com/Henrixounez/switchboard) |
| `mods/usage` | Bande « Usage » en deux onglets : fenêtre de 5 h et semaine Claude Code (le même chiffre que `/usage`), puis 5 h, semaine et mois Command Code |
| `mod/` (pipelines) | Colonne de droite : les dernières pipelines GitLab de tes branches |
| `mods/slack-inbox` | Onglet « Slack » à droite : DM et canaux privés qui attendent ta réponse, résumé des canaux publics (tech, dev, ou toi), réponses proposées par Claude et relues avant envoi |
| `mods/prod` | Onglet « Prod » à droite : après une MEP, un verdict (pic, bugs probables, rien d'anormal), une ligne par service, les bugs probables à corriger et les erreurs attendues à faire taire (une session Claude chacun), lues dans Loki via Grafana |
| `mods/claukki` | Onglet « Claukki » à droite : les tickets Claukki bloqués et « Débloquer avec Claude », une session dans claukki-dashboard qui suit le skill `claukki-tickets-bloques` |
| `mods/onglets` | La barre d'onglets Pipelines / Slack / Prod / Claukki au-dessus de la colonne de droite |
| `mods/depot` | Palette « Donner un fichier à Claude » : copie le fichier choisi dans `~/Documents/depot-claude`, puis « Envoyer » (ou Entrée) colle son chemin dans la session qui avait le focus |
| `mods/barre-onglets` | La barre d'onglets du haut : un voyant d'état par onglet, son numéro ⌘1…9 dessous, un filet d'accent jusqu'à Files / Changes |
| `mods/entete-pane` | L'en-tête de chaque pane : le programme dans une étiquette, pleine quand le pane a le focus, le nom du pane à côté |
| `mods/rail` | Le rail de 44 px tout à gauche : Agents, CI, Comptoir, Tilt, chacun avec son voyant ; ⌘⌥1…4, et ⌘K qui ouvre « Activer… » dans Tilt |
| `mods/ci` | Panneau « CI », façon [Qarth](https://gitlab.com/lokki-app/utils/qarth) : un verdict, taux de réussite, durée médiane d'une MR, les jobs qui cassent le plus, les derniers pipelines de master, les tests instables (Qarth), et « Corriger avec Claude » |
| `mods/tilt` | Panneau « Tilt » : l'environnement local de LokkiApp (`tilt up`). Seulement ce qui tourne, avec sa mémoire, la base local/staging, les workspaces ; « Activer… » (⌘K) pour allumer une ressource, ses dépendances comprises ; les boutons du Tiltfile avec leurs champs ; lancer et arrêter Tilt ; « Corriger avec Claude » sur une ressource en échec |
| `mods/comptoir` | Panneau « Comptoir » : les demandes du Backlog Comptoir (Notion), filtrables par personne affectée, triées par priorité puis ancienneté, les délais de prise en charge, et « Traiter avec Claude », une session dans le space LokkiApp |

Le style s'inspire du layout [HR-808](https://github.com/evanhickman/herdr-layouts/tree/main/hr808)
en gardant nos couleurs : dans la colonne, seuls les agents portent un état,
jamais les spaces — une étiquette « Needs you » (il attend ta réponse) ou « Done »
(il a fini, à fermer), un spinner quand il travaille, une horloge quand son tour
est fini mais qu'il attend une tâche de fond (Claude Code le signale par « 1 shell
still running »), rien quand il est inactif. Les titres de section sont encadrés
et suivis d'un filet, la sélection est un contour plutôt qu'un aplat. Le thème `herdr-sesh` met « t'attend » en corail et « fini »
en menthe, à la même clarté que le violet d'accent.

Rien de personnel n'est écrit dans ce dépôt : tes projets, tes jetons Slack et
Grafana et ton compte GitLab restent sur ta machine.

## Prérequis

- Herdr (`herdr-app` dans le PATH), Node 18 ou plus, Python 3
- Claude Code
- Pour les pipelines : `glab`, connecté à ton GitLab (`glab auth login`)

## Installation

1. **Cloner le dépôt**

   ```sh
   git clone https://github.com/yun548/herdr-ui.git ~/Documents/herdr-ui
   cd ~/Documents/herdr-ui
   ```

2. **Lier les mods dans Herdr.** Ce sont des liens symboliques : un
   redémarrage de Herdr réinstalle ses propres mods, mais ne touche pas aux
   tiens.

   ```sh
   M=~/.config/herdr-app/mods
   ln -sfn "$PWD/mod"               $M/pipelines
   ln -sfn "$PWD/mods/sheet-tree"   $M/sheet-tree
   ln -sfn "$PWD/mods/slack-status" $M/slack-status
   ln -sfn "$PWD/mods/usage"        $M/usage
   ln -sfn "$PWD/mods/depot"        $M/depot
   ln -sfn "$PWD/mods/slack-inbox"  $M/slack-inbox
   ln -sfn "$PWD/mods/prod"         $M/prod
   ln -sfn "$PWD/mods/claukki"      $M/claukki
   ln -sfn "$PWD/mods/onglets"      $M/onglets
   ln -sfn "$PWD/mods/barre-onglets" $M/barre-onglets
   ln -sfn "$PWD/mods/entete-pane"  $M/entete-pane
   ln -sfn "$PWD/mods/rail"         $M/rail
   ln -sfn "$PWD/mods/ci"           $M/ci
   ln -sfn "$PWD/mods/comptoir"     $M/comptoir
   ln -sfn "$PWD/mods/tilt"         $M/tilt
   ```

3. **Installer la mise en page et le thème.** Les mises en page livrées
   (`main`, `terminals`, `win98`) sont réécrites à chaque démarrage : on
   installe donc une copie, `pilotage`.

   ```sh
   cp partage/pilotage.json  ~/.config/herdr-app/layouts/pilotage.json
   cp partage/herdr-sesh.json ~/.config/herdr-app/themes/herdr-sesh.json
   herdr-app do layout.switch '{"name":"pilotage"}'
   ```

   Pour repartir du `main` du jour plutôt que de la copie, clone-le et lance
   les scripts de `layout/` dans l'ordre : `ancrer-pipelines.py`,
   `ancrer-usage.py`, `ancrer-slack.py`, `ancrer-onglets.py`, `ancrer-styles.py`,
   `ancrer-panneaux.py`.

   Raccourcis du rail, dans `~/.config/herdr-app/keys.json`, section
   `"layout:pilotage"` : `cmd-alt-1` à `cmd-alt-4` →
   `{"command": "layout.select", "args": {"stack": "principal", "child": …}}`
   (`agents`, `ci-body`, `comptoir-body`, `tilt-body`), et
   `"cmd-k": "rail.tilt-activer"` (« Activer… » du panneau Tilt). Le panneau
   Tilt lit `~/.config/herdr-app/tilt.json` s'il existe :
   `{ "depot": "~/Documents/LokkiApp", "port": 10350 }` (ces valeurs par défaut).

4. **Brancher Claude Code** (état des agents et relevé d'usage).

   ```sh
   mkdir -p ~/.claude/hooks
   cp partage/herdr-status.sh ~/.claude/hooks/herdr-status.sh
   chmod +x ~/.claude/hooks/herdr-status.sh
   ```

   Puis, dans `~/.claude/settings.json` (remplace le chemin du dépôt par le
   tien) :

   ```json
   {
     "statusLine": {
       "type": "command",
       "command": "node ~/Documents/herdr-ui/mods/usage/releve.mjs",
       "refreshInterval": 15
     },
     "hooks": {
       "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "~/.claude/hooks/herdr-status.sh working" }] }],
       "Notification":     [{ "hooks": [{ "type": "command", "command": "~/.claude/hooks/herdr-status.sh notify" }] }],
       "Stop":             [{ "hooks": [{ "type": "command", "command": "~/.claude/hooks/herdr-status.sh done" }] }]
     }
   }
   ```

5. **Choisir tes pipelines** dans `~/.config/herdr-app/pipelines.json` :

   ```json
   {
     "projets": ["mon-groupe/mon-projet"],
     "depots": "~/Documents"
   }
   ```

   `depots` est le dossier où tes projets sont clonés, sous leur nom.

6. **Brancher Slack** (facultatif). Slack n'accepte un appel que s'il porte un
   jeton, et seul une app installée dans l'espace de travail en délivre un.
   L'app ne fait tourner aucun code : c'est Herdr qui appelle Slack.

   1. Sur [api.slack.com/apps](https://api.slack.com/apps), crée une app (ou
      prends celle qu'on t'a donnée), puis va dans **OAuth & Permissions**.
   2. Dans **User Token Scopes**, ajoute `users.profile:read` et
      `users.profile:write` (statut), puis pour l'onglet Slack : `im:read`,
      `im:history`, `mpim:read`, `mpim:history`, `groups:read`,
      `groups:history`, `channels:read`, `channels:history`, `users:read` et
      `chat:write` (envoyer tes réponses en ton nom).
   3. Clique **Install to Workspace** (ou **Reinstall**), puis copie le
      **User OAuth Token**, celui qui commence par `xoxp-`.
   4. Range-le dans le trousseau macOS. La commande te demande le jeton, il
      n'apparaît ni à l'écran ni dans l'historique :

      ```sh
      security add-generic-password -U -a switchboard -s switchboard-slack -w
      ```

   C'est le même emplacement que celui de switchboard : si tu l'utilises
   déjà, il n'y a rien à faire.

7. **Brancher Grafana** (facultatif, pour l'onglet Prod).

   1. Dans `~/.config/herdr-app/prod.json`, l'adresse de Grafana, l'uid de la
      source Loki, et pour chaque projet GitLab les services qu'une MEP
      déploie (`app` : le label `app` des logs dans Loki ; `nom` : ce que
      l'onglet affiche) :

      ```json
      {
        "grafana": "https://grafana.exemple.com",
        "loki": "loki-prod",
        "projets": [
          {
            "gitlab": "mon-groupe/mon-projet",
            "jobFin": "notify:deployment:prod:end",
            "services": [
              { "nom": "api",    "app": "api-production" },
              { "nom": "worker", "app": "api-production-worker" }
            ]
          }
        ]
      }
      ```

      Une MEP, c'est la fin du job `jobFin` (par défaut
      `notify:deployment:prod:end`) dans un pipeline de tag. Ajoute
      `"depot": "~/chemin/du/clone"` à un projet si son clone n'est pas dans
      `~/Documents/<nom du projet>`.
   2. Un jeton de compte de service Grafana (rôle Viewer suffit), rangé dans
      le trousseau macOS ; la commande te le demande :

      ```sh
      security add-generic-password -U -a herdr -s herdr-grafana -w
      ```

8. **Brancher Claukki** (facultatif, pour l'onglet Claukki). Il lit l'API
   avec le jeton de ton clone de claukki-dashboard (`dashboard/.env.local` :
   `CLAUKKI_API_URL`, `CLAUKKI_API_TOKEN`), comme le skill. Dans
   `~/.config/herdr-app/claukki.json`, tout est facultatif :

   ```json
   {
     "depot": "~/Documents/claukki-dashboard",
     "acteur": "toi@exemple.com",
     "dashboard": "https://claukki.exemple.com"
   }
   ```

   `acteur` : l'email admin passé en `X-Claukki-Actor` (sans lui, Claude te le
   demande) ; `dashboard` : ajoute le lien vers la page du ticket.

9. **Brancher le panneau CI.** Il lit les `projets` de `pipelines.json` avec
   `glab` (le premier est le projet principal : son master donne le voyant du
   rail). Rien d'autre n'est obligatoire. Pour les tests instables, ajoute
   Qarth dans `~/.config/herdr-app/ci.json` et un jeton d'organisation Qarth
   (`qt_…`, Settings › API tokens, réservé aux admins) dans le trousseau :

   ```json
   { "qarth": { "url": "https://qarth.exemple.com", "org": "mon-org" } }
   ```

   ```sh
   security add-generic-password -U -a herdr -s herdr-qarth -w
   ```

10. **Brancher le Comptoir** (facultatif). Par OAuth d'abord (aucun droit
    d'administrateur pour un jeton d'API) : sur
    [notion.so/my-integrations](https://www.notion.so/my-integrations), crée une
    intégration **publique** avec l'URL de redirection exacte
    `http://localhost:8723/notion/callback` et les droits « lire le contenu »
    et « lire les utilisateurs (avec email) ». Range son client ID et son
    client secret dans le trousseau (chaque commande te demande la valeur) :

    ```sh
    security add-generic-password -U -a herdr -s herdr-notion-client-id -w
    security add-generic-password -U -a herdr -s herdr-notion-client-secret -w
    ```

    Dans le panneau Comptoir, clique sur **Connecter Notion** (ou lance
    `node mods/comptoir/releve.mjs connecter`), autorise dans le navigateur et
    **coche la base « Backlog Comptoir »** : avec OAuth, Notion ne donne accès
    qu'aux pages choisies. Le jeton se rafraîchit tout seul.

    Sinon, avec une intégration **interne** (si tu as le droit de la créer) :
    donne-lui la lecture du contenu et des utilisateurs, connecte-la à la base
    (menu ••• › Connexions), puis range son jeton (le jeton OAuth, s'il existe,
    passe en premier) :

    ```sh
    security add-generic-password -U -a herdr -s herdr-notion -w
    ```

    Dans `~/.config/herdr-app/comptoir.json`, tout est facultatif :
    `"moi"` (ton email Notion, pour le filtre « Moi »), `"depot"` (le clone
    où « Traiter avec Claude » ouvre sa session, `~/Documents/LokkiApp` par
    défaut) et `"base"` (l'id d'une autre base).

11. **Redémarrer Herdr** pour charger les mods :

   ```sh
   herdr-app do app.restart
   ```

## Vérifier

- La colonne de gauche montre tes spaces, chacun suivi de ses agents.
- La carte **Slack** montre ton statut, ou « Aucun statut ». Clique dessus pour
  en choisir un. « Pas de jeton Slack » : l'étape 6 n'est pas faite.
- L'onglet **Slack**, à droite, liste les DM, groupes et canaux privés où
  quelqu'un attend ta réponse depuis moins de 24 h (lu ou non : une réponse,
  dans le fil ou par une réaction, la fait sortir).
  Les dix premières minutes, il découvre tes conversations par paquets
  (Slack limite le nombre d'appels) : une vieille conversation peut mettre
  ce temps-là à apparaître.
  « Droit manquant » : ajoute le droit nommé au jeton (étape 6), puis
  **Reinstall**.
- La bande **Usage** affiche deux jauges après le premier message à Claude.
  L'onglet **Command Code** lit `api.commandcode.ai` une fois par minute (les
  routes de `/usage` dans le CLI), avec `$COMMAND_CODE_API_KEY` ou la clé que
  `cmd login` range dans `~/.commandcode/auth.json`. Avant, il dit « pas connecté ».
- La colonne **Pipelines** liste tes branches.
- L'onglet **Prod** montre la dernière MEP : verdict, services, bugs
  probables, erreurs attendues et connues (un clic déplie une erreur). Pendant
  l'heure qui suit une MEP, il se relit chaque minute.
  « Pas de jeton Grafana » : l'étape 7 n'est pas faite.
- L'onglet **Claukki** compte les tickets bloqués ; un
  clic déplie un ticket. « Pas de jeton Claukki » : l'étape 8 n'est pas faite.

## Mettre à jour

```sh
cd ~/Documents/herdr-ui && git pull && herdr-app do app.restart
```

Les liens symboliques suivent le dépôt : un `git pull` suffit. Seul un
redémarrage de Herdr charge le nouveau code d'un mod.

## Bon à savoir

- **Un space suit son dossier**, celui où il a été créé. Un space créé dans
  ton dossier personnel s'affiche « ~ » : renomme-le (clic droit) ou crée-le
  dans le dossier du projet.
- **Un dossier, un space.** Le bouton **+** (New space) demande le dossier ;
  s'il a déjà son space, c'est celui-là qui s'affiche. Un space créé autrement
  (raccourci, menu, mod worktree, `herdr-app do space.new`) pour un dossier qui
  en a déjà un y est replié : ses terminaux deviennent des onglets du space
  existant, sans être relancés, et le doublon disparaît. Une worktree ou un
  sous-dossier compte comme son dépôt. Le dossier personnel est exempt, et les
  doublons déjà ouverts au démarrage de Herdr ne sont pas touchés. Pour que
  `cmd-n` demande aussi le dossier, mets dans `~/.config/herdr-app/keys.json` :
  `"cmd-n": "sheet-tree:new-space"`.
- **Ne modifie jamais un mod livré** dans `~/.config/herdr-app/mods/` : le
  prochain démarrage l'écrase. Fais-en un mod à toi, lié comme à l'étape 2.
- **Tests** : `npm test` dans `mods/usage`, `mods/slack-status`, `mods/slack-inbox`,
  `mods/prod`, `mods/claukki`, `mods/depot`, `mods/sheet-tree`, `mods/rail`,
  `mods/ci`, `mods/comptoir`, `mods/tilt` et `mod/`. `herdr-app check <dossier du mod>` charge un mod une fois et dit
  ce qui ne va pas.
- **Les statuts Slack** vivent dans `mods/slack-status/src/statuts.js` :
  les packs français de switchboard, recopiés et réécrits au participe
  présent. Rien n'est téléchargé. Un statut ajouté doit commencer par un
  participe présent et utiliser un émoji Slack connu : `npm test` le vérifie.
- **L'onglet Slack et Claude** : le résumé des canaux publics (au plus une fois
  par demi-heure, et seulement s'il y a du nouveau) et chaque « Proposer une
  réponse » lancent `claude -p` avec Sonnet, sans outils ni MCP : cela compte
  dans ton quota Claude. Lister ce qui attend ta réponse ne coûte rien. Rien ne
  part sur Slack sans que tu cliques Envoyer. « Traité » masque une
  conversation jusqu'au message suivant, sans rien changer dans Slack ; l'état
  vit dans `~/.config/herdr-app/data/slack-inbox/`.
- **Des brouillons qui te ressemblent** : au premier « Proposer une réponse »
  (ou au clic sur **Aa**), Claude lit jusqu'à 5000 de tes messages de l'année
  et écrit ta fiche de style dans `~/.config/herdr-app/slack-inbox-style.md`.
  Relis-la, retouche-la : chaque brouillon la suit. Quand tu modifies un
  brouillon avant de l'envoyer, la retouche est retenue et sert d'exemple aux
  suivants. Supprime la fiche pour qu'elle soit réécrite, ou lance
  `node mods/slack-inbox/boite.mjs style refaire` (l'ancienne est gardée en
  `.bak`).
- **Pas de logs ni d'alertes** : les canaux dont le nom contient le mot `log`,
  `logs`, `alert`, `alerts`, `alerting`, `error`, `errors` ou `monitoring` sont
  ignorés, comme les messages de bots dans les canaux et groupes (un bot qui
  t'écrit en direct reste). Pour changer la liste :
  `{"ignorer": ["logs", "alerts"]}` dans `~/.config/herdr-app/slack-inbox.json`.
- **L'onglet Prod et ce qui est « connu »** : à la première lecture d'une MEP,
  il lit dans Loki les erreurs des services de la MEP sur l'heure d'avant, la
  même heure 7 jours plus tôt et l'heure après les 5 MEP précédentes. Un
  message déjà vu là (chiffres et identifiants retirés) est « connu » ; les
  autres sont nouveaux, et triés : **bugs probables** (exception de
  programmation, base, réseau, 5xx), seuls à allumer le voyant, ou **erreurs
  attendues** (refus 4xx, donnée invalide, événement métier). Les cas ambigus
  sont tranchés par Claude Haiku, une fois par message (avis gardés dans
  `data/prod/tri.json`). Sur une erreur attendue, **Ne plus logger en erreur**
  ouvre une session Claude dans le dépôt (`depot` dans `prod.json`, défaut
  `~/Documents/<projet>`), qui crée une branche et la fait taire ; sur un bug
  probable, **Corriger** fait de même pour le corriger, en partant du diff de
  la MEP. Un **pic**,
  c'est au moins 10 erreurs et 3 fois l'habitude sur un service. Cette première lecture prend une demi-minute ;
  ensuite, un relevé par minute pendant l'heure, puis un coup d'œil à GitLab
  toutes les 5 min. Le cache vit dans `~/.config/herdr-app/data/prod/`. Pour
  revoir une MEP passée telle qu'elle était à un instant donné, sans toucher au
  cache : `node mods/prod/releve.mjs rejouer 2026-12-28T10:00:00Z`.
- **L'onglet Claukki et Claude** : le panneau ne débloque rien lui-même.
  **Débloquer avec Claude** (un ticket) et **Tout confier à Claude** (tous les
  bloqués) ouvrent une session Claude dans le dépôt
  claukki-dashboard, dans son space s'il en a un, avec un premier message qui
  appelle le skill `claukki-tickets-bloques` : santé de la CI, conclusion du
  dernier job, puis `resume`, relance de pipeline ou demande de modification.
  Claude te demande avant tout `restart`, `unblock` ou `RESOLVE MERGE
  CONFLICT`. L'étiquette « Claude » sur un ticket dit qu'il lui a été confié
  depuis le lancement de Herdr. Relevé toutes les 2 min (API Claukki, puis
  `glab` pour les MR des bloqués et des tickets en CI).
  Un ticket encore en CI dont le pipeline est rouge reste dans « En cours »
  (son état s'affiche en rouge) : le contrôle CI de Claukki tourne encore, il
  le corrige ou le bloque lui-même.
- **Polices et graisse** : le texte des mods est en Inter, en 500 (Medium),
  posé à la racine de chaque vue (`POIDS`) ; les graisses explicites (titres
  en semi-gras) restent. Le petit texte gris (âges, compteurs, détails, pieds)
  est en Fira Code, en 400 (constante `MONO` de chaque mod). Les deux polices
  sont livrées dans `mods/sheet-tree/fonts/` (licences OFL) et Herdr les
  charge au démarrage : rien à installer. Inter est la `ui_font` posée par
  `layout/ancrer-styles.py` : Geist, la police de Herdr, n'a qu'une graisse.
