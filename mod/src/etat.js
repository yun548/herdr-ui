/**
 * États « LED » des pipelines : ce que la ligne montre et ce que l'onglet résume.
 * Pur, sans Herdr.
 */

/** @typedef {'blocked'|'working'|'done'|'idle'} Etat */

/** Du plus urgent au plus calme. */
const ORDRE = ['blocked', 'working', 'done', 'idle'];

/**
 * Le statut GitLab d'un pipeline, ramené à un état de LED.
 * failed → blocked ; running/pending/created… → working ; success → done ;
 * le reste (canceled, skipped, manual, scheduled…) → idle.
 *
 * @param {string} status
 * @returns {Etat}
 */
export function etatLed(status) {
  if (status === 'failed') return 'blocked';
  if (status === 'success') return 'done';
  if (
    status === 'running' ||
    status === 'pending' ||
    status === 'created' ||
    status === 'preparing' ||
    status === 'waiting_for_resource'
  ) {
    return 'working';
  }
  return 'idle';
}

/**
 * Le pire état des lignes visibles (blocked > working > done > idle), `null`
 * sans ligne : l'onglet n'a alors rien à dire.
 *
 * @param {readonly { pipeline: { status: string } }[]} rows
 * @returns {Etat | null}
 */
export function pireEtat(rows) {
  let pire = null;
  for (const r of rows) {
    const e = etatLed(r.pipeline.status);
    if (pire === null || ORDRE.indexOf(e) < ORDRE.indexOf(pire)) pire = e;
  }
  return pire;
}
