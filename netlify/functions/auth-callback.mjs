// Vuelta de Google: guarda el permiso (refresh token) y crea las carpetas en Drive.
import {
  creds, store, redirectUri, drive, ensureFolder, listFolders, createFolder,
  ALLOWED_EMAIL, ROOT_FOLDER_NAME, FOTOS_FOLDER_NAME, FIRMAS_FOLDER_NAME,
} from "../lib/google.mjs";
import { GUESTS } from "../lib/guests.mjs";

function page(title, body, ok = true) {
  const color = ok ? "#54141d" : "#a33";
  return new Response(
    `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<body style="font-family:Georgia,serif;background:#f6f1e7;color:#2c2420;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px">
<div style="max-width:520px;background:#fff;border:1px solid #e6dcc7;border-radius:14px;padding:32px;text-align:center">
<h1 style="color:${color};font-weight:normal;margin:0 0 12px">${title}</h1>
<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">${body}</div></div></body></html>`,
    { status: ok ? 200 : 400, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }
  );
}

export default async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const err = url.searchParams.get("error");
  if (err) return page("No se conectó", "Google devolvió: " + err, false);

  const st = await store();
  const saved = await st.get("oauth_state", { type: "json" });
  if (!code || !saved || saved.state !== state || Date.now() - saved.t > 15 * 60 * 1000) {
    return page("Enlace vencido", "Volvé a iniciar la conexión desde el principio.", false);
  }
  await st.delete("oauth_state");

  const { id, secret } = creds();
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, client_id: id, client_secret: secret,
      redirect_uri: redirectUri(), grant_type: "authorization_code",
    }),
  });
  const tok = await r.json();
  if (!r.ok || !tok.access_token) return page("Error", "No se pudo obtener el permiso de Google.", false);
  if (!tok.refresh_token) return page("Falta permiso", "Google no entregó el permiso permanente. Volvé a intentar.", false);

  // Solo se acepta la cuenta autorizada (evita que otra cuenta "se adueñe" de la app).
  const about = await drive(tok.access_token, "about?fields=user(emailAddress)");
  const email = (about.user && about.user.emailAddress || "").toLowerCase();
  if (email !== ALLOWED_EMAIL) {
    return page("Cuenta incorrecta", `Entraste con <b>${email}</b>. Tiene que ser <b>${ALLOWED_EMAIL}</b>.`, false);
  }

  const token = tok.access_token;
  const rootId = await ensureFolder(token, ROOT_FOLDER_NAME, "root");
  const fotosId = await ensureFolder(token, FOTOS_FOLDER_NAME, rootId);
  const firmasId = await ensureFolder(token, FIRMAS_FOLDER_NAME, rootId);

  // Una subcarpeta por invitado dentro de Fotos (se crean de a tandas en paralelo).
  const existing = await listFolders(token, fotosId);
  const guests = {};
  const faltan = [];
  for (const [codeG, g] of Object.entries(GUESTS)) {
    if (existing[g.carpeta]) guests[codeG] = existing[g.carpeta];
    else faltan.push([codeG, g.carpeta]);
  }
  for (let i = 0; i < faltan.length; i += 8) {
    const lote = faltan.slice(i, i + 8);
    const ids = await Promise.all(lote.map(([, nombre]) => createFolder(token, nombre, fotosId)));
    lote.forEach(([codeG], k) => { guests[codeG] = ids[k]; });
  }

  await st.set("refresh_token", tok.refresh_token);
  await st.setJSON("folders", { rootId, fotosId, firmasId, guests, email, at: new Date().toISOString() });

  return page(
    "¡Listo! 🎉",
    `La app quedó conectada al Drive de <b>${email}</b>.<br><br>
     En la carpeta <b>${ROOT_FOLDER_NAME}</b> están <b>Fotos</b> (con ${Object.keys(guests).length} subcarpetas, una por invitado) y <b>Firmas</b>.<br><br>
     Ya podés cerrar esta pestaña.`
  );
};
