import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lireConfig, CONFIG_EXEMPLE } from '../src/config.js';

const HOME = '/Users/quelquun';

test('lireConfig sans fichier explique quoi créer', () => {
  assert.throws(() => lireConfig(null, HOME), /pipelines\.json/);
});

test('lireConfig refuse un JSON illisible', () => {
  assert.throws(() => lireConfig('{ pas du json', HOME), /pipelines\.json/);
});

test('lireConfig exige au moins un projet', () => {
  assert.throws(() => lireConfig('{}', HOME), /projets/);
  assert.throws(() => lireConfig('{"projets":[]}', HOME), /projets/);
});

test('lireConfig refuse un projet qui n\'est pas un chemin groupe/projet', () => {
  assert.throws(() => lireConfig('{"projets":["mon-app"]}', HOME), /mon-app/);
  assert.throws(() => lireConfig('{"projets":[42]}', HOME), /projets/);
});

test('lireConfig rend les projets, et les dépôts sous Documents par défaut', () => {
  const c = lireConfig('{"projets":["groupe/app", " groupe/sous/lib "]}', HOME);
  assert.deepEqual(c.projets, ['groupe/app', 'groupe/sous/lib']);
  assert.equal(c.depots, `${HOME}/Documents`);
});

test('lireConfig développe ~ et retire la barre finale de depots', () => {
  const c = lireConfig('{"projets":["g/app"],"depots":"~/code/"}', HOME);
  assert.equal(c.depots, `${HOME}/code`);
});

test('lireConfig accepte un chemin absolu pour depots', () => {
  const c = lireConfig('{"projets":["g/app"],"depots":"/srv/repos"}', HOME);
  assert.equal(c.depots, '/srv/repos');
});

test('lireConfig refuse un depots relatif ou vide', () => {
  assert.throws(() => lireConfig('{"projets":["g/app"],"depots":"code"}', HOME), /depots/);
  assert.throws(() => lireConfig('{"projets":["g/app"],"depots":"  "}', HOME), /depots/);
});

test('l\'exemple de configuration est lui-même valide', () => {
  assert.doesNotThrow(() => lireConfig(CONFIG_EXEMPLE, HOME));
});
