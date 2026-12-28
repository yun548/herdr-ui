# Onglet « Prod » : les erreurs dans l'heure qui suit une MEP — conception

## Pourquoi

Juste après une mise en production, savoir d'un coup d'œil s'il y a un pic
d'erreurs inattendu, sans ouvrir Grafana. « Inattendu » compte autant que
« pic » : les erreurs qui tombent de toute façon, MEP ou pas, ne doivent pas
faire lever la tête.

## Ce qu'on a appris des 14 dernières MEP (2 → 28 décembre 2026)

Relevé à la main sur Loki (prod), pour chaque MEP du projet principal : l'heure après la
fin du déploiement, l'heure avant, la même heure 7 jours plus tôt.

- Sur les services déployés (`api-saas`, `api-marketplace`,
  `api-worker`), 0 à 22 erreurs dans l'heure après, comme
  hors MEP. Aucun pic dû à une MEP. Les seules tempêtes vues (10 000 à 22 000
  erreurs/h sur le worker) sont tombées hors MEP.
- Les erreurs « qui reviennent après chaque MEP » viennent d'**autres services**
  et tombent aussi hors MEP : un service voisin (13/14 après, 12/14 hors MEP) et
  un autre, « not authorized » (9/14 et 9/14). Regarder tout le cluster,
  comme l'alerte « Burst d'erreurs applicatives », crierait au loup.
- Sur les services déployés, le bruit de fond est fait de messages déjà vus
  (`delivery_municipality_lookup_failed`, « Error in payment webhook », emails
  invalides au checkout, contrats, planification…).
- Le signal utile aurait été le **message jamais vu** : une poignée de cas
  isolés, par exemple « Cannot read properties of undefined (reading 'error') »
  dans l'info assurance produit.

Donc : ne regarder que les services de la MEP, et séparer les erreurs connues
des nouvelles.

## Buts

- Un onglet « Prod » à droite de Pipelines et Slack.
- Pendant les 60 minutes qui suivent la fin d'une MEP : un verdict en une
  phrase, une ligne par service (courbe avant/après, nombre contre référence),
  les erreurs nouvelles, les connues repliées.
- Le voyant de l'onglet dit s'il faut regarder, comme pour Slack.
- Hors de cette heure : une ligne qui résume la dernière MEP.

## Non-buts (v1)

- Notification macOS, alerte Slack : l'alerting reste dans Grafana.
- Staging, traces Tempo, métriques Mimir, logs de l'ALB.
- Bouton « c'est normal » pour enrichir les connues à la main (approche 3,
  possible plus tard par-dessus).
- Agir sur la prod (rollback, relance).
- Plusieurs MEP affichées en même temps (voir « Plusieurs projets »).

## Anti-buts

- Crier au loup : un voyant rouge à chaque MEP à cause du bruit connu ferait
  ignorer le panneau.
- Charger Loki : le relevé de chaque minute doit rester léger.
- Écrire quoi que ce soit de personnel ou de propre à l'entreprise dans le dépôt
  (dépôt public) : URL, services, noms de jobs viennent de la config.

## Approches considérées

1. **Retenue — fenêtres de référence calculées une fois par MEP.** À la
   détection d'une MEP, le script lit les messages d'erreur des services de la
   MEP sur : l'heure avant la MEP, la même heure à J-7, et l'heure après chacune
   des 5 MEP précédentes du projet. Les messages normalisés forment l'ensemble
   des « connues », mis en cache. Ensuite, chaque minute, il classe les erreurs
   depuis la MEP. Rien à entretenir ; seul le premier calcul est lourd.
2. Volume seul, comparé à une référence : léger, mais sur les 14 MEP le volume
   n'a jamais bougé ; il aurait manqué le seul signal utile (le message nouveau).
3. Liste de connues tenue à la main, avec un bouton « c'est normal » : précis
   mais à entretenir, et la disposition choisie n'a pas ce bouton.

Disposition retenue parmi trois maquettes : **A, « verdict d'abord »** (les
autres : liste à trier façon Pipelines, histogramme −1 h/+1 h).

## Ce que montre l'onglet

Pendant l'heure qui suit la MEP, de haut en bas :

```
┌ Pipelines   Slack   Prod ■ 1 ────────────────┐
│ ┌──────────────────────────────────────────┐ │
│ │ v1.251.0 · Projet        +23 min / 60  │ │
│ │ ▬▬▬▬▬▬▬▬▬▬▬▬───────────────────────────  │ │  barre de l'heure écoulée
│ │ ■ Pic sur marketplace                    │ │  verdict
│ │   41 erreurs, 1 d'habitude à cette heure │ │
│ │   dont 1 erreur jamais vue               │ │
│ └──────────────────────────────────────────┘ │
│ [SERVICES] 3 ──────────────────────────────  │
│ ■ marketplace   ▁▁▁▁▁▁│▃█▇▆░░    41 / 1      │
│ ○ saas          ▁ ▁ ▁ │▁ ▁▁░░     3 / 2      │
│ ○ worker              │    ░░     0 / 0      │
│ [NOUVELLES] 1 ─────────────────────────────  │
│ ■ Cannot read properties of undefined… 38×   │
│ [CONNUES] 3 ───────────────────────────────  │
│ · 3 messages déjà vus · 4 fois           ▸   │
└──────────────────────────────────────────────┘
```

- **Carte du haut** (fond `raised`) : tag et projet, minutes écoulées sur 60,
  barre de progression accent, puis le verdict :
  - **Pic sur <service>** (rouge `#f2655f`, voyant carré) : un service passe le
    seuil de pic. S'il y en a plusieurs, « Pic sur marketplace et saas ».
  - **N erreur(s) jamais vue(s)** (corail `blocked`, voyant carré) : pas de pic,
    au moins une nouvelle.
  - **Rien d'anormal** (menthe `done`, voyant anneau).

  Sous le verdict, une ou deux lignes de chiffres : « 41 erreurs, 1 d'habitude
  à cette heure », « dont 1 erreur jamais vue ».
- **SERVICES** : une ligne par service de la MEP, dans l'ordre de la config.
  Voyant (carré rouge si pic, anneau menthe sinon), nom court, mini-histogramme,
  « n / attendu ».
  - Mini-histogramme : 12 barres de 5 min avant la MEP, un trait accent à la
    MEP, 12 barres après ; les barres à venir sont vides (fond `raised`). Les
    barres après la MEP qui contiennent une nouvelle sont en rouge. Hauteur
    relative au maximum de la ligne.
  - Nom court : le libellé de la config (`marketplace`), pas le label Loki.
- **NOUVELLES** : une ligne par message nouveau (normalisé), triées par
  nombre décroissant : voyant carré rouge, message tronqué, « 38× ». Survol :
  le message complet, le service, « depuis +4 min ». Clic : ouvre Grafana
  Explore sur Loki, filtré sur le service et le début du message, de la MEP à
  maintenant.
- **CONNUES** : repliées en une ligne grise « N messages déjà vus · M fois ».
  Clic : déplie la liste (même forme que les nouvelles, en gris), reclic : replie.
- Section vide : pas de titre (pas de « NOUVELLES 0 »).

Hors de l'heure qui suit une MEP : une seule ligne, comme la carte en plus
discret, par exemple « v1.250.0 · il y a 3 h · Rien d'anormal » ou
« v1.250.0 · il y a 3 h · 1 erreur jamais vue ». Un clic sur la ligne déplie
le détail de l'heure (services, nouvelles, connues) ; reclic, il se replie.
Le verdict affiché est le
**verdict final** de la MEP, calculé sur la fenêtre exacte [MEP, MEP + 60 min]
et gardé dans le cache. Il est calculé une seule fois, au premier relevé qui
suit MEP + 60 min, quel que soit le moment (Herdr fermé pendant l'heure, Mac en
veille, démarrage 3 h après) : c'est le seul cas où Loki est appelé hors de
l'heure. Une fois écrit, il n'est plus recalculé. *(Choix du concepteur.)*

Avant la toute première MEP connue, pendant le premier calcul, ou en cas
d'erreur : un texte gris en haut (« Lecture de Grafana… ») et l'erreur en pied,
comme Pipelines.

### Le voyant de l'onglet

Le mod pose `prod.compte` dans `shared` ; la barre d'onglets l'affiche avec
`vif: true`, comme Slack : voyant carré corail et nombre, masqués à 0.

| Situation | `prod.compte` |
| --- | --- |
| Pic, ou au moins une nouvelle, dans l'heure | nombre de nouvelles (1 au moins si pic) |
| Dans l'heure, rien d'anormal | 0 (masqué) |
| Hors de l'heure | 0 (masqué) |

## Les règles

### MEP

Une MEP d'un projet = la fin (`finished_at`) du job de fin de déploiement
(par défaut `notify:deployment:prod:end`) dans le dernier pipeline de **tag**
du projet où ce job a réussi. Lue avec `glab api`, comme Pipelines. Le tag est
le `ref` du pipeline.

### Erreurs

Sélecteur Loki, construit depuis la config :

```
{app=~"<labels des services>"} | detected_level=~"error|fatal"
```

(`detected_level`, comme l'alerte « Burst d'erreurs applicatives ».)

### Normalisation d'un message

Pour reconnaître un même message d'une fois sur l'autre :

1. si la ligne est du JSON, prendre `message`, sinon `msg`, sinon
   `err.message`, sinon la ligne ;
2. retirer les codes ANSI et un horodatage en tête ;
3. remplacer les UUID par `<uuid>`, les identifiants hexadécimaux de 24
   caractères et plus par `<id>`, les nombres par `N` ;
4. couper à 200 caractères.

La clé d'un message est `(service, message normalisé)`.

### Connues

Ensemble des clés vues dans les fenêtres de référence de la MEP : l'heure avant
la MEP, la même heure à J-7 (de MEP à MEP + 1 h), et l'heure après chacune des
5 MEP précédentes du projet. Calculé une fois, à la détection de la MEP, puis
gardé en cache.

**MEP rapprochées** (un correctif 20 min après une MEP) : l'heure avant
s'arrête à la plus ancienne MEP de cette heure, et ces MEP ne prêtent pas leur
heure aux références ; l'heure après une MEP plus ancienne est coupée à la MEP
suivante. Ainsi, les erreurs apparues avec la MEP précédente restent
« nouvelles » sous le correctif : on voit s'il les a fait disparaître. Le
panneau passe tout de suite à la MEP la plus récente. *(Choix du concepteur.)*

### Pic

Pour un service, `attendu` = la moyenne des volumes de l'heure avant la MEP et
de la même heure à J-7, ramenée au temps écoulé depuis la MEP.
Pic si `n ≥ 10` **et** `n ≥ 3 × max(1, attendu)`. Ce sont deux constantes de `src/`,
réglables. *(Choix du concepteur, à ajuster sur les prochaines MEP : sur les
14 relevées, aucun service des MEP ne les aurait franchies.)*

L'« habitude » de la carte (« 1 d'habitude à cette heure ») est cet `attendu`,
arrondi.

## Forme

- `mods/prod/` (lien `~/.config/herdr-app/mods/prod`), même découpage que
  `slack-inbox` :
  - `main.js` : la vue, sans logique métier ;
  - `releve.mjs` : réseau (Grafana, `glab`), disque, cache ; une commande = un
    objet JSON sur stdout ;
  - `src/` : règles pures (MEP depuis les jobs, normalisation, classement
    connues/nouvelles, pic, verdict, barres de l'histogramme), couvertes par
    `npm test` (`node --test`, `TZ=Europe/Paris`) ;
  - `mod.json` : `place: none`, titre « Prod », une entrée de palette
    « Prod : erreurs après MEP » qui sélectionne l'onglet.
- `layout/ancrer-onglets.py` : ajoute `prod-body` (mod `prod`) au stack
  `droite-corps` et l'onglet `{ id: "prod-body", titre: "Prod", compte:
  "prod.compte", vif: true }`. Reste idempotent, ajoute
  l'onglet à une mise en page déjà en onglets.
- README : la ligne du mod, le lien, la mise en place du jeton et de la config.

### Commandes de `releve.mjs`

- `node releve.mjs etat` → `{ mep, verdict, services, nouvelles, connues,
  compte, incomplet, retard, lu }` pour la MEP la plus récente (calcule et met
  en cache les références si besoin). `mep` : `{ projet, tag, fin, dansLHeure }`.
  Chaque message porte son `lien` Grafana Explore.
- `node releve.mjs rejouer <date ISO>` → le même état, comme s'il était cette
  heure-là, sans rien écrire dans le cache : pour revoir une MEP passée et
  régler les seuils.

### Rythme

- Dans l'heure qui suit une MEP : relevé toutes les 60 s.
- Hors de l'heure : toutes les 5 min (un appel `glab` par projet pour voir si
  une MEP est arrivée ; Loki n'est pas appelé).
- Un relevé en cours n'est pas relancé (pas d'empilement si Loki est lent).

### Coût côté Loki

- Relevé de chaque minute : le nombre d'erreurs par service depuis la MEP,
  une requête de comptes par tranche de 5 min et par service
  (`sum by (app) (count_over_time(...[5m]))` en `query_range`, pas 300 s) et
  les lignes **nouvelles depuis le relevé précédent** (un curseur en
  nanosecondes dans le cache), 5000 par page, 4 pages au plus par relevé, des
  plus anciennes aux plus récentes. Pendant une tempête, le classement prend du
  retard mais rattrape au relevé suivant ; le pied le signale (« classement en
  retard ») et le verdict final attend d'être à jour. Les nombres viennent des
  requêtes de comptes et restent justes. *(Choix du concepteur.)*
- Tranches de l'histogramme : calées sur l'horloge comme celles de Loki (fins
  multiples de 5 min). La tranche qui contient la MEP compte « après » ; le
  trait accent est posé avant elle.
- Références : 7 fenêtres d'une heure lues une fois par MEP, 5000 lignes au
  plus chacune, délai 150 s par requête. Une fenêtre tronquée ou en échec
  n'arrête pas le calcul : elle est notée dans le cache et le pied le signale
  (« référence incomplète »).

## Config et secrets

`~/.config/herdr-app/prod.json` (hors dépôt) :

```json
{
  "grafana": "https://grafana.exemple.com",
  "loki": "loki-prod",
  "projets": [
    {
      "gitlab": "mon-groupe/mon-projet",
      "jobFin": "notify:deployment:prod:end",
      "services": [
        { "nom": "saas",        "app": "api-saas" },
        { "nom": "marketplace", "app": "api-marketplace" },
        { "nom": "worker",      "app": "api-worker" }
      ]
    }
  ]
}
```

`loki` est l'uid de la source de données Loki ; les requêtes passent par
`<grafana>/api/datasources/proxy/uid/<loki>/loki/api/v1/…`.

Jeton : un jeton de compte de service Grafana (lecture), au trousseau macOS,
service `herdr-grafana`, compte `herdr`. `GRAFANA_TOKEN` le remplace quand il
est défini. Sans jeton, le panneau affiche la commande `security
add-generic-password …` à lancer, comme Slack.

Cache : `~/.config/herdr-app/data/prod/<projet encodé>/<tag>.json` (connues,
volumes de référence, verdict de fin d'heure, fenêtres incomplètes). Les
caches de plus de 30 jours sont effacés au passage.

## Plusieurs projets

La config accepte plusieurs projets ; le panneau montre la MEP la plus récente
parmi eux (c'est elle qui compte juste après). *(Choix du concepteur.)*

## Tests

Dans `mods/prod/tests/`, sur des données synthétiques (pas de vrais messages
de prod : ils peuvent contenir des emails masqués ou des identifiants
clients) :

- MEP : le bon pipeline de tag et la bonne heure, job de fin absent ou échoué.
- Normalisation : JSON / texte, ANSI, horodatage, UUID, id, nombres, coupe.
- Classement : connue vs nouvelle, même message sur un autre service = autre clé.
- Pic : seuils, `attendu` au moins 1, ramené au temps écoulé.
- Verdict et voyant pour chaque cas du tableau.
- Barres : 24 tranches, tranches à venir, tranche avec nouvelle.

## Laissé au constructeur

- Les détails de rendu non décrits ici (espacements, tailles exactes) : suivre
  Pipelines et `mods/onglets`.
- La forme exacte de l'URL Grafana Explore.

## Évolutions après la première version (28 décembre 2026)

- **Disposition A aussi hors de l'heure** : la dernière MEP reste affichée en
  entier (carte, services, erreurs), la carte dit « MEP il y a 5 h ». Un clic
  sur une erreur la déplie : message tel qu'écrit, raison du tri, service,
  première apparition, ↗ Grafana.
- **Tri des nouvelles erreurs** (`src/tri.js`) : des règles pour les cas nets
  (exception de programmation, base, réseau, 5xx → bug probable ; refus 4xx,
  donnée invalide, événement métier en snake_case → erreur attendue), Claude
  Haiku pour les cas ambigus, une fois par message, avis gardés dans
  `data/prod/tri.json`. Sans avis, une erreur compte comme un bug. Seuls les
  bugs probables allument le voyant et font le verdict.
- **Sessions Claude** : « ✎ Corriger » sur un bug probable, « ✎ Ne plus logger
  en erreur » sur une erreur attendue. Un onglet s'ouvre dans le space du dépôt
  (`depot` dans `prod.json`, défaut `~/Documents/<projet>`) avec le contexte
  (message, exemple, pile, statut, lien Grafana, tags de la MEP et de la
  précédente) ; l'agent travaille sur une nouvelle branche depuis `main`,
  s'arrête si le dépôt a des modifications en cours, et ne pousse rien.
- **Onglets éveillés au démarrage** (`mods/onglets/src/eveil.js`) : un `stack`
  ne lance le mod d'un enfant qu'à son premier affichage ; la barre montre donc
  une fois chaque onglet caché au lancement, puis revient au premier.
- Cache d'une MEP versionné (`VERSION_CACHE`) : changer la lecture des
  messages recalcule les anciens caches.
