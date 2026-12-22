# Poste de pilotage Herdr — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Donner à l'utilisateur une seule fenêtre Herdr TUI où il voit l'état de tous ses agents locaux et celui de ses pipelines GitLab, avec de quoi relancer un job ou confier sa correction à un agent.

**Architecture:** Deux morceaux indépendants. (1) De la **configuration TOML** dans `~/.config/herdr/config.toml` — thème clair mauve/rose/pêche et lignes de la colonne latérale. Aucun code. (2) Un **plugin Herdr** déclaré par `herdr-plugin.toml` et lié en local, dont le panneau Pipelines est un programme Node lancé dans un onglet. Le plugin lit GitLab par `glab` et agit sur Herdr par la ligne de commande `herdr`.

**Tech Stack:** TOML (configuration Herdr 0.9.5) · Node 24 + TypeScript, sans bibliothèque de TUI · `glab` pour GitLab · la ligne de commande `herdr` comme API de plugin · `node --test` pour les tests.

**Spec:** `docs/superpowers/specs/2026-12-20-herdr-poste-de-pilotage-design.md`

## Global Constraints

- Racine du projet : `~/Documents/herdr-ui/`.
- Herdr TUI **0.9.5**, binaire `~/.local/bin/herdr`. La configuration vit dans `~/.config/herdr/config.toml`.
- Node **24**. Pas de bibliothèque de rendu TUI : ANSI écrit à la main.
- Un pipeline entre dans la liste s'il est **en cours**, ou **terminé depuis moins de 4 heures**. **Un seul pipeline par branche : le dernier.**
- Appartenance d'un pipeline : **déclenché par `<ton-identifiant>`**.
- Projets suivis : `groupe/projet`, `groupe/autre-projet`, `groupe/troisieme-projet`.
- Couleurs, en hexadécimal exact : `sidebar_bg #f7f2f8` · `panel_bg #fdfbfd` · `active_row_bg #f1e9f3` · `mauve #a06fc4` · `red #e68ba4` · `peach #ea9f70` · `green #6bb389` · `accent #a06fc4`.
- États : **a besoin de toi** = rose, gras, durée affichée · **travaille** = mauve · **a fini** = pêche · **au repos** = gris estompé.
- La correction est **toujours déclenchée à la main**. Aucun déclenchement automatique dans cette livraison.
- `herdr --skill` imprime le manuel complet du pilotage des panes et des agents. L'implémenteur le lit avant la tâche 5.

## Review Focus

Cinq façons dont ce programme peut blesser son utilisateur, que la spec implique sans les décrire. Chaque ligne a son test, rattaché à la tâche qui possède le code.

1. **Jeton `glab` expiré ou réseau coupé** → le panneau affiche l'erreur et garde la dernière liste connue ; il ne se vide pas et ne plante pas. *(tâche 3)*
2. **Un log de job de plusieurs mégaoctets** → le prompt de correction est tronqué à ses dernières lignes ; on n'envoie jamais le log entier à l'agent. *(tâche 5)*
3. **Branche sans espace Herdr ouvert** → « corriger » le dit et demande confirmation ; il ne vise jamais un agent au hasard. *(tâche 5)*
4. **Pipeline échoué sans job en échec** (annulé, `skipped`, échec de `trigger`) → la ligne reste lisible, sans « job fautif » inventé. *(tâche 2)*
5. **Fuseaux horaires sur la règle des 4 heures** → la comparaison se fait en UTC ; un pipeline n'apparaît ni ne disparaît à cause de l'heure locale. *(tâche 2)*

---

## Task 0 : La dictée

Deux réglages, aucun code, une minute. Mis en premier parce que l'utilisateur s'en sert dès maintenant, indépendamment du reste.

**Files:** aucun fichier du dépôt. Réglages de Claude Code, à faire dans une session interactive.

**Interfaces:**
- Consumes: rien
- Produces: rien

- [ ] **Step 1: Passer la langue de dictée en français**

Run: `/config` dans une session Claude Code, puis régler *dictation language* sur `fr`.
Expected: `/voice` annonce `Dictation language: fr`.

- [ ] **Step 2: Passer la dictée en mode `tap`**

Run: `/voice tap`
Expected: la réponse indique le mode `tap`. Une frappe d'Espace démarre l'écoute, une seconde envoie.

- [ ] **Step 3: Dicter une phrase en français pour vérifier**

Expected: la transcription est correcte et ne consomme aucun token. **Point de validation : si la qualité ne convient pas, tout le chapitre dictée est à rouvrir avant d'aller plus loin.**

---

## Task 1 : Thème clair et colonne latérale

Le résultat le plus visible du projet, et il ne contient pas une ligne de code. À faire en premier pour que l'utilisateur juge les couleurs avant qu'on écrive quoi que ce soit.

**Files:**
- Create: `config/herdr-config.toml` (fragment de référence, versionné)
- Modify: `~/.config/herdr/config.toml` (hors dépôt, créé au premier lancement de `herdr`)

**Interfaces:**
- Consumes: rien
- Produces: le jeton `$waiting` est déclaré ici dans `ui.sidebar.spaces.rows` ; la tâche 6 l'alimente.

- [ ] **Step 0: Initialiser le dépôt**

`~/Documents/herdr-ui/` n'est pas encore un dépôt git — il ne contient que `docs/`.

Run: `cd ~/Documents/herdr-ui && git init && git add docs && git commit -m "docs: conception et plan du poste de pilotage"`
Expected: un premier commit contenant la spec et ce plan.

- [ ] **Step 1: Lancer `herdr` une fois pour qu'il crée sa configuration**

Run: `herdr` puis détacher avec `ctrl+b q`
Expected: `~/.config/herdr/config.toml` existe.

- [ ] **Step 2: Écrire `config/herdr-config.toml`**

Contient `[theme]` avec `name = "rose-pine"` et `auto_switch = false`, puis `[theme.custom]` avec les huit couleurs de la section Global Constraints, en hexadécimal exact.

Puis `[ui.sidebar.spaces]` avec `rows = [["state_icon", "workspace", "$waiting"], ["branch", "git_status"]]`, et `[ui.sidebar.agents]` avec `rows = [["state_icon", "workspace", "tab"], ["agent"]]`.

Les couleurs d'état passent par des styles de jeton en ligne sur `state_icon`, avec des `rules` conditionnelles : une règle `equals` par état, dans l'ordre **a besoin de toi → travaille → a fini → au repos** (la première qui correspond gagne). Le jeton `$waiting` porte une règle `hide` quand il est vide.

Les valeurs exactes de `state_icon` se lisent avec `herdr --default-config | grep -A40 'sidebar.spaces'` : **ne pas les deviner**.

- [ ] **Step 3: Copier le fragment dans la configuration réelle et recharger**

Run: `herdr server reload-config`
Expected: la commande renvoie un succès, sans erreur d'analyse TOML.

- [ ] **Step 4: Vérifier à l'œil**

Run: `herdr`
Expected: fond de colonne clair, un agent qui travaille en mauve, un agent qui attend en rose et en gras, un agent au repos estompé. **C'est le point de validation de cette tâche : l'utilisateur regarde et tranche.**

- [ ] **Step 5: Commit**

```bash
git add config/herdr-config.toml
git commit -m "feat(config): theme clair mauve/rose/peche et lignes de la colonne"
```

---

## Task 2 : Lecture GitLab et règle de sélection

Le cœur logique, et entièrement testable sans réseau.

**Files:**
- Create: `plugin/src/gitlab.ts`, `plugin/src/select.ts`
- Create: `plugin/package.json`, `plugin/tsconfig.json`
- Test: `plugin/tests/select.test.ts`

**Interfaces:**
- Consumes: rien
- Produces:
  - `type Pipeline = { id: number; project: string; branch: string; status: 'running' | 'success' | 'failed' | 'canceled' | 'pending' | 'skipped'; updatedAt: string; webUrl: string }`
  - `type Job = { id: number; name: string; status: string; stage: string }`
  - `fetchPipelines(project: string, username: string): Promise<Pipeline[]>` — appelle `glab api`
  - `fetchJobs(project: string, pipelineId: number): Promise<Job[]>`
  - `failedJob(jobs: Job[]): Job | null` — `null` si aucun job en échec
  - `selectVisible(pipelines: Pipeline[], now: Date): Pipeline[]` — applique la règle des 4 h et le dernier par branche

- [ ] **Step 1: Vérifier la requête GitLab à la main avant de coder dessus**

Run: `glab api "projects/groupe%2Fprojet/pipelines?username=<ton-identifiant>&per_page=20"`
Expected: un tableau JSON de pipelines. Noter les noms de champs réels (`ref`, `status`, `updated_at`, `web_url`) et s'en servir dans `gitlab.ts`. Si `glab api` n'existe pas sur cette version, basculer sur `glab ci list --output json` et adapter.

- [ ] **Step 2: Écrire les tests de `selectVisible` et `failedJob`**

```ts
test('garde un pipeline en cours quel que soit son age', ...)
test('garde un pipeline termine il y a 3h59', ...)
test('ecarte un pipeline termine il y a 4h01', ...)
test('ne garde que le dernier pipeline de chaque branche', ...)
test('compare en UTC, pas en heure locale', ...)   // Review Focus 5
test('failedJob renvoie null si aucun job en echec', ...)  // Review Focus 4
```

Les fixtures portent des `updated_at` en `Z` et un `now` explicite. Le test UTC utilise une date où l'heure locale de Paris et UTC tombent de part et d'autre de la limite des 4 h.

- [ ] **Step 3: Lancer les tests pour les voir échouer**

Run: `cd plugin && node --test`
Expected: FAIL, `selectVisible` non définie.

- [ ] **Step 4: Implémenter `select.ts` puis `gitlab.ts`**

`selectVisible` filtre sur le statut et sur `updatedAt`, puis déduplique par `branch` en gardant le `updatedAt` le plus récent. `gitlab.ts` lance `glab` par `child_process.execFile` et analyse le JSON ; aucune dépendance npm.

- [ ] **Step 5: Lancer les tests pour les voir passer**

Run: `cd plugin && node --test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add plugin/
git commit -m "feat(gitlab): lecture des pipelines et regle des 4h"
```

---

## Task 3 : Le panneau Pipelines en onglet

Premier résultat visible du plugin. Lecture seule : aucune action encore.

**Files:**
- Create: `plugin/herdr-plugin.toml`, `plugin/src/render.ts`, `plugin/src/panel.ts`
- Test: `plugin/tests/render.test.ts`

**Interfaces:**
- Consumes: `selectVisible`, `fetchPipelines`, `fetchJobs`, `failedJob` (tâche 2)
- Produces:
  - `renderList(rows: Row[], selected: number, error: string | null): string`
  - `type Row = { pipeline: Pipeline; failed: Job | null; progress: string | null }`

- [ ] **Step 1: Écrire les tests de `renderList`**

```ts
test('un pipeline passe affiche une coche verte et la branche', ...)
test('un pipeline echoue affiche le nom du job fautif', ...)
test('un pipeline en cours affiche son avancement', ...)
test('une erreur affichee garde les lignes precedentes', ...)  // Review Focus 1
```

Les assertions portent sur le texte rendu, pas sur les codes ANSI.

- [ ] **Step 2: Lancer les tests pour les voir échouer**

Run: `cd plugin && node --test`
Expected: FAIL.

- [ ] **Step 3: Implémenter `render.ts`**

Rendu ANSI d'une ligne par pipeline, aux couleurs de la section Global Constraints. L'erreur s'affiche sur une ligne dédiée en bas, **sans effacer les lignes déjà connues**.

- [ ] **Step 4: Implémenter `panel.ts`**

Boucle : interroge les trois projets, applique `selectVisible`, rend, attend une touche. `↑`/`↓` déplacent la sélection, `q` quitte. Rafraîchissement toutes les 30 secondes et sur la touche `r`. En cas d'échec de `glab`, garder l'état précédent et afficher le message.

- [ ] **Step 5: Écrire `herdr-plugin.toml` et lier le plugin**

Manifeste avec `id`, `name`, `version`, `min_herdr_version`, et un bloc `[[panes]]` d'id `pipelines`, `placement = "tab"`, `command = ["node", "<chemin absolu>/plugin/dist/panel.js"]`.

Run: `herdr plugin link ~/Documents/herdr-ui/plugin && herdr plugin list`
Expected: le plugin apparaît dans la liste.

- [ ] **Step 6: Ouvrir le panneau pour de vrai**

Run: `herdr plugin pane open --plugin <id> --entrypoint pipelines`
Expected: un onglet s'ouvre et affiche les pipelines réels de l'utilisateur. **Deuxième point de validation visuelle.**

- [ ] **Step 7: Commit**

```bash
git add plugin/
git commit -m "feat(panneau): onglet pipelines en lecture seule"
```

---

## Task 4 : Relancer un job

**Files:**
- Modify: `plugin/src/gitlab.ts`, `plugin/src/panel.ts`
- Test: `plugin/tests/retry.test.ts`

**Interfaces:**
- Consumes: `Row` (tâche 3)
- Produces: `retryJob(project: string, jobId: number): Promise<void>`

- [ ] **Step 1: Écrire le test**

```ts
test('retryJob appelle glab ci retry avec le bon id de job', ...)
test('retryJob remonte l erreur de glab sans la masquer', ...)
```

Le lanceur de commande est injecté pour pouvoir l'observer.

- [ ] **Step 2: Lancer le test pour le voir échouer**

Run: `cd plugin && node --test`
Expected: FAIL.

- [ ] **Step 3: Implémenter `retryJob` et la touche `R` dans `panel.ts`**

`R` sur une ligne échouée relance le job fautif, affiche un retour immédiat, puis rafraîchit.

- [ ] **Step 4: Lancer les tests**

Run: `cd plugin && node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add plugin/
git commit -m "feat(panneau): relancer un job echoue"
```

---

## Task 5 : Confier la correction à un agent

La tâche la plus délicate : c'est elle qui peut abîmer une branche. Lire `herdr --skill` avant de commencer.

**Files:**
- Create: `plugin/src/herdr.ts`, `plugin/src/fix.ts`
- Modify: `plugin/src/panel.ts`
- Test: `plugin/tests/fix.test.ts`

**Interfaces:**
- Consumes: `fetchJobs`, `failedJob` (tâche 2), `Row` (tâche 3)
- Produces:
  - `listWorkspaces(): Promise<Array<{ id: string; branch: string | null }>>`
  - `promptAgent(workspaceId: string, text: string): Promise<'sent' | 'agent_blocked'>`
  - `jobLogTail(project: string, jobId: number, maxLines: number): Promise<string>`
  - `buildFixPrompt(branch: string, job: Job, logTail: string): string`
  - `findWorkspaceForBranch(branch: string, workspaces): string | null`

- [ ] **Step 1: Écrire les tests**

```ts
test('jobLogTail tronque aux N dernieres lignes', ...)              // Review Focus 2
test('buildFixPrompt contient le nom du job et la branche', ...)
test('findWorkspaceForBranch renvoie null si aucun espace ne porte la branche', ...)  // Review Focus 3
test('promptAgent renvoie agent_blocked sans envoyer quand l agent travaille', ...)
```

`maxLines` vaut **200**. Un log de 50 000 lignes doit produire un prompt borné.

- [ ] **Step 2: Lancer les tests pour les voir échouer**

Run: `cd plugin && node --test`
Expected: FAIL.

- [ ] **Step 3: Implémenter `herdr.ts`**

Enveloppe de la ligne de commande `herdr` : `herdr workspace list --json` pour les espaces, `herdr agent prompt` pour l'envoi. **`agent.prompt` renvoie `agent_blocked` et n'envoie rien si l'agent travaille déjà** — remonter ce cas tel quel, ne jamais réessayer tout seul.

- [ ] **Step 4: Implémenter `fix.ts`**

Un chemin unique, indépendant de son déclencheur : récupérer le log (`glab ci trace`), le tronquer, fabriquer le prompt, trouver l'espace, envoyer. C'est la fonction que le mode automatique réutiliserait un jour sans réécriture.

- [ ] **Step 5: Implémenter la touche `C` dans `panel.ts`**

`C` sur une ligne échouée lance la correction. Trois issues affichées distinctement :
- espace trouvé et agent libre → envoyé ;
- espace trouvé mais `agent_blocked` → « l'agent travaille, réessaie plus tard », **sans insister** ;
- aucun espace pour cette branche → **demander confirmation avant de créer la worktree**, et ne rien créer sans un oui explicite.

- [ ] **Step 6: Lancer les tests**

Run: `cd plugin && node --test`
Expected: PASS.

- [ ] **Step 7: Essayer sur un vrai pipeline échoué**

Expected: l'agent de la branche reçoit un prompt qui nomme le job fautif et contient la fin de son log. **Troisième point de validation : l'utilisateur juge la qualité du prompt.**

- [ ] **Step 8: Commit**

```bash
git add plugin/
git commit -m "feat(panneau): confier la correction d un job echoue a un agent"
```

---

## Task 6 : La durée d'attente dans la colonne

Compense la perte du tri par urgence : un agent bloqué affiche depuis combien de temps.

**Files:**
- Create: `plugin/src/waiting.ts`
- Modify: `plugin/herdr-plugin.toml`
- Test: `plugin/tests/waiting.test.ts`

**Interfaces:**
- Consumes: `listWorkspaces` (tâche 5)
- Produces: `formatWaiting(blockedSince: Date, now: Date): string`

- [ ] **Step 1: Écrire le test**

```ts
test('moins d une minute affiche une chaine vide', ...)
test('41 minutes affiche 41min', ...)
test('plus de 2h affiche 2h', ...)
```

La chaîne vide est ce qui déclenche la règle `hide` posée en tâche 1.

- [ ] **Step 2: Lancer le test pour le voir échouer**

Run: `cd plugin && node --test`
Expected: FAIL.

- [ ] **Step 3: Implémenter `waiting.ts`**

Un processus de démarrage qui s'abonne aux changements d'état des agents, et pousse le jeton par `herdr workspace report-metadata <id> --source herdr-ui --token waiting=<valeur>`. Efface le jeton dès que l'agent n'attend plus.

- [ ] **Step 4: Déclarer le bloc `[[startup]]` dans le manifeste**

- [ ] **Step 5: Lancer les tests et vérifier à l'œil**

Run: `cd plugin && node --test` puis `herdr`
Expected: PASS, et une durée apparaît sur la ligne d'un agent qui attend.

- [ ] **Step 6: Commit**

```bash
git add plugin/
git commit -m "feat(colonne): duree d attente sur les agents bloques"
```

---

## Hors de ce plan

Rappelés ici pour qu'ils ne soient pas repris par erreur : le déclenchement **automatique** de la correction (la tâche 5 en pose la plomberie, mais l'interrupteur n'est pas livré), les agents distants, les pipelines des collègues, et les dossiers nommés et repliables — hors de portée du TUI.
