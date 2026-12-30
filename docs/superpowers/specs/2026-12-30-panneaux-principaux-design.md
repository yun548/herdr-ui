# Panneaux principaux : Agents, CI, Comptoir

Maquettes validées : https://claude.ai/artifact/GmaV8c76s2pwm4rTsdCTMX
(navigation option B, CI variante A « tour de contrôle », Comptoir variante A
« tableau de bord »).

## Navigation : un rail à gauche

- Mise en page `pilotage` : la ligne racine devient `[rail, principal]`.
  - `rail` : bloc, mod `rail`, 44 px fixes (`size`/`min`/`max`).
  - `principal` : un `stack`, `active: "agents"`, dont les enfants sont
    `agents` (une ligne `[sidebar, work]` : la colonne des spaces et la zone de
    travail actuelles, inchangées), `ci-body` (bloc, mod `ci`) et
    `comptoir-body` (bloc, mod `comptoir`). La colonne des spaces ne se voit
    que sur le panneau Agents ; l'en-tête des panneaux CI et Comptoir laisse
    44 px à gauche pour les feux de la fenêtre.
- Le rail montre trois boutons icône (Agents, CI, Comptoir), de haut en bas,
  sous une zone vide de 46 px (`window_drag`, la hauteur de `sidebar-top`) qui
  laisse la place aux feux de la fenêtre. Le bouton actif a un contour accent
  de 1,5 px (la sélection est un contour, pas un aplat). Un clic :
  `run("layout.select", { stack: "principal", child })` (`agents`, `ci-body`, `comptoir-body`). L'actif se lit dans
  `layout()` (le nœud `principal`, champ `active`), comme mods/onglets.
- Badges, lus dans `shared` :
  - CI : `shared("ci.etat")` ∈ `"blocked" | "working" | "done" | "idle"`,
    une LED (même dessin que les autres mods).
  - Comptoir : `shared("comptoir.compte")`, un nombre (demandes importantes ou
    critiques pas encore prises en charge), pastille corail, masquée à 0.
  - Agents : la LED de l'agent le plus urgent si l'API le permet (un agent
    « blocked » → corail), sinon rien.
- Raccourcis, section `layout:pilotage` de `~/.config/herdr-app/keys.json` :
  `cmd-alt-1` / `cmd-alt-2` / `cmd-alt-3` → `layout.select` (objet
  `{command, args}`). Le pied du rail rappelle celui du panneau actif
  (`⌘⌥2`).

## Panneau CI (mod `ci`)

Source : GitLab par `glab api graphql` (une requête par projet :
`project.pipelines(first: 100, updatedAfter)` avec `status ref source duration
createdAt mergeRequest{iid title author{name}} jobs(statuses:[FAILED]){nodes{name
stage{name} allowFailure retried}}`, paginée). Projets : `projets` de
`~/.config/herdr-app/pipelines.json` (le premier est le projet principal),
remplaçables par `~/.config/herdr-app/ci.json`. Qarth en option (voir plus bas).

De haut en bas, sur toute la largeur de la zone de travail :
1. En-tête 46 px : « CI », les projets en Fira Code, « lu il y a N min ».
2. Verdict (carte) : LED + une phrase, ex. « master est vert — l'e2e frontend
   casse les MR », et une ligne de faits (période, pipelines master réussis /
   terminés, pipelines en échec et le job qui en cause le plus). Sélecteur de
   période 7 j / 14 j / 30 j à droite.
3. Quatre chiffres : taux de réussite (succès / (succès + échecs), hors
   annulés et manuels), nombre de pipelines (master · MR), durée médiane d'un
   pipeline de MR réussi (et p95), tests instables (Qarth, sinon « — »).
4. À gauche « CE QUI CASSE » : les jobs en échec (non `allowFailure`, non
   `retried`) regroupés par nom (shards `x 1/4` regroupés en `x (shards)`),
   barre proportionnelle, compte, et « Corriger avec Claude » sur le premier.
   À droite « MASTER » : les 12 derniers pipelines de la branche par défaut,
   une case par pipeline (réussi menthe, manuel/attend la MEP accent, échec
   corail, en cours bleu), une ligne par projet ; puis « TESTS INSTABLES »
   (Qarth) ou un texte qui dit comment le brancher.
- `shared("ci.etat")` : `blocked` si master du projet principal est rouge,
  `working` si un pipeline master tourne, sinon `done`.
- « Corriger avec Claude » : session Claude (`knownAgents`, `tab.new` dans le
  space du dépôt, sinon `space.new`, comme mods/claukki `confie`) dans le
  clone du projet (`depots` de pipelines.json + nom du projet), premier
  message : le job, les MR/pipelines où il casse, lire les logs avec `glab`,
  trouver la cause, proposer le correctif.
- Qarth (facultatif) : `ci.json` → `"qarth": { "url": "https://…", "org":
  "<slug>" }`, jeton d'organisation `qt_…` dans le trousseau
  (`security add-generic-password -U -a herdr -s herdr-qarth -w`). Routes :
  `GET {url}/api/v1/orgs/{org}/flaky/tests` (Bearer). Injoignable ou pas
  configuré : la carte le dit, le reste marche.

## Panneau Comptoir (mod `comptoir`)

Source : API Notion, base « Backlog Comptoir »
(`2b6686f6af8c80e086b3c4c8383ec272`), jeton d'intégration interne dans le
trousseau (`security add-generic-password -U -a herdr -s herdr-notion -w`),
l'intégration connectée à la base. Config facultative
`~/.config/herdr-app/comptoir.json` : `{ "base", "moi" (email Notion),
"depot" (défaut ~/Documents/LokkiApp) }`.

Statuts (propriété `Status`) : `⏳ 1 - Sandbox`, `➕ 1c - Need More
Information`, `🙏🏻 1b - Acknowledged - Not Prioritized`, `👨‍💻 2 - In
Progress` (ouvertes) ; `✅ 3 - Done`, `🙅🏻‍♂️ 4 - Rejected` (closes).
Priorité (`Priority`) : `1 🔴 Critique`, `2 🟠 Important`, `3 🟡 Medium`,
`4 🔵 Low`, `🔀 Triage`, `Non Priorisé`. Autres propriétés : `Title`, `ID`
(auto-incrément), `Type`, `Assignee` (personnes), `Demandé par`,
`Description`, `Is this an Urgent Request ?`, `Slack Thread`, `Created time`,
`Délai prise en charge (h ouvrées)`, `Délai résolution (h ouvrées)`.

1. En-tête 46 px : « Comptoir des demandes », « Backlog Comptoir · N
   ouvertes », puis le **filtre par affectation** : Toutes · Moi · Non
   affectées · une puce par personne affectée (prénom, compte). Il filtre la
   liste et les chiffres. « lu il y a N min » à droite.
2. Quatre chiffres : ouvertes (dont Sandbox, en cours) ; importantes pas
   prises (Critique ou Important, statut Sandbox, en corail, avec leurs n°) ;
   prise en charge et résolution : moyenne des délais en heures ouvrées des
   demandes créées sur les 4 dernières semaines.
3. À gauche « À TRAITER » : les ouvertes triées par priorité puis
   ancienneté ; ligne = LED (carré corail si Critique/Important), `#ID`,
   titre, `type · demandeur (prénom) · statut`, puce de priorité, âge (corail
   au-delà de 30 j). Un clic sélectionne une ligne (contour accent) ; boutons
   sous la liste : « Traiter #N avec Claude », « Ouvrir dans Notion », « Fil
   Slack » (si présent).
   À droite « PAR SEMAINE » : créées / déjà closes, 11 dernières semaines ;
   « OUVERTES » : barre empilée par statut et barres par type.
- `shared("comptoir.compte")` : importantes pas prises (filtre ignoré).
- « Traiter avec Claude » : session Claude dans le space LokkiApp (`depot`),
  `tab.new` dans le space qui tient ce dossier, sinon `space.new`. Premier
  message : n°, titre, type, priorité, demandeur, description, lien Notion,
  fil Slack ; demander d'instruire la demande dans le code (et la page Notion
  via le MCP Notion si disponible), de proposer une réponse ou un correctif,
  et de ne changer ni le statut Notion ni rien d'externe sans accord.

## Commun

- Mêmes conventions que mods/claukki et mods/prod : `main.js` (hôte et
  affichage, gpui-kit), `releve.mjs` (réseau, imprime un JSON), `src/*.js`
  (règles pures, couvertes par `node --test tests/*.test.js`), un `exemple()`
  pour `herdr-app check`, relevé périodique seulement si la fenêtre est
  visible, dernier état gardé en cas d'erreur.
- Couleurs du thème (`theme()`), texte en 500, petit texte gris en Fira Code
  400, titres de section encadrés suivis d'un filet, LED partagée.
- Rien de personnel dans le dépôt : projets, base, email, jetons restent
  dans `~/.config/herdr-app/` et le trousseau.
