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
      // `percent` est le chiffre que /usage affiche ; `percent_precise` arrondi
      // peut tomber un point en dessous (74.2 → 74 quand /usage dit 75).
      pourcent: limite.percent ?? limite.percent_precise,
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

/**
 * Deux remises à moins de ça l'une de l'autre désignent la même fenêtre : les
 * deux sources n'écrivent pas l'heure pareil, et rien ne garantit la seconde.
 */
const MEME_FENETRE_MS = 5 * MINUTE;

function fusionneJauge(a, b) {
  if (!a) return b;
  if (!b) return a;
  const ecart = Date.parse(b.remiseA) - Date.parse(a.remiseA);
  if (Math.abs(ecart) <= MEME_FENETRE_MS) return b.pourcent > a.pourcent ? b : a;
  return ecart > 0 ? b : a;
}

/**
 * Deux relevés réunis fenêtre par fenêtre.
 *
 * Plusieurs sessions Claude Code écrivent le même relevé, et chacune ne connaît
 * que le chiffre de son dernier appel d'API : une session inactive qui redessine
 * son status line réécrit un vieux chiffre à l'heure du moment. L'heure d'écriture
 * ne dit donc pas qui a raison. Ce qui le dit : dans une même fenêtre, l'usage
 * ne fait que monter ; et une fenêtre qui repart plus tard est plus récente.
 */
export function fusionne(a, b) {
  if (!a) return b ?? null;
  if (!b) return a;

  const jauges = [];
  for (const { cle } of FENETRES) {
    const j = fusionneJauge(
      a.jauges.find((x) => x.cle === cle),
      b.jauges.find((x) => x.cle === cle),
    );
    if (j) jauges.push(j);
  }

  const recent = b.at >= a.at ? b : a;
  return { at: Math.max(a.at, b.at), jauges, session: recent.session ?? null };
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
      // remise à zéro. L'afficher prêterait au compteur un chiffre qu'il n'a
      // plus — on préfère ne rien affirmer.
      const perimee = remise === null;
      // Ce qui est consommé, comme /usage : la bande doit dire le même chiffre
      // que Claude Code, sans calcul à faire pour comparer.
      return {
        cle: j.cle,
        titre: j.titre,
        utilise: perimee ? null : j.pourcent,
        texte: perimee ? "—" : `${Math.round(j.pourcent)} % utilisés`,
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
