import assert from "node:assert/strict";
import { test } from "node:test";

import {
  REDIRECT_URI, choisisJeton, corpsEchange, corpsRafraichi, enregistrement, enteteBasic, estExpire, lisCallback, lisOauth,
  pageReponse, urlAutorisation,
} from "../src/oauth.js";

test("l'URL de redirection est fixe", () => {
  assert.equal(REDIRECT_URI, "http://localhost:8723/notion/callback");
});

test("urlAutorisation encode la redirection et porte le state", () => {
  const u = new URL(urlAutorisation("cid", "abc"));
  assert.equal(u.origin + u.pathname, "https://api.notion.com/v1/oauth/authorize");
  assert.equal(u.searchParams.get("client_id"), "cid");
  assert.equal(u.searchParams.get("response_type"), "code");
  assert.equal(u.searchParams.get("owner"), "user");
  assert.equal(u.searchParams.get("redirect_uri"), REDIRECT_URI);
  assert.equal(u.searchParams.get("state"), "abc");
  assert.match(urlAutorisation("cid", "abc"), /redirect_uri=http%3A%2F%2Flocalhost%3A8723%2Fnotion%2Fcallback/);
});

test("corps des requêtes token et refresh, Basic auth", () => {
  assert.deepEqual(corpsEchange("C"), { grant_type: "authorization_code", code: "C", redirect_uri: REDIRECT_URI });
  assert.deepEqual(corpsRafraichi("R"), { grant_type: "refresh_token", refresh_token: "R" });
  assert.equal(enteteBasic("a", "b"), `Basic ${Buffer.from("a:b").toString("base64")}`);
});

test("enregistrement : expires_in → expires_at, le refresh_token tourne ou reste", () => {
  const r = enregistrement({ access_token: "T", refresh_token: "R2", expires_in: 3600, workspace_name: "Lokki" }, 1000);
  assert.deepEqual(r, { access_token: "T", refresh_token: "R2", expires_at: 1000 + 3_600_000, workspace_name: "Lokki" });
  const garde = enregistrement({ access_token: "T2" }, 1000, r);
  assert.equal(garde.refresh_token, "R2");
  assert.equal(garde.workspace_name, "Lokki");
  assert.equal(garde.expires_at, null);
  assert.equal(enregistrement({ error: "x" }, 0), null);
});

test("lisOauth et estExpire", () => {
  assert.equal(lisOauth("pas du json"), null);
  assert.equal(lisOauth(null), null);
  assert.equal(lisOauth('{"refresh_token":"x"}'), null);
  const o = lisOauth('{"access_token":"T","expires_at":100000}');
  assert.equal(o.access_token, "T");
  assert.equal(estExpire(o, 10_000), false);
  assert.equal(estExpire(o, 99_000), true); // dans la marge
  assert.equal(estExpire({ access_token: "T", expires_at: null }, 1e15), false);
});

test("choisisJeton : OAuth, puis interne, puis rien", () => {
  const now = 1_000_000;
  const neuf = { access_token: "O", refresh_token: "R", expires_at: now + 3_600_000 };
  assert.deepEqual(choisisJeton({ oauth: neuf, interne: "I", maintenant: now }), { type: "oauth", jeton: "O", rafraichir: false });
  const vieux = { ...neuf, expires_at: now - 1 };
  assert.equal(choisisJeton({ oauth: vieux, interne: "I", maintenant: now }).rafraichir, true);
  assert.equal(choisisJeton({ oauth: { ...vieux, refresh_token: null }, interne: null, maintenant: now }).rafraichir, false);
  assert.deepEqual(choisisJeton({ oauth: null, interne: "I", maintenant: now }), { type: "interne", jeton: "I", rafraichir: false });
  assert.equal(choisisJeton({ oauth: null, interne: null, maintenant: now }), null);
});

test("lisCallback vérifie le state et lit le code", () => {
  assert.deepEqual(lisCallback("/notion/callback?code=C&state=S", "S"), { code: "C" });
  assert.equal(lisCallback("/notion/callback?code=C&state=X", "S").erreur, "state invalide");
  assert.equal(lisCallback("/notion/callback?code=C", "S").erreur, "state invalide");
  assert.equal(lisCallback("/notion/callback?state=S", "S").erreur, "code absent");
  assert.equal(lisCallback("/notion/callback?error=access_denied&state=S", "S").erreur, "autorisation refusée");
  assert.equal(lisCallback("/favicon.ico", "S").ignore, true);
});

test("pageReponse échappe le détail", () => {
  assert.match(pageReponse(true), /Notion est connecté/);
  assert.doesNotMatch(pageReponse(false, "<script>"), /<script>/);
});
