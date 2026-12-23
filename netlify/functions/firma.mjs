// Libro de firmas: recibe dedicatoria + firma dibujada y guarda un PDF en Drive/Firmas.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { json, store, getAccessToken, stamp, safeName } from "../lib/google.mjs";
import { findGuest } from "../lib/guests.mjs";

const BORDO = rgb(0.42, 0.12, 0.16);
const ORO = rgb(0.69, 0.55, 0.34);
const TINTA = rgb(0.17, 0.14, 0.13);
const SUAVE = rgb(0.48, 0.44, 0.4);
const MARFIL = rgb(0.965, 0.945, 0.906);

// Deja solo caracteres que la fuente puede dibujar (saca emojis, etc.).
function limpiar(texto, font) {
  let out = "";
  for (const ch of texto) {
    if (ch === "\n") { out += ch; continue; }
    try { font.encodeText(ch); out += ch; } catch { /* se omite */ }
  }
  return out;
}

function partirLineas(texto, font, size, ancho) {
  const lineas = [];
  for (const parrafo of texto.split("\n")) {
    const palabras = parrafo.split(/\s+/).filter(Boolean);
    if (!palabras.length) { lineas.push(""); continue; }
    let actual = "";
    for (const p of palabras) {
      const prueba = actual ? actual + " " + p : p;
      if (font.widthOfTextAtSize(prueba, size) <= ancho) actual = prueba;
      else {
        if (actual) lineas.push(actual);
        // palabra más larga que la línea: se corta
        let resto = p;
        while (font.widthOfTextAtSize(resto, size) > ancho) {
          let k = resto.length;
          while (k > 1 && font.widthOfTextAtSize(resto.slice(0, k), size) > ancho) k--;
          lineas.push(resto.slice(0, k));
          resto = resto.slice(k);
        }
        actual = resto;
      }
    }
    if (actual) lineas.push(actual);
  }
  return lineas;
}

export async function armarPDF({ nombre, texto, pngBytes, fecha }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Libro de firmas · ${nombre}`);
  pdf.setAuthor(nombre);
  const W = 420, H = 595; // A5
  const page = pdf.addPage([W, H]);
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const serifIt = await pdf.embedFont(StandardFonts.TimesRomanItalic);
  const sans = await pdf.embedFont(StandardFonts.Helvetica);

  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: MARFIL });
  page.drawRectangle({ x: 18, y: 18, width: W - 36, height: H - 36, borderColor: BORDO, borderWidth: 1.2 });
  page.drawRectangle({ x: 24, y: 24, width: W - 48, height: H - 48, borderColor: ORO, borderWidth: 0.5 });

  const centro = (txt, font, size, y, color) => {
    const w = font.widthOfTextAtSize(txt, size);
    page.drawText(txt, { x: (W - w) / 2, y, size, font, color });
  };

  centro("LIBRO DE FIRMAS", sans, 8.5, H - 62, ORO);
  centro("Mau & Ali", serifIt, 34, H - 102, BORDO);
  centro("9 de enero de 2027", serif, 11, H - 122, SUAVE);
  page.drawLine({ start: { x: W / 2 - 30, y: H - 136 }, end: { x: W / 2 + 30, y: H - 136 }, thickness: 0.6, color: ORO });

  // Dedicatoria
  const limpio = limpiar(texto, serifIt).trim();
  let size = 14;
  let lineas = partirLineas(limpio, serifIt, size, W - 110);
  while (lineas.length * size * 1.45 > 230 && size > 9) {
    size -= 0.5;
    lineas = partirLineas(limpio, serifIt, size, W - 110);
  }
  const alto = lineas.length * size * 1.45;
  let y = H - 160 - Math.max(0, (230 - alto) / 2) - size;
  if (limpio) {
    for (const l of lineas) {
      centro(l, serifIt, size, y, TINTA);
      y -= size * 1.45;
    }
  }

  // Firma dibujada
  const img = await pdf.embedPng(pngBytes);
  const boxW = W - 140, boxH = 110, boxY = 120;
  const esc = Math.min(boxW / img.width, boxH / img.height);
  const iw = img.width * esc, ih = img.height * esc;
  page.drawImage(img, { x: (W - iw) / 2, y: boxY + (boxH - ih) / 2, width: iw, height: ih });
  page.drawLine({ start: { x: 80, y: boxY - 4 }, end: { x: W - 80, y: boxY - 4 }, thickness: 0.6, color: SUAVE });

  centro(limpiar(nombre, serif), serif, 14, boxY - 26, BORDO);
  centro(fecha, sans, 7.5, 44, SUAVE);

  return pdf.save();
}

export default async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  let body;
  try { body = await req.json(); } catch { return json({ ok: false, error: "json" }, 400); }

  const code = String(body.i || "").toUpperCase();
  const g = findGuest(code);
  if (!g) return json({ ok: false, error: "invitado" }, 403);

  const texto = String(body.texto || "").slice(0, 700);
  const firma = String(body.firma || "");
  const m = firma.match(/^data:image\/png;base64,(.+)$/);
  if (!m) return json({ ok: false, error: "firma" }, 400);
  const pngBytes = Buffer.from(m[1], "base64");
  if (pngBytes.length > 3 * 1024 * 1024) return json({ ok: false, error: "grande" }, 413);

  const folders = await store().get("folders", { type: "json" });
  if (!folders || !folders.firmasId) return json({ ok: false, error: "no_configurada" }, 503);

  let token;
  try { token = await getAccessToken(); } catch { return json({ ok: false, error: "no_conectada" }, 503); }

  const cuando = stamp();
  const pdfBytes = await armarPDF({ nombre: g.nombre, texto, pngBytes, fecha: cuando.replace(/\./g, ":") });

  const boundary = "mauyali" + crypto.randomUUID();
  const meta = {
    name: safeName(`Firma - ${g.nombre} - ${cuando}.pdf`),
    parents: [folders.firmasId],
    mimeType: "application/pdf",
  };
  const cuerpo = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`),
    Buffer.from(pdfBytes),
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": `multipart/related; boundary=${boundary}` },
    body: cuerpo,
  });
  if (!r.ok) {
    console.error("firma", r.status, await r.text());
    return json({ ok: false, error: "drive" }, 502);
  }
  return json({ ok: true });
};
