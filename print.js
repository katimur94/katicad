// ============================================================================
// print.js – Drucken: Vorschau und PDF.
//
// Idee: Es gibt einen "Maler" (Painter) mit wenigen Grundbefehlen (Linienzug,
// Fläche, Bild, Text). Einer malt auf den Bildschirm (Vorschau), einer schreibt
// ein PDF. Beide bekommen exakt dieselben Aufrufe, darum sieht das PDF immer
// genauso aus wie die Vorschau. Alle Maße sind Millimeter ab links oben.
// ============================================================================
import { V, silhouette } from './geo.js';
import { FONT, CAP, fonts, clean, textWidth, frame, corners } from './text.js';

const closed = p => p.length > 3 && Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) < 1e-4;
export class CanvasPainter {
  constructor(ctx, k) { this.c = ctx; this.k = k; this.dpi = k * 25.4; ctx.fontKerning = 'none'; }                          // k = Pixel pro mm
  clip(r) { const { c, k } = this; c.save(); c.beginPath(); c.rect(r.x * k, r.y * k, r.w * k, r.h * k); c.clip(); }
  unclip() { this.c.restore(); }
  path(p, w, col, dash) {
    const { c, k } = this, z = closed(p), px = w * k; c.beginPath(); p.forEach((q, i) => i ? c.lineTo(q[0] * k, q[1] * k) : c.moveTo(q[0] * k, q[1] * k)); if (z) c.closePath();
    // Dünner als ein Pixel geht am Bildschirm nicht. Damit feine Linien trotzdem fein wirken, zeichnen wir sie blasser.
    c.globalAlpha = Math.max(.35, Math.min(1, px / .9)); c.strokeStyle = col; c.lineWidth = Math.max(.9, px); c.lineJoin = z ? 'miter' : 'round'; c.miterLimit = 4; c.lineCap = 'round'; c.setLineDash(dash ? dash.map(x => x * k) : []); c.stroke(); c.globalAlpha = 1;
  }
  fill(ps, col) { const { c, k } = this; c.beginPath(); for (const p of ps) { p.forEach((q, i) => i ? c.lineTo(q[0] * k, q[1] * k) : c.moveTo(q[0] * k, q[1] * k)); c.closePath(); } c.fillStyle = c.strokeStyle = col; c.fill(); c.lineWidth = .5; c.setLineDash([]); c.stroke(); }   // der hauchdünne Rand schließt Ritzen zwischen Dreiecken
  image(cv, r) { this.c.drawImage(cv, r.x * this.k, r.y * this.k, r.w * this.k, r.h * this.k); }
  // o = Startpunkt der Grundlinie, X/U = Vektoren (mm) für Schriftgröße 1 nach rechts und oben
  // halo = Breite eines weißen Saums (mm): Linien laufen dann nicht durch die Buchstaben
  text(t, o, X, U, col, ha = 0, bold, halo = 0) {
    const { c, k } = this; c.save(); c.transform(X[0] * k / 100, X[1] * k / 100, -U[0] * k / 100, -U[1] * k / 100, o[0] * k, o[1] * k); c.font = `${bold ? '600 ' : ''}100px ${FONT}`; c.textAlign = ['left', 'center', 'right'][ha]; c.textBaseline = 'alphabetic'; t = clean(t);
    if (halo) { c.strokeStyle = '#fff'; c.lineWidth = halo / Math.hypot(...U) * 100; c.lineJoin = 'round'; c.setLineDash([]); c.strokeText(t, 0, 0); } else { c.fillStyle = col; c.fillText(t, 0, 0); } c.restore();
  }
}

// PDF ist im Kern eine Textdatei mit nummerierten Objekten und Zeichenbefehlen:
//   "10 20 m 50 20 l S" heißt: gehe nach (10|20), Linie nach (50|20), zeichnen.
const n3 = x => (Math.round(x * 1000) / 1000).toString(), n5 = x => (Math.round(x * 1e5) / 1e5).toString(), rgbOf = c => c[0] === '#' ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255) : c.match(/\d+/g).slice(0, 3).map(x => x / 255);
const hex4 = g => g.toString(16).padStart(4, '0'), u16 = t => 'FEFF' + Array.from({ length: t.length }, (_, i) => hex4(t.charCodeAt(i))).join('');            // Text als UTF-16, damit auch Titel mit ş und ğ stimmen
const zip = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
export class PDF {
  constructor(title) { this.title = title; this.pages = []; this.dpi = 220; this.used = { 400: new Map(), 600: new Map() }; }
  page(w, h) { this.cur = { w, h, s: ['2.834646 0 0 -2.834646 0 ' + n3(h * 2.834646) + ' cm 1 J 1 j 4 M'], img: [] }; this.st = ''; this.pages.push(this.cur); }
  add(...t) { this.cur.s.push(...t); }
  clip(r) { this.add('q', `${n3(r.x)} ${n3(r.y)} ${n3(r.w)} ${n3(r.h)} re W n`); this.st = ''; } unclip() { this.add('Q'); this.st = ''; }
  path(p, w, col, dash) { const z = closed(p), st = `${rgbOf(col).map(n3).join(' ')} RG ${n3(Math.max(.02, w))} w ${z ? 0 : 1} j [${(dash || []).map(n3).join(' ')}] 0 d`; if (st !== this.st) { this.add(st); this.st = st; } this.add((z ? p.slice(0, -1) : p).map((q, i) => `${n3(q[0])} ${n3(q[1])} ${i ? 'l' : 'm'}`).join(' ') + (z ? ' s' : ' S')); }
  fill(ps, col) { const c = rgbOf(col).map(n3).join(' '); this.add(`${c} rg ${c} RG .02 w [] 0 d`); this.st = ''; for (const p of ps) this.add(p.map((q, i) => `${n3(q[0])} ${n3(q[1])} ${i ? 'l' : 'm'}`).join(' ') + ' h'); this.add('B'); }
  image(cv, r) { const d = atob(cv.toDataURL('image/jpeg', .93).split(',')[1]), b = Uint8Array.from(d, c => c.charCodeAt(0)); this.cur.img.push({ b, w: cv.width, h: cv.height }); this.add(`q ${n3(r.w)} 0 0 ${n3(-r.h)} ${n3(r.x)} ${n3(r.y + r.h)} cm /I${this.cur.img.length} Do Q`); }
  text(t, o, X, U, col, ha = 0, bold, halo = 0) {
    t = clean(t); if (!t.trim()) return; const k = bold ? 600 : 400, f = fonts[k], w = textWidth(t, bold) * [0, .5, 1][ha], x = o[0] - X[0] * w, y = o[1] - X[1] * w, c = rgbOf(col).map(n3).join(' ');
    if (!f?.has(t)) return halo || this.stamp(t, [x, y], X, U, c, bold);
    let s = ''; for (const q of t) { const g = f.map.get(q.codePointAt(0)); this.used[k].set(g, q); s += hex4(g); }
    this.add(`BT ${halo ? `1 Tr 1 1 1 RG ${n3(halo)} w 1 j [] 0 d` : `0 Tr ${c} rg`} /F${bold ? 2 : 1} 1 Tf ${[...X, ...U].map(n5).join(' ')} ${n3(x)} ${n3(y)} Tm <${s}> Tj ET`); if (halo) this.st = '';
  }
  // Schriftzeichen, die unsere Schrift nicht kennt (z. B. Arabisch, Chinesisch): als feine Schablone einsetzen
  stamp(t, [x, y], X, U, c, bold) {
    const z = 160, cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true }), f = `${bold ? '600 ' : ''}${z}px ${FONT}`; g.font = f; const w = Math.ceil(g.measureText(t).width) + 8, h = Math.ceil(z * 1.4), base = z * 1.05; cv.width = w; cv.height = h; g.font = f; g.fillText(t, 4, base);
    const a = g.getImageData(0, 0, w, h).data, row = Math.ceil(w / 8), b = new Uint8Array(row * h).fill(255); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (a[(j * w + i) * 4 + 3] > 110) b[j * row + (i >> 3)] &= ~(128 >> (i & 7));
    this.cur.img.push({ b, w, h, mask: true }); const W = w / z, H = h / z, p = -4 / z, q = (base - h) / z; this.add(`q ${c} rg ${n5(X[0] * W)} ${n5(X[1] * W)} ${n5(U[0] * H)} ${n5(U[1] * H)} ${n3(x + X[0] * p + U[0] * q)} ${n3(y + X[1] * p + U[1] * q)} cm /I${this.cur.img.length} Do Q`);
  }
  async bytes() {
    const parts = [], off = []; let len = 0; const enc = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255), put = x => { const b = typeof x === 'string' ? enc(x) : x; parts.push(b); len += b.length; };
    const obj = (n, head, data) => { off[n] = len; put(`${n} 0 obj\n${head}`); if (data) { put('\nstream\n'); put(data); put('\nendstream'); } put('\nendobj\n'); };
    const flate = async (n, data, more = '') => { const z = await zip(data); obj(n, `<<${more}/Length ${z.length}/Filter/FlateDecode>>`, z); };
    put('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n'); let n = 5; const kids = [];
    // Schriften einbetten: jede braucht die Schriftdatei, eine Breitentabelle und eine Tabelle
    // "Bildnummer -> Buchstabe", damit man im PDF Text suchen und kopieren kann.
    for (const [id, k, name] of [[3, 400, 'KatiPlan-Regular'], [4, 600, 'KatiPlan-SemiBold']]) {
      const f = fonts[k], u = [...this.used[k]].sort((a, b) => a[0] - b[0]); if (!f || !u.length) { obj(id, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'); continue; }
      const file = n++, desc = n++, cid = n++, uni = n++, m = x => Math.round(x * 1000 / f.em); await flate(file, f.bytes, `/Length1 ${f.bytes.length}`);
      obj(desc, `<</Type/FontDescriptor/FontName/${name}/Flags 4/FontBBox[${f.box.map(m).join(' ')}]/ItalicAngle 0/Ascent ${m(f.asc)}/Descent ${m(f.desc)}/CapHeight 700/StemV ${k === 600 ? 120 : 80}/FontFile2 ${file} 0 R>>`);
      obj(cid, `<</Type/Font/Subtype/CIDFontType2/BaseFont/${name}/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ${desc} 0 R/CIDToGIDMap/Identity/DW 500/W[${u.map(([g]) => `${g}[${m(f.adv[g] * f.em)}]`).join('')}]>>`);
      const map = []; for (let i = 0; i < u.length; i += 100) map.push(`${Math.min(100, u.length - i)} beginbfchar\n${u.slice(i, i + 100).map(([g, c]) => `<${hex4(g)}><${u16(c).slice(4)}>`).join('\n')}\nendbfchar`);
      await flate(uni, enc(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /KatiPlan def /CMapType 2 def 1 begincodespacerange <0000><FFFF> endcodespacerange\n${map.join('\n')}\nendcmap end end`));
      obj(id, `<</Type/Font/Subtype/Type0/BaseFont/${name}/Encoding/Identity-H/DescendantFonts[${cid} 0 R]/ToUnicode ${uni} 0 R>>`);
    }
    for (const p of this.pages) {
      const im = []; for (const i of p.img) { const k = n++; im.push(k); if (i.mask) await flate(k, i.b, `/Type/XObject/Subtype/Image/Width ${i.w}/Height ${i.h}/ImageMask true/BitsPerComponent 1`); else obj(k, `<</Type/XObject/Subtype/Image/Width ${i.w}/Height ${i.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${i.b.length}>>`, i.b); }
      const c = n++, k = n++; await flate(c, enc(p.s.join('\n')));
      obj(k, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${n3(p.w * 2.834646)} ${n3(p.h * 2.834646)}]/Contents ${c} 0 R/Resources<</Font<</F1 3 0 R/F2 4 0 R>>${im.length ? `/XObject<<${im.map((x, i) => `/I${i + 1} ${x} 0 R`).join('')}>>` : ''}>>>>`); kids.push(k);
    }
    // PrintScaling None: Der Drucker soll nicht heimlich "auf Seite anpassen", sonst stimmt der Maßstab nicht
    obj(2, `<</Type/Pages/Kids[${kids.map(k => k + ' 0 R').join(' ')}]/Count ${kids.length}>>`); obj(1, '<</Type/Catalog/Pages 2 0 R/ViewerPreferences<</PrintScaling/None/DisplayDocTitle true>>>>'); obj(n, `<</Title<${u16(this.title)}>/Producer(KatiCAD)>>`); const x = len;
    put(`xref\n0 ${n + 1}\n0000000000 65535 f \n`); for (let i = 1; i <= n; i++) put(String(off[i]).padStart(10, '0') + ' 00000 n \n'); put(`trailer\n<</Size ${n + 1}/Root 1 0 R/Info ${n} 0 R>>\nstartxref\n${x}\n%%EOF`);
    const o = new Uint8Array(len); let q = 0; for (const b of parts) { o.set(b, q); q += b.length; } return o;
  }
}

// --- Inhalt malen -----------------------------------------------------------
// o = { color: 'farbe'|'grau'|'sw', lw: Faktor, iso, frames, dpi, minText: kleinste Schrift in mm }
// c = Zugriff auf das Dokument (kommt aus app.js): model(), paper(id), parts, colorOf, weight, raster, diag, O
const lumi = c => (c.r * .3 + c.g * .59 + c.b * .11) / 255, grey = l => { const g = Math.round(l * 255); return `rgb(${g},${g},${g})`; };
export function ink(col, o) { const l = lumi(col); if (o.color === 'sw' || l > .93) return '#000000'; return o.color === 'grau' ? grey(l) : `rgb(${col.r},${col.g},${col.b})`; }
const tint = (col, o) => o.color === 'farbe' || !o.color ? `rgb(${col.r},${col.g},${col.b})` : grey(lumi(col));       // Flächen bleiben auch in Schwarzweiß grau, sonst verdecken sie alles
function line(put, v, pts, w, col, r) { let q = [], lo = [1e9, 1e9], hi = [-1e9, -1e9]; const out = () => { if (q.length > 1 && lo[0] < r.x + r.w && hi[0] > r.x && lo[1] < r.y + r.h && hi[1] > r.y) put.push({ q, w, col }); q = []; lo = [1e9, 1e9]; hi = [-1e9, -1e9]; }; for (const a of pts) { const s = v.toScreen(a); if (!s) { out(); continue; } q.push(s); lo = [Math.min(lo[0], s[0]), Math.min(lo[1], s[1])]; hi = [Math.max(hi[0], s[0]), Math.max(hi[1], s[1])]; } out(); }

function entries(p, v, es, o, c, r, vector) {
  const fills = [], lines = [], tags = [], dots = [];
  for (const e of es) {
    const w = c.weight(e) * o.lw; if (w < 0) continue; const own = c.colorOf(e), col = ink(own, o);                 // Druckstärke "nicht drucken"
    for (const q of c.parts(e)) {
      const qc = q.color ? c.colorOf(q.color, own) : own, cc = q.color ? ink(qc, o) : col, flat = e.type === 'Hatch' || (q.flat && (q.note || c.isFill(e)));
      if (vector) {
        if (flat && q.idx.length) { const t = []; for (let i = 0; i < q.idx.length; i += 3) { const s = [0, 1, 2].map(k => { const j = q.idx[i + k] * 3; return v.toScreen([q.pos[j], q.pos[j + 1], q.pos[j + 2]]); }); if (s.every(Boolean)) t.push(s); } if (t.length) fills.push({ t, col: q.note ? cc : tint(qc, o), top: q.note }); }
        if (o.iso) for (let i = 0; i < q.iso.length; i += 6) line(lines, v, [q.iso.slice(i, i + 3), q.iso.slice(i + 3, i + 6)], w * .5, cc, r);
        if (o.sil && !flat && !q.note) { const s = silhouette(q, v.persp ? v.eye : v.axes().d, v.persp); for (let i = 0; i < s.length; i += 6) line(lines, v, [s.slice(i, i + 3), s.slice(i + 3, i + 6)], w, cc, r); }
        if (!flat || q.note || e.type === 'Hatch') for (const k of q.crv) line(lines, v, k.p, w * (k.w || 1), cc, r);
        for (const a of q.pts) { const s = v.toScreen(a); if (s) fills.push({ t: [[[s[0] - .4, s[1] - .4], [s[0] + .4, s[1] - .4], [s[0] + .4, s[1] + .4], [s[0] - .4, s[1] + .4]]], col: cc, top: true }); }
      }
      for (const t of q.texts) { const f = frame(v, t, o.minText || 0); if (f && f.h > .05 && f.a[0] > r.x - 300 && f.a[0] < r.x + r.w + 300) tags.push({ f, col: cc, t, dim: !!t.mid }); }
      for (const d of q.dots) dots.push([d, cc]);
    }
  }
  // Reihenfolge wie beim Zeichnen von Hand: Flächen, feine Linien, kräftige Linien, Schrift obenauf
  for (const f of fills) if (!f.top) p.fill(f.t, f.col); lines.sort((a, b) => a.w - b.w); for (const l of lines) p.path(l.q, l.w, l.col); for (const f of fills) if (f.top) p.fill(f.t, f.col);
  untangle(tags); const say = (g, halo) => { const { f, col } = g, X = f.X.map(q => q * CAP), U = f.U.map(q => q * CAP); for (const l of f.lines) p.text(l.s, [f.a[0] + f.U[0] * l.k, f.a[1] + f.U[1] * l.k], X, U, col, f.ha, g.t.bold, halo); };
  for (const g of tags) say(g, Math.min(1.1, g.f.h * .5)); for (const g of tags) say(g, 0);
  for (const [d, cc] of dots) { const s = v.toScreen(d.p); if (!s) continue; const h = 2.6, W = textWidth(d.text, true) * h + 2.4, x = s[0] - W / 2, y = s[1] - 2.1; p.fill([[[x + .8, y], [x + W - .8, y], [x + W, y + .8], [x + W, y + 3.4], [x + W - .8, y + 4.2], [x + .8, y + 4.2], [x, y + 3.4], [x, y + .8]]], cc); p.text(d.text, [s[0], s[1] + .95], [h, 0], [0, -h], '#ffffff', 1, true); }
}

// --- Beschriftung entwirren ---------------------------------------------------
// Liegen zwei Texte aufeinander, rückt der unwichtigere ein kleines Stück zur Seite.
// Maßzahlen gehen unter ihre Maßlinie oder an ihr entlang, aber nie aus ihrem Maß heraus,
// sonst wüsste man nicht mehr, wozu die Zahl gehört. Alles andere darf in acht Richtungen.
const hit = (a, b) => {                                                                      // überlappen sich zwei gedrehte Rechtecke? ("Trennachsen")
  for (const q of [a, b]) for (let i = 0; i < 2; i++) { const n = [q[i + 1][1] - q[i][1], q[i][0] - q[i + 1][0]], f = s => s.map(k => k[0] * n[0] + k[1] * n[1]), x = f(a), y = f(b); if (Math.max(...x) <= Math.min(...y) || Math.max(...y) <= Math.min(...x)) return false; } return true;
};
function untangle(tags) {
  if (tags.length > 700) return; const done = [], rank = g => g.f.lines.length > 1 ? 0 : g.dim ? 1 : 2;             // Raumnamen zuerst, dann Maße, dann Nummern
  for (const g of [...tags].sort((a, b) => rank(a) - rank(b) || b.f.h - a.f.h)) {
    const { f } = g, a0 = f.a, box0 = corners(f, .12), move = ([x, y]) => box0.map(k => [k[0] + x, k[1] + y]), free = d => { const b = move(d); return !done.some(q => hit(q, b)); }; let best = [0, 0];
    if (!free(best)) { const X = f.X, U = f.U, w = Math.max(...f.lines.map(l => textWidth(l.s))) * CAP, room = f.room ? Math.max(0, (f.room / f.h - w) / 2) : 5, dirs = g.dim ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1], [1, 0], [-1, 0], [.8, .8], [-.8, .8], [.8, -.8], [-.8, -.8]]; if (g.dim && free([-U[0] * 1.7, -U[1] * 1.7])) best = [-U[0] * 1.7, -U[1] * 1.7]; else search: for (let s = .5; s <= (g.dim ? Math.min(5, room) : 3.5); s += .5) for (const [i, j] of dirs) { const d = [X[0] * i * s + U[0] * j * s, X[1] * i * s + U[1] * j * s]; if (free(d)) { best = d; break search; } } }
    f.a = [a0[0] + best[0], a0[1] + best[1]]; done.push(move(best));
  }
}
export function drawView(p, r, v, o, c, es) {            // eine Modellansicht in das Rechteck r (mm) malen
  v.rect = { ...r }; es ||= c.model(); let n = 0; if (v.mode === 'wire') for (const e of es) for (const q of c.parts(e)) for (const k of q.crv) n += k.p.length;
  const vector = v.mode === 'wire' && n < 150000;       // Linien scharf als Vektoren, nur bei riesigen 3D-Drahtmodellen als Bild
  if (!vector) {                                         // schattierte Ansichten kommen als Bild aufs Papier
    const d = Math.min(o.dpi || p.dpi, p.dpi), k = Math.min(d / 25.4, Math.sqrt(11e6 / (r.w * r.h)), 4096 / Math.max(r.w, r.h)), w = Math.max(2, Math.round(r.w * k)), h = Math.max(2, Math.round(r.h * k));
    const im = c.raster(v, w, h, k * .16 * o.lw, es); if (o.color !== 'farbe') { const g = im.getContext('2d'), q = g.getImageData(0, 0, w, h), a = q.data; for (let i = 0; i < a.length; i += 4) a[i] = a[i + 1] = a[i + 2] = a[i] * .3 + a[i + 1] * .59 + a[i + 2] * .11; g.putImageData(q, 0, 0); } p.image(im, r); v.rect = { ...r };
  }
  v.update(c.O, c.diag); p.clip(r); entries(p, v, es, o, c, r, vector); p.unclip();
}
export function drawSheet(p, pg, o, c) {                 // eine ganze Layoutseite
  const es = c.paper(pg.id), v = c.sheetView(pg), R = { x: 0, y: 0, w: pg.w, h: pg.h }; p.clip(R);
  for (const e of es) if (e.det) { const d = e.det, r = { x: d.x, y: pg.h - d.y - d.h, w: d.w, h: d.h }; drawView(p, r, d.vp.clone(), o, c, c.model(d)); if (o.frames && c.weight(e) >= 0) p.path([[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h], [r.x, r.y]], c.weight(e) * o.lw, ink(c.colorOf(e), o)); }
  v.rect = R; v.update([0, 0, 0], 1000); entries(p, v, es.filter(e => !e.det), { ...o, iso: false, minText: 0 }, c, R, true); p.unclip();
}
