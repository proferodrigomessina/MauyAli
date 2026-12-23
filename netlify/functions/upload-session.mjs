// Abre una "sesión de subida" en Drive. El archivo después viaja directo del celular a Google.
import { json, store, getAccessToken, stamp, safeName, ALLOWED_ORIGINS } from "../lib/google.mjs";
import { findGuest } from "../lib/guests.mjs";

const MAX = 100 * 1024 * 1024; // 100 MB
const EXT_OK = /\.(jpe?g|png|heic|heif|webp|gif|mp4|mov|m4v|3gp|webm|avi|mkv)$/i;

export default async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  let body;
  try { body = await req.json(); } catch { return json({ ok: false, error: "json" }, 400); }

  const code = String(body.i || "").toUpperCase();
  const g = findGuest(code);
  if (!g) return json({ ok: false, error: "invitado" }, 403);

  const size = Number(body.size);
  const type = String(body.type || "");
  const name = String(body.name || "archivo");
  if (!size || size <= 0) return json({ ok: false, error: "vacio" }, 400);
  if (size > MAX) return json({ ok: false, error: "grande" }, 413);
  const esMedia = type.startsWith("image/") || type.startsWith("video/") || (!type && EXT_OK.test(name));
  if (!esMedia) return json({ ok: false, error: "tipo" }, 415);

  const folders = await store().get("folders", { type: "json" });
  const parent = folders && folders.guests && folders.guests[code];
  if (!parent) return json({ ok: false, error: "no_configurada" }, 503);

  const origin = req.headers.get("origin");
  const corsOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];

  let token;
  try { token = await getAccessToken(); } catch (e) { return json({ ok: false, error: "no_conectada" }, 503); }

  const mime = type || "application/octet-stream";
  const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id", {
    method: "POST",
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json; charset=UTF-8",
      "x-upload-content-type": mime,
      "x-upload-content-length": String(size),
      origin: corsOrigin,
    },
    body: JSON.stringify({
      name: safeName(`${stamp()} - ${name}`),
      parents: [parent],
      description: `Subido por ${g.nombre} (${g.grupo}) desde la web del casamiento`,
    }),
  });
  const location = r.headers.get("location");
  if (!r.ok || !location) {
    const t = await r.text();
    console.error("upload-session", r.status, t);
    return json({ ok: false, error: "drive" }, 502);
  }
  return json({ ok: true, url: location, mime });
};
