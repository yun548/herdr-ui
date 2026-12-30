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
  cible,
  lienMessage,
  lisPropositions,
  promptAgent,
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

test("lisPropositions : le JSON de <propositions>, guillemets et deux-points retirés", () => {
  const sortie = `<analyse>Une annonce.</analyse>
<propositions>{"lecture":"Paul annonce la MEP.","reactions":[{"nom":":tada:","emoji":"🎉"},{"nom":"pas un nom !","emoji":"x"}],
"reponses":["« gg bg »",""],"message":""}</propositions>`;
  const p = lisPropositions(sortie);
  assert.equal(p.lecture, "Paul annonce la MEP.");
  assert.deepEqual(p.reactions, [{ nom: "tada", emoji: "🎉" }]);
  assert.deepEqual(p.reponses, ["gg bg"]);
  assert.deepEqual(p.actions, []);
});

test("lisPropositions : une action garde son dépôt seulement s'il est connu, et seulement pour code ou recherche", () => {
  const actions = [
    { genre: "code", libelle: "Corriger", consigne: "Corrige le filtre", depot: "LokkiApp", message: "Je regarde" },
    { genre: "code", consigne: "Ailleurs", depot: "inconnu" },
    { genre: "ticket", consigne: "Un ticket", depot: "LokkiApp" },
    { genre: "deployer", consigne: "Pas un genre" },
    { genre: "recherche", libelle: "Sans consigne" },
  ];
  const p = lisPropositions(`<propositions>${JSON.stringify({ lecture: "x", actions })}</propositions>`, ["LokkiApp"]);
  assert.deepEqual(p.actions.map((a) => [a.genre, a.depot]), [["code", "LokkiApp"], ["code", null], ["ticket", null]]);
  assert.equal(p.actions[0].message, "Je regarde");
  assert.ok(p.actions[1].libelle, "un libellé par défaut");
});

test("lisPropositions : sans balise, ou sans rien d'utilisable, rien", () => {
  assert.equal(lisPropositions('Mon analyse.\n{"message":"Oui"}'), null);
  assert.equal(lisPropositions("<propositions>pas du json</propositions>"), null);
  assert.equal(lisPropositions('<propositions>{"lecture":"rien"}</propositions>'), null);
  // L'analyse autour des balises ne part jamais dans un texte.
  assert.equal(lisPropositions('<analyse>secret</analyse><propositions>{"message":"Oui"}</propositions>').message, "Oui");
});

test("promptAgent : la consigne, la fin selon le genre, la conversation et son lien", () => {
  const conv = { titre: "Paul", messages: [{ ts: "1798620000", auteur: "Paul", texte: "le filtre rame" }] };
  const p = promptAgent({ genre: "code", consigne: "Corrige le filtre catégorie." }, conv, "https://x.slack.com/archives/D1/p1");
  assert.match(p, /^Demande reçue sur Slack \(Paul\) : https:\/\/x\.slack\.com/);
  assert.match(p, /Corrige le filtre catégorie\./);
  assert.match(p, /sur une branche à toi/);
  assert.match(p, /Ne poste rien sur Slack/);
  assert.match(p, /Paul : le filtre rame/);
  assert.match(promptAgent({ genre: "comptoir", consigne: "x" }, conv), /Comptoir des demandes/);
});

test("lienMessage : l'adresse d'un message dans l'espace Slack", () => {
  assert.equal(lienMessage("https://x.slack.com/", "C1", "1798620730.660609"), "https://x.slack.com/archives/C1/p1798620730660609");
  assert.equal(lienMessage("https://x.slack.com", "C1", "1.2"), "https://x.slack.com/archives/C1/p12");
  assert.equal(lienMessage(null, "C1", "1"), "");
});

test("cible : le dernier message des autres, pas le mien ni un événement", () => {
  const m = [{ ts: "1", user: "U1" }, { ts: "2", user: "U1", subtype: "channel_join" }, { ts: "3", user: "MOI" }];
  assert.equal(cible(m, "MOI"), "1");
  assert.equal(cible([{ ts: "3", user: "MOI" }], "MOI"), null);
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

test("promptBrouillon : messages horodatés, les miens signalés, analyse avant les propositions", () => {
  const conv = { titre: "Pag", messages: [] };
  const p = promptBrouillon(conv, [{ ts: "1798536420.3", auteur: "Paul", texte: "vous avez un modèle ?" }], moi);
  assert.match(p, /\[\d\d\/\d\d \d\d:\d\d\] Paul : vous avez un modèle \?/);
  assert.match(p, new RegExp(`signés ${moi.nom} sont les siens`));
  assert.match(p, /<analyse>/);
  assert.match(p, /ce que la conversation a déjà établi/);
  assert.ok(p.indexOf("<analyse>") < p.lastIndexOf("<propositions>"));
});

test("promptBrouillon : les dépôts connus et le choix réaction / réponse / action", () => {
  const conv = { titre: "Pag", messages: [] };
  const p = promptBrouillon(conv, [], moi, { depots: ["LokkiApp", "strapi"] });
  assert.match(p, /dépôts de code de Jo : LokkiApp, strapi/);
  assert.match(p, /réactions emoji/);
  assert.match(p, /comptoir :/);
  assert.ok(p.indexOf("</conversation>") < p.indexOf("Ce que tu proposes dépend"));
});
