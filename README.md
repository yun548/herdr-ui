# herdr-ui — poste de pilotage Herdr

Des mods pour Herdr qui transforment la fenêtre en poste de
pilotage pour Claude Code : spaces et agents dans une seule colonne, statut
Slack, limites d'usage Claude, et à droite les pipelines GitLab et un onglet
Slack pour traiter tes messages sans ouvrir Slack.

| Mod | Ce qu'il fait |
| --- | --- |
| `mods/sheet-tree` | Colonne de gauche : chaque space (attaché à son dossier) suivi de ses agents |
| `mods/slack-status` | Carte « Slack » : ton statut du moment, et un sélecteur de statuts au participe présent, d'après les packs français de [switchboard](https://github.com/Henrixounez/switchboard) |
| `mods/usage` | Bande « Usage » : fenêtre de 5 h et semaine Claude Code, le même chiffre que `/usage` |
| `mod/` (pipelines) | Colonne de droite : les dernières pipelines GitLab de tes branches |
| `mods/slack-inbox` | Onglet « Slack » à droite : DM et canaux privés qui attendent ta réponse, résumé des canaux publics (tech, dev, ou toi), réponses proposées par Claude et relues avant envoi |
| `mods/onglets` | La barre d'onglets Pipelines / Slack au-dessus de la colonne de droite |
| `mods/depot` | Palette « Donner un fichier à Claude » |
| `mods/barre-onglets` | La barre d'onglets du haut : un voyant d'état par onglet, son numéro ⌘1…9 dessous, un filet d'accent jusqu'à Files / Changes |
| `mods/entete-pane` | L'en-tête de chaque pane : le programme dans une étiquette, pleine quand le pane a le focus, le nom du pane à côté |

Le style s'inspire du layout [HR-808](https://github.com/evanhickman/herdr-layouts/tree/main/hr808)
en gardant nos couleurs : dans la colonne, seuls les agents portent un état,
jamais les spaces — une étiquette « Needs you » (il attend ta réponse) ou « Done »
(il a fini, à fermer), un spinner quand il travaille, une horloge quand son tour
est fini mais qu'il attend une tâche de fond (Claude Code le signale par « 1 shell
still running »), rien quand il est inactif. Les titres de section sont encadrés
et suivis d'un filet, la sélection est un contour plutôt qu'un aplat. Le thème `herdr-sesh` met « t'attend » en corail et « fini »
en menthe, à la même clarté que le violet d'accent.

Rien de personnel n'est écrit dans ce dépôt : tes projets, ton jeton Slack et
ton compte GitLab restent sur ta machine.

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
   ln -sfn "$PWD/mods/onglets"      $M/onglets
   ln -sfn "$PWD/mods/barre-onglets" $M/barre-onglets
   ln -sfn "$PWD/mods/entete-pane"  $M/entete-pane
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
   `ancrer-usage.py`, `ancrer-slack.py`, `ancrer-onglets.py`, `ancrer-styles.py`.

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

7. **Redémarrer Herdr** pour charger les mods :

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
- La colonne **Pipelines** liste tes branches.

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
- **Ne modifie jamais un mod livré** dans `~/.config/herdr-app/mods/` : le
  prochain démarrage l'écrase. Fais-en un mod à toi, lié comme à l'étape 2.
- **Tests** : `npm test` dans `mods/usage`, `mods/slack-status`, `mods/slack-inbox`,
  `mods/depot` et `mod/`. `herdr-app check <dossier du mod>` charge un mod une fois et dit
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
