// Devuelve solo el saludo del invitado de ese código (nunca la lista completa).
import { json } from "../lib/google.mjs";
import { findGuest } from "../lib/guests.mjs";

export default async (req) => {
  const code = new URL(req.url).searchParams.get("i");
  const g = findGuest(code);
  if (!g) return json({ ok: false }, 404);
  return json({ ok: true, saludo: g.saludo });
};
