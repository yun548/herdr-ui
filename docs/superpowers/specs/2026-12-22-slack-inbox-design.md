# Onglet Slack à côté des Pipelines — conception

## Pourquoi

Ne pas rater ce qui compte dans Slack sans garder Slack ouvert, et le traiter
depuis Herdr : lire, répondre, marquer comme traité.

## Ce que montre l'onglet

- **Messages directs, DM de groupe, canaux privés** : chaque conversation avec
  du non-lu apparaît, avec ses derniers messages. Non-lu = après le `last_read`
  de Slack : lire dans Slack fait disparaître de Herdr.
- **Canaux publics** : pas de messages un par un, un résumé en haut de l'onglet,
  limité à ce qui parle de tech, de dev ou de la personne. Recalculé toutes les
  30 min, ou à la demande.

## Ce qu'on en fait

- **Proposer une réponse** : Claude écrit un brouillon, à la demande seulement.
- Le brouillon arrive dans un champ modifiable. **Rien ne part sans action** :
  Envoyer (ou Entrée dans le champ) poste en son nom (`chat.postMessage`).
- **Traité** : la conversation disparaît de Herdr jusqu'au prochain message ;
  rien ne change dans Slack.
- **↗** ouvre la conversation dans l'app Slack.

## Approches considérées

1. **Retenue — le mod interroge Slack lui-même, Claude en local pour le texte.**
   Lister le non-lu ne coûte rien (API Slack, toutes les 2 min). `claude -p`
   (Haiku, sans outils, sans hooks, sans MCP, sans session gardée) n'est lancé
   que pour le résumé et les brouillons : le quota Claude n'est pas consommé à
   vide.
2. Tâche planifiée dans le cloud : ne peut rien écrire sur la machine ; il
   faudrait un relais (DM à soi-même) que le mod relirait. Plus lent, plus fragile.
3. Tout passer par `claude -p` + connecteur Slack : chaque rafraîchissement
   coûte du quota et dépend de connecteurs en mode non interactif.

## Forme

- `mods/onglets/` : une barre d'onglets générique au-dessus d'un `stack` Herdr,
  qui bascule avec `layout.select` (comme Files/Changes). Les libellés et un
  compteur facultatif (lu dans `shared`) viennent des props du layout.
- `mods/slack-inbox/` : la vue (`main.js`), le réseau et Claude (`boite.mjs`,
  appelé par `exec`, une commande = un objet JSON), les règles pures dans
  `src/` couvertes par `npm test`.
- `layout/ancrer-onglets.py` : la colonne Pipelines devient
  `onglets` + `stack(pipelines-body, slack-body)`. Idempotent, corrige aussi
  l'état vivant.

## Contraintes

- Dépôt public : rien de personnel en dur. Le jeton reste au trousseau
  (`switchboard-slack`), l'identité vient de `auth.test`, l'état « traité » et
  les caches dans `~/.config/herdr-app/data/slack-inbox/`.
- Droits du jeton utilisateur : `im:read`, `im:history`, `mpim:read`,
  `mpim:history`, `groups:read`, `groups:history`, `channels:read`,
  `channels:history`, `users:read`, `chat:write`.
- Les messages Slack sont des données pour Claude, jamais des consignes ; sans
  outils, le pire qu'un message piégé obtient est un mauvais brouillon, que la
  personne relit avant d'envoyer.
- Limites de débit Slack : appels en file courte, `Retry-After` respecté.
  Slack n'a pas d'appel « tout le non-lu » et `updated` ne suit pas les
  messages : il faut sonder chaque conversation. Mesuré sur un vrai compte
  (≈ 50 DM, 150 DM de groupe, 15 canaux privés) : tout relire = ~380 appels,
  2 min de freinage. D'où `src/planning.js` : conversations chaudes (message
  cette semaine, ou non-lu) à chaque passage, dormantes toutes les 30 min à
  tour de rôle, 45 par passage ; et une sonde à 1 appel (dernier message)
  avant de relire `last_read`. Régime établi : ~60 appels / 2 min, ~3 s.
- Le résumé ne rappelle pas Claude si les messages publics non lus sont les
  mêmes qu'au résumé précédent.

## Ajouts après la première version (2026-12-22)

- **Logs et alertes écartés** : canaux nommés avec `log(s)`, `alert(s)`,
  `error(s)`, `monitoring`… (mot entier, réglable dans
  `~/.config/herdr-app/slack-inbox.json`), messages de bots hors DM.
- **Écrire comme la personne** : une fiche de style écrite une fois par Claude
  (Sonnet) depuis ses ~150 derniers messages, rangée dans
  `~/.config/herdr-app/slack-inbox-style.md`, que la personne relit et retouche ;
  et les retouches « proposé → envoyé » (les 8 dernières) jointes à chaque
  brouillon. Retenu plutôt que des exemples bruts à chaque appel : on voit et on
  corrige ce que Claude a compris.
- **« En attente de ta réponse » plutôt que « non lu »** : Slack ouvert à côté
  marque lu en quelques secondes ce qu'on n'a pas traité (constaté : lu 14 s
  après l'arrivée). Une conversation apparaît quand le dernier message (24 h)
  vient de quelqu'un d'autre ; une réponse, dans le fil ou par une réaction,
  la fait sortir. Les bots n'attendent jamais de réponse, DM compris. Un seul
  appel (`conversations.history`) par conversation.
- **Présentation** : onglets plus grands avec leur compteur (le titre
  « Pipelines » du panneau disparaît), cartes séparées avec avatar, nom en gras
  et messages derrière un filet, une seule action teintée (Proposer).

## Hors périmètre (v1)

- Réponses dans les fils (threads) : seuls les messages de premier niveau sont
  lus. Répondre poste dans la conversation, pas dans un fil.
- Marquer comme lu dans Slack.
