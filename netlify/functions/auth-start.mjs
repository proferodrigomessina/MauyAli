// Paso único de configuración: manda a Google para conectar el Drive de la cuenta autorizada.
import { creds, store, redirectUri, SCOPE, ALLOWED_EMAIL } from "../lib/google.mjs";

export default async () => {
  const { id } = creds();
  const state = crypto.randomUUID();
  await store().setJSON("oauth_state", { state, t: Date.now() });
  const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: id,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    login_hint: ALLOWED_EMAIL,
    state,
  });
  return Response.redirect(url, 302);
};
