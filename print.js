// ============================================================================
// print.js – Drucken: Vorschau und PDF.
//
// Idee: Es gibt einen "Maler" (Painter) mit wenigen Grundbefehlen (Linienzug,
// Fläche, Bild, Text). Einer malt auf den Bildschirm (Vorschau), einer schreibt
// ein PDF. Beide bekommen exakt dieselben Aufrufe, darum sieht das PDF immer
// genauso aus wie die Vorschau. Alle Maße sind Millimeter ab links oben.
// ============================================================================
import { V, silhouette } from './geo.js';

const FONT = 'Helvetica,Arial,sans-serif';
let mctx; export const textWidth = (t, bold) => { mctx ||= document.createElement('canvas').getContext('2d'); mctx.font = `${bold ? '600 ' : ''}100px ${FONT}`; return mctx.measureText(t).width / 100; };   // Breite bei Schriftgröße 1

export class CanvasPainter {
  constructor(ctx, k) { this.c = ctx; this.k = k; this.dpi = k * 25.4; }                          // k = Pixel pro mm
  clip(r) { const { c, k } = this; c.save(); c.beginPath(); c.rect(r.x * k, r.y * k, r.w * k, r.h * k); c.clip(); }
  unclip() { this.c.restore(); }
  path(p, w, col, dash) { const { c, k } = this; c.beginPath(); p.forEach((q, i) => i ? c.lineTo(q[0] * k, q[1] * k) : c.moveTo(q[0] * k, q[1] * k)); c.strokeStyle = col; c.lineWidth = Math.max(.6, w * k); c.lineJoin = c.lineCap = 'round'; c.setLineDash(dash ? dash.map(x => x * k) : []); c.stroke(); }
  fill(ps, col) { const { c, k } = this; c.beginPath(); for (const p of ps) { p.forEach((q, i) => i ? c.lineTo(q[0] * k, q[1] * k) : c.moveTo(q[0] * k, q[1] * k)); c.closePath(); } c.fillStyle = col; c.fill(); }
  image(cv, r) { this.c.drawImage(cv, r.x * this.k, r.y * this.k, r.w * this.k, r.h * this.k); }
  // o = Startpunkt der Grundlinie, X/U = Vektoren (mm) für Schriftgröße 1 nach rechts und oben
  text(t, o, X, U, col, ha = 0, bold) { const { c, k } = this; c.save(); c.transform(X[0] * k / 100, X[1] * k / 100, -U[0] * k / 100, -U[1] * k / 100, o[0] * k, o[1] * k); c.font = `${bold ? '600 ' : ''}100px ${FONT}`; c.fillStyle = col; c.textAlign = ['left', 'center', 'right'][ha]; c.textBaseline = 'alphabetic'; c.fillText(t, 0, 0); c.restore(); }
}

// PDF ist im Kern eine Textdatei mit nummerierten Objekten und Zeichenbefehlen:
//   "10 20 m 50 20 l S" heißt: gehe nach (10|20), Linie nach (50|20), zeichnen.
const n3 = x => (Math.round(x * 1000) / 1000).toString(), rgbOf = c => c[0] === '#' ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255) : c.match(/\d+/g).slice(0, 3).map(x => x / 255);
const latin = t => { let o = ''; for (const ch of t) { const c = ch.codePointAt(0), m = { 8364: 128, 8211: 150, 8212: 151, 8220: 147, 8221: 148, 8222: 132, 8216: 145, 8217: 146, 8230: 133, 8226: 149, 8960: 216, 305: 105 }[c]; if (m) o += String.fromCharCode(m); else if (c < 256) o += ch; else { const b = ch.normalize('NFD')[0]; o += b.charCodeAt(0) < 256 ? b : '?'; } } return o; };   // Standardschrift kennt nur westeuropäische Zeichen
export class PDF {
  constructor(title) { this.title = title; this.pages = []; this.dpi = 220; }
  page(w, h) { this.cur = { w, h, s: ['2.834646 0 0 -2.834646 0 ' + n3(h * 2.834646) + ' cm 1 J 1 j'], img: [] }; this.pages.push(this.cur); }
  add(...t) { this.cur.s.push(...t); }
  clip(r) { this.add('q', `${n3(r.x)} ${n3(r.y)} ${n3(r.w)} ${n3(r.h)} re W n`); this.st = ''; } unclip() { this.add('Q'); this.st = ''; }
  path(p, w, col, dash) { const st = `${rgbOf(col).map(n3).join(' ')} RG ${n3(Math.max(.02, w))} w [${(dash || []).map(n3).join(' ')}] 0 d`; if (st !== this.st) { this.add(st); this.st = st; } this.add(p.map((q, i) => `${n3(q[0])} ${n3(q[1])} ${i ? 'l' : 'm'}`).join(' ') + ' S'); }
  fill(ps, col) { this.add(rgbOf(col).map(n3).join(' ') + ' rg'); for (const p of ps) this.add(p.map((q, i) => `${n3(q[0])} ${n3(q[1])} ${i ? 'l' : 'm'}`).join(' ') + ' h'); this.add('f'); }
  image(cv, r) { const d = atob(cv.toDataURL('image/jpeg', .93).split(',')[1]), b = Uint8Array.from(d, c => c.charCodeAt(0)); this.cur.img.push({ b, w: cv.width, h: cv.height }); this.add(`q ${n3(r.w)} 0 0 ${n3(-r.h)} ${n3(r.x)} ${n3(r.y + r.h)} cm /I${this.cur.img.length} Do Q`); }
  text(t, o, X, U, col, ha = 0, bold) { const w = textWidth(t, bold) * [0, .5, 1][ha], x = o[0] - X[0] * w, y = o[1] - X[1] * w; this.add(`BT ${rgbOf(col).map(n3).join(' ')} rg /F${bold ? 2 : 1} 1 Tf ${[...X, ...U].map(v => (Math.round(v * 1e5) / 1e5).toString()).join(' ')} ${n3(x)} ${n3(y)} Tm (${latin(t).replace(/([\\()])/g, '\\$1')}) Tj ET`); }
  async bytes() {
    const parts = [], off = []; let len = 0; const enc = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255), put = x => { const b = typeof x === 'string' ? enc(x) : x; parts.push(b); len += b.length; };
    const obj = (n, head, data) => { off[n] = len; put(`${n} 0 obj\n${head}`); if (data) { put('\nstream\n'); put(data); put('\nendstream'); } put('\nendobj\n'); };
    put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'); let n = 5; const kids = [];
    obj(3, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'); obj(4, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>');
    for (const p of this.pages) {
      const im = p.img.map(i => { const k = n++; obj(k, `<</Type/XObject/Subtype/Image/Width ${i.w}/Height ${i.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${i.b.length}>>`, i.b); return k; });
      const z = new Uint8Array(await new Response(new Blob([enc(p.s.join('\n'))]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()), c = n++, k = n++; obj(c, `<</Length ${z.length}/Filter/FlateDecode>>`, z);
      obj(k, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${n3(p.w * 2.834646)} ${n3(p.h * 2.834646)}]/Contents ${c} 0 R/Resources<</Font<</F1 3 0 R/F2 4 0 R>>${im.length ? `/XObject<<${im.map((x, i) => `/I${i + 1} ${x} 0 R`).join('')}>>` : ''}>>>>`); kids.push(k);
    }
    obj(2, `<</Type/Pages/Kids[${kids.map(k => k + ' 0 R').join(' ')}]/Count ${kids.length}>>`); obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(n, `<</Title(${latin(this.title).replace(/([\\()])/g, '\\$1')})/Producer(Rhino-Datei-Editor)>>`); const x = len;
    put(`xref\n0 ${n + 1}\n0000000000 65535 f \n`); for (let i = 1; i <= n; i++) put(String(off[i]).padStart(10, '0') + ' 00000 n \n'); put(`trailer\n<</Size ${n + 1}/Root 1 0 R/Info ${n} 0 R>>\nstartxref\n${x}\n%%EOF`);
    const o = new Uint8Array(len); let q = 0; for (const b of parts) { o.set(b, q); q += b.length; } return o;
  }
}

// --- Inhalt malen -----------------------------------------------------------
// o = { color: 'farbe'|'grau'|'sw', lw: Faktor, iso, frames, dpi }
// c = Zugriff auf das Dokument (kommt aus app.js): model(), paper(id), parts, colorOf, weight, raster, diag, O
export function ink(col, o) { const l = (col.r * .3 + col.g * .59 + col.b * .11) / 255; if (o.color === 'sw' || l > .93) return '#000000'; if (o.color === 'grau') { const g = Math.round(l * 255); return `rgb(${g},${g},${g})`; } return `rgb(${col.r},${col.g},${col.b})`; }
const line = (p, v, pts, w, col, r) => { let q = [], lo = [1e9, 1e9], hi = [-1e9, -1e9]; const out = () => { if (q.length > 1 && lo[0] < r.x + r.w && hi[0] > r.x && lo[1] < r.y + r.h && hi[1] > r.y) p.path(q, w, col); q = []; lo = [1e9, 1e9]; hi = [-1e9, -1e9]; }; for (const a of pts) { const s = v.toScreen(a); if (!s) { out(); continue; } q.push(s); lo = [Math.min(lo[0], s[0]), Math.min(lo[1], s[1])]; hi = [Math.max(hi[0], s[0]), Math.max(hi[1], s[1])]; } out(); };

function entries(p, v, es, o, c, r, vector) {
  for (const e of es) {
    const col = ink(c.colorOf(e), o), w = c.weight(e) * o.lw; if (w < 0) continue;                  // Druckstärke "nicht drucken"
    for (const q of c.parts(e)) {
      const cc = q.color ? ink(c.colorOf(q.color, c.colorOf(e)), o) : col;
      if (vector) {
        if (e.type === 'Hatch' && q.idx.length) { const t = []; for (let i = 0; i < q.idx.length; i += 3) { const s = [0, 1, 2].map(k => { const j = q.idx[i + k] * 3; return v.toScreen([q.pos[j], q.pos[j + 1], q.pos[j + 2]]); }); if (s.every(Boolean)) t.push(s); } if (t.length) p.fill(t, cc); }
        if (o.iso) for (let i = 0; i < q.iso.length; i += 6) line(p, v, [q.iso.slice(i, i + 3), q.iso.slice(i + 3, i + 6)], w * .5, cc, r);
        if (o.sil && e.type !== 'Hatch') { const s = silhouette(q, v.persp ? v.eye : v.axes().d, v.persp); for (let i = 0; i < s.length; i += 6) line(p, v, [s.slice(i, i + 3), s.slice(i + 3, i + 6)], w, cc, r); }
        for (const k of q.crv) line(p, v, k.p, w, cc, r);
        for (const a of q.pts) { const s = v.toScreen(a); if (s) p.fill([[[s[0] - .4, s[1] - .4], [s[0] + .4, s[1] - .4], [s[0] + .4, s[1] + .4], [s[0] - .4, s[1] + .4]]], cc); }
      }
      for (const t of q.texts) label(p, v, t, cc);
      for (const d of q.dots) { const s = v.toScreen(d.p); if (!s) continue; const h = 2.6, W = textWidth(d.text, true) * h + 2.4, x = s[0] - W / 2, y = s[1] - 2.1; p.fill([[[x + .8, y], [x + W - .8, y], [x + W, y + .8], [x + W, y + 3.4], [x + W - .8, y + 4.2], [x + .8, y + 4.2], [x, y + 3.4], [x, y + .8]]], cc); p.text(d.text, [s[0], s[1] + .95], [h, 0], [0, -h], '#ffffff', 1, true); }
    }
  }
}
// Text im Raum: Richtung und Größe ergeben sich aus der Projektion
function label(p, v, t, col) {
  const a = v.toScreen(t.o), b = v.toScreen(V.mad(t.o, t.x, t.h)), c = v.toScreen(V.mad(t.o, t.y, t.h)); if (!a || !b || !c) return; const X = [b[0] - a[0], b[1] - a[1]], U = [c[0] - a[0], c[1] - a[1]], f = 1.38, l = t.text.split(/\r?\n/), y0 = t.va <= 0 ? -1 : t.va < 4 ? -.5 + (l.length - 1) * .8 : (l.length - 1) * 1.6;
  l.forEach((s, i) => { const k = y0 - i * 1.6; p.text(s, [a[0] + U[0] * k, a[1] + U[1] * k], [X[0] * f, X[1] * f], [U[0] * f, U[1] * f], col, t.ha || 0); });
}
export function drawView(p, r, v, o, c) {                // eine Modellansicht in das Rechteck r (mm) malen
  const vector = v.mode === 'wire'; v.rect = { ...r };
  if (!vector) {                                         // schattierte Ansichten kommen als Bild aufs Papier
    const d = Math.min(o.dpi || p.dpi, p.dpi), k = Math.min(d / 25.4, Math.sqrt(11e6 / (r.w * r.h)), 4096 / Math.max(r.w, r.h)), w = Math.max(2, Math.round(r.w * k)), h = Math.max(2, Math.round(r.h * k));
    const im = c.raster(v, w, h, k * .16 * o.lw); if (o.color !== 'farbe') { const g = im.getContext('2d'), q = g.getImageData(0, 0, w, h), a = q.data; for (let i = 0; i < a.length; i += 4) a[i] = a[i + 1] = a[i + 2] = a[i] * .3 + a[i + 1] * .59 + a[i + 2] * .11; g.putImageData(q, 0, 0); } p.image(im, r); v.rect = { ...r };
  }
  v.update(c.O, c.diag); p.clip(r); entries(p, v, c.model(), o, c, r, vector); p.unclip();
}
export function drawSheet(p, pg, o, c) {                 // eine ganze Layoutseite
  const es = c.paper(pg.id), v = c.sheetView(pg);
  for (const e of es) if (e.det) { const d = e.det, r = { x: d.x, y: pg.h - d.y - d.h, w: d.w, h: d.h }; drawView(p, r, d.vp.clone(), o, c); if (o.frames && c.weight(e) >= 0) p.path([[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h], [r.x, r.y]], c.weight(e) * o.lw, ink(c.colorOf(e), o)); }
  const R = { x: 0, y: 0, w: pg.w, h: pg.h }; v.rect = R; v.update([0, 0, 0], 1000); p.clip(R); entries(p, v, es.filter(e => !e.det), { ...o, iso: false }, c, R, true); p.unclip();
}
