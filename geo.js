// ============================================================================
// geo.js – übersetzt Rhino-Geometrie (NURBS, Breps, Netze …) in das, was eine
// Grafikkarte zeichnen kann: kurze Liniensegmente und Dreiecke.
//
// Warum ist das nötig?  In einer .3dm-Datei steht eine Kugel als exakte
// mathematische Fläche. Grafikkarten kennen aber nur Punkte, Linien, Dreiecke.
// Rhino selbst macht das genauso ("Render-Netz"). Steckt in der Datei schon so
// ein Render-Netz, nehmen wir das. Sonst rechnen wir hier selbst eins aus.
// ============================================================================
import { ShapeUtils, Vector2 } from 'three';

let R = null;                       // die rhino3dm-Bibliothek, wird beim Start gesetzt
export const setRhino = r => { R = r; };

// --- Kleine Vektor-Helfer ---------------------------------------------------
// Intern rechnen wir mit einfachen Arrays [x, y, z] in voller Genauigkeit
// (double). rhino3dm möchte dagegen Objekte der Form {X, Y, Z}.
export const P = a => ({ X: a[0], Y: a[1], Z: a[2] });   // Array  -> rhino3dm
export const A = p => [p.X, p.Y, p.Z];                   // rhino3dm -> Array
export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],   // a + b*s
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  mid: (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
};
// Rhino-Transform (4x4-Matrix mit Feldern M00..M33) auf einen Punkt anwenden
export const applyX = (m, p) => [
  m.M00 * p[0] + m.M01 * p[1] + m.M02 * p[2] + m.M03,
  m.M10 * p[0] + m.M11 * p[1] + m.M12 * p[2] + m.M13,
  m.M20 * p[0] + m.M21 * p[1] + m.M22 * p[2] + m.M23];

// "Versuch es, sonst Ersatzwert": die Rhino-Bibliothek wirft bei kaputter
// Geometrie Fehler. Ein defektes Objekt soll nie die ganze Datei blockieren.
const tryDo = (f, fallback) => { try { return f(); } catch { return fallback; } };

// --- Kurven abtasten --------------------------------------------------------
// Ergebnis ist eine Liste von Kurvenstücken: { kind, p:[Punkte], circ? }
//   kind 'line'  = gerade Strecke       kind 'poly' = Polylinie
//   kind 'curve' = gebogene Kurve; circ merkt sich Kreis/Bogen für "Zentrum"
export function sampleCurve(c) {
  const n = c.constructor.name;
  if (n === 'PolyCurve') {                       // zusammengesetzte Kurve: Stück für Stück
    const out = [];
    for (let i = 0; i < c.segmentCount; i++) out.push(...sampleCurve(c.segmentCurve(i)));
    return out;
  }
  if (n === 'PolylineCurve') {
    const p = [];
    for (let i = 0; i < c.pointCount; i++) p.push(A(c.point(i)));
    return [{ kind: 'poly', p }];
  }
  if (n === 'LineCurve' || tryDo(() => c.isLinear(1e-9), false))
    return [{ kind: 'line', p: [A(c.pointAtStart), A(c.pointAtEnd)] }];

  const spans = [...c.spanVector()];             // Parameterwerte an den Knoten
  if (c.degree === 1) return [{ kind: 'poly', p: spans.map(t => A(c.pointAt(t))) }];

  // Je stärker ein Abschnitt gebogen ist, desto mehr Zwischenpunkte bekommt er.
  const p = [A(c.pointAt(spans[0]))];
  for (let s = 0; s + 1 < spans.length; s++) {
    const a = spans[s], b = spans[s + 1], probe = [0, .25, .5, .75, 1].map(f => A(c.pointAt(a + (b - a) * f)));
    const k = Math.max(2, Math.min(48, Math.ceil(turning(probe) / 0.09)));
    for (let i = 1; i <= k; i++) p.push(A(c.pointAt(a + (b - a) * i / k)));
  }
  let circ = null;
  const arc = tryDo(() => c.tryGetArc(1e-4), null);
  if (arc && arc[0]) {
    const a = arc[1], pl = a.Plane;
    circ = { c: A(pl.Origin), r: a.Radius, x: A(pl.XAxis), y: A(pl.YAxis), a0: a.AngleDomain.T0, a1: a.AngleDomain.T1 };
  }
  return [{ kind: 'curve', p, circ }];
}
// Summe aller Richtungswechsel entlang eines Linienzugs (im Bogenmaß)
function turning(p) {
  let sum = 0;
  for (let i = 1; i + 1 < p.length; i++) {
    const a = V.sub(p[i], p[i - 1]), b = V.sub(p[i + 1], p[i]), l = V.len(a) * V.len(b);
    if (l > 0) sum += Math.acos(Math.max(-1, Math.min(1, V.dot(a, b) / l)));
  }
  return sum;
}

// --- Flächen vernetzen ------------------------------------------------------
// Eine NURBS-Fläche hat zwei Parameter u und v (wie Längen- und Breitengrad).
// Ungetrimmte Flächen: einfach ein Gitter in u/v legen.
// Getrimmte Flächen (mit Rand oder Löchern): Rand in der u/v-Ebene als Vieleck
// nehmen, in Dreiecke zerlegen und zu große Dreiecke weiter teilen.
function paramSteps(f, dir) {
  const spans = [...f.getSpanVector(dir)], other = f.domain(1 - dir), out = [spans[0]];
  for (let s = 0; s + 1 < spans.length; s++) {
    const a = spans[s], b = spans[s + 1]; let ang = 0;
    for (const g of [.2, .5, .8]) {
      const w = other.T0 + (other.T1 - other.T0) * g;
      const pr = [0, .25, .5, .75, 1].map(h => { const t = a + (b - a) * h; return A(dir ? f.pointAt(w, t) : f.pointAt(t, w)); });
      ang = Math.max(ang, turning(pr) * 4 / 3);
    }
    const k = Math.max(1, Math.min(24, Math.ceil(ang / 0.15)));
    for (let i = 1; i <= k; i++) out.push(a + (b - a) * i / k);
  }
  return out;
}
function trimLoops(f) {
  const outer = [], holes = [];
  for (let l = 0; l < f.loops.count; l++) {
    const loop = f.loops.get(l), poly = [];
    for (let t = 0; t < loop.trims.count; t++) {
      const tr = loop.trims.get(t), sp = tryDo(() => [...tr.spanVector()], [tr.domain.T0, tr.domain.T1]);
      const flat = tryDo(() => tr.isLinear(1e-9), false), k = flat ? 1 : tr.degree === 1 ? 1 : 16;
      const ts = flat ? [tr.domain.T0, tr.domain.T1] : sp;
      for (let s = 0; s + 1 < ts.length; s++) for (let i = 0; i < k; i++) {
        const q = tr.pointAt(ts[s] + (ts[s + 1] - ts[s]) * i / k); poly.push(new Vector2(q.X, q.Y));
      }
    }
    const clean = poly.filter((q, i) => { const o = poly[(i + 1) % poly.length]; return Math.hypot(q.x - o.x, q.y - o.y) > 1e-12; });
    if (clean.length > 2) (loop.loopType.value === R.BrepLoopType.Outer.value ? outer : holes).push(clean);
  }
  return { outer: outer[0], holes };
}
const inside = (polys, x, y) => {                // Punkt im Vieleck? (gerade/ungerade-Regel)
  let c = false;
  for (const p of polys) for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if ((p[i].y > y) !== (p[j].y > y) && x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x) c = !c;
  return c;
};

function faceToMesh(f, m, iso) {
  const cached = tryDo(() => f.getMesh(R.MeshType.Any), null);
  const flat = tryDo(() => f.isPlanar(1e-6), false);
  const rect = f.isSurface;
  let loops = null;
  const getLoops = () => loops || (loops = trimLoops(f));

  if (cached && cached.faces.count) addBuffers(m, cached.toThreejsBuffers(false));
  else {
    const uv = [], tri = [];
    const us = flat ? [f.domain(0).T0, f.domain(0).T1] : paramSteps(f, 0);
    const vs = flat ? [f.domain(1).T0, f.domain(1).T1] : paramSteps(f, 1);
    if (rect) {
      for (const v of vs) for (const u of us) uv.push([u, v]);
      const w = us.length;
      for (let j = 0; j + 1 < vs.length; j++) for (let i = 0; i + 1 < w; i++) {
        const a = j * w + i; tri.push([a, a + 1, a + w + 1], [a, a + w + 1, a + w]);
      }
    } else {
      const { outer, holes } = getLoops();
      if (!outer) return;
      for (const q of [outer, ...holes].flat()) uv.push([q.x, q.y]);
      tri.push(...ShapeUtils.triangulateShape(outer, holes).map(t => [...t]));
      if (!flat) refine(uv, tri, (f.domain(0).T1 - f.domain(0).T0) / (us.length - 1), (f.domain(1).T1 - f.domain(1).T0) / (vs.length - 1));
    }
    // u/v-Werte in echte 3D-Punkte und Normalen umrechnen
    const base = m.pos.length / 3, rev = f.orientationIsReversed, pts = [], nrm = [];
    for (const [u, v] of uv) {
      const p = A(f.pointAt(u, v)), n = tryDo(() => A(f.normalAt(u, v)), [0, 0, 1]);
      pts.push(p); nrm.push(n); m.pos.push(p[0], p[1], p[2]);
      const s = rev ? -1 : 1; m.nrm.push(n[0] * s, n[1] * s, n[2] * s);
    }
    for (let [a, b, c] of tri) {
      const g = V.cross(V.sub(pts[b], pts[a]), V.sub(pts[c], pts[a]));
      if (V.len(g) === 0) continue;                                     // entartetes Dreieck (z. B. am Kugelpol)
      const s = V.dot(g, V.add(V.add(nrm[a], nrm[b]), nrm[c]));
      if ((s < 0) !== !!rev) [b, c] = [c, b];                          // Umlaufsinn passend zur Normalen
      m.idx.push(base + a, base + b, base + c);
    }
  }
  // Isokurven: die feinen Linien auf gebogenen Flächen, wie Rhino sie zeigt
  if (iso && !flat) for (const dir of [0, 1]) {
    const sp = [...f.getSpanVector(dir)]; let at = sp.slice(1, -1);
    if (!at.length) at = [(sp[0] + sp[1]) / 2];
    if (at.length > 14) at = at.filter((_, i) => i % Math.ceil(at.length / 14) === 0);
    const os = paramSteps(f, 1 - dir), polys = rect ? null : [getLoops().outer, ...getLoops().holes].filter(Boolean);
    for (const t of at) for (let i = 0; i + 1 < os.length; i++) for (let k = 0; k < (rect ? 1 : 4); k++) {
      const n = rect ? 1 : 4, a = os[i] + (os[i + 1] - os[i]) * k / n, b = os[i] + (os[i + 1] - os[i]) * (k + 1) / n, mid = (a + b) / 2;
      if (polys && !(dir ? inside(polys, mid, t) : inside(polys, t, mid))) continue;
      const p = A(dir ? f.pointAt(a, t) : f.pointAt(t, a)), q = A(dir ? f.pointAt(b, t) : f.pointAt(t, b));
      iso.push(...p, ...q);
    }
  }
}
// Teilt alle Dreiecks-Kanten, die länger als eine Gitterzelle sind. Der
// Mittelpunkt jeder Kante wird gemerkt, damit Nachbardreiecke denselben Punkt
// benutzen und keine Risse entstehen.
function refine(uv, tri, su, sv, keep) {
  for (let round = 0; round < 7 && tri.length < 20000; round++) {
    const midOf = new Map(); let split = false;
    const mid = (a, b) => {
      if (Math.max(Math.abs(uv[a][0] - uv[b][0]) / su, Math.abs(uv[a][1] - uv[b][1]) / sv) <= 1.01) return -1;
      const key = a < b ? a + '_' + b : b + '_' + a; if (keep?.has(key)) return -1;       // Randkanten nie teilen
      if (!midOf.has(key)) { midOf.set(key, uv.length); uv.push([(uv[a][0] + uv[b][0]) / 2, (uv[a][1] + uv[b][1]) / 2]); }
      split = true; return midOf.get(key);
    };
    const next = [];
    for (const [a, b, c] of tri) {
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      const n = (ab >= 0) + (bc >= 0) + (ca >= 0);
      if (!n) next.push([a, b, c]);
      else if (n === 3) next.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
      else {
        // so drehen, dass die Fälle "eine" bzw. "zwei" geteilte Kanten immer gleich liegen
        let [x, y, z, xy, yz, zx] = [a, b, c, ab, bc, ca];
        while (n === 1 ? xy < 0 : zx >= 0) [x, y, z, xy, yz, zx] = [y, z, x, yz, zx, xy];
        if (n === 1) next.push([x, xy, z], [xy, y, z]);
        else next.push([xy, y, yz], [x, xy, yz], [x, yz, z]);
      }
    }
    tri.length = 0; for (const t of next) tri.push(t);
    if (!split) break;
  }
}
function addBuffers(m, b) {
  const base = m.pos.length / 3, n = b.position.length;
  for (let i = 0; i < n; i++) { m.pos.push(b.position[i]); m.nrm.push(b.normal ? b.normal[i] : 0); }
  for (let i = 0; i < b.index.length; i++) m.idx.push(base + b.index[i]);
  if (!b.normal || !b.normal.length) m.noNormals = true;
}

// --- Hauptfunktion: ein Rhino-Objekt -> Anzeigedaten ------------------------
// ctx = { child(id), idef(id), solidHatch(index), unit } liefert Zusatzwissen aus der Datei.
// Rückgabe: Liste von Teilen. Normale Objekte haben genau eins, Blöcke mehrere.
export function buildParts(g, ctx, depth = 0) {
  const t = g.constructor.name;
  const part = { crv: [], iso: [], pos: [], nrm: [], idx: [], pts: [], texts: [], dots: [], color: null };
  if (t === 'InstanceReferenceGeometry') {              // Block: Inhalt holen und mit der Block-Matrix verschieben
    const def = ctx.idef(g.parentIdefId), x = g.xform, out = [];
    if (def && depth < 8) for (const id of def.ids) {
      const ch = ctx.child(id); if (!ch) continue;
      for (const q of buildParts(ch.geo, ctx, depth + 1)) out.push(transformPart(q, x, q.color || ch));
    }
    return out;
  }
  if (t === 'Point') part.pts.push(A(g.location));
  else if (t === 'PointCloud') for (const q of g.getPoints()) part.pts.push(A(q));
  else if (t === 'DetailView') { const b = g.getBoundingBox(true), [x, y, X, Y] = [b.Min.X, b.Min.Y, b.Max.X, b.Max.Y]; part.crv.push({ kind: 'poly', p: [[x, y, 0], [X, y, 0], [X, Y, 0], [x, Y, 0], [x, y, 0]] }); }
  else if (t === 'TextDot') part.dots.push({ p: A(g.point), text: g.text });
  else if (g instanceof R.AnnotationBase) annotation(g, part, ctx);
  else if (g instanceof R.Curve) part.crv = sampleCurve(g);
  else if (t === 'Brep') brep(g, part);
  else if (t === 'Extrusion') {
    const m = tryDo(() => g.getMesh(R.MeshType.Any), null), b = g.toBrep();
    if (m && m.faces.count) { addBuffers(part, m.toThreejsBuffers(false)); brep(b, part, true); } else brep(b, part);
  }
  else if (t === 'SubD') {                              // SubD: Kontrollnetz zweimal glätten, dann als Netz zeigen
    const s = g.duplicate(); s.subdivide(2);
    mesh(R.Mesh.createFromSubDControlNet(s), part);
  }
  else if (t === 'Mesh') mesh(g, part);
  else if (t === 'Hatch') {
    const b = g.toBrep(), tmp = { crv: [], iso: [], pos: [], nrm: [], idx: [] };
    brep(b, tmp); part.crv = tmp.crv;
    if (ctx.solidHatch(g.patternIndex)) { part.pos = tmp.pos; part.nrm = tmp.nrm; part.idx = tmp.idx; }
  }
  else if (g instanceof R.Surface) brep(g.toBrep(), part);
  else return [];                                        // Lichter, Schnittebenen usw.: bleiben in der Datei, werden nicht gezeichnet
  return [part];
}
function brep(b, part, onlyLines) {
  const nf = b.faces.count, wantIso = nf < 4000 ? part.iso : null;
  for (let i = 0; i < b.edges.count; i++) tryDo(() => { for (const c of sampleCurve(b.edges.get(i))) { c.edge = true; part.crv.push(c); } });
  const m = onlyLines ? { pos: [], nrm: [], idx: [] } : part;
  for (let i = 0; i < nf; i++) tryDo(() => faceToMesh(b.faces.get(i), m, wantIso));
}
function mesh(m, part) {
  if (!m) return;
  addBuffers(part, m.toThreejsBuffers(false));
  const n = m.faces.count, q = m.faces.toIntArray(false), step = q.length / n, P0 = i => [part.pos[i * 3], part.pos[i * 3 + 1], part.pos[i * 3 + 2]];
  if (n > 150000) return;                                // Riesennetz: ohne Drahtlinien, sonst wird es zäh
  // Kanten sammeln. Kanten zwischen zwei Flächen in derselben Ebene lassen wir weg,
  // scharfe Kanten (über 25°) zeichnen wir kräftig, der Rest sind feine Netzlinien.
  const key = i => part.pos[i * 3] + ',' + part.pos[i * 3 + 1] + ',' + part.pos[i * 3 + 2], ids = new Map(), num = i => { const k = key(i); let v = ids.get(k); if (v === undefined) ids.set(k, v = ids.size); return v; }, edges = new Map();
  for (let f = 0; f < n; f++) {
    const c = []; for (let k = 0; k < step; k++) { const v = q[f * step + k]; if (c[c.length - 1] !== v) c.push(v); } if (c.length < 3) continue;
    const nv = V.norm(V.cross(V.sub(P0(c[1]), P0(c[0])), V.sub(P0(c[2]), P0(c[0]))));
    for (let k = 0; k < c.length; k++) { const a = c[k], b = c[(k + 1) % c.length], x = num(a), y = num(b); if (x === y) continue; const id = x < y ? x * 4194304 + y : y * 4194304 + x, e = edges.get(id); if (!e) edges.set(id, { a, b, n: nv, c: 2 }); else e.c = V.dot(e.n, nv); }
  }
  for (const e of edges.values()) if (e.c < .906 || e.c === 2) part.crv.push({ kind: 'line', p: [P0(e.a), P0(e.b)], edge: true }); else if (e.c < .99999) part.iso.push(...P0(e.a), ...P0(e.b));
  part.meshVerts = true;
  // Liegen alle Ecken in einer Ebene? Dann ist es kein Körper, sondern eine Fläche auf einem Plan.
  if (n < 60000 && part.pos.length > 8) { const o = P0(0); let nn = null, big = 0; for (let i = 0; i < part.idx.length && i < 3000; i += 3) { const k = V.cross(V.sub(P0(part.idx[i + 1]), P0(part.idx[i])), V.sub(P0(part.idx[i + 2]), P0(part.idx[i]))), l = V.len(k); if (l > big) { big = l; nn = V.mul(k, 1 / l); } } let r = 0, d = 0; for (let i = 0; nn && i < part.pos.length / 3; i++) { const q = V.sub(P0(i), o); r = Math.max(r, V.len(q)); d = Math.max(d, Math.abs(V.dot(q, nn))); } part.flat = !!nn && d <= r * 1e-5; }
}
// --- Texte und Maße -----------------------------------------------------------
// Texthöhe, Pfeilgröße usw. stehen in Rhino NICHT am Objekt, sondern in seinem
// Bemaßungsstil ("DimensionStyle"). Fragt man nur das Objekt, bekommt man den
// Standardwert 1. Bei einem Modell in Metern wäre die Schrift dann 1 m hoch!
// getDimensionStyle mischt den Stil mit den Abweichungen, die am Objekt stehen.
function styleOf(g, ctx) {
  const p = tryDo(() => ctx.dimStyle(g.dimensionStyleId), null), s = p && tryDo(() => g.getDimensionStyle(p), null), k = ctx.paper ? 1 : tryDo(() => (s || g).dimensionScale, 1) || 1,       // der Modellfaktor gilt in Rhino nur im Modell, nicht auf dem Papier
    n = (f, d) => { const v = tryDo(f, d); return (v > 0 ? v : d) * k; };
  const h = n(() => (s || g).textHeight, 1), num = (f, d) => tryDo(f, d) ?? d;
  return { s, h, arrow: s ? num(() => s.arrowLength, 0) * k : n(() => g.arrowSize, h / k), lead: s ? num(() => s.leaderArrowLength, 0) * k : n(() => g.leaderArrowSize, h / k), gap: s ? num(() => s.textGap, h * .3 / k) * k : h * .35,
    ext: s ? num(() => s.extensionLineExtension, 0) * k : h * .5, off: s ? num(() => s.extensionLineOffset, 0) * k : h * .3, a1: num(() => (s ? s.arrowType1 : g.arrowheadType1).value, 2), a2: num(() => (s ? s.arrowType2 : g.arrowheadType2).value, 2), al: num(() => (s ? s.leaderArrowType : null).value, 2),
    loc: num(() => s.dimTextLocation.value, 0), x1: num(() => s.suppressExtension1, false), x2: num(() => s.suppressExtension2, false), dec: num(() => s.lengthResolution, 2), fwd: num(() => s.drawForward, true) };
}
// Pfeilspitze am Punkt p, die von q her kommt. type = Nummer aus Rhino (2 = Dreieck, 3 = Punkt, 4 = Schrägstrich …)
function arrowHead(part, p, q, n, size, type) {
  const d = V.sub(q, p), l = V.len(d); if (l < 1e-9 || !(size > 0) || !type) return; const s = Math.min(size, l / 2.5), u = V.mul(d, 1 / l), w = V.norm(V.cross(n, u)), at = (a, b) => V.add(V.mad(p, u, a * s), V.mul(w, b * s));
  const solid = (...pts) => { const b = part.pos.length / 3; for (const a of pts) { part.pos.push(...a); part.nrm.push(...n); } for (let i = 1; i + 1 < pts.length; i++) part.idx.push(b, b + i, b + i + 1); part.flat = true; };
  if (type === 4) return part.crv.push({ kind: 'line', p: [at(-.5, -.5), at(.5, .5)], w: 2 });                      // Schrägstrich, wie Architekten ihn zeichnen (kräftiger)
  if (type === 6) return part.crv.push({ kind: 'poly', p: [at(1, .27), p, at(1, -.27)] });                       // offener Pfeil
  if (type === 3) return solid(...Array.from({ length: 16 }, (_, i) => at(Math.cos(i * Math.PI / 8) * .3, Math.sin(i * Math.PI / 8) * .3)));
  if (type === 7) return solid(at(-.25, -.25), at(.25, -.25), at(.25, .25), at(-.25, .25));
  const b = { 5: .27, 8: .1, 9: .07 }[type] || .165; solid(p, at(1, b), at(1, -b));                                // gefülltes Dreieck
}
function annotation(g, part, ctx) {
  const pl = g.plane, o = A(pl.Origin), x = A(pl.XAxis), y = A(pl.YAxis), n = V.norm(V.cross(x, y)), S = styleOf(g, ctx), h = S.h;
  const at = (u, v) => V.mad(V.mad(o, x, u), y, v), ln = (...p) => part.crv.push({ kind: p.length > 2 ? 'poly' : 'line', p });
  let text = tryDo(() => g.plainText, '') || ''; part.note = true;
  if (g.constructor.name === 'TextEntity') {
    // Die Ausrichtung steckt in textHorizontal/VerticalAlignment (0 = links/oben)
    part.texts.push({ o, x, y, h, text, bold: tryDo(() => g.isAllBold(), false) || tryDo(() => g.font.bold, false), fwd: S.fwd, ha: tryDo(() => (S.s || g).textHorizontalAlignment.value, 0), va: tryDo(() => (S.s || g).textVerticalAlignment.value, 0) });
    return;
  }
  const type = g.constructor.name, pts = tryDo(() => g.get3dPoints().slice(1).map(A), null);
  // Gemessener Wert mit so vielen Nachkommastellen, wie der Stil verlangt. "<>" ist Rhinos Platzhalter dafür.
  const value = v => { const m = ((S.s && type === 'LinearDimension' && tryDo(() => g.getDistanceDisplayText(ctx.units(), S.s), '')) || v.toFixed(S.dec)).replace(/^([^.]*\d)\.(\d+[^.]*)$/, '$1,$2');     // deutsches Komma return !text ? m : text.replace('<>', m); };
  if (type === 'Leader') {                                // Hinweislinie: Linienzug mit Pfeil am Anfang, Text am Ende
    const q = tryDo(() => [...g.points3D].map(A), []); if (q.length > 1) { ln(...q); arrowHead(part, q[0], q[1], n, S.lead, S.al); }
    const e = q[q.length - 1] || o, left = q.length > 1 && V.dot(V.sub(e, q[q.length - 2]), x) < 0; part.texts.push({ o: V.mad(e, x, left ? -h * .4 : h * .4), x, y, h, text, ha: left ? 2 : 0, va: 3 }); return;
  }
  if (type === 'LinearDimension' && pts) {
    const [e1, e2, a1, a2] = pts, ext = (p, q) => { const d = V.sub(q, p), l = V.len(d); if (l < 1e-9) return; const k = V.mul(d, 1 / l); ln(V.mad(p, k, Math.min(S.off, l * .5)), V.mad(q, k, S.ext)); };   // Maßhilfslinien: kleiner Abstand zum Objekt
    if (!S.x1) ext(e1, a1); if (!S.x2) ext(e2, a2); const l = V.dist(a1, a2), dir = l > 1e-9 ? V.mul(V.sub(a2, a1), 1 / l) : x, over = S.a1 === 4 ? S.ext * .6 : 0; ln(V.mad(a1, dir, -over), V.mad(a2, dir, over)); arrowHead(part, a1, a2, n, S.arrow, S.a1); arrowHead(part, a2, a1, n, S.arrow, S.a2);
    const m = V.mid(a1, a2), up = V.norm(V.cross(n, dir)), s = V.dot(up, y) < 0 ? -1 : 1, Y = V.mul(up, s), X = V.mul(dir, s);
    part.texts.push({ o: S.loc === 1 ? m : V.mad(m, Y, S.gap * (S.loc === 2 ? -1 : 1)), x: X, y: Y, h, text: value(l), ha: 1, va: S.loc === 1 ? 3 : S.loc === 2 ? 0 : 5, mid: m, room: l }); return;
  }
  if (g instanceof R.Dimension) {
    const tp = tryDo(() => g.textPosition, { X: 0, Y: 0 }), q = at(tp.X, tp.Y); part.texts.push({ o: q, x, y, h, text: value(+tryDo(() => g.numericValue, 0)), ha: 1, va: 3, mid: q });
  } else if (pts) { ln(...pts); part.texts.push({ o: pts[pts.length - 1], x, y, h, text, ha: 0, va: 3 }); }
  else part.texts.push({ o, x, y, h, text, ha: 0, va: 3 });
}
function transformPart(q, m, color) {
  const tp = p => applyX(m, p), vec = v => V.norm(V.sub(tp(v), tp([0, 0, 0]))), flat = a => { const o = []; for (let i = 0; i < a.length; i += 3) o.push(...tp([a[i], a[i + 1], a[i + 2]])); return o; };
  const nrm = []; for (let i = 0; i < q.nrm.length; i += 3) nrm.push(...vec([q.nrm[i], q.nrm[i + 1], q.nrm[i + 2]]));
  const s = V.len(V.sub(tp([1, 0, 0]), tp([0, 0, 0])));
  return { ...q, color, pos: flat(q.pos), iso: flat(q.iso), nrm, pts: q.pts.map(tp), dots: q.dots.map(d => ({ ...d, p: tp(d.p) })),
    texts: q.texts.map(e => ({ ...e, o: tp(e.o), mid: e.mid && tp(e.mid), x: vec(e.x), y: vec(e.y), h: e.h * s })),
    crv: q.crv.map(c => ({ ...c, p: c.p.map(tp), circ: c.circ && { ...c.circ, c: tp(c.circ.c), r: c.circ.r * s, x: vec(c.circ.x), y: vec(c.circ.y) } })) };
}

// --- Umrisslinien (Silhouetten) ---------------------------------------------
// Ein Zylinder hat an der Seite keine Kante, trotzdem sieht man dort einen Umriss.
// Er verläuft da, wo ein Dreieck zu uns zeigt und sein Nachbar von uns weg.
// persp: k = Augpunkt, sonst k = Blickrichtung zur Kamera.
export function silhouette(q, k, persp) {
  if (!q.idx.length || q.idx.length > 600000) return []; const P0 = i => [q.pos[i * 3], q.pos[i * 3 + 1], q.pos[i * 3 + 2]];
  if (!q.adj) {                                          // Nachbarschaften einmal ausrechnen und merken
    let m = 1e-9; for (const x of q.pos) m = Math.max(m, Math.abs(x)); const tol = m * 1e-7, ids = new Map(), id = []; for (let i = 0; i < q.pos.length; i += 3) { const s = Math.round(q.pos[i] / tol) + ',' + Math.round(q.pos[i + 1] / tol) + ',' + Math.round(q.pos[i + 2] / tol); let v = ids.get(s); if (v === undefined) ids.set(s, v = i / 3); id.push(v); }
    const map = new Map(), n = []; for (let i = 0; i < q.idx.length; i += 3) { const t = [0, 1, 2].map(j => id[q.idx[i + j]]), a = P0(t[0]); n.push(V.norm(V.cross(V.sub(P0(t[1]), a), V.sub(P0(t[2]), a)))); for (let j = 0; j < 3; j++) { const a = t[j], b = t[(j + 1) % 3]; if (a === b) continue; const key = a < b ? a * 4194304 + b : b * 4194304 + a, e = map.get(key); e ? e.f.push(i / 3) : map.set(key, { a, b, d: a < b, f: [i / 3] }); } } q.adj = { e: [...map.values()].filter(e => e.f.length === 2), n };
  }
  const out = []; for (const e of q.adj.e) { const a = P0(e.a), d = persp ? V.sub(k, a) : k, s = V.dot(q.adj.n[e.f[0]], d), t = V.dot(q.adj.n[e.f[1]], d); if ((s > 1e-9) !== (t > 1e-9) && V.dot(q.adj.n[e.f[0]], q.adj.n[e.f[1]]) > .5) out.push(...a, ...P0(e.b)); } return out;
}

// --- Messen -----------------------------------------------------------------
// Länge: erst grob, dann doppelt so fein summieren. Aus beiden Werten lässt
// sich der Restfehler herausrechnen (Richardson-Extrapolation).
export function curveLength(c) {
  if (c.constructor.name === 'PolyCurve') { let s = 0; for (let i = 0; i < c.segmentCount; i++) s += curveLength(c.segmentCurve(i)); return s; }
  const sp = [...c.spanVector()], sum = n => { let s = 0; for (let k = 0; k + 1 < sp.length; k++) { let q = A(c.pointAt(sp[k])); for (let i = 1; i <= n; i++) { const w = A(c.pointAt(sp[k] + (sp[k + 1] - sp[k]) * i / n)); s += V.dist(q, w); q = w; } } return s; };
  if (c.degree === 1) return sum(1);
  const a = sum(32), b = sum(64); return b + (b - a) / 3;
}
export function meshAreaVolume(parts) {
  let area = 0, vol = 0; const o = parts[0]?.pos?.length ? parts[0].pos.slice(0, 3) : [0, 0, 0];
  for (const m of parts) for (let i = 0; i < m.idx.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => { const j = m.idx[i + k] * 3; return [m.pos[j] - o[0], m.pos[j + 1] - o[1], m.pos[j + 2] - o[2]]; });
    const n = V.cross(V.sub(b, a), V.sub(c, a)); area += V.len(n) / 2; vol += V.dot(a, n) / 6;
  }
  return { area, vol: Math.abs(vol) };
}

// --- Wasserdichtes Netz für Boolesche Operationen und Prüfungen -------------
// Für "Körper minus Körper" muss das Netz absolut dicht sein. Darum tasten wir
// jede KANTE nur einmal ab und benutzen diese Punkte für beide angrenzenden
// Flächen. So passen die Dreiecke an der Naht exakt aufeinander.
// tri(polygone) zerlegt ein Vieleck in Dreiecke, ohne Randpunkte wegzulassen.
export function closedMesh(g, tri) {
  const t = g.constructor.name; if (t === 'Mesh') { const b = g.toThreejsBuffers(false); return weld(Array.from(b.position), Array.from(b.index)); }
  if (t === 'SubD') { const s = g.duplicate(); s.subdivide(3); return closedMesh(R.Mesh.createFromSubDControlNet(s), tri); }
  const b = t === 'Extrusion' ? g.toBrep() : t === 'Brep' ? g : g.toBrep(), pos = [], idx = [], E = [];
  for (let i = 0; i < b.edges.count; i++) {
    const e = b.edges.get(i), sp = [...e.spanVector()], f = [], line = tryDo(() => e.isLinear(1e-9), false), T0 = sp[0], L = sp[sp.length - 1] - T0;
    for (let s = 0; s + 1 < sp.length; s++) { const a = sp[s], c = sp[s + 1], k = line ? 1 : Math.max(2, Math.min(40, Math.ceil(turning([0, .25, .5, .75, 1].map(h => A(e.pointAt(a + (c - a) * h)))) / .09))); for (let j = 0; j < k; j++) f.push((a + (c - a) * j / k - T0) / L); }
    f.push(1); E.push({ f, id: f.map(h => { const p = A(e.pointAt(T0 + L * h)); pos.push(...p); return pos.length / 3 - 1; }) });
  }
  for (let i = 0; i < b.faces.count; i++) {
    const f = b.faces.get(i), uv = [], ids = [], polys = [], bnd = new Set(), flat = tryDo(() => f.isPlanar(1e-6), false);
    for (let l = 0; l < f.loops.count; l++) {
      const lp = f.loops.get(l), ring = [];
      for (let k = 0; k < lp.trims.count; k++) {
        const tr = lp.trims.get(k), D = tr.domain, w = D.T1 - D.T0, e = tr.edge; let fr, id;
        if (e) { const q = E[e.edgeIndex], rev = tr.isReversed(); fr = rev ? q.f.map(x => 1 - x).reverse() : q.f; id = rev ? [...q.id].reverse() : q.id; } else { fr = Array.from({ length: 17 }, (_, j) => j / 16); id = null; }     // ohne Kante: Pol einer Kugel, Spitze eines Kegels
        for (let j = 0; j + 1 < fr.length; j++) { const p = tr.pointAt(D.T0 + w * fr[j]); ring.push(uv.length); uv.push([p.X, p.Y]); ids.push(id ? id[j] : -1); }
      }
      for (let k = 0; k < ring.length; k++) { const a = ring[k], c = ring[(k + 1) % ring.length]; bnd.add(a < c ? a + '_' + c : c + '_' + a); }
      polys.push(ring);
    }
    const area = r => r.reduce((s, a, k) => { const c = r[(k + 1) % r.length]; return s + uv[a][0] * uv[c][1] - uv[c][0] * uv[a][1]; }, 0); polys.sort((x, y) => Math.abs(area(y)) - Math.abs(area(x))); polys.forEach((r, k) => { if ((area(r) > 0) !== (k === 0)) r.reverse(); });   // außen gegen, Löcher im Uhrzeigersinn
    const flatIds = polys.flat(), us = flat ? 1 : paramSteps(f, 0).length - 1, vs = flat ? 1 : paramSteps(f, 1).length - 1, su = (f.domain(0).T1 - f.domain(0).T0) / us, sv = (f.domain(1).T1 - f.domain(1).T0) / vs;
    const ts = tri(polys.map(r => r.map(a => [uv[a][0] / su, uv[a][1] / sv]))).map(q => q.map(a => flatIds[a])); if (!flat) refine(uv, ts, su * 1.9, sv * 1.9, bnd);
    const at = uv.map(([x, y], k) => { if (ids[k] >= 0) return ids[k]; const p = A(f.pointAt(x, y)); pos.push(...p); return pos.length / 3 - 1; });
    for (const [a, c, d] of ts) f.orientationIsReversed ? idx.push(at[a], at[d], at[c]) : idx.push(at[a], at[c], at[d]);
  }
  return weld(pos, idx);
}
// Gleiche Punkte zusammenlegen und entartete Dreiecke entfernen
function weld(pos, idx) {
  let m = 0; for (const x of pos) m = Math.max(m, Math.abs(x)); const tol = Math.max(m, 1) * 1e-8, map = new Map(), id = [], out = [];
  for (let i = 0; i < pos.length; i += 3) { const k = Math.round(pos[i] / tol) + ',' + Math.round(pos[i + 1] / tol) + ',' + Math.round(pos[i + 2] / tol); let v = map.get(k); if (v === undefined) { map.set(k, v = out.length / 3); out.push(pos[i], pos[i + 1], pos[i + 2]); } id.push(v); }
  const t = []; for (let i = 0; i < idx.length; i += 3) { const a = id[idx[i]], b = id[idx[i + 1]], c = id[idx[i + 2]]; if (a !== b && b !== c && c !== a) t.push(a, b, c); } return { pos: out, idx: t };
}
// Netz an scharfen Kanten auftrennen, damit Kanten hart und Rundungen weich aussehen
export function crease(pos, idx, deg = 28) {
  const lim = Math.cos(deg * Math.PI / 180), p = i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], fn = [], at = Array.from({ length: pos.length / 3 }, () => []); for (let i = 0; i < idx.length; i += 3) { const n = V.cross(V.sub(p(idx[i + 1]), p(idx[i])), V.sub(p(idx[i + 2]), p(idx[i]))); fn.push(n); for (let k = 0; k < 3; k++) at[idx[i + k]].push(i / 3); }
  const P2 = [], N2 = [], I2 = [], key = new Map(); for (let i = 0; i < idx.length; i++) { const v = idx[i], f = (i / 3) | 0, me = V.norm(fn[f]); let n = [0, 0, 0]; for (const g of at[v]) if (V.dot(V.norm(fn[g]), me) > lim) n = V.add(n, fn[g]); n = V.norm(n); const k = v + ':' + n.map(x => x.toFixed(3)).join(); let j = key.get(k); if (j === undefined) { key.set(k, j = P2.length / 3); P2.push(...p(v)); N2.push(...n); } I2.push(j); } return { position: new Float32Array(P2), normal: new Float32Array(N2), index: new Uint32Array(I2) };
}
