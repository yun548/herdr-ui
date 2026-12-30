/**
 * OAuth Notion (intégration publique) : les règles pures, sans réseau ni
 * trousseau. releve.mjs s'en sert pour `connecter` et pour `etat`.
 */

export const PORT = 8723;
export const CHEMIN_CALLBACK = "/notion/callback";
export const REDIRECT_URI = `http://localhost:${PORT}${CHEMIN_CALLBACK}`;
export const AUTORISE_URL = "https://api.notion.com/v1/oauth/authorize";
export const TOKEN_URL = "https://api.notion.com/v1/oauth/token";
/** On rafraîchit un peu avant l'échéance. */
export const MARGE_MS = 60_000;

/** L'URL ouverte dans le navigateur. */
export function urlAutorisation(clientId, state) {
  const p = new URLSearchParams({ client_id: clientId, response_type: "code", owner: "user", redirect_uri: REDIRECT_URI, state });
  return `${AUTORISE_URL}?${p.toString()}`;
}

/** L'en-tête `Authorization` des appels au point /oauth/token. */
export const enteteBasic = (clientId, secret) => `Basic ${Buffer.from(`${clientId}:${secret}`).toString("base64")}`;

export const corpsEchange = (code) => ({ grant_type: "authorization_code", code, redirect_uri: REDIRECT_URI });
export const corpsRafraichi = (refreshToken) => ({ grant_type: "refresh_token", refresh_token: refreshToken });

/**
 * La réponse du point /oauth/token → l'enregistrement rangé dans le trousseau.
 * Le refresh_token tourne : à défaut d'un nouveau, on garde l'ancien.
 */
export function enregistrement(reponse, maintenant, ancien = null) {
  if (!reponse?.access_token) return null;
  const duree = Number(reponse.expires_in);
  return {
    access_token: reponse.access_token,
    refresh_token: reponse.refresh_token ?? ancien?.refresh_token ?? null,
    expires_at: Number.isFinite(duree) && duree > 0 ? maintenant + duree * 1000 : null,
    workspace_name: reponse.workspace_name ?? ancien?.workspace_name ?? null,
  };
}

/** Lecture du JSON du trousseau (null si absent ou invalide). */
export function lisOauth(texte) {
  try {
    const o = JSON.parse(texte ?? "");
    return o && typeof o.access_token === "string" && o.access_token ? o : null;
  } catch {
    return null;
  }
}

export const estExpire = (oauth, maintenant, marge = MARGE_MS) =>
  Boolean(oauth) && typeof oauth.expires_at === "number" && oauth.expires_at - marge <= maintenant;

/**
 * Quel jeton utiliser : OAuth d'abord, puis le jeton interne.
 * → { type, jeton, rafraichir } ou null. `rafraichir` : OAuth expiré avec de
 * quoi le renouveler ; sans refresh_token, un jeton expiré est tenté tel quel
 * (Notion répondra 401 → `oauth-expire`).
 */
export function choisisJeton({ oauth, interne, maintenant }) {
  if (oauth) {
    return { type: "oauth", jeton: oauth.access_token, rafraichir: Boolean(oauth.refresh_token) && estExpire(oauth, maintenant) };
  }
  if (interne) return { type: "interne", jeton: interne, rafraichir: false };
  return null;
}

/** Lit l'URL de retour (`/notion/callback?code=…&state=…`) → { code } ou { erreur }. */
export function lisCallback(requete, stateAttendu) {
  let u;
  try {
    u = new URL(requete, `http://localhost:${PORT}`);
  } catch {
    return { erreur: "requête illisible" };
  }
  if (u.pathname !== CHEMIN_CALLBACK) return { ignore: true };
  const refus = u.searchParams.get("error");
  if (refus) return { erreur: refus === "access_denied" ? "autorisation refusée" : `Notion : ${refus}` };
  if (!stateAttendu || u.searchParams.get("state") !== stateAttendu) return { erreur: "state invalide" };
  const code = u.searchParams.get("code");
  return code ? { code } : { erreur: "code absent" };
}

const echappe = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** La petite page rendue au navigateur. */
export function pageReponse(ok, detail = "") {
  const titre = ok ? "Notion est connecté, tu peux fermer cet onglet" : `Connexion Notion échouée : ${detail}`;
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Herdr</title>` +
    `<body style="font:16px system-ui;background:#1b1b1d;color:#e8e8e8;display:grid;place-items:center;height:100vh;margin:0">` +
    `<p>${echappe(titre)}</p></body></html>`;
}
