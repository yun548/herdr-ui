# Mod Pipelines — confier la correction à un agent : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter deux boutons sur les lignes de pipeline en échec — « corriger dans le dépôt principal » et « corriger dans une worktree neuve » — qui ouvrent un espace Herdr avec un agent neuf dont le premier message contient le log du job raté.

**Architecture:** Le mod garde sa séparation existante : tout ce qui est pur (nettoyage du log, fabrication du prompt, calcul des chemins, arguments `git`) vit dans `src/` et est couvert par `node --test` ; `main.js` ne fait qu'appeler ces fonctions et parler à l'hôte Herdr (`exec`, `knownAgents`, `readTextFile`, `run`). Une seule nouveauté côté réseau : la trace d'un job, qui est du texte brut et ne passe donc pas par le JSON.

**Tech Stack:** JavaScript ES2022 avec types JSDoc (aucune compilation), `node --test`, API GitLab via `glab api`, API de mods Herdr (module `herdr`), `git` en ligne de commande.

**Spec:** `docs/superpowers/specs/2026-12-21-pipelines-corriger-design.md`

## Global Constraints

- Aucune étape de compilation : du `.js` avec types JSDoc, chargé tel quel par le mod *et* par `node --test`.
- Les modules de `src/` ne connaissent ni Herdr ni Node : tout accès au monde extérieur entre par un paramètre (le `Runner` de `gitlab.js` est le modèle).
- Commentaires et textes destinés à l'utilisateur en français, comme tout le mod.
- Le prompt envoyé à l'agent est fixé mot pour mot par la spec ; ses deux variantes ne diffèrent que par la ligne de placement sur la branche.
- Le log est tronqué à ses **150 dernières lignes**.
- Racine des worktrees : `settings.json` → `worktrees.directory`, défaut `~/.herdr/worktrees` ; chemin d'une worktree `<racine>/<dépôt>/<slug(branche)>`, exactement la convention du mod `worktree` livré avec Herdr.
- Dépôt principal : `~/Documents/<dernier segment du projet>`.
- Les tests tournent avec `npm test` depuis `mod/` ; le mod se vérifie avec `herdr-app check .` depuis `mod/`.

## Review Focus

Classes d'entrées que la spec implique sans qu'aucune tâche ne les exerce spontanément. Chacune a son test, rattaché ci-dessous à la tâche qui porte le code.

1. **Job sans log** (trace vide, ou job tué avant d'écrire) — le prompt doit partir quand même, sans section « Fin du log ». Tâche 2.
2. **Trace bourrée de séquences ANSI et de retours chariot** — les runners GitLab écrivent des barres de progression ; le prompt doit rester lisible. Tâche 2.
3. **Branche contenant une barre oblique, un accent ou une espace** (`fix/export-csv`, `feat/éditeur`) — le chemin de worktree doit rester un seul segment de dossier valide. Tâche 3.
4. **`settings.json` absent, illisible ou sans clé `worktrees`** — c'est le cas de l'utilisateur aujourd'hui : on doit retomber sur `~/.herdr/worktrees` sans erreur. Tâche 3.
5. **`worktrees.directory` relatif ou vide** — refus explicite plutôt qu'un chemin fabriqué au hasard, comme le fait le mod `worktree`. Tâche 3.

---

### Task 1 : lire le log d'un job

**Files:**
- Modify: `mod/src/gitlab.js` (après `retryJob`)
- Test: `mod/tests/gitlab.test.js`

**Interfaces:**
- Consumes: `Runner` et `projectPath` de `src/gitlab.js`.
- Produces: `fetchTrace(project: string, jobId: number, run: Runner): Promise<string>` — le stdout brut de `GET projects/:id/jobs/:id/trace`, rendu tel quel.

- [ ] **Step 1: Écrire le test qui échoue**

Dans `mod/tests/gitlab.test.js`, ajouter `fetchTrace` à l'import et le test suivant. Le faux lanceur existant répond du JSON ; celui-ci doit rendre du texte brut, donc écrire un lanceur local au test.

```js
test('fetchTrace rend le texte brut du job, sans passer par JSON', async () => {
  const vu = [];
  const run = async (args) => {
    vu.push(args[args.length - 1]);
    return 'rspec: 1 failure\nnot JSON at all\n';
  };

  const trace = await fetchTrace('groupe/projet', 42, run);

  assert.equal(trace, 'rspec: 1 failure\nnot JSON at all\n');
  assert.deepEqual(vu, ['projects/groupe%2Fprojet/jobs/42/trace']);
});
```

- [ ] **Step 2: Lancer le test et vérifier qu'il échoue**

Run: `cd mod && npm test`
Expected: FAIL — `fetchTrace is not a function` (ou une erreur d'import).

- [ ] **Step 3: Implémenter `fetchTrace(project, jobId, run)` dans `mod/src/gitlab.js`**

Un seul appel `run(['api', chemin])`, sans `JSON.parse` — c'est tout l'intérêt de la fonction. Documenter en une ligne, à la manière de `retryJob`, pourquoi elle contourne `apiJson`.

- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd mod && npm test`
Expected: PASS, tous fichiers confondus.

- [ ] **Step 5: Commit**

```bash
git add mod/src/gitlab.js mod/tests/gitlab.test.js
git commit -m "feat(pipelines): lire la trace d'un job GitLab"
```

---

### Task 2 : fabriquer le prompt

**Files:**
- Create: `mod/src/fix.js`
- Test: `mod/tests/fix.test.js`

**Interfaces:**
- Consumes: le type `Row` de `src/rows.js` (`{ pipeline, failed, progress }`).
- Produces:
  - `cleanTrace(texte: string, lignes?: number): string` — séquences ANSI retirées, retours chariot résolus, les `lignes` dernières lignes conservées (défaut 150), résultat détouré de ses blancs de tête et de queue.
  - `buildFixPrompt(row: Row, trace: string, options: { surLaBranche: boolean }): string` — le prompt complet.

- [ ] **Step 1: Écrire les tests qui échouent**

Créer `mod/tests/fix.test.js` avec une fonction d'aide `row()` (reprendre la forme de `tests/rows.test.js` : branche `fix/export-csv`, projet `groupe/projet`, `webUrl` `https://gitlab.com/x/-/pipelines/1`, job fautif `rspec 3/8` à l'étape `test`) et ces tests :

```js
test('cleanTrace retire les séquences ANSI', () => {
  assert.equal(cleanTrace('[31mrouge[0m\n'), 'rouge');
});

test('cleanTrace ne garde que ce qui suit le dernier retour chariot d une ligne', () => {
  assert.equal(cleanTrace('12%\r57%\r100%\n'), '100%');
});

test('cleanTrace ne garde que les N dernières lignes', () => {
  const texte = Array.from({ length: 300 }, (_, i) => `ligne ${i}`).join('\n');
  const lignes = cleanTrace(texte, 150).split('\n');
  assert.equal(lignes.length, 150);
  assert.equal(lignes[0], 'ligne 150');
  assert.equal(lignes.at(-1), 'ligne 299');
});

test('buildFixPrompt nomme le projet, la branche, le job et le pipeline', () => {
  const p = buildFixPrompt(row(), 'boum', { surLaBranche: false });
  assert.match(p, /branche fix\/export-csv a échoué sur groupe\/projet/);
  assert.match(p, /Job en échec : rspec 3\/8 \(étape test\)/);
  assert.match(p, /https:\/\/gitlab\.com\/x\/-\/pipelines\/1/);
  assert.match(p, /Fin du log du job :\n---\nboum$/);
});

test('buildFixPrompt demande le checkout hors de la branche, le constate dessus', () => {
  assert.match(
    buildFixPrompt(row(), 'boum', { surLaBranche: false }),
    /Place-toi sur la branche fix\/export-csv dans ce dépôt\./,
  );
  assert.match(
    buildFixPrompt(row(), 'boum', { surLaBranche: true }),
    /Tu es déjà sur la branche fix\/export-csv\./,
  );
});

test('buildFixPrompt interdit de pousser', () => {
  assert.match(buildFixPrompt(row(), 'boum', { surLaBranche: true }), /Ne pousse rien sans me le dire\./);
});

// Review Focus 1
test('buildFixPrompt omet la section log quand le job n a rien écrit', () => {
  const p = buildFixPrompt(row(), '   \n\n', { surLaBranche: true });
  assert.doesNotMatch(p, /Fin du log du job/);
  assert.match(p, /Job en échec : rspec 3\/8/);
});

// Review Focus 2
test('buildFixPrompt passe la trace par cleanTrace', () => {
  const p = buildFixPrompt(row(), '[31m12%\r100% échec[0m\n', { surLaBranche: true });
  assert.match(p, /\n100% échec$/);
  assert.doesNotMatch(p, //);
});
```

- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd mod && npm test`
Expected: FAIL — module `../src/fix.js` introuvable.

- [ ] **Step 3: Implémenter `cleanTrace` et `buildFixPrompt` dans `mod/src/fix.js`**

Le prompt, mot pour mot, les chevrons marquant ce qui est substitué et la barre verticale les deux variantes :

```
Le pipeline de la branche <branche> a échoué sur <projet>.
Job en échec : <nom> (étape <stage>)
Pipeline : <url>

<Place-toi sur la branche <branche> dans ce dépôt. | Tu es déjà sur la branche <branche>.>
Trouve la cause de cet échec et corrige-la. Ne pousse rien sans me le dire.

Fin du log du job :
---
<trace nettoyée>
```

L'en-tête de fichier dit, comme les autres modules de `src/`, ce que fait le module et pourquoi il ignore Herdr.

- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd mod && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add mod/src/fix.js mod/tests/fix.test.js
git commit -m "feat(pipelines): fabriquer le prompt de correction depuis le log du job"
```

---

### Task 3 : où atterrit l'agent

**Files:**
- Modify: `mod/src/fix.js`
- Test: `mod/tests/fix.test.js`

**Interfaces:**
- Produces, dans `src/fix.js` :
  - `repoName(project: string): string` — le dernier segment du chemin de projet.
  - `mainCheckout(project: string, home: string): string` — `groupe/projet` et `/Users/moi` donnent `/Users/moi/Documents/projet`.
  - `slug(branch: string): string` — un segment de dossier, repris du mod `worktree` de Herdr.
  - `worktreeRoot(settingsText: string | null, home: string): string` — lève une `Error` sur un chemin vide ou relatif.
  - `worktreePath(root: string, repo: string, branch: string): string`.
  - `worktreeAddArgs(path: string, branch: string, localExists: boolean): string[]` — les arguments de `git`, `origin` suivi quand la branche n'existe pas en local.

- [ ] **Step 1: Écrire les tests qui échouent**

Ajouter à `mod/tests/fix.test.js` :

```js
test('mainCheckout place le dépôt principal sous Documents', () => {
  assert.equal(mainCheckout('groupe/projet', '/Users/moi'), '/Users/moi/Documents/projet');
});

test('worktreePath suit la convention du mod worktree', () => {
  assert.equal(
    worktreePath('/Users/moi/.herdr/worktrees', 'projet', 'fix/export-csv'),
    '/Users/moi/.herdr/worktrees/projet/fix-export-csv',
  );
});

// Review Focus 3
test('slug rend un seul segment de dossier, accents conservés', () => {
  assert.equal(slug('fix/export-csv'), 'fix-export-csv');
  assert.equal(slug('feat/éditeur de thème'), 'feat-éditeur-de-thème');
  assert.match(slug('///'), /^branch-[0-9a-f]{8}$/);
});

// Review Focus 4
test('worktreeRoot retombe sur ~/.herdr/worktrees sans settings.json ni clé', () => {
  assert.equal(worktreeRoot(null, '/Users/moi'), '/Users/moi/.herdr/worktrees');
  assert.equal(worktreeRoot('{}', '/Users/moi'), '/Users/moi/.herdr/worktrees');
  assert.equal(worktreeRoot('{ pas du json', '/Users/moi'), '/Users/moi/.herdr/worktrees');
});

test('worktreeRoot développe le tilde et retire la barre finale', () => {
  assert.equal(
    worktreeRoot('{"worktrees":{"directory":"~/Documents/wt/"}}', '/Users/moi'),
    '/Users/moi/Documents/wt',
  );
});

// Review Focus 5
test('worktreeRoot refuse un chemin vide ou relatif', () => {
  assert.throws(() => worktreeRoot('{"worktrees":{"directory":"  "}}', '/Users/moi'));
  assert.throws(() => worktreeRoot('{"worktrees":{"directory":"wt"}}', '/Users/moi'));
});

test('worktreeAddArgs suit origin quand la branche n existe pas en local', () => {
  assert.deepEqual(
    worktreeAddArgs('/w/projet/fix-x', 'fix/x', true),
    ['worktree', 'add', '/w/projet/fix-x', 'fix/x'],
  );
  assert.deepEqual(
    worktreeAddArgs('/w/projet/fix-x', 'fix/x', false),
    ['worktree', 'add', '--track', '-b', 'fix/x', '/w/projet/fix-x', 'origin/fix/x'],
  );
});
```

- [ ] **Step 2: Lancer les tests et vérifier qu'ils échouent**

Run: `cd mod && npm test`
Expected: FAIL — fonctions non exportées.

- [ ] **Step 3: Implémenter les six fonctions dans `mod/src/fix.js`**

`slug` est repris tel quel de `~/.config/herdr-app/mods/worktree/main.js` : normalisation NFC, tout ce qui n'est ni lettre, ni marque, ni chiffre, ni `._-` devient un tiret, tirets de tête et de queue retirés, repli FNV-1a `branch-xxxxxxxx` quand il ne reste rien. `worktreeRoot` reprend la lecture et les refus de la fonction `root()` du même fichier, avec en plus le repli silencieux sur le défaut quand le JSON est illisible. Une ligne de commentaire doit dire d'où vient la convention et pourquoi on la suit.

- [ ] **Step 4: Lancer les tests et vérifier qu'ils passent**

Run: `cd mod && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add mod/src/fix.js mod/tests/fix.test.js
git commit -m "feat(pipelines): calculer le dépôt principal et le chemin de worktree"
```

---

### Task 4 : les deux boutons

**Files:**
- Modify: `mod/main.js` (imports, `ligne()`, nouvelles méthodes ; `relancer()` reste tel quel)

**Interfaces:**
- Consumes: `fetchTrace` (tâche 1) ; `buildFixPrompt`, `mainCheckout`, `repoName`, `worktreeRoot`, `worktreePath`, `worktreeAddArgs` (tâches 2 et 3) ; du module `herdr` : `knownAgents`, `readTextFile`, `home`, `appHome`, `run`, `exec`.
- Produces: rien pour d'autres tâches.

- [ ] **Step 1: Câbler le bouton « dépôt principal »**

Dans `ligne()`, les lignes en échec portent désormais trois boutons, dans cet ordre : `✎`, `⑂`, `↻` — même forme que le bouton `↻` existant (id, `px`/`py`, `rounded`, `hover`, `flex_none`), pour que la rangée reste homogène.

`✎` appelle `corriger(row, { worktree: false }, cx)`, qui :

1. résout l'agent — `knownAgents()`, l'entrée dont la `key` vaut `"claude"` si elle est installée, sinon la première `installed` ; aucune : `this.error = "Aucun agent installé."` et on s'arrête ;
2. pose `this.message = "récupération du log…"` puis `cx.notify()`, comme `relancer()` le fait déjà ;
3. lit la trace avec `fetchTrace(row.pipeline.project, row.failed.id, glab)` ;
4. construit le prompt avec `buildFixPrompt(row, trace, { surLaBranche: false })` ;
5. appelle `run("space.new", { folder: mainCheckout(row.pipeline.project, home()), argv: agent.run, task: prompt })` — **sans `name`** : l'espace suit alors son dossier et se range sous son dépôt ;
6. pose `this.message = "correction confiée à un agent"`.

Toute erreur suit le chemin de `relancer()` : `this.message = null`, `this.error = String(e?.message ?? e)`, et rien n'est lancé.

- [ ] **Step 2: Vérifier que le mod charge**

Run: `cd mod && herdr-app check .`
Expected: exit 0, aucune erreur rapportée.

- [ ] **Step 3: Câbler le bouton « worktree »**

`⑂` appelle `corriger(row, { worktree: true }, cx)`. Même déroulé, avec ces étapes insérées avant le `space.new`, toutes lancées dans le dépôt principal (`exec("git", args, { cwd: principal })`) :

1. `fetch origin <branche>` ;
2. `show-ref --verify --quiet refs/heads/<branche>` — son code de retour donne le `localExists` de `worktreeAddArgs` ;
3. `worktreeRoot(await readTextFile(appHome() + "/settings.json"), home())`, puis `worktreePath(racine, repoName(projet), branche)` ;
4. `worktreeAddArgs(chemin, branche, localExists)`, avec un `timeout` de 600 000 ms comme le mod `worktree` — une worktree neuve copie tout l'arbre.

Le `space.new` prend alors ce chemin comme `folder`, et le prompt est construit avec `{ surLaBranche: true }`. Un échec de `git` affiche son `stderr` et ne lance aucun espace.

- [ ] **Step 4: Vérifier que le mod charge toujours**

Run: `cd mod && herdr-app check .`
Expected: exit 0.

- [ ] **Step 5: Vérifier à l'œil dans l'application**

Rouvrir le panneau Pipelines (le rechargement à chaud ne traverse pas le lien symbolique). Sur une ligne en échec : les trois boutons sont là et lisibles, le `↻` se comporte comme avant, et les lignes qui ne sont pas en échec n'ont aucun bouton.

- [ ] **Step 6: Commit**

```bash
git add mod/main.js
git commit -m "feat(pipelines): deux boutons pour confier la correction à un agent neuf"
```

---

### Task 5 : la spec rejoint le dépôt

**Files:**
- Modify: `docs/superpowers/specs/2026-12-21-herdr-mod-desktop-design.md` (§ 5)

- [ ] **Step 1: Lever le report**

La § 5 de la spec d'avant-midi annonce « confier la correction à un agent » comme reportée faute de chemin pour envoyer un prompt à un agent dans l'app. Remplacer ce paragraphe par une ligne qui renvoie à `2026-12-21-pipelines-corriger-design.md`. Le reste du hors-périmètre (déclenchement automatique, agents distants, pipelines des collègues) ne bouge pas.

- [ ] **Step 2: Commit**

```bash
git add docs/superpowers/specs/2026-12-21-herdr-mod-desktop-design.md
git commit -m "docs: la correction par agent n'est plus reportée"
```
