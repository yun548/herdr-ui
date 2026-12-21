import { test } from "node:test";
import assert from "node:assert/strict";

import {
  bande,
  compact,
  duree,
  etiquetteAge,
  etiquetteRemise,
  ligneDeStatut,
  fusionne,
  readingFromCache,
  readingFromStatusline,
  seuilsDuCache,
  severite,
} from "../src/usage.js";

/** Forme réelle de ~/.claude.json, réduite à ce qu'on lit. */
const CACHE = {
  cachedUsageUtilization: {
    fetchedAtMs: 1797847682492,
    utilization: {
      limits: [
        { kind: "session", percent: 22, percent_precise: 21.1, resets_at: "2026-12-21T13:30:00+00:00" },
        { kind: "weekly_all", percent: 51, percent_precise: 50.8, resets_at: "2026-12-25T03:00:00+00:00" },
        { kind: "weekly_scoped", percent: 0, percent_precise: 0, resets_at: "2026-12-25T03:00:00+00:00" },
      ],
    },
  },
};

test("le cache donne la fenêtre de session et la semaine, dans cet ordre", () => {
  const releve = readingFromCache(CACHE);

  assert.equal(releve.at, 1797847682492);
  assert.deepEqual(
    releve.jauges.map((j) => [j.cle, j.pourcent]),
    [
      ["session", 22],
      ["semaine", 51],
    ],
  );
});

test("le cache absent ne donne pas de relevé", () => {
  assert.equal(readingFromCache({}), null);
});

test("la charge utile d'un status line donne les deux fenêtres, horodatée", () => {
  const releve = readingFromStatusline(
    {
      rate_limits: {
        five_hour: { used_percentage: 23.5, resets_at: 1738425600 },
        seven_day: { used_percentage: 41.2, resets_at: 1738857600 },
      },
    },
    1738420000000,
  );

  assert.equal(releve.at, 1738420000000);
  assert.deepEqual(
    releve.jauges.map((j) => [j.cle, j.pourcent, j.remiseA]),
    [
      ["session", 23.5, "2025-02-01T16:00:00.000Z"],
      ["semaine", 41.2, "2025-02-06T16:00:00.000Z"],
    ],
  );
});

test("une fenêtre absente de rate_limits est simplement omise", () => {
  const releve = readingFromStatusline(
    { rate_limits: { seven_day: { used_percentage: 41.2, resets_at: 1738857600 } } },
    1738420000000,
  );

  assert.deepEqual(releve.jauges.map((j) => j.cle), ["semaine"]);
});

test("sans rate_limits, le status line ne donne pas de relevé", () => {
  assert.equal(readingFromStatusline({ cwd: "/tmp" }, 1738420000000), null);
});

test("une durée se dit en minutes, puis en heures, puis en jours", () => {
  assert.equal(duree(42 * 1000), "moins d'1 min");
  assert.equal(duree(12 * 60 * 1000), "12 min");
  assert.equal(duree(3 * 60 * 60 * 1000), "3 h");
  assert.equal(duree(4 * 24 * 60 * 60 * 1000), "4 j");
});

test("la remise à zéro du jour se dit à l'heure, celle d'un autre jour à la date", () => {
  const maintenant = new Date("2026-12-21T12:00:00Z");
  // 13:30 UTC = 14:30 à Paris, le même jour.
  assert.equal(etiquetteRemise("2026-12-21T13:30:00+00:00", maintenant), "14:30");
  // 25/12 03:00 UTC = 04:00 à Paris, quatre jours plus tard.
  assert.equal(etiquetteRemise("2026-12-25T03:00:00+00:00", maintenant), "25/12");
});

test("une remise à zéro après minuit se dit à la date, même proche", () => {
  // 23:30 UTC = 00:30 le lendemain à Paris : une heure seule tromperait.
  assert.equal(
    etiquetteRemise("2026-12-21T23:30:00+00:00", new Date("2026-12-21T22:00:00Z")),
    "22/12",
  );
});

test("une remise à zéro déjà passée ne promet rien", () => {
  assert.equal(etiquetteRemise("2026-12-21T11:00:00Z", new Date("2026-12-21T12:00:00Z")), null);
});

test("un relevé frais ne s'annonce pas, un relevé vieux dit son âge", () => {
  const maintenant = new Date("2026-12-21T12:00:00Z");
  assert.equal(etiquetteAge(Date.parse("2026-12-21T11:56:00Z"), maintenant), null);
  assert.equal(etiquetteAge(Date.parse("2026-12-21T09:00:00Z"), maintenant), "il y a 3 h");
});

test("la sévérité suit les seuils que Claude publie", () => {
  const seuils = { warning: 75, critical: 90 };
  assert.equal(severite(50.8, seuils), "normale");
  assert.equal(severite(75, seuils), "alerte");
  assert.equal(severite(91, seuils), "critique");
});

test("sans seuils publiés, la sévérité garde ceux par défaut", () => {
  assert.equal(severite(80, null), "alerte");
});

const jauge = (cle, pourcent, remiseA) => ({ cle, titre: cle, pourcent, remiseA });
const SESSION_A = { modele: "Opus", entree: 1, sortie: 1 };
const SESSION_B = { modele: "Sonnet", entree: 2, sortie: 2 };

test("sans relevé d'un côté, la fusion rend l'autre", () => {
  const r = { at: 100, jauges: [], session: null };
  assert.equal(fusionne(null, r), r);
  assert.equal(fusionne(r, null), r);
  assert.equal(fusionne(null, null), null);
});

test("dans une même fenêtre, l'usage ne redescend jamais : le plus haut gagne", () => {
  // Une session restée inactive réécrit son vieux chiffre avec l'heure du moment.
  const actif = { at: 100, jauges: [jauge("session", 51, "2026-12-21T18:30:00.000Z")], session: SESSION_A };
  const inactif = { at: 200, jauges: [jauge("session", 38, "2026-12-21T18:30:00+00:00")], session: SESSION_B };

  const r = fusionne(actif, inactif);

  assert.deepEqual(r.jauges.map((j) => j.pourcent), [51]);
  assert.equal(r.at, 200);
  assert.equal(r.session, SESSION_B);
});

test("quand une fenêtre a été remise à zéro, la plus récente gagne même plus basse", () => {
  const ancienne = { at: 200, jauges: [jauge("session", 100, "2026-12-21T13:30:00+00:00")], session: null };
  const nouvelle = { at: 100, jauges: [jauge("session", 4, "2026-12-21T18:30:00.000Z")], session: null };

  assert.deepEqual(fusionne(ancienne, nouvelle).jauges.map((j) => j.pourcent), [4]);
  assert.deepEqual(fusionne(nouvelle, ancienne).jauges.map((j) => j.pourcent), [4]);
});

test("une fenêtre connue d'un seul relevé est gardée, dans l'ordre d'affichage", () => {
  const a = { at: 100, jauges: [jauge("semaine", 60, "2026-12-25T03:00:00Z")], session: null };
  const b = { at: 200, jauges: [jauge("session", 20, "2026-12-21T18:30:00Z")], session: null };

  assert.deepEqual(fusionne(a, b).jauges.map((j) => j.cle), ["session", "semaine"]);
});

test("une jauge se lit par ce qui est consommé, le chiffre que /usage affiche", () => {
  const releve = {
    at: Date.parse("2026-12-21T11:56:00Z"),
    jauges: [
      { cle: "session", titre: "Fenêtre 5 h", pourcent: 21.1, remiseA: "2026-12-21T13:30:00+00:00" },
      { cle: "semaine", titre: "Semaine", pourcent: 91.4, remiseA: "2026-12-25T03:00:00+00:00" },
    ],
  };

  const vue = bande(releve, new Date("2026-12-21T12:00:00Z"), { warning: 75, critical: 90 });

  assert.equal(vue.age, null);
  assert.deepEqual(vue.jauges, [
    { cle: "session", titre: "Fenêtre 5 h", utilise: 21.1, texte: "21 % utilisés", remise: "14:30", severite: "normale", perimee: false },
    { cle: "semaine", titre: "Semaine", utilise: 91.4, texte: "91 % utilisés", remise: "25/12", severite: "critique", perimee: false },
  ]);
});

test("le cache donne le pourcentage que /usage affiche, pas sa version précise", () => {
  // /usage affiche `percent` (75) ; `percent_precise` (74.2) arrondi donnerait 74.
  const releve = readingFromCache({
    cachedUsageUtilization: {
      fetchedAtMs: 1,
      utilization: {
        limits: [
          { kind: "session", percent: 75, percent_precise: 74.2, resets_at: "2026-12-21T18:30:00+00:00" },
          { kind: "weekly_all", percent: 70, percent_precise: 69.6, resets_at: "2026-12-25T03:00:00+00:00" },
        ],
      },
    },
  });

  assert.deepEqual(releve.jauges.map((j) => j.pourcent), [75, 70]);
});

test("la bande et la ligne de statut disent exactement ce que /usage dit", () => {
  // /usage : « Current session 75% used · Resets 7:30pm » et
  //          « Current week (all models) 70% used · Resets Dec 25 at 4am ».
  const releve = readingFromCache({
    cachedUsageUtilization: {
      fetchedAtMs: Date.parse("2026-12-21T15:38:03Z"),
      utilization: {
        limits: [
          { kind: "session", percent: 75, percent_precise: 74.2, resets_at: "2026-12-21T18:30:00+00:00" },
          { kind: "weekly_all", percent: 70, percent_precise: 69.6, resets_at: "2026-12-25T03:00:00+00:00" },
          { kind: "weekly_scoped", percent: 0, percent_precise: 0, resets_at: "2026-12-25T03:00:00+00:00" },
        ],
      },
    },
  });

  const vue = bande(releve, new Date("2026-12-21T15:39:00Z"), { warning: 75, critical: 90 });

  assert.deepEqual(
    vue.jauges.map((j) => [j.titre, j.texte, j.utilise, j.remise]),
    [
      ["Fenêtre 5 h", "75 % utilisés", 75, "19:30"],
      ["Semaine", "70 % utilisés", 70, "25/12"],
    ],
  );
  assert.equal(
    ligneDeStatut(vue),
    "Fenêtre 5 h 75 % utilisés (19:30) · Semaine 70 % utilisés (25/12)",
  );
});

test("sans relevé, la bande le dit plutôt que d'inventer des jauges", () => {
  const vue = bande(null, new Date("2026-12-21T12:00:00Z"), null);

  assert.deepEqual(vue.jauges, []);
  assert.equal(vue.age, null);
});

test("les seuils se lisent dans le cache quand Claude les publie", () => {
  assert.deepEqual(
    seuilsDuCache({ cachedUsageUtilization: { utilization: { meter: { warning: 60, critical: 80 } } } }),
    { warning: 60, critical: 80 },
  );
  assert.equal(seuilsDuCache({}), null);
});

test("la ligne de statut tient les deux jauges sur un rang", () => {
  const vue = {
    jauges: [
      { titre: "Session", texte: "21 %", remise: "1 h" },
      { titre: "Semaine", texte: "91 %", remise: "3 j" },
    ],
    age: null,
  };

  assert.equal(ligneDeStatut(vue), "Session 21 % (1 h) · Semaine 91 % (3 j)");
});

test("sans jauge, la ligne de statut reste vide plutôt que bavarde", () => {
  assert.equal(ligneDeStatut({ jauges: [], age: null }), "");
});

test("une jauge dont la fenêtre s'est déjà remise à zéro n'affiche plus son chiffre", () => {
  // Le cache garde le pourcentage d'avant la remise à zéro : l'afficher tel
  // quel ferait hurler « Session 100 % » alors que le compteur est reparti.
  const releve = {
    at: Date.parse("2026-12-21T14:00:00Z"),
    jauges: [
      { cle: "session", titre: "Session", pourcent: 100, remiseA: "2026-12-21T13:30:00+00:00" },
      { cle: "semaine", titre: "Semaine", pourcent: 60.6, remiseA: "2026-12-25T03:00:00+00:00" },
    ],
  };

  const vue = bande(releve, new Date("2026-12-21T14:05:00Z"), { warning: 75, critical: 90 });

  // `utilise: null` : on ne peint pas de barre pour une fenêtre qui vient de
  // repartir à neuf et dont on ne connaît pas encore le nouveau chiffre.
  assert.deepEqual(vue.jauges[0], {
    cle: "session",
    titre: "Session",
    utilise: null,
    texte: "—",
    remise: null,
    severite: "normale",
    perimee: true,
  });
  assert.equal(vue.jauges[1].texte, "61 % utilisés");
  assert.equal(vue.jauges[1].perimee, false);
});

test("un nombre de tokens se dit court", () => {
  assert.equal(compact(0), "0");
  assert.equal(compact(894), "894");
  assert.equal(compact(15_500), "15,5k");
  assert.equal(compact(133_200), "133,2k");
  assert.equal(compact(1_250_000), "1,3M");
});

test("le status line rapporte aussi le modèle et les tokens du tour", () => {
  const releve = readingFromStatusline(
    {
      rate_limits: { five_hour: { used_percentage: 23.5, resets_at: 1738425600 } },
      model: { id: "claude-opus-5-5", display_name: "Opus" },
      context_window: { total_input_tokens: 133_200, total_output_tokens: 894 },
    },
    1738420000000,
  );

  assert.deepEqual(releve.session, { modele: "Opus", entree: 133_200, sortie: 894 });
});

test("le cache ne sait rien du tour en cours", () => {
  const releve = readingFromCache({
    cachedUsageUtilization: {
      fetchedAtMs: 1,
      utilization: { limits: [{ kind: "session", percent: 10, resets_at: "2030-01-01T00:00:00Z" }] },
    },
  });

  assert.equal(releve.session, null);
});

test("la bande met le tour en cours en une ligne, ou rien", () => {
  const avec = bande(
    {
      at: Date.parse("2026-12-21T12:00:00Z"),
      jauges: [],
      session: { modele: "Opus", entree: 133_200, sortie: 894 },
    },
    new Date("2026-12-21T12:00:00Z"),
    null,
  );
  assert.deepEqual(avec.session, { modele: "Opus", tokens: "133,2k entrants · 894 sortants" });

  const sans = bande(
    { at: Date.parse("2026-12-21T12:00:00Z"), jauges: [], session: null },
    new Date("2026-12-21T12:00:00Z"),
    null,
  );
  assert.equal(sans.session, null);
});
