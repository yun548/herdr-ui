/**
 * Les limites d'usage Claude Code, réduites à ce qu'une bande de sidebar montre.
 * Rien ici ne connaît Herdr ni le disque : tout entre en argument.
 */

/** Les deux fenêtres qu'on affiche, dans l'ordre, et leur nom à l'écran. */
export const FENETRES = [
  { cle: "session", kind: "session", fenetre: "five_hour", titre: "Fenêtre 5 h" },
  { cle: "semaine", kind: "weekly_all", fenetre: "seven_day", titre: "Semaine" },
];

/**
 * Relevé depuis le cache de `~/.claude.json` (objet déjà analysé).
 * C'est la source de repli : elle ne se rafraîchit que quand Claude Code
 * va chercher `/usage`, donc elle peut avoir plusieurs heures.
 */
export function readingFromCache(cache) {
  const bloc = cache?.cachedUsageUtilization;
  const limites = bloc?.utilization?.limits;
  if (!bloc || !Array.isArray(limites)) return null;

  const jauges = [];
  for (const { cle, kind, titre } of FENETRES) {
    const limite = limites.find((l) => l?.kind === kind);
    if (!limite) continue;
    jauges.push({
      cle,
      titre,
      pourcent: limite.percent_precise ?? limite.percent,
      remiseA: limite.resets_at,
    });
  }

  return { at: bloc.fetchedAtMs, jauges, session: null };
}

/**
 * Relevé depuis la charge utile qu'un status line Claude Code reçoit sur son
 * entrée standard. C'est la source fraîche : elle est recalculée à chaque tour.
 * `rate_limits` n'arrive qu'après le premier appel d'API de la session, et
 * chaque fenêtre disparaît une fois sa remise à zéro passée.
 */
export function readingFromStatusline(charge, atMs) {
  const limites = charge?.rate_limits;
  if (!limites) return null;

  const jauges = [];
  for (const { cle, fenetre, titre } of FENETRES) {
    const limite = limites[fenetre];
    if (!limite || typeof limite.used_percentage !== "number") continue;
    jauges.push({
      cle,
      titre,
      pourcent: limite.used_percentage,
      // `resets_at` est en secondes epoch ici, en ISO dans le cache : on
      // normalise sur l'ISO pour que la suite n'ait qu'une forme à connaître.
      remiseA: new Date(limite.resets_at * 1000).toISOString(),
    });
  }

  const modele = charge.model?.display_name ?? null;
  const fenetre = charge.context_window;
  const session = modele
    ? {
        modele,
        entree: fenetre?.total_input_tokens ?? 0,
        sortie: fenetre?.total_output_tokens ?? 0,
      }
    : null;

  return jauges.length > 0 ? { at: atMs, jauges, session } : null;
}

/** Un nombre de tokens, assez court pour une colonne de sidebar. */
export function compact(n) {
  const court = (valeur, suffixe) =>
    `${(Math.round(valeur * 10) / 10).toString().replace(".", ",")}${suffixe}`;
  if (n >= 1_000_000) return court(n / 1_000_000, "M");
  if (n >= 1_000) return court(n / 1_000, "k");
  return String(n);
}

const MINUTE = 60 * 1000;
const HEURE = 60 * MINUTE;
const JOUR = 24 * HEURE;

/** Au-delà, un relevé n'est plus « maintenant » et le dit. */
const PEREMPTION_MS = 10 * MINUTE;

/** Les seuils que Claude publie dans `meter`, quand il ne les publie pas. */
const SEUILS_PAR_DEFAUT = { warning: 75, critical: 90 };

/** Une durée en toutes lettres, au grain le plus large qui reste juste. */
export function duree(ms) {
  if (ms >= JOUR) return `${Math.floor(ms / JOUR)} j`;
  if (ms >= HEURE) return `${Math.floor(ms / HEURE)} h`;
  if (ms >= MINUTE) return `${Math.floor(ms / MINUTE)} min`;
  return "moins d'1 min";
}

const deuxChiffres = (n) => String(n).padStart(2, "0");

/**
 * Quand la fenêtre repart : l'heure si c'est aujourd'hui, la date sinon.
 * Rien si la remise à zéro est déjà passée — le relevé ne vaut alors plus rien.
 *
 * Tout se lit dans le fuseau de la machine : c'est l'heure que la personne a sous
 * les yeux. Les tests fixent TZ pour rester reproductibles.
 */
export function etiquetteRemise(remiseA, maintenant) {
  const quand = new Date(Date.parse(remiseA));
  if (!(quand.getTime() > maintenant.getTime())) return null;

  const memeJour =
    quand.getFullYear() === maintenant.getFullYear() &&
    quand.getMonth() === maintenant.getMonth() &&
    quand.getDate() === maintenant.getDate();

  return memeJour
    ? `${deuxChiffres(quand.getHours())}:${deuxChiffres(quand.getMinutes())}`
    : `${deuxChiffres(quand.getDate())}/${deuxChiffres(quand.getMonth() + 1)}`;
}

/** L'âge d'un relevé, sauf s'il est encore frais. */
export function etiquetteAge(atMs, maintenant) {
  const age = maintenant.getTime() - atMs;
  return age > PEREMPTION_MS ? `il y a ${duree(age)}` : null;
}

/** Où en est une jauge : normale, alerte, critique. */
export function severite(pourcent, seuils) {
  const { warning, critical } = seuils ?? SEUILS_PAR_DEFAUT;
  if (pourcent >= critical) return "critique";
  if (pourcent >= warning) return "alerte";
  return "normale";
}

/** Entre deux relevés, celui qui a été pris le plus récemment. */
export function plusFrais(a, b) {
  if (!a) return b ?? null;
  if (!b) return a;
  return b.at > a.at ? b : a;
}

/** Les seuils d'alerte que Claude publie avec son cache, s'il les publie. */
export function seuilsDuCache(cache) {
  return cache?.cachedUsageUtilization?.utilization?.meter ?? null;
}

/**
 * Le relevé mis en forme pour la bande : une ligne par fenêtre, plus l'âge du
 * relevé quand il n'est plus frais. Sans relevé, une bande vide — on ne peint
 * jamais un chiffre qu'on n'a pas.
 */
export function bande(releve, maintenant, seuils) {
  if (!releve) return { jauges: [], age: null, session: null };

  return {
    jauges: releve.jauges.map((j) => {
      const remise = etiquetteRemise(j.remiseA, maintenant);
      // Fenêtre déjà repartie : le relevé garde le pourcentage d'avant la
      // remise à zéro. L'afficher dirait « plus que 0 % » d'un compteur qui
      // vient de revenir à neuf — on préfère ne rien affirmer.
      const perimee = remise === null;
      // Ce qui reste, pas ce qui est pris : c'est la question qu'on se pose en
      // jetant un œil à la bande.
      const restant = Math.round((100 - j.pourcent) * 10) / 10;
      return {
        cle: j.cle,
        titre: j.titre,
        restant: perimee ? null : restant,
        texte: perimee ? "—" : `${Math.round(restant)} % restants`,
        remise,
        severite: perimee ? "normale" : severite(j.pourcent, seuils),
        perimee,
      };
    }),
    age: etiquetteAge(releve.at, maintenant),
    session: releve.session
      ? {
          modele: releve.session.modele,
          tokens: `${compact(releve.session.entree)} entrants · ${compact(releve.session.sortie)} sortants`,
        }
      : null,
  };
}

/**
 * La même bande, en une ligne de texte : ce que le status line de Claude Code
 * affiche dans le terminal pendant qu'il alimente la bande de Herdr.
 */
export function ligneDeStatut(vue) {
  return vue.jauges
    .map((j) => (j.remise ? `${j.titre} ${j.texte} (${j.remise})` : `${j.titre} ${j.texte}`))
    .join(" · ");
}
