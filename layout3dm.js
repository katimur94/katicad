// ============================================================================
// layout3dm.js – echte Rhino-Layouts lesen und schreiben.
//
// In Rhino ist eine Layoutseite eine "Seitenansicht" (PageView) mit Papiergröße.
// Darauf liegen "Details": Fenster ins Modell mit eigenem Blickwinkel und
// Maßstab. rhino3dm kann Details zwar aus Dateien lesen, bietet aber keinen
// Befehl, um neue zu erzeugen. Deshalb bauen wir das Objekt hier Byte für Byte
// so zusammen, wie Rhino es auf die Platte schreibt.
//
// Aufbau in .3dm-Dateien: alles steckt in "Chunks" (Kisten):
//   [Kennung 4 Byte][Länge 8 Byte][Inhalt …][Prüfsumme CRC32 4 Byte]
// Kisten können Kisten enthalten – wie Schachteln in Schachteln.
// ============================================================================
import { P, A, V } from './geo.js';
import { Viewport } from './view.js';

// CRC32-Prüfsumme: erkennt kaputte Daten. Rhino lehnt falsche Summen ab.
const CT = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
export const crc32 = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = CT[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const join = (...a) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const u32 = x => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, x >>> 0, true); return b; };
const f64 = x => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, x, true); return b; };
const len8 = n => join(u32(n), u32(0));
const chunk = (code, body) => join(u32(code), len8(body.length + 4), body, u32(crc32(body)));
const box = (major, minor, ...k) => chunk(0x40008000, join(u32(major), u32(minor), ...k));   // "anonyme" Kiste mit Versionsnummer
const dv = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
const u = (b, p) => dv(b).getUint32(p, true), d8 = (b, p) => dv(b).getFloat64(p, true);
const from64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const to64 = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const size = (b, p) => u(b, p) >>> 31 ? 0 : u(b, p + 4);                 // "kurze" Kisten haben statt einer Länge nur einen Wert
const DETAIL_ID = join(u32(0xC8C66EFA), Uint8Array.from([0xCB, 0xB3, 0x00, 0x4E, 0x94, 0x40, 0x2A, 0xD6, 0x62, 0x03, 0x37, 0x9E]));

// Nutzdaten eines einzelnen Objekts aus der encode()-Form holen
function classData(e) { const k = from64(e.data); let p = 12; p += 12 + size(k, p); return k.subarray(p + 12, p + 12 + size(k, p) - 4); }
// Eine Ansicht in Bytes umwandeln: in eine leere Datei schreiben und dort herausschneiden
function viewBytes(R, info) {
  const f = new R.File3dm(); f.views.add(info); const o = new R.File3dmWriteOptions(); o.version = 6; const b = f.toByteArray(o);
  let p = 32; while (u(b, p) !== 0x10000015) p += 12 + size(b, p);       // Tabelle "Einstellungen"
  for (p += 12; ; p += 12 + size(b, p)) if (u(b, p) === 0x20008037) { p += 16; return b.slice(p + 12, p + 12 + size(b, p) - 4); }   // Liste der Ansichten
}

// Unsere Viewport-Klasse -> Rhino-Kamera
function setCamera(q, v, diag) {
  const { d, up, right } = v.axes(), far = Math.max(diag * 4, v.size * 40), asp = v.rect.w / v.rect.h;
  if (v.persp) {
    const D = v.dist, n = D / 50, t = v.size * n / D; q.changeToPerspectiveProjection(D, true, 50);
    q.setCameraLocation(P(V.mad(v.target, d, D))); q.setCameraDirection(P(V.mul(d, -D))); q.setCameraUp(P(up)); q.setFrustum(-t * asp, t * asp, -t, t, n, D + far);
  } else {
    q.changeToParallelProjection(true); q.setCameraLocation(P(V.mad(v.target, d, far / 2))); q.setCameraDirection(P(V.mul(d, -far / 2))); q.setCameraUp(P(up)); q.setFrustum(-v.size * asp, v.size * asp, -v.size, v.size, far / 1000, far);
  }
}
// det = { x, y, w, h (mm auf dem Papier, y nach oben), vp, lock }, uf = Modelleinheit in mm
export function makeDetail(R, det, uf, diag) {
  const v = det.vp, info = new R.ViewInfo(); v.rect = { x: 0, y: 0, w: det.w, h: det.h };
  info.name = v.name; info.viewType = R.ViewType.NestedView; info.viewport.id = det.vid ||= crypto.randomUUID();      // Kennung des Fensters. Darüber merkt sich Rhino, welche Ebenen in diesem Detail aus sind
  info.lockedProjection = !!det.lock; setCamera(info.viewport, v, diag);
  const { x, y, w, h } = det, c = R.NurbsCurve.create(false, 1, [[x, y, 0], [x + w, y, 0], [x + w, y + h, 0], [x, y + h, 0], [x, y, 0]].map(P)), e = c.encode();
  const ratio = v.persp ? 0 : h / (2 * v.size * uf);                     // Papier : Modell, z. B. 0,02 für 1:50
  const body = box(1, 1, box(1, 0, viewBytes(R, info)), box(1, 0, classData(e)), f64(ratio));
  const inner = join(chunk(0x2fffb, DETAIL_ID), chunk(0x2fffc, body), u32(0x80027fff), len8(0)), obj = join(u32(0x27ffa), len8(inner.length), inner);
  const g = R.CommonObject.decode({ version: 10000, archive3dm: 60, opennurbs: e.opennurbs, data: to64(obj) }); if (!g) throw Error('Detail konnte nicht erzeugt werden.'); return g;
}
// 16 Bytes -> übliche Schreibweise einer Kennung (die ersten drei Gruppen stehen verdreht in der Datei)
const uuid = (b, p) => { const h = i => b[p + i].toString(16).padStart(2, '0'); return [[3, 2, 1, 0], [5, 4], [7, 6], [8, 9], [10, 11, 12, 13, 14, 15]].map(g => g.map(h).join('')).join('-'); };
// Rhino-Detail -> unsere Beschreibung
export function readDetail(R, g, attr, diagHint = 1000) {
  const b = g.getBoundingBox(true), det = { x: b.Min.X, y: b.Min.Y, w: b.Max.X - b.Min.X, h: b.Max.Y - b.Min.Y, lock: g.isProjectionLocked }, v = det.vp = new Viewport('top', attr.getUserString('RhinoEdit.Modus') || 'wire');
  v.rect = { x: 0, y: 0, w: det.w, h: det.h };
  try {
    const k = classData(g.encode()); let p = 12 + 8 + 12 + 8;            // zwei Kisten auspacken, dann beginnt die Ansicht
    while (u(k, p) !== 0x2000823b) p += 12 + size(k, p);                 // Kiste mit der Kamera
    p += 12 + 1 + 12; const persp = u(k, p) === 2; p += 4; const n = []; for (let i = 0; i < 24; i++) n.push(d8(k, p + i * 8));
    const loc = n.slice(0, 3), cx = n.slice(9, 12), cy = n.slice(12, 15), cz = n.slice(15, 18), [l, r, bo, to, near, far] = n.slice(18); det.vid = R && uuid(k, p + 192 + 24);
    if (persp) {
      const D = Math.max(near * 2, V.len(n.slice(3, 6)) > near ? V.len(n.slice(3, 6)) : diagHint); v.setType('persp'); v.fov = 2 * Math.atan(to / near) * 180 / Math.PI; v.az = Math.atan2(cz[1], cz[0]); v.el = Math.asin(Math.max(-1, Math.min(1, cz[2]))); v.size = to / near * D; v.target = V.mad(loc, cz, -D);
    } else {
      v.setPlane(cx, cy, cz); v.size = (to - bo) / 2; v.target = V.mad(V.mad(V.mad(loc, cx, (l + r) / 2), cy, (bo + to) / 2), cz, -(near + far) / 2);
    }
  } catch (x) { console.warn('Detail', x); }
  return det;
}
// Seiten: aus der Datei lesen und beim Speichern abgleichen
export function readPages(R, f) { const out = []; for (let i = 0; i < f.views.count; i++) { const v = f.views.get(i); if (v.viewType.value !== R.ViewType.PageView.value) continue; const s = v.getPageSettings(); out.push({ id: v.viewport.id, name: v.name || 'Layout ' + (out.length + 1), w: s.widthMillimeters || 297, h: s.heightMillimeters || 210, orig: true }); } return out; }
export function writePages(R, f, pages) {
  const have = new Map(); for (let i = f.views.count - 1; i >= 0; i--) { const v = f.views.get(i); if (v.viewType.value !== R.ViewType.PageView.value) continue; const p = pages.find(q => q.id === v.viewport.id); if (!p) f.views.delete(i); else have.set(p.id, v); }
  pages.forEach((p, n) => {
    const old = have.get(p.id); if (old && p.orig) return; const v = old || new R.ViewInfo(), s = new R.PageSettings(); v.name = p.name; v.viewType = R.ViewType.PageView; s.widthMillimeters = p.w; s.heightMillimeters = p.h; s.pageNumber = n + 1; v.setPageSettings(s);
    const q = v.viewport; q.id = p.id; q.changeToParallelProjection(true); q.setCameraLocation(P([p.w / 2, p.h / 2, 100])); q.setCameraDirection(P([0, 0, -100])); q.setCameraUp(P([0, 1, 0])); q.setFrustum(-p.w * .55, p.w * .55, -p.h * .55, p.h * .55, 1, 1000); if (!old) f.views.add(v);
  });
}

// Benannte Ansichten ("NamedView" in Rhino) lesen und schreiben. Unveränderte bleiben genau so, wie Rhino sie gespeichert hat
export function readViews(R, f) {
  const out = []; for (let i = 0; i < f.namedViews.count; i++) try {
    const w = f.namedViews.get(i), q = w.viewport, loc = A(q.cameraLocation), z = V.norm(V.mul(A(q.cameraDirection), -1)), v = new Viewport('persp', 'shade'); if (!q.isPerspectiveProjection) { v.setType('top'); v.setPlane(A(q.cameraX), A(q.cameraY), z); v.size = (q.frustumTop - q.frustumBottom) / 2; v.target = A(q.targetPoint); } else { const D = Math.max(1e-6, V.dist(loc, A(q.targetPoint))) || 100; v.fov = 2 * Math.atan(q.frustumTop / q.frustumNear) * 180 / Math.PI; v.az = Math.atan2(z[1], z[0]); v.el = Math.asin(Math.max(-1, Math.min(1, z[2]))); v.target = V.mad(loc, z, -D); v.size = D * Math.tan(v.fov * Math.PI / 360); }
    v.name = w.name; out.push({ name: w.name || 'Ansicht ' + (i + 1), v, orig: i });
  } catch { } return out;
}
export function writeViews(R, f, views, diag) {
  const n = f.namedViews.count; if (!views || views.length === n && views.every((w, i) => w.orig === i)) return; const old = []; for (let i = 0; i < n; i++) old.push(f.namedViews.get(i)); f.namedViews.clear();
  for (const w of views) { if (w.orig !== undefined && old[w.orig]) { f.namedViews.add(old[w.orig]); continue; } const i = new R.ViewInfo(), v = w.v.clone(); if (!(v.rect?.w > 0)) v.rect = { x: 0, y: 0, w: 1600, h: 1000 }; i.name = w.name; setCamera(i.viewport, v, diag); if (v.persp) i.viewport.targetPoint = P(v.target); f.namedViews.add(i); }
}
