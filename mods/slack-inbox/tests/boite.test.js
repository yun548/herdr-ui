import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MOTIFS_IGNORES,
  enAttente,
  ajouteCorrection,
  mesMessages,
  promptStyle,
  aTraiter,
  humains,
  ignore,
  conversation,
  lisBrouillon,
  lisResume,
  lisible,
  nonLus,
  promptBrouillon,
  promptResume,
  pourBrouillon,
  quand,
} from "../src/boite.js";

const noms = { U1: "Marie", U2: "Paul", MOI: "Jo" };
const moi = { id: "MOI", nom: "Jo" };

test("lisible : mentions, canaux, liens et entités deviennent du texte", () => {
  assert.equal(lisible("<@U1> tu peux voir ?", noms), "@Marie tu peux voir ?");
  assert.equal(lisible("<@U9|bob> salut", noms), "@bob salut");
  assert.equal(lisible("<@U9> salut", noms), "@quelqu'un salut");
  assert.equal(lisible("va dans <#C1|dev>", noms), "va dans #dev");
  assert.equal(lisible("<!here> réunion", noms), "@here réunion");
  assert.equal(lisible("<!subteam^S1|@devs> merci", noms), "@devs merci");
  assert.equal(lisible("voir <https://x.io/a|la MR>", noms), "voir la MR");
  assert.equal(lisible("voir <https://x.io/a>", noms), "voir https://x.io/a");
  assert.equal(lisible("a &lt; b &amp;&amp; c &gt; d", noms), "a < b && c > d");
  assert.equal(lisible(undefined, noms), "");
});

test("nonLus : après last_read, sans mes messages ni les événements", () => {
  const messages = [
    { ts: "100.1", user: "U1", text: "lu" },
    { ts: "200.1", user: "U1", text: "nouveau" },
    { ts: "300.1", user: "MOI", text: "ma réponse" },
    { ts: "400.1", user: "U2", subtype: "channel_join", text: "a rejoint" },
    { ts: "500.1", bot_id: "B1", subtype: "bot_message", text: "déploiement ok" },
  ];
  const r = nonLus(messages, "150.0", "MOI");
  assert.deepEqual(r.map((m) => m.ts), ["200.1", "500.1"]);
});

test("nonLus : du plus ancien au plus récent, quel que soit l'ordre reçu", () => {
  const r = nonLus([{ ts: "3", user: "U1" }, { ts: "2", user: "U1" }], "0", "MOI");
  assert.deepEqual(r.map((m) => m.ts), ["2", "3"]);
});

test("aTraiter : une conversation marquée traitée revient au message suivant", () => {
  const convs = [
    { canal: "D1", dernier: "200.1" },
    { canal: "D2", dernier: "300.1" },
  ];
  assert.deepEqual(aTraiter(convs, { D1: "200.1" }).map((c) => c.canal), ["D2"]);
  assert.deepEqual(aTraiter(convs, { D1: "100.0" }).map((c) => c.canal), ["D2", "D1"]);
});

test("conversation : titre selon le genre, messages lisibles, plus récent en dernier", () => {
  const msgs = [
    { ts: "200.1", user: "U1", text: "<@MOI> tu valides ?" },
    { ts: "210.1", user: "U1", text: "stp" },
  ];
  const dm = conversation({ id: "D1", is_im: true, user: "U1" }, msgs, noms);
  assert.equal(dm.titre, "Marie");
  assert.equal(dm.genre, "dm");
  assert.equal(dm.dernier, "210.1");
  assert.equal(dm.compte, 2);
  assert.deepEqual(dm.messages.map((m) => [m.auteur, m.texte]), [
    ["Marie", "@Jo tu valides ?"],
    ["Marie", "stp"],
  ]);

  const prive = conversation({ id: "G1", is_private: true, name: "team-paiement" }, msgs, noms);
  assert.equal(prive.titre, "🔒 #team-paiement");
  assert.equal(prive.genre, "prive");

  const groupe = conversation({ id: "M1", is_mpim: true, name: "mpdm-marie--paul--jo-1" }, msgs, noms, ["U1", "U2", "MOI"], "MOI");
  assert.equal(groupe.titre, "Marie, Paul");
  assert.equal(groupe.genre, "groupe");
});

test("conversation : un bot garde son nom", () => {
  const c = conversation({ id: "G1", is_private: true, name: "alertes" }, [
    { ts: "1", bot_id: "B1", username: "Sentry", text: "erreur" },
  ], noms);
  assert.equal(c.messages[0].auteur, "Sentry");
});

test("quand : l'heure aujourd'hui, « hier », sinon la date", () => {
  const maintenant = new Date("2026-12-22T15:00:00+01:00");
  const ts = (iso) => String(new Date(iso).getTime() / 1000);
  assert.equal(quand(ts("2026-12-22T10:42:00+01:00"), maintenant), "10:42");
  assert.equal(quand(ts("2026-12-21T09:05:00+01:00"), maintenant), "hier 09:05");
  assert.equal(quand(ts("2026-12-03T09:05:00+01:00"), maintenant), "03/12");
});

test("promptResume : canaux et messages présentés comme des données", () => {
  const p = promptResume(
    [{ nom: "dev", messages: [{ auteur: "Paul", texte: "migration Postgres jeudi" }] }],
    moi,
  );
  assert.match(p, /#dev/);
  assert.match(p, /Paul : migration Postgres jeudi/);
  assert.match(p, /Jo/);
  assert.match(p, /<messages>/);
});

test("promptResume : un message trop long est coupé", () => {
  const long = "x".repeat(5000);
  const p = promptResume([{ nom: "dev", messages: [{ auteur: "Paul", texte: long }] }], moi);
  assert.ok(p.length < 2000);
});

test("lisResume : JSON nu, en bloc de code, ou entouré de texte", () => {
  const attendu = [{ canal: "#dev", resume: "Migration jeudi", moi: false }];
  assert.deepEqual(lisResume('{"sujets":[{"canal":"#dev","resume":"Migration jeudi","moi":false}]}'), attendu);
  assert.deepEqual(lisResume('```json\n{"sujets":[{"canal":"dev","resume":"Migration jeudi"}]}\n```'), attendu);
  assert.deepEqual(lisResume('Voici :\n{"sujets":[{"canal":"#dev","resume":"Migration jeudi"}]}'), attendu);
});

test("lisResume : sujets vides ou invalides écartés, rien de lisible → liste vide", () => {
  assert.deepEqual(lisResume('{"sujets":[{"canal":"#dev"},{"resume":"x"}]}'), [{ canal: "", resume: "x", moi: false }]);
  assert.deepEqual(lisResume("pas de json"), []);
  assert.deepEqual(lisResume('{"autre":1}'), []);
});

test("promptBrouillon : la conversation en données, la langue suit la conversation", () => {
  const conv = conversation({ id: "D1", is_im: true, user: "U1" }, [
    { ts: "1", user: "U1", text: "tu valides la MR ?" },
  ], noms);
  const p = promptBrouillon(conv, [
    { auteur: "Jo", texte: "je regarde" },
    { auteur: "Marie", texte: "tu valides la MR ?" },
  ], moi);
  assert.match(p, /Marie : tu valides la MR \?/);
  assert.match(p, /Jo/);
  assert.match(p, /<conversation>/);
});

test("lisBrouillon : seul le contenu de <message> compte, guillemets et blocs de code retirés", () => {
  assert.equal(lisBrouillon('<message>  "Oui, je regarde avant midi."  </message>'), "Oui, je regarde avant midi.");
  assert.equal(lisBrouillon("<message>```\nOui\n```</message>"), "Oui");
  assert.equal(lisBrouillon("<message>« Oui »</message>"), "Oui");
  assert.equal(lisBrouillon("<message>ligne 1\nligne 2</message>"), "ligne 1\nligne 2");
});

test("lisBrouillon : le raisonnement autour de <message> ne part jamais dans le brouillon", () => {
  const sortie =
    "Paul vient de poster le dernier message : Rental Place on EKS. C'est une annonce, donc une réaction courte.\n<message>Yesss :stonks:</message>";
  assert.equal(lisBrouillon(sortie), "Yesss :stonks:");
  // Sans balise, rien : mieux vaut pas de brouillon qu'un brouillon qui contient l'analyse.
  assert.equal(lisBrouillon("C'est une annonce.\nYesss :stonks:"), "");
  assert.equal(lisBrouillon(""), "");
});

test("ignore : un canal de logs ou d'alertes, mot par mot dans le nom", () => {
  const motifs = MOTIFS_IGNORES;
  assert.equal(ignore("error_logs", motifs), true);
  assert.equal(ignore("error_logs_staging", motifs), true);
  assert.equal(ignore("logs-hyperline-webhook", motifs), true);
  assert.equal(ignore("posthog_error_tracking", motifs), true);
  assert.equal(ignore("alerts-prod", motifs), true);
  assert.equal(ignore("monitoring", motifs), true);
  assert.equal(ignore("dev", motifs), false);
  assert.equal(ignore("blog", motifs), false);
  assert.equal(ignore("catalogue", motifs), false);
  assert.equal(ignore("release-notes", motifs), false);
  assert.equal(ignore(undefined, motifs), false);
});

test("ignore : la liste se remplace par la config", () => {
  assert.equal(ignore("release-notes", ["notes"]), true);
  assert.equal(ignore("error_logs", ["notes"]), false);
});

test("humains : les messages de bots ne vont pas au résumé", () => {
  const r = humains([{ user: "U1", text: "a" }, { bot_id: "B1", text: "b" }, { subtype: "bot_message", text: "c" }]);
  assert.deepEqual(r.map((m) => m.text), ["a"]);
});

test("mesMessages : mes textes, sans événements, liens seuls ni messages vides", () => {
  const r = mesMessages([
    { user: "MOI", text: "je regarde ça" },
    { user: "U1", text: "pas moi" },
    { user: "MOI", subtype: "channel_join", text: "a rejoint" },
    { user: "MOI", text: "<https://x.io/a>" },
    { user: "MOI", text: " " },
    { user: "MOI", text: "ok <@U1> merci !" },
  ], "MOI", { U1: "Marie" });
  assert.deepEqual(r, ["je regarde ça", "ok @Marie merci !"]);
});

test("promptStyle : mes messages en données, et ce qu'on attend de la fiche", () => {
  const p = promptStyle(["je regarde ça", "ok merci !"], moi);
  assert.match(p, /<messages>/);
  assert.match(p, /- je regarde ça/);
  assert.match(p, /Jo/);
});

test("promptBrouillon : la fiche de style et mes corrections passent quand on les a", () => {
  const conv = conversation({ id: "D1", is_im: true, user: "U1" }, [{ ts: "1", user: "U1", text: "dispo ?" }], noms);
  const sans = promptBrouillon(conv, conv.messages, moi);
  assert.doesNotMatch(sans, /<fiche_de_style>/);
  const avec = promptBrouillon(conv, conv.messages, moi, {
    style: "Tutoie, phrases courtes.",
    corrections: [{ propose: "Bonjour, je suis disponible.", envoye: "yes dispo" }],
  });
  assert.match(avec, /<fiche_de_style>\nTutoie, phrases courtes\.\n<\/fiche_de_style>/);
  assert.match(avec, /Bonjour, je suis disponible\./);
  assert.match(avec, /yes dispo/);
});

test("ajouteCorrection : garde les vraies retouches, les plus récentes, en nombre borné", () => {
  let l = [];
  l = ajouteCorrection(l, "Oui je regarde.", "Oui je regarde.", 1);
  assert.equal(l.length, 0);
  l = ajouteCorrection(l, "", "tapé à la main", 1);
  assert.equal(l.length, 0);
  l = ajouteCorrection(l, "Bonjour, oui.", "yes", 1);
  assert.deepEqual(l, [{ propose: "Bonjour, oui.", envoye: "yes", at: 1 }]);
  for (let i = 0; i < 30; i++) l = ajouteCorrection(l, `p${i}`, `e${i}`, i, 20);
  assert.equal(l.length, 20);
  assert.equal(l.at(-1).envoye, "e29");
});

test("enAttente : ce que les autres ont écrit après mon dernier message", () => {
  const m = [
    { ts: "100", user: "U1", text: "salut" },
    { ts: "200", user: "MOI", text: "yo" },
    { ts: "300", user: "U1", text: "tu valides ?" },
    { ts: "400", user: "U1", text: "stp" },
  ];
  assert.deepEqual(enAttente(m, "MOI", 0).map((x) => x.ts), ["300", "400"]);
});

test("enAttente : rien si j'ai eu le dernier mot, quel que soit l'ordre reçu", () => {
  const m = [{ ts: "300", user: "MOI" }, { ts: "100", user: "U1" }];
  assert.deepEqual(enAttente(m, "MOI", 0), []);
});

test("enAttente : seulement dans la fenêtre", () => {
  const m = [{ ts: "100", user: "U1" }, { ts: "300", user: "U1" }];
  assert.deepEqual(enAttente(m, "MOI", 200).map((x) => x.ts), ["300"]);
});

test("enAttente : une réponse dans le fil ou une réaction de ma part vaut réponse", () => {
  const fil = [{ ts: "100", user: "U1" }, { ts: "200", user: "U1", reply_users: ["U2", "MOI"] }, { ts: "300", user: "U1" }];
  assert.deepEqual(enAttente(fil, "MOI", 0).map((x) => x.ts), ["300"]);
  const reaction = [{ ts: "100", user: "U1" }, { ts: "200", user: "U1", reactions: [{ name: "+1", users: ["MOI"] }] }];
  assert.deepEqual(enAttente(reaction, "MOI", 0), []);
});

test("enAttente : sans événements, et sans bots quand demandé", () => {
  const m = [
    { ts: "100", user: "U1", subtype: "channel_join" },
    { ts: "200", bot_id: "B1", subtype: "bot_message", text: "alerte" },
    { ts: "300", user: "U1", text: "vrai" },
  ];
  assert.deepEqual(enAttente(m, "MOI", 0).map((x) => x.ts), ["200", "300"]);
  assert.deepEqual(enAttente(m, "MOI", 0, { sansBots: true }).map((x) => x.ts), ["300"]);
});

test("lisible : gras, italique, barré et code Slack sans leurs marques", () => {
  assert.equal(lisible("*Contexte :* on envoie le `your order`", {}), "Contexte : on envoie le your order");
  assert.equal(lisible("documents (_contrat, état des lieux_)", {}), "documents (contrat, état des lieux)");
  assert.equal(lisible("~ancien~ nouveau", {}), "ancien nouveau");
  assert.equal(lisible("2*3*4 et snake_case_nom", {}), "2*3*4 et snake_case_nom");
});

test("promptBrouillon : les règles passent après la conversation (jamais de reprise, pas de relance)", () => {
  const conv = conversation({ id: "D1", is_im: true, user: "U1" }, [{ ts: "1", user: "U1", text: "dispo ?" }], noms);
  const p = promptBrouillon(conv, conv.messages, moi, { style: "T'en penses quoi ?" });
  assert.ok(p.indexOf("</conversation>") < p.indexOf("Ne reprends jamais rien du message"));
  assert.match(p, /force de proposition/);
  assert.match(p, /Une annonce, une bonne nouvelle/);
});

test("pourBrouillon : un message renvoyé d'un fil dans le canal est le dernier message, les événements non", () => {
  // conversations.history : du plus récent au plus ancien.
  const h = [
    { ts: "3", user: "U2", subtype: "channel_join", text: "a rejoint" },
    { ts: "2", user: "U2", subtype: "thread_broadcast", thread_ts: "1", text: "RP sur EKS :stonks:" },
    { ts: "1.5", bot_id: "B1", subtype: "bot_message", text: "bip boup" },
    { ts: "1", user: "U1", text: "docs avant le paiement ?" },
  ];
  assert.deepEqual(pourBrouillon(h).map((m) => m.ts), ["1", "1.5", "2"]);
});

test("mesMessages : mes messages renvoyés d'un fil comptent pour la fiche", () => {
  const t = mesMessages([{ user: "U0", subtype: "thread_broadcast", text: "Top" }, { user: "U0", subtype: "channel_join", text: "a rejoint" }], "U0");
  assert.deepEqual(t, ["Top"]);
});
