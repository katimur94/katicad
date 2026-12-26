// ============================================================================
// text.js – alles rund um Schrift auf Plänen.
//
// Zwei Aufgaben:
//   1. Die Planschrift laden und ausmessen. Es ist dieselbe Datei für den
//      Bildschirm UND das PDF, darum sieht beides exakt gleich aus. Sie kann
//      auch Türkisch (ğ ş ı İ), das konnte die alte PDF-Standardschrift nicht.
//   2. Ausrechnen, wo ein Text in einer Ansicht steht, wie groß er ist und ob
//      man ihn umdrehen muss, damit er nicht auf dem Kopf steht.
// ============================================================================
import { V } from './geo.js';

export const FONT = '"KatiPlan","Barlow Semi Condensed","Arial Narrow",Arial,sans-serif';
export const CAP = 1 / .7;            // Rhino misst die Höhe der Großbuchstaben. Bei dieser Schrift sind das 70 % der Schriftgröße.
export const LINE = 1.6;              // Zeilenabstand in Vielfachen der Texthöhe, wie in Rhino

// --- TrueType-Datei lesen ----------------------------------------------------
// Eine .ttf ist eine Sammlung von Tabellen. Wir brauchen nur zwei:
//   cmap = "welches Bild gehört zu welchem Zeichen"   hmtx = "wie breit ist es"
export class Font {
  constructor(buf) {
    this.bytes = new Uint8Array(buf); const d = new DataView(buf), T = {}; for (let i = 0, n = d.getUint16(4); i < n; i++) { const p = 12 + i * 16; T[String.fromCharCode(...this.bytes.subarray(p, p + 4))] = d.getUint32(p + 8); }
    this.em = d.getUint16(T.head + 18); this.box = [36, 38, 40, 42].map(k => d.getInt16(T.head + k)); this.asc = d.getInt16(T.hhea + 4); this.desc = d.getInt16(T.hhea + 6);
    const nh = d.getUint16(T.hhea + 34), ng = d.getUint16(T.maxp + 4); this.adv = Array.from({ length: ng }, (_, i) => d.getUint16(T.hmtx + Math.min(i, nh - 1) * 4) / this.em);
    this.map = new Map(); const c = T.cmap; for (let i = 0, n = d.getUint16(c + 2); i < n; i++) {
      const s = c + d.getUint32(c + 8 + i * 8); if (d.getUint16(s) !== 4) continue;                      // Format 4: Bereiche von … bis …
      const k = d.getUint16(s + 6) / 2, end = s + 14, start = end + k * 2 + 2, del = start + k * 2, off = del + k * 2;
      for (let j = 0; j < k; j++) for (let u = d.getUint16(start + j * 2), e = d.getUint16(end + j * 2); u <= e && u < 65535; u++) { const r = d.getUint16(off + j * 2), g = r ? d.getUint16(off + j * 2 + r + (u - d.getUint16(start + j * 2)) * 2) : u; if (g) this.map.set(u, (g + d.getInt16(del + j * 2)) & 65535); }
    }
  }
  has(t) { for (const c of t) if (!this.map.has(c.codePointAt(0))) return false; return true; }
  width(t) { let w = 0; for (const c of t) w += this.adv[this.map.get(c.codePointAt(0)) || 0]; return w; }     // Breite bei Schriftgröße 1
}
export const fonts = {};              // { 400: Font, 600: Font }
export async function loadFonts() {
  await Promise.all([400, 600].map(async w => {
    const b = await (await fetch(new URL(`./plan-${w}.ttf`, import.meta.url))).arrayBuffer(); fonts[w] = new Font(b);
    const f = new FontFace('KatiPlan', b.slice(0), { weight: String(w) }); await f.load(); document.fonts.add(f);
  }));
}
// Zeichen, die es in der Schrift nicht gibt, durch ein gleichbedeutendes ersetzen
export const clean = t => t.replace(/⌀|∅/g, 'Ø').replace(/\t/g, '  ').replace(/[\u200b-\u200f\ufeff]/g, '');
let mc; export function textWidth(t, bold) {
  const f = fonts[bold ? 600 : 400]; if (f?.has(t)) return f.width(t);
  mc ||= document.createElement('canvas').getContext('2d'); mc.font = `${bold ? '600 ' : ''}100px ${FONT}`; return mc.measureText(t).width / 100;
}

// --- Lage eines Textes in einer Ansicht --------------------------------------
// min = kleinste Texthöhe auf dem Papier (in den Einheiten der Ansicht, z. B. mm).
// Ergebnis: a = Startpunkt, X/U = Pfeile für "eine Texthöhe nach rechts/oben", h = Höhe.
export function frame(v, t, min = 0) {
  let { o, x, y } = t; const at = () => { const a = v.toScreen(o), b = a && v.toScreen(V.mad(o, x, t.h)), c = b && v.toScreen(V.mad(o, y, t.h)); return c && { a, X: [b[0] - a[0], b[1] - a[1]], U: [c[0] - a[0], c[1] - a[1]] }; };
  let f = at(); if (!f) return null;
  // Von hinten betrachtet wäre der Text gespiegelt. Rhino zeichnet ihn trotzdem lesbar.
  if (t.fwd !== false && f.X[0] * f.U[1] - f.X[1] * f.U[0] > 0) { x = V.mul(x, -1); if (t.ha !== 1 && !t.mid) t = { ...t, ha: 2 - (t.ha || 0) }; f = at(); if (!f) return null; }
  // Maßzahlen liest man nach Norm von unten oder von rechts. Zeigt die Schrift nach links
  // oder steht sie falsch herum, drehen wir sie um die Mitte der Maßlinie.
  if (t.mid) { const l = Math.hypot(...f.X) || 1; if (f.X[0] < -.02 * l || (Math.abs(f.X[0]) <= .02 * l && f.X[1] > 0)) { o = V.sub(V.mul(t.mid, 2), o); x = V.mul(x, -1); y = V.mul(y, -1); f = at(); if (!f) return null; } }
  let h = Math.hypot(...f.U); const room = t.room ? t.room * h / t.h : 0;                                // Platz zwischen den Maßhilfslinien
  if (h > 0 && h < min) {                                                   // zu klein zum Lesen: größer zeichnen
    const k = min / h, m = t.mid && v.toScreen(t.mid); f.X = f.X.map(q => q * k); f.U = f.U.map(q => q * k); h = min; if (m) f.a = [m[0] + (f.a[0] - m[0]) * k, m[1] + (f.a[1] - m[1]) * k];
  }
  const l = clean(t.text).split(/\r?\n/), y0 = t.va <= 0 ? -1 : t.va < 4 ? -.5 + (l.length - 1) * LINE / 2 : (l.length - 1) * LINE;     // oben, Mitte oder unten ausgerichtet
  return { ...f, h, room, ha: t.ha || 0, lines: l.map((s, i) => ({ s, k: y0 - i * LINE })) };
}
// Rechteck um den Text (4 Ecken). Dient zum Anklicken und um Überlappungen zu finden.
export function corners(f, pad = 0) {
  const w = Math.max(...f.lines.map(l => textWidth(l.s))) * CAP, x0 = [-0, -w / 2, -w][f.ha] - pad, x1 = [w, w / 2, 0][f.ha] + pad, y1 = f.lines[0].k + 1 + pad, y0 = f.lines.at(-1).k - pad;
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([p, q]) => [f.a[0] + f.X[0] * p + f.U[0] * q, f.a[1] + f.X[1] * p + f.U[1] * q]);
}
