/**
 * Libellés de temps du panneau : l'âge d'un pipeline, la fraîcheur de la lecture.
 * Purs : `now` est passé, jamais lu ici.
 */

/**
 * L'âge d'un pipeline depuis sa dernière évolution : « à l'instant », « 4 min »,
 * « 2 h », « 3 j ». Un pipeline qui attend un clic ou une heure n'a pas d'âge
 * qui compte : « à déclencher ». Sans date lisible, chaîne vide.
 *
 * @param {string} status
 * @param {string | undefined} updatedAt ISO 8601
 * @param {Date} now
 * @returns {string}
 */
export function ageLabel(status, updatedAt, now) {
  if (status === 'manual' || status === 'scheduled') return 'à déclencher';
  const t = Date.parse(updatedAt ?? '');
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, Math.floor((now.getTime() - t) / 1000));
  if (s < 60) return "à l'instant";
  const min = Math.floor(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  return `${Math.floor(h / 24)} j`;
}

/**
 * « lu il y a 20 s » : la fraîcheur de la dernière lecture réussie. Chaîne vide
 * tant qu'il n'y en a pas eu.
 *
 * @param {Date | null} vuA
 * @param {Date} now
 * @returns {string}
 */
export function luIlYA(vuA, now) {
  if (!vuA) return '';
  const s = Math.max(0, Math.floor((now.getTime() - vuA.getTime()) / 1000));
  if (s < 5) return "lu à l'instant";
  if (s < 60) return `lu il y a ${s} s`;
  const min = Math.floor(s / 60);
  if (min < 60) return `lu il y a ${min} min`;
  return `lu il y a ${Math.floor(min / 60)} h`;
}
