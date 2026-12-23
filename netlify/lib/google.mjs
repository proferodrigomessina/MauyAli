import { getStore } from "@netlify/blobs";

// Única cuenta de Drive autorizada a quedar conectada a la app.
export const ALLOWED_EMAIL = "innovarconsentido@gmail.com";
export const ROOT_FOLDER_NAME = "Casamiento Mau y Ali";
export const FOTOS_FOLDER_NAME = "Fotos";
export const FIRMAS_FOLDER_NAME = "Firmas";
export const SCOPE = "https://www.googleapis.com/auth/drive";

// Orígenes desde los que la web puede pedir subidas (para el CORS de Google).
export const ALLOWED_ORIGINS = [
  "https://mauyali.netlify.app",
  "https://mauyali.com.ar",
  "https://www.mauyali.com.ar",
];

const FOLDER_MIME = "application/vnd.google-apps.folder";

export function store() {
  return getStore({ name: "mauyali", consistency: "strong" });
}

export function siteUrl(req) {
  const u = new URL(req.url);
  return `${u.protocol}//${u.host}`;
}

export function redirectUri() {
  // Debe coincidir EXACTO con el URI cargado en Google Cloud.
  return "https://mauyali.netlify.app/.netlify/functions/auth-callback";
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export function creds() {
  const id = process.env.GOOGLE_CLIENT_ID;
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!id || !secret) throw new Error("Faltan GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET en Netlify");
  return { id, secret };
}

// Access token nuevo a partir del refresh token guardado.
export async function getAccessToken() {
  const refresh = await store().get("refresh_token");
  if (!refresh) throw new Error("NO_CONECTADA");
  const { id, secret } = creds();
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: id,
      client_secret: secret,
      refresh_token: refresh,
      grant_type: "refresh_token",
    }),
  });
  const data = await r.json();
  if (!r.ok || !data.access_token) throw new Error("TOKEN_ERROR: " + JSON.stringify(data));
  return data.access_token;
}

export async function drive(token, path, opts = {}) {
  const r = await fetch("https://www.googleapis.com/drive/v3/" + path, {
    ...opts,
    headers: { authorization: "Bearer " + token, ...(opts.headers || {}) },
  });
  const text = await r.text();
  const data = text ? JSON.parse(text) : {};
  if (!r.ok) throw new Error(`DRIVE ${r.status}: ${text}`);
  return data;
}

function q(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

// Busca una carpeta por nombre dentro de un padre; si no existe la crea.
export async function ensureFolder(token, name, parentId) {
  const query = `name='${q(name)}' and mimeType='${FOLDER_MIME}' and '${parentId}' in parents and trashed=false`;
  const found = await drive(token, "files?" + new URLSearchParams({ q: query, fields: "files(id,name)", pageSize: "10" }));
  if (found.files && found.files.length) return found.files[0].id;
  const created = await drive(token, "files?fields=id", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }),
  });
  return created.id;
}

// Lista todas las subcarpetas de un padre: { nombre: id }
export async function listFolders(token, parentId) {
  const out = {};
  let pageToken;
  do {
    const params = {
      q: `mimeType='${FOLDER_MIME}' and '${parentId}' in parents and trashed=false`,
      fields: "nextPageToken,files(id,name)",
      pageSize: "1000",
    };
    if (pageToken) params.pageToken = pageToken;
    const res = await drive(token, "files?" + new URLSearchParams(params));
    for (const f of res.files || []) if (!out[f.name]) out[f.name] = f.id;
    pageToken = res.nextPageToken;
  } while (pageToken);
  return out;
}

export async function createFolder(token, name, parentId) {
  const created = await drive(token, "files?fields=id", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }),
  });
  return created.id;
}

export function stamp(d = new Date()) {
  // Hora de Argentina (UTC-3) para nombrar archivos.
  const t = new Date(d.getTime() - 3 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())} ${p(t.getUTCHours())}.${p(t.getUTCMinutes())}.${p(t.getUTCSeconds())}`;
}

export function safeName(s) {
  return String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 120);
}
