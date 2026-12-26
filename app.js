// ============================================================================
// app.js – hält alles zusammen: Dokument, Auswahl, Rückgängig, Eingabe
// (Maus/Finger/Tastatur), Objektfang, Gumball, Bedienfelder, Öffnen/Speichern.
//
//   geo.js       Rhino-Geometrie -> Linien und Dreiecke
//   view.js      Kameras, Raster, Zeichnen
//   commands.js  Grundbefehle (Linie, Quader, Verschieben …), Menüs, Symbole
//   commands2.js weitere Befehle (Trimmen, Verrunden, Boolesche, Bemaßung …)
//   layout3dm.js Layoutseiten und Details im Rhino-Dateiformat
//   print.js     Druckvorschau und PDF
//   text.js      Planschrift: laden, ausmessen, lesbar ausrichten
//   studio.js    Renderfenster, Materialien zuweisen, Kamera und Sonnenstand
//   render.js    der Raytracer (Lichtrechnung auf der Grafikkarte)
//   material.js  Materialbibliothek mit den Mustern (Klinker, Holz, Beton …)
// ============================================================================
import { setRhino, buildParts, P, A, V, applyX, curveLength, meshAreaVolume, closedMesh, crease, silhouette } from './geo.js';
import { Viewport, Stage, MODES, VNAMES, T } from './view.js';
import { makeCommands, MENUS, TABS, SIDE, MOBILE, icon, beispiel } from './commands.js';
import { makeDetail, readDetail, readPages, writePages, readViews, writeViews } from './layout3dm.js';
import { openStudio, closeStudio, studioOpen, studioBack, matPanel, collect, settings, sunAt, saveView, parseMat, rhinoMat, DEF, KEY } from './studio.js';
import { PDF, CanvasPainter, drawView, drawSheet, ink } from './print.js';
import { FONT, CAP, LINE, loadFonts, clean, textWidth, frame as textFrame, corners } from './text.js';

let R;                                                  // rhino3dm-Bibliothek
const $ = id => document.getElementById(id);
const CANCEL = Symbol('Abbruch');                       // wird geworfen, wenn man Esc drückt
// Kleiner DOM-Baukasten: h('div',{class:'x',onclick:f},'Text',kind…). Texte
// landen immer als reiner Text im Dokument, nie als HTML (Schutz vor Schadcode in Dateien).
export const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== null && v !== false) k.startsWith('on') ? e[k] = v : k in e && k !== 'list' && typeof v !== 'string' ? e[k] = v : e.setAttribute(k, v === true ? '' : v);
  e.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false)); return e;
};
// Inhalt eines Elements austauschen; leere Einträge (false/null) überspringen
const fill = (e, ...k) => e.replaceChildren(...k.flat(9).filter(x => x !== false && x !== null && x !== undefined));
const isPhone = () => matchMedia('(max-width:820px),(max-height:520px)').matches;
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches; };

// ---------------------------------------------------------------- Zustand ---
let D = null;                                           // das offene Dokument
let sel = new Set(), cvOn = new Set();                  // ausgewählte Objekte / Objekte mit eingeschalteten Kontrollpunkten
let undo = [], redo = [], dirty = false;
let get = null, cur = null, last = null;                // laufende Abfrage, laufender Befehl, letzter Befehl
let O = [0, 0, 0], diag = 100;                          // Nullpunkt-Verschiebung und Modellgröße
let stage, vps = [], act = 0, max = -1;                 // Ansichtsfenster; act = aktiv, max = maximiert (-1 = alle vier)
let page = null, detAct = null, paper = false, ghostX = null;     // offenes Layout, aktives Detail, Papierfarben, Vorschau-Matrix
const Z0 = [0, 0, 0], MM = { 2: 1, 3: 10, 4: 1000, 5: 1e6, 8: 25.4, 9: 304.8 }, uf = () => MM[D.unit] || 1;     // uf = Millimeter je Modelleinheit
let ptab = 'props', ttab = 0, cmds = [], prims = [], cursor = null, ghosting = false;
const set = Object.assign({ snap: false, ortho: false, planar: false, osnap: true, gumball: true, win: false, grid: true, iso: true, edges: true,
  os: { end: true, nah: false, pkt: true, mitte: true, zen: true, sch: true, senk: false, quad: false, vert: false, proj: false } }, JSON.parse(safe(() => localStorage.getItem('rhinoedit'), null) || '{}'));
function safe(f, d) { try { return f(); } catch { return d; } }
const saveSet = () => safe(() => localStorage.setItem('rhinoedit', JSON.stringify(set)));
const OSN = { end: 'End', nah: 'Nah', pkt: 'Punkt', mitte: 'Mitte', zen: 'Zen', sch: 'Sch', senk: 'Senk', quad: 'Quad', vert: 'Scheitel', proj: 'Projizieren' };
const UNITS = { 2: ['Millimeter', 'mm'], 3: ['Zentimeter', 'cm'], 4: ['Meter', 'm'], 5: ['Kilometer', 'km'], 8: ['Zoll', 'in'], 9: ['Fuß', 'ft'] };
const UN = { 2: 'Millimeters', 3: 'Centimeters', 4: 'Meters', 5: 'Kilometers', 8: 'Inches', 9: 'Feet' };
export const fmt = (x, n = 3) => { const s = (Math.abs(x) < 5e-7 ? 0 : x).toFixed(n); return s.includes('.') ? s.replace(/\.?0+$/, '') : s; };
const unit = () => page ? 'mm' : (UNITS[D?.unit] || ['', ''])[1];
const step = () => page ? 5 : D.grid;                     // Fangweite: im Layout 5 mm

function log(t) { const d = $('hist'); d.append(h('div', {}, t)); while (d.childElementCount > 200) d.firstChild.remove(); d.scrollTop = d.scrollHeight; }

// ---------------------------------------------------- Dokument & Objekte ----
// Ein "Eintrag" (entry) beschreibt ein Objekt. Einträge werden nie verändert,
// sondern immer durch neue ersetzt. Dadurch ist Rückgängig kinderleicht: Wir
// merken uns nur "vorher" und "nachher".
const TYPES = { Point: 'Punkt', PointCloud: 'Punktwolke', LineCurve: 'Linie', PolylineCurve: 'Polylinie', ArcCurve: 'Bogen/Kreis', PolyCurve: 'Verbundene Kurve', NurbsCurve: 'Kurve', Brep: 'Flächenverband', Extrusion: 'Extrusion', Mesh: 'Netz', SubD: 'SubD', InstanceReferenceGeometry: 'Blockinstanz', TextDot: 'Textpunkt', TextEntity: 'Text', Hatch: 'Schraffur', Light: 'Licht', LinearDimension: 'Bemaßung', RadialDimension: 'Radiusmaß', AngularDimension: 'Winkelmaß', OrdinateDimension: 'Koordinatenmaß', Leader: 'Hinweislinie', DetailView: 'Detail (Fenster ins Modell)' };
function mkEntry(geo, attr, orig = false, det = null) {
  const c = attr.objectColor;
  return { id: attr.objectId, geo, attr, orig, type: geo.constructor.name, layer: attr.layerIndex, name: attr.name || '', cs: attr.colorSource.value, oc: { r: c.r, g: c.g, b: c.b }, mode: attr.mode.value, groups: attr.getGroupList() || [], pws: attr.plotWeightSource.value, pw: attr.plotWeight,
    space: attr.space.value === 2 ? attr.viewportId : null,                                 // null = Modell, sonst die Kennung der Layoutseite
    det: geo.constructor.name === 'DetailView' ? det || readDetail(R, geo, attr) : null };
}
// Kopie der Eigenschaften mit Änderungen, z. B. withAttr(e, a => a.name = 'Rohr')
function withAttr(e, f) { const a = e.attr.duplicate(); f(a); const n = mkEntry(e.geo, a, false, e.det); n.parts = e.parts; n.bb = e.bb; n.segs = e.segs; n.sn = e.sn; return n; }
function newAttr(from) { const a = from ? from.duplicate() : new R.ObjectAttributes(); if (!from) { a.layerIndex = D.cur; toSpace(a); } a.objectId = crypto.randomUUID(); return a; }
function toSpace(a) { a.space = page ? R.ActiveSpace.PageSpace : R.ActiveSpace.ModelSpace; a.viewportId = page || '00000000-0000-0000-0000-000000000000'; return a; }
const isCurve = e => e.geo instanceof R.Curve;
const layerOn = i => { for (let l = D.layers[i], n = 0; l && n < 50; l = D.layers[l.par], n++) if (!l.vis || l.del) return false; return true; };
const layerLocked = i => { for (let l = D.layers[i], n = 0; l && n < 50; l = D.layers[l.par], n++) if (l.lock) return true; return false; };
const shownModel = e => !e.space && e.mode !== 1 && layerOn(e.layer);                      // im Modell sichtbar
const visible = e => e.space === page && e.mode !== 1 && layerOn(e.layer);                // im gerade offenen Bereich sichtbar
const curPage = () => D?.pages.find(p => p.id === page);
const dets = () => list().filter(e => e.det && visible(e));
// Druckstärke in mm: vom Objekt oder von der Ebene; 0 = Standard, -1 = nicht drucken
const weight = e => { const w = e.pws === 1 ? e.pw : D.layers[e.layer]?.pw ?? 0; return w < 0 ? -1 : w || (e.geo instanceof R.AnnotationBase ? .13 : autoWeight(e.layer)); };
// Steht in der Datei keine Druckstärke, wäre jeder Strich gleich dick und der Plan wirkt flach.
// Darum raten wir am Ebenennamen, was es ist (deutsch, englisch, türkisch), und nehmen die
// üblichen Stärken aus der Bauzeichnung: geschnittene Wände kräftig, Möbel fein.
const PENS = [[/ma(ß|ss)e|bema|dimension|ölçü|achse|axis|raster|hilfs|grid|aks/i, .13], [/wand|wände|mauer|wall|duvar|stütze|column|kolon|schnitt|section|kesit|bauwerk|schacht/i, .5], [/fenster|tür|tor\b|window|door|pencere|kap[ıi]/i, .25], [/möbel|sanitär|küche|treppe|furniture|stair|mobilya|vitrifiye|merdiven|mutfak|pflanz|bitki|fliese|dielen/i, .15], [/rohr|leitung|haltung|kanal|pipe|boru|zulauf/i, .35]];
const penMemo = new Map(); function autoWeight(i) { if (!penMemo.has(i)) { let w = .2; for (let k = i, n = 0; k >= 0 && D.layers[k] && n++ < 20; k = D.layers[k].par) { const m = PENS.find(([x]) => x.test(D.layers[k].name)); if (m) { w = m[1]; break; } } penMemo.set(i, w); } return penMemo.get(i); }
// Ebene Netze auf Plan-Ebenen (z. B. "Wandfläche") sind gemeint wie eine Schraffur: Fläche füllen statt Gitterlinien zeigen
const fillMemo = new Map(), isFill = e => { if (e.type === 'Hatch') return true; if (e.type !== 'Mesh') return false; if (!fillMemo.has(e.layer)) fillMemo.set(e.layer, /2d|grundriss|\bplan|fläche|füll|schraff|hatch|dolgu|fill/i.test(layPath(e.layer))); return fillMemo.get(e.layer) && parts(e).every(q => q.flat || !q.idx.length); };
// Objekte, die in einem Detail zu sehen sind: alles Sichtbare ohne die dort ausgeblendeten Ebenen
const inDetail = d => { const no = d?.hide?.length ? new Set(d.hide) : null; return e => shownModel(e) && !(no && no.has(e.layer)); };
const locked = e => e.mode === 2 || layerLocked(e.layer);
const pickable = e => visible(e) && !locked(e);
const list = () => [...D.ent.values()];
const selected = () => [...sel].map(i => D.ent.get(i)).filter(Boolean);

const dimMemo = new Map();                              // Bemaßungsstile der Datei, nach Kennung sortiert
const ctx = { units: () => R.UnitSystem[UN[D.unit]] || R.UnitSystem.Millimeters, dimStyle: id => { if (dimMemo.file !== D.file) { dimMemo.clear(); dimMemo.file = D.file; for (const q of D.file.allDimStyles) dimMemo.set(q.id, q); } return dimMemo.get(id); }, idef: id => D.idefs.get(id), child: id => D.child.get(id), solidHatch: i => safe(() => D.file.allHatchPatterns.findIndex(i).fillType.value === R.HatchPatternFillType.Solid.value, true) };
function parts(e) {                                     // Anzeigedaten bei Bedarf berechnen und merken
  if (!e.parts) {
    ctx.paper = !!e.space; e.parts = safe(() => buildParts(e.geo, ctx), []); const lo = [1e300, 1e300, 1e300], hi = [-1e300, -1e300, -1e300];
    const add = p => { for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; } };
    for (const q of e.parts) { q.crv.forEach(c => c.p.forEach(add)); q.pts.forEach(add); q.dots.forEach(d => add(d.p)); q.texts.forEach(t => textBounds(t).forEach(add)); for (let i = 0; i < q.pos.length; i += 3) add([q.pos[i], q.pos[i + 1], q.pos[i + 2]]); }
    e.bb = lo[0] < 1e300 ? [lo, hi] : null;
  }
  return e.parts;
}
// Ungefährer Platz, den ein Text im Modell braucht (für "Zoom Grenzen" und das Einpassen aufs Papier)
function textBounds(t) { const l = clean(t.text).split(/\r?\n/), w = Math.max(...l.map(s => textWidth(s))) * CAP * t.h, a = [0, -w / 2, -w][t.ha || 0], n = (l.length - 1) * LINE * t.h, y = t.va <= 0 ? -t.h - n : t.va < 4 ? -t.h / 2 - n / 2 : 0; return [[a, y], [a + w, y], [a + w, y + t.h + n], [a, y + t.h + n]].map(([p, q]) => V.mad(V.mad(t.o, t.x, p), t.y, q)); }
export function bbox(es) { let b = null; for (const e of es) { parts(e); if (!e.bb) continue; b = b ? [b[0].map((v, k) => Math.min(v, e.bb[0][k])), b[1].map((v, k) => Math.max(v, e.bb[1][k]))] : [e.bb[0].slice(), e.bb[1].slice()]; } return b; }
// Linien eines Objekts als fertige Zahlenreihen (verschoben um O)
// Warum O? Grafikkarten rechnen nur mit ~7 Stellen. Bei Gauß-Krüger-/UTM-Koordinaten
// (z. B. 5 740 000 m) würde alles zittern. Also ziehen wir vorher einen großen festen Wert ab.
function segs(e) {
  const o0 = e.space ? Z0 : O; if (e.segs && e.segs.O === o0) return e.segs;
  const c = [], d = [], i = [], p = [], put = (a, q) => a.push(q[0] - o0[0], q[1] - o0[1], q[2] - o0[2]);
  for (const q of parts(e)) {
    for (const k of q.crv) for (let n = 0; n + 1 < k.p.length; n++) { const t = k.edge ? d : c; put(t, k.p[n]); put(t, k.p[n + 1]); }
    for (let n = 0; n < q.iso.length; n += 3) put(i, [q.iso[n], q.iso[n + 1], q.iso[n + 2]]);
    q.pts.forEach(x => put(p, x));
  }
  return e.segs = { O: o0, c, d, i, p };
}
const rgb = c => (c.r << 16) | (c.g << 8) | c.b, lum = c => (c.r * .3 + c.g * .59 + c.b * .11) / 255;
function colorOf(e, par) {
  if (e.cs === 1) return e.oc; if (e.cs === 3 && par) return par;
  if (e.cs === 2) { const m = matColor(e); if (m) return m; }
  return D.layers[e.layer]?.col || { r: 0, g: 0, b: 0 };
}
function matColor(e) { return safe(() => { const own = e.attr.materialSource.value === R.ObjectMaterialSource.MaterialFromObject.value, i = own ? e.attr.materialIndex : D.layers[e.layer].mat; if (i < 0) return null; const c = D.file.allMaterials.findIndex(i).diffuseColor; return { r: c.r, g: c.g, b: c.b }; }, null); }

// Wie "fein" ist ein Bauteil? Mittelwert aus kleinster und mittlerer Kantenlänge seiner Hülle.
// Danach richtet sich, ab welchem Zoom seine Kanten eingeblendet werden.
function partSize(e) {
  if (e.fine !== undefined) return e.fine; parts(e); if (!e.bb) return e.fine = 1e9; const d = V.sub(e.bb[1], e.bb[0]).sort((a, b) => a - b); let f = Math.sqrt(Math.max(d[0], d[1] * .04) * d[1]) || d[2];
  if (e.type === 'Mesh' || e.type === 'SubD') { let n = 0, l = 0; for (const q of e.parts) for (const c of q.crv) { n++; l += V.dist(c.p[0], c.p[1]); } if (n > 24) f = Math.min(f, l / n); } return e.fine = f || 1e9;
}
// Durchsichtigkeit: aus dem Rhino-Material, sonst am Ebenennamen erkannt (Glas)
const glassMemo = new Map(), alphaOf = e => { if (!glassMemo.has(e.layer)) glassMemo.set(e.layer, /milchglas|buzlu/i.test(D.layers[e.layer]?.name) ? .6 : /glas\b|glass|\bcam\b|cam[ıi]\b|verglas/i.test(D.layers[e.layer]?.name || '') ? .32 : 1); return glassMemo.get(e.layer); };
// ----------------------------------------------------- Szene neu aufbauen ---
let needScene = true, needDraw = true;
const touch = (scene = false) => { if (scene) needScene = true; needDraw = true; };
// Dunkle Ebenenfarben auf dunklem Hintergrund aufhellen (nur in der Anzeige, die Datei bleibt, wie sie ist)
const onDark = c => { const l = lum(c); if (l < .16) return { r: 232, g: 233, b: 235 }; if (l > .45) return c; const k = .5 / l; return { r: Math.min(255, c.r * k), g: Math.min(255, c.g * k), b: Math.min(255, c.b * k) }; };
let rtNo = -1, rtMap = null; function matOf(m) {              // Materialdaten eines Bauteils, einmal je Änderung am Dokument berechnet
  if (rtNo !== docNo || !rtMap) { rtNo = docNo; const sc = collect(api, settings(api)); rtMap = new Map(sc.keys.map((k, i) => [k, sc.insts[i]])); const s = settings(api), u = s.sky === 3 ? null : sunAt(s.place, s.date, s.hour, s.north); stage.sunDir = u && u.el > .12 ? u.dir : [-.5, -.62, .95]; stage.shadowOld = true; stage.unitM = uf() / 1000; }
  return rtMap.get(m.userData.key);
}
let sceneFlt = '', sceneIs = shownModel;                  // welcher Teil des Modells gerade auf der Grafikkarte liegt
function rebuild(det = page && detAct ? D.ent.get(detAct)?.det : null) {
  sceneFlt = det?.hide?.join() || ''; sceneIs = sceneFlt ? inDetail(det) : shownModel;
  const g = { c: [], n: [], d: [], i: [], p: [], s: [], q: [] }, dark = isDark() && !paper, C = new T.Color();
  const lin = (c, lock) => { if (paper) { if (lum(c) > .93) c = { r: 0, g: 0, b: 0 }; } else if (lock) c = { r: 125, g: 130, b: 136 }; else if (dark) c = onDark(c); else if (!dark && lum(c) > .8) c = { r: c.r * .62, g: c.g * .62, b: c.b * .62 }; C.setRGB(c.r / 255, c.g / 255, c.b / 255, T.SRGBColorSpace); return [C.r, C.g, C.b]; };
  stage.objs.clear(); stage.free(stage.lines);
  for (const e of D.ent.values()) {
    if (!sceneIs(e)) continue; const s = segs(e), on = sel.has(e.id) && !paper, col = colorOf(e), lc = lin(col, locked(e)), fd = partSize(e);
    if (on) { g.s.push(s.c, s.d); g.q.push([s.i, [1, .85, 0]]); } else { (e.geo instanceof R.AnnotationBase ? g.n : g.c).push([s.c, lc]); g.d.push([s.d, lc, fd]); g.i.push([s.i, lc, fd * .7]); }
    g.p.push([s.p, on ? [1, .75, 0] : lc]);
    let nr = 0; parts(e).forEach((q, k) => {
      if (!q.idx.length) return; const solid = e.type !== 'Hatch' && !q.note && !(q.flat && isFill(e)), key = solid ? e.id + '/' + nr++ : '';
      let m = (e.meshes ||= [])[k];
      if (!m || m.O !== O) {                            // Dreiecke einmal zur Grafikkarte schicken, danach wiederverwenden
        const geo = new T.BufferGeometry(), a = new Float32Array(q.pos.length); for (let i = 0; i < a.length; i++) a[i] = q.pos[i] - O[i % 3];
        geo.setAttribute('position', new T.BufferAttribute(a, 3)); geo.setIndex(q.pos.length / 3 > 65535 ? new T.Uint32BufferAttribute(q.idx, 1) : new T.Uint16BufferAttribute(q.idx, 1));
        if (q.nrm.length && !q.noNormals) geo.setAttribute('normal', new T.Float32BufferAttribute(q.nrm, 3)); else geo.computeVertexNormals();
        m = e.meshes[k] = new T.Mesh(geo); m.O = O; m.matrixAutoUpdate = false;
      }
      let mc = q.color ? colorOf(q.color, col) : col; if (locked(e) && !paper) mc = { r: 150, g: 154, b: 159 }; else if (lum(mc) < .1 && e.type !== 'Hatch' && !q.note) mc = { r: 205, g: 208, b: 212 };
      m.userData = { alpha: alphaOf(e), col: rgb(mc), rcol: rgb(matColor(q.color || e) || (q.color ? colorOf(q.color, col) : col)), sel: on, id: e.id, key, hatch: e.type === 'Hatch' || !!q.note || (q.flat && isFill(e)) }; stage.objs.add(m);
    });
  }
  const pack = src => { let n = 0; for (const [a] of src) n += a.length; if (!n) return null; const p = new Float32Array(n), c = new Float32Array(n), f = new Float32Array(n / 6); let o = 0; for (const [a, k, d = 1e9] of src) { p.set(a, o); for (let i = 0; i < a.length; i++) c[o + i] = k[i % 3]; f.fill(d, o / 6, (o + a.length) / 6); o += a.length; } return [p, c, f]; };
  const add = (k, l) => { if (l) { l.userData.k = k; stage.lines.add(l); } };
  let b; if (b = pack(g.c)) add('curve', stage.batch(b[0], b[1], 1.5)); if (b = pack(g.n)) add('curve', stage.batch(b[0], b[1], .9, { opacity: .85 }));
  if (b = pack(g.d)) { add('edgeWire', stage.batch(b[0], b[1], 1.2, { fade: b[2] })); add('edgeDark', stage.batch(b[0], null, 1.1, { color: 0x1b222c, opacity: paper ? .95 : .72, fade: b[2] })); }
  if (b = pack(g.i)) add('iso', stage.batch(b[0], b[1], .7, { opacity: .55, fade: b[2] }));
  if (b = pack(g.q)) add('iso', stage.batch(b[0], b[1], 1.1));
  if (b = pack(g.p)) add('pts', stage.points(b[0], b[1], 5 * Math.min(2, devicePixelRatio)));
  if (b = pack(g.s.map(x => [x, [1, .85, 0]]))) add('sel', stage.batch(b[0], b[1], 2.6));
  stage.matOf = matOf; stage.onReady = () => touch(); needScene = false; sceneNo++;
}
// Umrisslinien für den Modus "Technisch": hängen von der Blickrichtung ab, also neu rechnen, wenn sie sich ändert
let sceneNo = 0; function outline(v) {
  if (v.mode !== 'tech') return; const { d } = v.axes(), eye = V.mad(v.target, d, v.dist), key = [sceneNo, ...(v.persp ? eye : d).map(x => x.toPrecision(9))].join(); if (v.silKey === key) return; v.silKey = key;
  if (v.sil?.parent) { stage.lines.remove(v.sil); v.sil.geometry.dispose(); v.sil.material.dispose(); } v.sil = null; const a = []; for (const e of D.ent.values()) if (sceneIs(e) && e.type !== 'Hatch') for (const q of parts(e)) { if (q.note || q.flat) continue; const s = silhouette(q, v.persp ? eye : d, v.persp); for (let i = 0; i < s.length; i++) a.push(s[i] - O[i % 3]); }
  if (a.length) { v.sil = stage.batch(new Float32Array(a), null, 1.6, { color: 0x15171a }); v.sil.userData = { k: 'sil', v }; stage.lines.add(v.sil); }
}
// Größe und Nullpunkt-Verschiebung aus dem Modell bestimmen (beim Öffnen)
function measure(first) {
  const b = bbox(list().filter(shownModel)); if (!b) { if (first) { O = [0, 0, 0]; diag = 1000; } return; }
  const c = V.mid(b[0], b[1]); diag = Math.max(V.dist(b[0], b[1]), V.len(V.sub(c, O)) * (O[0] || O[1] ? 0 : 1), 1e-3);
  if (first) { const d = V.dist(b[0], b[1]) || 1; diag = d; O = Math.max(...c.map(Math.abs)) > Math.max(d * 200, 5000) ? c.map(v => Math.round(v / 100) * 100) : [0, 0, 0]; if (!O[0] && !O[1] && !O[2]) diag = Math.max(d, V.len(c)); }
}
function autoGrid() { const b = bbox(list().filter(e => !e.space)), s = b ? V.dist(b[0], b[1]) : 100; D.grid = 10 ** Math.round(Math.log10(Math.max(1e-6, s / 45))); stage.setGrid(D.grid, isDark()); }

// ------------------------------------------------------------ Rückgängig ----
function apply(ch, dir) { for (const { b, a } of ch) { const to = dir ? a : b, id = (a || b).id; if (to) D.ent.set(id, to); else { D.ent.delete(id); sel.delete(id); cvOn.delete(id); } } }
function commit(label, ch = [], layers = null, pages = null) {
  const step = { label, ch, lb: layers && D.layers, la: layers, pb: pages && D.pages, pa: pages }; apply(ch, 1); if (layers) D.layers = layers; if (pages) D.pages = pages;
  undo.push(step); if (undo.length > 100) undo.shift(); redo = []; changed();
}
let docNo = 0; function changed() { dirty = true; docNo++; penMemo.clear(); fillMemo.clear(); glassMemo.clear(); measure(); touch(true); panels(); autosave(); title(); }
function stepBack(from, to, dir) {
  const s = from.pop(); if (!s) return log(dir ? 'Nichts wiederherzustellen.' : 'Nichts rückgängig zu machen.');
  apply(s.ch, dir); if (s.la) D.layers = dir ? s.la : s.lb; if (s.pa) { D.pages = dir ? s.pa : s.pb; if (page && !curPage()) openPage(null); else layout(); } to.push(s); if (!D.layers[D.cur] || D.layers[D.cur].del) D.cur = D.layers.findIndex(l => !l.del); log((dir ? 'Wiederhergestellt: ' : 'Rückgängig: ') + s.label); changed();
}
// Objekte verschieben/drehen/…; copy = Original behalten
function xform(label, es, X, copy) { commit(label, xchanges(es, X, copy)); }
function xchanges(es, X, copy) {
  const gm = new Map(), sx = [0, 1, 2].map(i => Math.hypot(X['M0' + i], X['M1' + i], X['M2' + i])), uni = Math.max(...sx) - Math.min(...sx) < 1e-6 * Math.max(...sx);
  return es.map(e => {
    if (e.det) {                                        // Detail: Rahmen verschieben oder vergrößern, der Maßstab bleibt
      const d = e.det, a = applyX(X, [d.x, d.y, 0]), b = applyX(X, [d.x + d.w, d.y + d.h, 0]), n = { ...d, x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.max(2, Math.abs(b[0] - a[0])), h: Math.max(2, Math.abs(b[1] - a[1])), vp: d.vp.clone() }; n.vp.size *= n.h / d.h; const at = copy ? newAttr(e.attr) : e.attr.duplicate(); n.vid = at.objectId;
      return { b: copy ? null : e, a: mkEntry(makeDetail(R, n, uf(), diag), at, false, n) };
    }
    let g = e.geo.duplicate(); if (!uni) { if (e.type === 'ArcCurve' || e.type === 'PolyCurve') g = g.toNurbsCurve(); else if (e.type === 'Extrusion') g = g.toBrep(); }   // ungleich skalierter Kreis wird Ellipse
    g.transform(X);
    // Drehflächen (z. B. Torus) vertragen kein ungleiches Skalieren: dann über eine freie NURBS-Fläche gehen
    if (!uni && e.type === 'Brep' && !g.isValid) { const f = e.geo.faces; if (f.count === 1 && f.get(0).isSurface) { const n = f.get(0).underlyingSurface().toNurbsSurface(); n.transform(X); g = n.toBrep(); } else throw Error('Drehkörper (z. B. Kegel) lassen sich hier nur gleichmäßig skalieren. Tipp: vorher vernetzen.'); }
    const at = copy ? newAttr(e.attr) : e.attr.duplicate();
    if (copy && e.groups.length) { at.removeFromAllGroups(); for (const k of e.groups) { if (!gm.has(k)) gm.set(k, D.groups++); at.addToGroup(gm.get(k)); } }  // Kopien bilden eine eigene Gruppe
    return { b: copy ? null : e, a: mkEntry(g, at) };
  });
}
function select(ids, mode = 'set') {
  const all = new Set(); for (const i of ids) { all.add(i); const e = D.ent.get(i); if (e?.groups.length && !(get?.single)) for (const o of D.ent.values()) if (pickable(o) && o.groups.some(k => e.groups.includes(k))) all.add(o.id); }
  if (mode === 'set') sel = all; else for (const i of all) mode === 'toggle' && sel.has(i) ? sel.delete(i) : mode === 'sub' ? sel.delete(i) : sel.add(i);
  touch(true); panels();
}

// ------------------------------------------------------------ Laden/Neu -----
function loadBytes(bytes, name) {
  $('hello').hidden = true; while (studioOpen() && closeStudio()) { }
  const f = R.File3dm.fromByteArray(bytes); if (!f) throw Error('Das ist keine lesbare Rhino-Datei (.3dm).');
  docNo++; penMemo.clear(); fillMemo.clear(); glassMemo.clear();
  D = { file: f, base: bytes, name, ent: new Map(), child: new Map(), idefs: new Map(), layers: [], groups: f.allGroups.count, unit: f.settings.modelUnitSystem.value, pages: readPages(R, f), notes: safe(() => f.notes.notes, '') || '', cur: 0, ver: f.archiveVersion };
  const idx = new Map();
  for (const l of f.layers) { idx.set(l.id, D.layers.length); D.layers.push({ id: l.id, name: l.name, col: l.color, vis: l.isVisible, lock: l.isLocked, pid: l.parentLayerId, mat: l.renderMaterialIndex, par: -1, pw: l.plotWeight, file: true, del: false, km: safe(() => l.getUserString(KEY), '') || '' }); }
  D.layers.forEach(l => l.par = idx.get(l.pid) ?? -1);
  D.views = safe(() => readViews(R, f), []); const st = safe(() => { const q = f.strings; for (let i = 0; i < q.count; i++) if (q.getKey(i) === 'KatiCAD\\Studio' || q.getKey(i) === 'KatiCAD.Studio') return JSON.parse(q.getValue(i)); }, null); if (st) D.rt = { ...DEF, ...st };
  if (!D.layers.length) D.layers.push(mkLayer('Standard', { r: 0, g: 0, b: 0, a: 255 }));
  D.cur = Math.max(0, idx.get(safe(() => f.settings.currentLayerId, '')) ?? 0); if (D.layers[D.cur]?.lock || !layerOn(D.cur)) D.cur = Math.max(0, D.layers.findIndex((l, i) => layerOn(i)));
  for (const d of f.allInstanceDefinitions) D.idefs.set(d.id, { name: d.name, ids: d.getObjectIds() });
  let skipped = 0, bad = 0;
  for (const o of f.objects) {
    try { const e = mkEntry(o.geometry, o.attributes, true); if (e.attr.isInstanceDefinitionObject) { D.child.set(e.id, e); continue; } D.ent.set(e.id, e); } catch { bad++; }
  }
  // In Rhino kann man Ebenen auch nur in einem einzelnen Detail ausschalten. Das übernehmen wir.
  for (const e of D.ent.values()) if (e.det) { const L = f.layers; e.det.hide = D.layers.map((l, i) => i).filter(i => layerOn(i) && safe(() => { const l = L.get(i); return l.hasPerViewportSettings(e.det.vid) && !l.perViewportIsVisible(e.det.vid); }, false)); }
  D.orig = new Map(D.ent); page = detAct = null; act = act > 3 ? 1 : act; if (max > 3) max = isPhone() ? act : -1; sel.clear(); cvOn.clear(); undo = []; redo = []; dirty = false; O = [0, 0, 0];
  for (const e of D.ent.values()) if (!parts(e).length) skipped++;
  measure(true); autoGrid(); vps.slice(0, 4).forEach(v => v.fit(bbox(list().filter(visible)) || [[-50 * D.grid, -50 * D.grid, 0], [50 * D.grid, 50 * D.grid, 0]]));
  log(`„${name}“ geöffnet: ${D.ent.size} ${D.ent.size === 1 ? 'Objekt' : 'Objekte'}, ${D.layers.length} ${D.layers.length === 1 ? 'Ebene' : 'Ebenen'}, Einheit ${(UNITS[D.unit] || ['unbekannt'])[0]}${D.pages.length ? `, ${D.pages.length} ${D.pages.length === 1 ? 'Layout' : 'Layouts'}` : ''}.`);
  if (skipped) log(`${skipped} Objekte (z. B. Lichter) werden nicht angezeigt, bleiben beim Speichern aber erhalten.`);
  if (bad) log(`${bad} defekte Objekte konnten nicht gelesen werden.`);
  if (O.some(Boolean)) log('Modell liegt weit weg vom Nullpunkt (z. B. Landeskoordinaten). Die Koordinaten bleiben exakt.');
  touch(true); layout(); panels(); status(); title();
}
const mkLayer = (name, col, par = -1) => ({ id: null, name, col, vis: true, lock: false, par, mat: -1, pw: 0, file: false, del: false, km: '' });
function newDoc() { const f = new R.File3dm(); f.settings.modelUnitSystem = R.UnitSystem.Millimeters; [['Ebene 01', 0, 0, 0], ['Ebene 02', 255, 0, 0], ['Ebene 03', 0, 0, 255], ['Ebene 04', 0, 127, 0]].forEach(([n, r, g, b]) => f.layers.addLayer(n, { r, g, b, a: 255 })); return v8(f); }
function v8(f) { const o = new R.File3dmWriteOptions(); o.version = 8; return f.toByteArray(o); }

// Schreibt das Dokument als .3dm. Trick: Wir starten immer mit der Originaldatei
// und tauschen nur aus, was sich geändert hat. So geht nichts verloren, auch
// keine Dinge, die dieser Editor gar nicht kennt (Layouts, Lichter, Materialien …).
// only = nur diese Objekte schreiben (für "ExportierenAuswahl")
function toBytes(version = 8, only = null) {
  const f = R.File3dm.fromByteArray(D.base), real = [], mats = new Map(); for (let i = 0; i < f.allMaterials.count; i++) safe(() => { const m = f.allMaterials.findIndex(i); if (m.getUserString(KEY)) mats.set(m.getUserString(KEY), i); });
  const matNo = txt => { const q = txt && parseMat(txt); if (!q) return -1; if (!mats.has(txt)) { const i = f.allMaterials.count; f.allMaterials.add(rhinoMat(R, q, txt)); mats.set(txt, i); } return mats.get(txt); };
  f.settings.modelUnitSystem = R.UnitSystem[UN[D.unit]] || f.settings.modelUnitSystem; if (D.notes !== (safe(() => f.notes.notes, '') || '')) f.notes.notes = D.notes;
  D.layers.forEach((l, i) => {
    let L; if (l.file) L = f.layers.get(i); else { const p = l.par >= 0 ? real[l.par] : null; p ? f.layers.addLayer(l.name, l.col, p) : f.layers.addLayer(l.name, l.col); L = f.layers.get(i); }
    if (L.name !== l.name) L.name = l.name; if (rgb(L.color) !== rgb(l.col)) L.color = l.col;
    if (L.isVisible !== l.vis) { L.isVisible = l.vis; if (l.par >= 0) L.setPersistentVisibility(l.vis); }
    if (L.isLocked !== l.lock) { L.isLocked = l.lock; if (l.par >= 0) L.setPersistentLocking(l.lock); }
    if (L.plotWeight !== l.pw) L.plotWeight = l.pw; if (l.km !== undefined && l.km !== (safe(() => L.getUserString(KEY), '') || '')) { L.setUserString(KEY, l.km); const k = matNo(l.km); if (k >= 0) L.renderMaterialIndex = k; } real[i] = L.id;
  });
  for (const e of D.ent.values()) if (e.det && !e.orig) { const no = new Set(e.det.hide || []); D.layers.forEach((l, i) => { if (l.del) return; const L = f.layers.get(i); if (no.has(i)) L.setPerViewportVisible(e.id, false); else if (safe(() => L.hasPerViewportSettings(e.id), false)) L.setPerViewportVisible(e.id, true); }); }
  writePages(R, f, D.pages); safe(() => writeViews(R, f, D.views, diag)); if (D.rt) safe(() => f.strings.setString('KatiCAD.Studio', JSON.stringify(D.rt)));
  if (!f.allHatchPatterns.count && [...D.ent.values()].some(e => e.type === 'Hatch' && !e.orig)) { const h = new R.HatchPattern(); h.name = 'Solid'; f.allHatchPatterns.add(h); }
  safe(() => { f.settings.currentLayerId = real[D.cur]; });
  while (f.allGroups.count < D.groups) f.allGroups.addGroup();
  for (const id of D.orig.keys()) { const e = D.ent.get(id); if (!e || !e.orig) f.objects.delete(id); }
  // Texte und Maße brauchen einen Stil in der Datei, sonst setzt Rhino ihre Höhe auf 1 zurück
  const styled = g => { if (!(g instanceof R.AnnotationBase) || [...f.allDimStyles].some(q => q.id === g.dimensionStyleId)) return g; let own = [...f.allDimStyles].find(q => q.name === 'KatiCAD'); if (!own) { const s = new R.DimensionStyle(); s.name = 'KatiCAD'; f.allDimStyles.add(s); own = [...f.allDimStyles].find(q => q.name === 'KatiCAD'); } const c = g.duplicate(), th = g.textHeight, a = safe(() => g.arrowSize, 0), la = safe(() => g.leaderArrowSize, 0); c.dimensionStyleId = own.id; c.textHeight = th;                     // eigener Stil mit Faktor 1; fremde Stile vergrößern Texte im Modell oft (z. B. „Millimeter Small“ × 10)
    if (g instanceof R.TextEntity) { c.textVerticalAlignment = g.textVerticalAlignment; c.textHorizontalAlignment = g.textHorizontalAlignment; } if (a) c.arrowSize = a; if (la) c.leaderArrowSize = la; return c; };
  for (const e of D.ent.values()) if (!e.orig && (!only || only.has(e.id))) { let a = e.attr; const k = matNo(a.getUserString(KEY)); if (k >= 0) { a = a.duplicate(); a.materialSource = R.ObjectMaterialSource.MaterialFromObject; a.materialIndex = k; } f.objects.add(styled(e.geo), a); }
  if (only) for (const id of D.orig.keys()) if (!only.has(id) && D.ent.get(id)?.orig) f.objects.delete(id);
  for (let i = D.layers.length - 1; i >= 0; i--) if (D.layers[i].del) f.layers.delete(i);     // Ebenen zuletzt, weil sich dadurch die Nummern verschieben
  const o = new R.File3dmWriteOptions(); o.version = version; const b = f.toByteArray(o); if (!b || !b.length) throw Error('Schreiben fehlgeschlagen.'); return b;
}

// --- ZIP lesen und schreiben (nur was wir brauchen) -------------------------
async function unzip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) return null;
  let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n--;) {
    const nl = v.getUint16(p + 28, true), name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)), m = v.getUint16(p + 10, true), cs = v.getUint32(p + 20, true), lo = v.getUint32(p + 42, true);
    if (/\.3dm$/i.test(name) && !name.startsWith('__MACOSX')) { const s = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), raw = b.slice(s, s + cs); return { name: name.split('/').pop(), bytes: m ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : raw }; }
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return null;
}
async function zip(name, data) {
  const T0 = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }); let crc = ~0; for (const x of data) crc = T0[(crc ^ x) & 255] ^ crc >>> 8; crc = ~crc >>> 0;
  const packed = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()), nm = new TextEncoder().encode(name), d = new Date();
  const time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, date = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
  const head = (sig, extra) => { const z = new DataView(new ArrayBuffer(extra ? 46 : 30)); let o = 0; const w2 = x => { z.setUint16(o, x, true); o += 2; }, w4 = x => { z.setUint32(o, x, true); o += 4; }; w4(sig); if (extra) w2(20); w2(20); w2(0x800); w2(8); w2(time); w2(date); w4(crc); w4(packed.length); w4(data.length); w2(nm.length); w2(0); return new Uint8Array(z.buffer); };
  const l = head(0x04034b50), c = head(0x02014b50, true), end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true); end.setUint32(12, c.length + nm.length, true); end.setUint32(16, l.length + nm.length + packed.length, true);
  return new Blob([l, nm, packed, c, nm, end.buffer]);
}
async function openFile(file) {
  if (!file) return;
  if (dirty && !await ask('Ungespeicherte Änderungen verwerfen?', `„${D.name}“ wurde geändert. Beim Öffnen einer anderen Datei gehen die Änderungen verloren.`, 'Verwerfen und öffnen')) return;
  try { const r = await readFile(file); await busy('Datei wird gelesen …', () => loadBytes(r.bytes, r.name)); autosave(); } catch (x) { log('Fehler: ' + msg(x)); }
}
async function readFile(file) {
  let b = new Uint8Array(await file.arrayBuffer()), name = file.name;
  if (b[0] === 0x50 && b[1] === 0x4b) { const z = await unzip(b); if (!z) throw Error('Im ZIP steckt keine .3dm-Datei.'); b = z.bytes; name = z.name; }
  if (new TextDecoder().decode(b.subarray(0, 24)) !== '3D Geometry File Format ') throw Error(`„${name}“ ist keine Rhino-Datei (.3dm).`);
  return { bytes: b, name };
}
const msg = x => { try { return x instanceof Error ? x.message : R.getExceptionMessage?.(x)?.toString() || String(x); } catch { return String(x); } };
// Kurz einen Hinweis zeigen, dem Browser Zeit zum Malen geben, dann rechnen
async function busy(t, f) { $('lmsg').textContent = t; $('lbar').removeAttribute('value'); $('load').hidden = false; await new Promise(r => setTimeout(r, 40)); try { return await f(); } finally { $('load').hidden = true; } }
let picking = null;
function pickFile() { return new Promise(res => { picking = res; const f = $('file'); f.value = ''; f.click(); }); }

const b64 = async blob => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(blob); });
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Speichern – je nachdem, wo der Editor läuft:
//   Android-App  -> Speichern-Dialog von Android      iPhone/iPad -> Teilen-Menü ("In Dateien sichern")
//   PC-Browser   -> Speichern-Dialog                  in Claude   -> Download über Claude
async function saveFile(name, blob) {
  if (window.NativeApp) { const d = await b64(blob); return new Promise(r => { window.onNativeSaved = ok => { if (!ok) log('Speichern abgebrochen.'); r(ok); }; NativeApp.save(name, d); }); }
  if (!window.claude) {
    if (isIOS && navigator.canShare) { const f = new File([blob], name, { type: blob.type || 'application/octet-stream' }); if (navigator.canShare({ files: [f] })) try { await navigator.share({ files: [f] }); return true; } catch (x) { if (x.name === 'AbortError') { log('Speichern abgebrochen.'); return false; } } }
    if (window.showSaveFilePicker && !isPhone()) try { const fh = await showSaveFilePicker({ suggestedName: name }), w = await fh.createWritable(); await w.write(blob); await w.close(); return true; } catch (x) { if (x.name === 'AbortError') { log('Speichern abgebrochen.'); return false; } }
    const a = h('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
  }
  const dl = await claude.use('downloads'); if (!dl) { log('Speichern ist in dieser Ansicht nicht möglich. Öffne das Artefakt direkt auf claude.ai.'); return false; }
  try { await dl.save({ filename: name, data: blob }); return true; }
  catch (x) { log(x.code === 'declined' ? 'Speichern abgebrochen.' : x.code === 'host_unavailable' ? 'Diese App kann keine Dateien speichern. Öffne das Artefakt im Browser.' : 'Speichern fehlgeschlagen: ' + (x.message || x.code)); return false; }
}
// Dateien, die Claude nicht direkt herunterladen lässt (.3dm, .dxf), kommen in ein ZIP
async function saveAs(name, bytes, zipIt = !!window.claude) { return saveFile(zipIt ? name.replace(/\.\w+$/, '') + '.zip' : name, zipIt ? await zip(name, bytes) : new Blob([bytes])); }
function saveDialog() {
  const inClaude = !!window.claude, d = $('dlg'), nm = h('input', { id: 'svname', value: D.name.replace(/\.(3dm|zip)$/i, '') }), ty = h('select', { id: 'svtype' }, ...[[8, 'Rhino 8 (.3dm)'], [7, 'Rhino 7 (.3dm)'], [6, 'Rhino 6 (.3dm)'], [5, 'Rhino 5 (.3dm)'], ['dxf', 'DXF für andere CAD-Programme'], ['stl', 'STL für 3D-Druck (nur Volumen und Netze)']].map(([v, t]) => h('option', { value: String(v) }, t)));
  const go = async () => {
    const t = ty.value, n = (nm.value.trim() || 'Modell').replace(/[\\/:*?"<>|]/g, '-'); d.close();
    try {
      if (t === 'stl') { const b = await busy('STL wird geschrieben …', () => toSTL(sel.size ? selected() : list().filter(visible))); if (await saveFile(n + '.stl', new Blob([b]))) log(`„${n}.stl“ exportiert.`); return; }
      if (t === 'dxf') { const b = await busy('DXF wird geschrieben …', () => new TextEncoder().encode(toDXF(sel.size ? selected() : list().filter(shownModel)))); if (await saveAs(n + '.dxf', b)) log(`„${n}.dxf“ exportiert.`); return; }
      const b = await busy('Datei wird geschrieben …', () => toBytes(+t));
      if (await saveAs(n + '.3dm', b)) { D.name = n + '.3dm'; dirty = false; title(); log(`„${n}.3dm“ gespeichert${inClaude ? ' (verpackt als ZIP)' : ''}.`); }
    } catch (x) { log('Fehler beim Speichern: ' + msg(x)); }
  };
  fill(d, h('h2', {}, 'Speichern unter'), h('div', { class: 'row' }, h('label', { for: 'svname' }, 'Dateiname'), nm), h('div', { class: 'row' }, h('label', { for: 'svtype' }, 'Dateityp'), ty),
    inClaude && h('p', { class: 'hint' }, 'Claude erlaubt keine direkten .3dm-Downloads. Du bekommst deshalb ein ZIP, in dem die .3dm liegt. Dieser Editor öffnet das ZIP auch direkt wieder.'), h('div', { class: 'btns' }, h('button', { onclick: () => d.close() }, 'Abbrechen'), h('button', { class: 'go', onclick: go }, 'Speichern'))); d.showModal();
}
// DXF im einfachen Format R12, das praktisch jedes CAD-Programm lesen kann.
// Aufbau: immer eine Zeile mit einer Kennzahl, darunter der Wert (0 = Objektart, 8 = Ebene, 10/20/30 = x/y/z …)
function toDXF(es) {
  const o = [], w = (...a) => { for (let i = 0; i < a.length; i += 2) o.push(a[i], typeof a[i + 1] === 'number' ? +a[i + 1].toFixed(6) : a[i + 1]); }, esc = t => t.replace(/[^\x20-\x7e]/g, c => '\\U+' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')), lay = e => esc(layPath(e.layer).replace(/ \/ /g, '$').replace(/[<>/\\":;?*|=,]/g, '_')) || '0', xyz = (p, k = 0) => [10 + k, p[0], 20 + k, p[1], 30 + k, p[2]];
  const aci = c => { const T9 = [[255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255], [0, 0, 0], [128, 128, 128]]; let b = 7, m = 1e9; T9.forEach((k, i) => { const d = (k[0] - c.r) ** 2 + (k[1] - c.g) ** 2 + (k[2] - c.b) ** 2; if (d < m) { m = d; b = i + 1; } }); return b; };
  w(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, D.layers.length); D.layers.forEach((l, i) => l.del || w(0, 'LAYER', 2, lay({ layer: i }), 70, 0, 62, aci(l.col), 6, 'CONTINUOUS')); w(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  for (const e of es) for (const q of parts(e)) {
    const L = [8, lay(e), ...(e.cs === 1 ? [62, aci(e.oc)] : [])];
    for (const c of q.crv) {
      const z = c.circ; if (z && Math.abs(V.cross(z.x, z.y)[2]) > .99999) { const up = V.cross(z.x, z.y)[2] > 0, b = Math.atan2(z.x[1], z.x[0]), g = x => ((b + (up ? x : -x)) * 180 / Math.PI + 720) % 360, full = z.a1 - z.a0 > 6.2831; w(0, full ? 'CIRCLE' : 'ARC', ...L, ...xyz(z.c), 40, z.r, ...(full ? [] : up ? [50, g(z.a0), 51, g(z.a1)] : [50, g(z.a1), 51, g(z.a0)])); continue; }
      if (c.p.length === 2) w(0, 'LINE', ...L, ...xyz(c.p[0]), ...xyz(c.p[1], 1)); else { w(0, 'POLYLINE', ...L, 66, 1, 70, 8, ...xyz([0, 0, 0])); for (const p of c.p) w(0, 'VERTEX', 8, L[1], ...xyz(p), 70, 32); w(0, 'SEQEND'); }
    }
    for (const p of q.pts) w(0, 'POINT', ...L, ...xyz(p)); for (const t of q.texts) w(0, 'TEXT', ...L, ...xyz(t.o), 40, t.h, 1, esc(t.text.replace(/\s*\r?\n/g, ' ')), 50, Math.atan2(t.x[1], t.x[0]) * 180 / Math.PI); for (const d of q.dots) w(0, 'TEXT', ...L, ...xyz(d.p), 40, D.grid, 1, esc(d.text));
    if (e.type === 'Mesh') for (let i = 0; i < q.idx.length; i += 3) { const P3 = [0, 1, 2, 2].map(k => { const j = q.idx[i + k] * 3; return [q.pos[j], q.pos[j + 1], q.pos[j + 2]]; }); w(0, '3DFACE', ...L, ...P3.flatMap((p, k) => xyz(p, k))); }
  }
  w(0, 'ENDSEC', 0, 'EOF'); return o.join('\r\n') + '\r\n';
}
function toSTL(es) {
  const q = es.flatMap(e => parts(e)).filter(p => p.idx.length), n = q.reduce((s, p) => s + p.idx.length / 3, 0); if (!n) throw Error('Keine Flächen oder Netze zum Exportieren.');
  const v = new DataView(new ArrayBuffer(84 + n * 50)); v.setUint32(80, n, true); let o = 84;
  for (const p of q) for (let i = 0; i < p.idx.length; i += 3) { const t = [0, 1, 2].map(k => { const j = p.idx[i + k] * 3; return [p.pos[j], p.pos[j + 1], p.pos[j + 2]]; }), m = V.norm(V.cross(V.sub(t[1], t[0]), V.sub(t[2], t[0]))); for (const x of [m, ...t]) for (const y of x) { v.setFloat32(o, y, true); o += 4; } o += 2; }
  return v.buffer;
}
function ask(t, text, yes) { return new Promise(res => { const d = $('dlg'); let r = false; d.replaceChildren(h('h2', {}, t), h('p', {}, text), h('div', { class: 'btns' }, h('button', { onclick: () => d.close() }, 'Abbrechen'), h('button', { class: 'go', onclick: () => { r = true; d.close(); } }, yes))); d.onclose = () => { d.onclose = null; res(r); }; d.showModal(); }); }

// --- Automatische Sicherung im Browser (IndexedDB) --------------------------
// Falls der Handy-Browser die Seite im Hintergrund wegwirft, ist die Arbeit nicht weg.
const idb = (mode, f) => new Promise((res, rej) => { const q = indexedDB.open('rhinoedit', 1); q.onupgradeneeded = () => q.result.createObjectStore('s'); q.onerror = () => rej(q.error); q.onsuccess = () => { const t = q.result.transaction('s', mode), r = f(t.objectStore('s')); t.oncomplete = () => { q.result.close(); res(r.result); }; t.onerror = () => rej(t.error); }; });
let asT = 0; function autosave() { clearTimeout(asT); asT = setTimeout(() => { if (get?.type === 'point' || drag) return autosave(); if (D.base.length > 25e6) return; safe(() => { const v = { name: D.name, bytes: toBytes(8), dirty }; idb('readwrite', s => s.put(v, 'last')).catch(() => { }); }); }, 2500); }
function title() { $('fname').textContent = (dirty ? '● ' : '') + D.name; }

// ------------------------------------------------- Abfragen (Befehlszeile) --
// Befehle sind async-Funktionen, die mit "await" auf Eingaben warten:
//   const a = await c.pt('Anfang der Linie');
// ask4() legt so eine Abfrage an. Klicks und Tasten beantworten sie.
function ask4(spec) { return new Promise((res, rej) => { get = { ...spec, res, rej }; prims = []; showPrompt(); movePreview(); touch(); }); }
function answer(v) { const g = get; if (!g) return; get = null; prims = []; showPrompt(); g.res(v); touch(); }
function cancel() {
  $('auto').hidden = true; $('num').hidden = true;
  if (get) { const g = get; get = null; g.rej(CANCEL); } else if (detAct) activateDet(null); else if (cvOn.size) { cvOn.clear(); touch(); } else if (sel.size) select([]);
  $('cin').value = '';
}
async function run(name) {
  const c = typeof name === 'string' ? cmds.find(k => k.n === name) : name; if (!c || !D) return;
  if (c.now) { try { await c.run(api); } catch (x) { if (x !== CANCEL) log('Fehler: ' + msg(x)); } return; }       // Ansichtsbefehle laufen auch mitten in anderen Befehlen
  if (cur) { cancel(); await new Promise(r => setTimeout(r)); }
  cur = c; last = c; log('Befehl: ' + c.n); document.body.classList.add('busy');
  try { await c.run(api); } catch (x) { if (x !== CANCEL) { log('Fehler: ' + msg(x)); console.error(x); } else log('Abgebrochen.'); }
  if (cur === c) { cur = null; get = null; ghost(null); prims = []; document.body.classList.remove('busy'); showPrompt(); touch(true); tools(); }
}
function showPrompt() {
  const g = get; $('prompt').textContent = g ? g.prompt + (g.def !== undefined ? ` <${typeof g.def === 'number' ? fmt(g.def) : g.def}>` : '') + ':' : cur ? cur.n + ' …' : 'Befehl:';
  $('opts').replaceChildren(...Object.entries(g?.opts || {}).map(([k, v]) => h('button', { onclick: () => { answer({ opt: k }); focus(); } }, v === null ? k : `${k}=${v}`)));
  $('cin').value = ''; $('auto').hidden = true; $('cin').placeholder = !g ? (isPhone() ? 'Befehl tippen' : 'Befehl eingeben, z. B. Linie oder Quader') : g.type === 'point' ? 'Punkt setzen oder Wert / x,y,z' : g.type === 'number' ? 'Zahl' : g.type === 'string' ? 'Text' : 'Objekte antippen, dann Fertig'; tools();
}
const focus = () => { if (!isPhone() && !$('dlg').open) $('cin').focus({ preventScroll: true }); };
const num = s => { const x = s.trim().replace(',', '.'); return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(x) ? +x : NaN; };
function enter() {                                      // Enter, Leertaste, Rechtsklick
  const s = $('cin').value; $('cin').value = ''; $('auto').hidden = true;
  if (!get) { if (cur) return; if (!s.trim()) return last && run(last); const m = match(s)[0]; return m ? run(m) : log(`Unbekannter Befehl: ${s}`); }
  const g = get, t = s.trim();
  if (g.type === 'string') return answer(t || g.def || '');
  if (!t) { if (g.type === 'obj') { const r = selected().filter(g.filter); if (r.length || g.empty) return answer(r); return log('Noch nichts ausgewählt.'); } if (g.def !== undefined) return answer(g.type === 'point' ? { num: g.def } : { num: g.def }); if (g.enter) return answer({ enter: true }); return; }
  const o = Object.keys(g.opts || {}).find(k => k.toLowerCase().startsWith(t.toLowerCase())); if (o) return answer({ opt: o });
  const n = num(t);
  if (g.type === 'number') return isNaN(n) || (g.min !== undefined && n < g.min) ? log('Bitte eine gültige Zahl eingeben.') : answer({ num: n });
  if (g.type === 'point') {
    const pl = vps[act].pl; let m;
    if (!/,/.test(t) && !isNaN(n)) { if (g.num) return answer({ num: n }); if (g.base) { g.lock = Math.abs(n); movePreview(); return log(`Abstand fest: ${fmt(n)}. Jetzt Richtung zeigen.`); } }
    if (m = t.match(/^[@r]?([-+\d.e]+)<([-+\d.]+)$/i)) { const b = g.base || pl.o, a = +m[2] * Math.PI / 180; return answer({ p: V.mad(V.mad(b, pl.x, Math.cos(a) * m[1]), pl.y, Math.sin(a) * m[1]) }); }
    if (m = t.match(/^([@rw])?([-+\d.e]+),([-+\d.e]+)(?:,([-+\d.e]+))?$/i)) {
      const c = [+m[2], +m[3], +(m[4] || 0)]; if (c.some(isNaN)) return log('Koordinaten nicht verstanden.'); if (/w/i.test(m[1] || '')) return answer({ p: c });
      const b = m[1] ? g.base || lastPt : pl.o; return answer({ p: V.mad(V.mad(V.mad(b, pl.x, c[0]), pl.y, c[1]), pl.z, c[2]) });
    }
  }
  log(`Eingabe „${t}“ nicht verstanden. Beispiele: 100 · 10,20 · @50,0 · 100<45`);
}
// Befehlssuche: deutsche und englische Namen, auch mit Unterstrich (_Line)
const match = s => { const q = s.trim().replace(/^[_\-']+/, '').toLowerCase(); if (!q) return []; const f = t => cmds.filter(c => t(c.n.toLowerCase()) || t(c.en.toLowerCase())); return [...new Set([...f(n => n === q), ...f(n => n.startsWith(q)), ...f(n => n.includes(q))])]; };
let autoI = 0; function suggest() {
  const m = get || cur ? [] : match($('cin').value).slice(0, isPhone() ? 5 : 9); autoI = 0; $('auto').hidden = !m.length;
  $('auto').replaceChildren(...m.map((c, i) => h('button', { class: i ? '' : 'on', onclick: () => { $('cin').value = ''; $('auto').hidden = true; run(c); } }, c.n, h('small', {}, c.en))));
}

// ------------------------------------------------------------ Objektfang ----
function snapsOf(e) {
  if (e.sn) return e.sn; const s = [], add = (k, p) => s.push({ k, p });
  for (const q of parts(e)) {
    for (const c of q.crv) {
      const p = c.p, n = p.length; if (n < 2) continue; const closed = V.dist(p[0], p[n - 1]) < 1e-9;
      if (c.kind === 'curve') {
        if (!closed) { add('end', p[0]); add('end', p[n - 1]); } if (!closed || !c.circ) { let L = 0, k = 0; const l = p.slice(1).map((x, i) => V.dist(x, p[i])), H = l.reduce((a, b) => a + b, 0) / 2; while (k < l.length && L + l[k] < H) L += l[k++]; if (k < l.length) add('mitte', V.mad(p[k], V.sub(p[k + 1], p[k]), (H - L) / (l[k] || 1))); }
        if (c.circ) { const z = c.circ; add('zen', z.c); for (let a = Math.ceil(z.a0 / (Math.PI / 2) - 1e-9); a * Math.PI / 2 <= z.a1 + 1e-9 && a < 8; a++) add('quad', V.mad(V.mad(z.c, z.x, z.r * Math.cos(a * Math.PI / 2)), z.y, z.r * Math.sin(a * Math.PI / 2))); }
      } else for (let i = 0; i < n; i++) { if (i || !closed) add('end', p[i]); if (i) add('mitte', V.mid(p[i - 1], p[i])); }
    }
    q.pts.forEach(p => add('pkt', p)); q.dots.forEach(d => add('pkt', d.p)); q.texts.forEach(t => add('pkt', t.o));
    if (q.meshVerts && q.pos.length < 90000) for (let i = 0; i < q.pos.length; i += 3) add('vert', [q.pos[i], q.pos[i + 1], q.pos[i + 2]]);
  }
  return e.sn = s;
}
const onScreen = (e, v, x, y, r) => { if (!e.bb) return false; const c = V.mid(...e.bb), s = v.toScreen(c); if (!s) return true; return Math.hypot(s[0] - x, s[1] - y) < V.dist(...e.bb) / 2 / v.pxAt(c) * 1.3 + r; };
function osnap(v, x, y, r, g) {
  const o = set.os; let best = null, bd = r; const near = [];
  for (const e of D.ent.values()) {
    if (!visible(e) || (ghosting && sel.has(e.id) && g?.noSelf) || !onScreen(e, v, x, y, r)) continue;
    for (const s of snapsOf(e)) if (o[s.k]) { const q = v.toScreen(s.p); if (q) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < bd - .01) { bd = d; best = { ...s }; } } }
    if ((o.nah || o.sch || o.senk) && near.length < 60) for (const q of parts(e)) for (const c of q.crv) for (let i = 1; i < c.p.length; i++) {
      const a = v.toScreen(c.p[i - 1]), b = v.toScreen(c.p[i]); if (!a || !b) continue; const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0, d = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
      if (d < r) near.push({ a: c.p[i - 1], b: c.p[i], d, t });
    }
  }
  for (const p of g?.own || []) if (o.end) { const q = v.toScreen(p); if (q) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < bd) { bd = d; best = { k: 'end', p }; } } }
  if (o.sch) for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) { const p = cross3(near[i], near[j]); if (p) { const q = v.toScreen(p), d = q && Math.hypot(q[0] - x, q[1] - y); if (q && d < bd - .01) { bd = d; best = { k: 'sch', p }; } } }
  if (o.senk && g?.base) for (const s of near) { const d = V.sub(s.b, s.a), t = V.dot(V.sub(g.base, s.a), d) / V.dot(d, d); if (t >= 0 && t <= 1) { const p = V.mad(s.a, d, t), q = v.toScreen(p), k = q && Math.hypot(q[0] - x, q[1] - y); if (q && k < bd) { bd = k; best = { k: 'senk', p }; } } }
  if (!best && o.nah && near.length) { const s = near.sort((a, b) => a.d - b.d)[0]; best = { k: 'nah', p: V.mad(s.a, V.sub(s.b, s.a), s.t) }; }
  if (best && o.proj) { const pl = v.pl; best.p = V.mad(best.p, pl.z, -V.dot(V.sub(best.p, pl.o), pl.z)); }
  return best;
}
function cross3(m, n) {                                 // echter Schnittpunkt zweier Strecken im Raum
  const u = V.sub(m.b, m.a), w = V.sub(n.b, n.a), r = V.sub(m.a, n.a), a = V.dot(u, u), b = V.dot(u, w), c = V.dot(w, w), d = V.dot(u, r), e = V.dot(w, r), k = a * c - b * b; if (k < 1e-12 * a * c) return null;
  const s = (b * e - c * d) / k, t = (a * e - b * d) / k; if (s < -1e-6 || s > 1 + 1e-6 || t < -1e-6 || t > 1 + 1e-6) return null; const p = V.mad(m.a, u, s), q = V.mad(n.a, w, t); return V.dist(p, q) < 1e-5 * Math.sqrt(a + c) + 1e-9 ? p : null;
}
let lastPt = [0, 0, 0], shift = false, alt = false, coarse = false;
// Bildschirmposition -> Modellpunkt mit Fang, Ortho, Raster und festem Abstand
function pointAt(v, x, y, g) {
  const s = set.osnap && !alt ? osnap(v, x, y, coarse ? 22 : 13, g) : null, pl = v.pl; let p = s?.p;
  if (g?.axis) {                                        // Höhe entlang einer Achse zeigen
    const { o, d } = g.axis; if (p) return { p: V.mad(o, d, V.dot(V.sub(p, o), d)), s };
    let t = alongAxis(v, x, y, o, d); if (set.snap) t = Math.round(t / step()) * step(); return { p: V.mad(o, d, t) };
  }
  if (!p) {
    p = v.hitPlane(x, y, set.planar && g?.base ? g.base : pl.o, pl.z); if (!p) return null;
    if (g?.base && !!set.ortho !== shift) { const d = V.sub(p, g.base), a = V.dot(d, pl.x), b = V.dot(d, pl.y), k = V.dot(d, pl.z); p = V.mad(Math.abs(a) > Math.abs(b) ? V.mad(g.base, pl.x, a) : V.mad(g.base, pl.y, b), pl.z, k); }
    if (set.snap) { const q = V.sub(p, pl.o), rd = a => Math.round(V.dot(q, a) / step()) * step(); p = V.mad(V.mad(V.mad(pl.o, pl.x, rd(pl.x)), pl.y, rd(pl.y)), pl.z, V.dot(q, pl.z)); }
  }
  if (g?.lock && g.base) { const d = V.sub(p, g.base); p = V.mad(g.base, V.norm(V.len(d) ? d : pl.x), g.lock); }
  return { p, s };
}
function alongAxis(v, x, y, o, d) {
  const r = v.ray(x, y), b = V.dot(d, r.d), w = V.sub(o, r.o), k = 1 - b * b;
  if (k > .003) return (b * V.dot(r.d, w) - V.dot(d, w)) / k;
  const q = v.toScreen(o); return (q ? q[1] - y : 0) * v.pxAt(o);                // Achse zeigt genau zu uns: Mausweg nach oben = Höhe
}
function movePreview() {
  if (!get || get.type !== 'point') return;
  if (!cursor) { prims = get.base && get.preview && !get.axis ? safe(() => get.preview(get.base, vps[act]), []) : []; return touch(); }   // Handy: Finger ist weg, bisher gesetzte Punkte trotzdem zeigen
  const v = vps[cursor.v], r = pointAt(v, cursor.x, cursor.y, get); if (!r) return; cursor.p = r.p; cursor.s = r.s;
  prims = get.preview?.(r.p, v) || []; if (get.xf) moveGhost(get.xf(r.p, v)); if (get.base && !get.preview) prims = [[get.base, r.p]]; coords(r.p, v); touch();
}
function coords(p, v) { const q = V.sub(p, v.pl.o); const e = $('sxyz'); if (e) e.textContent = `x ${fmt(V.dot(q, v.pl.x))}   y ${fmt(V.dot(q, v.pl.y))}   z ${fmt(V.dot(q, v.pl.z))}` + (get?.base ? `   Abst. ${fmt(V.dist(p, get.base))}` : ''); }

// Vorschau beim Verschieben: Kopie der Auswahl, die nur per Matrix bewegt wird
function ghost(es) {
  stage.free(stage.prev); ghosting = !!es; ghostX = null; if (!es || page) return touch(); const s = [];
  for (const e of es) { const g = segs(e); s.push(g.c, g.d); (e.meshes || []).forEach(m => { const n = new T.Mesh(m.geometry); n.matrixAutoUpdate = false; n.userData = { ...m.userData, sel: true }; stage.prev.add(n); }); }
  const n = s.reduce((a, b) => a + b.length, 0); if (n) { const p = new Float32Array(n); let o = 0; for (const a of s) { p.set(a, o); o += a.length; } stage.prev.add(stage.batch(p, null, 2, { color: 0xffd400 })); }
  stage.prev.visible = false; touch();
}
function moveGhost(X) { ghostX = X; if (page) return touch(); if (!X) { stage.prev.visible = false; return; } const t = V.sub(applyX(X, O), O); stage.prev.visible = true; stage.prev.matrix.set(X.M00, X.M01, X.M02, t[0], X.M10, X.M11, X.M12, t[1], X.M20, X.M21, X.M22, t[2], 0, 0, 0, 1); stage.prev.matrixWorldNeedsUpdate = true; touch(); }

// ---------------------------------------------------------------- Auswahl ---
function segDist(v, a, x, y) {                          // kleinster Pixelabstand zu einer Liste von Segmenten
  let b = 1e9, z = 1; for (let i = 0; i < a.length; i += 6) { const p = v.proj(a[i], a[i + 1], a[i + 2]), q = v.proj(a[i + 3], a[i + 4], a[i + 5]); if (!p || !q) continue; const dx = q[0] - p[0], dy = q[1] - p[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / l)) : 0, d = Math.hypot(p[0] + dx * t - x, p[1] + dy * t - y); if (d < b) { b = d; z = p[2] + (q[2] - p[2]) * t; } } return [b, z];
}
const ray = new T.Raycaster();
function pick(v, x, y, filter = () => true) {
  const r = coarse ? 18 : 7; let best = null, bs = 1e9;
  for (const e of D.ent.values()) {
    if (!pickable(e) || !filter(e) || !onScreen(e, v, x, y, r)) continue; const s = segs(e); let d = 1e9, z = 1;
    for (const a of v.mode === 'wire' ? [s.c, s.d, s.i] : [s.c, s.d]) { const q = segDist(v, a, x, y); if (q[0] < d) [d, z] = q; }
    for (let i = 0; i < s.p.length; i += 3) { const p = v.proj(s.p[i], s.p[i + 1], s.p[i + 2]); if (p) { const k = Math.hypot(p[0] - x, p[1] - y) - 3; if (k < d) { d = k; z = p[2]; } } }
    for (const q of parts(e)) { for (const t of q.dots) { const p = v.toScreen(t.p); if (p && Math.abs(p[0] - x) < 8 + t.text.length * 4 && Math.abs(p[1] - y) < 13) { d = 0; z = 0; } } for (const t of q.texts) { const f = textBox(v, t); if (f && f(x, y)) { d = 1; z = p0(v, t.o); } } }
    if (d < r && d + z / v.size < bs) { bs = d + z / v.size; best = e; best.z = z; }
  }
  if (page && !best) { const d = dets().reverse().find(e => pickable(e) && filter(e) && inRect(e.det.vp.rect, x, y)); return d || null; }     // ins Detail getippt
  if (page || v.mode === 'wire') return best;
  const { rect: q } = v; ray.setFromCamera(new T.Vector2((x - q.x) / q.w * 2 - 1, 1 - (y - q.y) / q.h * 2), v.cam); ray.near = 0; ray.far = Infinity;
  for (const i of ray.intersectObjects(stage.objs.children.filter(m => { const e = D.ent.get(m.userData.id); return e && pickable(e) && filter(e); }), false)) { const s = v.proj(i.point.x, i.point.y, i.point.z); if (!best || (s && s[2] < best.z - v.pxAt(V.add([i.point.x, i.point.y, i.point.z], O)) * 6)) return D.ent.get(i.object.userData.id); break; }
  return best;
}
const inRect = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const p0 = (v, p) => v.toScreen(p)?.[2] ?? 1;
function pickWindow(v, a, b, filter = () => true) {     // nach rechts = Fenster (ganz drin), nach links = Kreuzen (berührt)
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]), win = b[0] >= a[0], inn = p => p && p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1, out = [];
  const hit = (p, q) => { let t0 = 0, t1 = 1; const d = [q[0] - p[0], q[1] - p[1]]; for (const [k, lo, hi] of [[0, x0, x1], [1, y0, y1]]) { if (Math.abs(d[k]) < 1e-9) { if (p[k] < lo || p[k] > hi) return false; } else { let s = (lo - p[k]) / d[k], e = (hi - p[k]) / d[k]; if (s > e) [s, e] = [e, s]; t0 = Math.max(t0, s); t1 = Math.min(t1, e); if (t0 > t1) return false; } } return true; };
  for (const e of D.ent.values()) {
    if (!pickable(e) || !filter(e)) continue; const s = segs(e), pr = (a, i) => v.proj(a[i], a[i + 1], a[i + 2]), ex = parts(e).flatMap(q => [...q.dots.map(d => d.p), ...q.texts.map(t => t.o)]).map(p => v.toScreen(p)); let all = true, any = false, n = ex.length;
    for (const p of ex) inn(p) ? any = true : all = false;
    for (const arr of [s.c, s.d]) for (let i = 0; i < arr.length && (all || !any); i += 6) { n++; const p = pr(arr, i), q = pr(arr, i + 3); if (!inn(p) || !inn(q)) all = false; if (p && q && !any && hit(p, q)) any = true; }
    const pts = s.p.length ? s.p : !s.c.length && !s.d.length ? s.i : []; for (let i = 0; i < pts.length; i += 3) { n++; inn(pr(pts, i)) ? any = true : all = false; }
    if (n && (win ? all : any)) out.push(e);
  }
  return out;
}

// ---------------------------------------------------------------- Gumball ---
const GC = ['#e0332c', '#2fa53a', '#2c6fe0'];           // x rot, y grün, z blau – wie in Rhino
let gumB = null;
function gumball() { if (!set.gumball || get || cur || !sel.size || cvOn.size) return null; if (!gumB || gumB.k !== sel || gumB.n !== undo.length + ',' + redo.length + ',' + sel.size) { const b = bbox(selected()); gumB = { k: sel, n: undo.length + ',' + redo.length + ',' + sel.size, c: b && V.mid(...b) }; } return gumB.c; }
function gumHandles(v, c) {                             // Griffe in Bildschirmkoordinaten
  const px = v.pxAt(c), L = coarse || isPhone() ? 92 : 76, ax = [v.pl.x, v.pl.y, v.pl.z], q = v.toScreen(c), out = []; if (!q) return out;
  const vis = ax.map(a => { const e = v.toScreen(V.mad(c, a, L * px)); return e && Math.hypot(e[0] - q[0], e[1] - q[1]) > 14 ? e : null; });
  ax.forEach((a, i) => { const b = ax[(i + 1) % 3], d = ax[(i + 2) % 3]; if (Math.abs(V.dot(a, v.persp ? V.norm(V.sub(v.eye, c)) : v.axes().d)) > .22) { const p = []; for (let k = 0; k <= 14; k++) { const t = (.12 + .76 * k / 14) * Math.PI / 2; p.push(v.toScreen(V.mad(V.mad(c, b, Math.cos(t) * L * .84 * px), d, Math.sin(t) * L * .84 * px))); } if (p.every(Boolean)) out.push({ t: 'rot', i, a, b, d, p, s: p[7] }); } });
  ax.forEach((a, i) => { if (vis[i]) { const s = v.toScreen(V.mad(c, a, L * .6 * px)); out.push({ t: 'scale', i, a, s }, { t: 'move', i, a, s: vis[i], q }); } });
  out.push({ t: 'free', s: q }); return out;
}
function gumHit(v, x, y) { const c = gumball(); if (!c) return null; const r = coarse ? 24 : 9; let b = null, d = r; for (const g of gumHandles(v, c)) { let k = Math.hypot(g.s[0] - x, g.s[1] - y); if (g.t === 'rot') for (const p of g.p) k = Math.min(k, Math.hypot(p[0] - x, p[1] - y) + (coarse ? 6 : 2)); if (g.t === 'move') k = Math.min(k, Math.hypot((g.s[0] * 3 + g.q[0]) / 4 - x, (g.s[1] * 3 + g.q[1]) / 4 - y) + 2); if (k < d) { d = k; b = g; } } return b && { ...b, c }; }
function gumX(g, val, all) {                            // Zahlenwert -> Matrix
  if (g.t === 'move') { const d = V.mul(g.a, val); return R.Transform.translation(d[0], d[1], d[2]); }
  if (g.t === 'rot') return R.Transform.rotation(val * Math.PI / 180, P(g.a), P(g.c));
  if (all) return R.Transform.scale(P(g.c), val);
  const pl = new R.Plane(P(g.c), P(g.a), P(Math.abs(g.a[2]) > .9 ? [1, 0, 0] : V.cross([0, 0, 1], g.a))); return R.Transform.scale(pl, val, 1, 1);
}
function gumDrag(d, v, x, y) {
  const g = d.g; let val, X;
  if (g.t === 'free') { const r = pointAt(v, x, y, { base: g.c, noSelf: true }); if (!r) return; let q = r.s ? r.p : v.hitPlane(x, y, g.c, v.pl.z); if (!q) return; d.X = R.Transform.translation(...V.sub(q, g.c)); d.txt = fmt(V.dist(q, g.c)); }
  else if (g.t === 'rot') { const q = v.hitPlane(x, y, g.c, g.a); if (!q) return; const w = V.sub(q, g.c), a = Math.atan2(V.dot(w, g.d), V.dot(w, g.b)) * 180 / Math.PI; d.a0 ??= a; val = ((a - d.a0 + 540) % 360) - 180; if (shift || set.ortho) val = Math.round(val / 15) * 15; X = gumX(g, val); d.txt = fmt(val, 1) + '°'; }
  else { const t = alongAxis(v, x, y, g.c, g.a); d.t0 ??= t; if (g.t === 'move') { val = t - d.t0; const s = set.osnap && !alt && osnap(v, x, y, coarse ? 22 : 13, { noSelf: true }); if (s) { val = V.dot(V.sub(s.p, g.c), g.a); d.s = s; } else { d.s = null; if (set.snap) val = Math.round(val / step()) * step(); } d.txt = fmt(val); } else { val = Math.max(.01, t / d.t0); if (set.snap) val = Math.max(.1, Math.round(val * 10) / 10); d.txt = '× ' + fmt(val, 2); } X = gumX(g, val, shift); }
  if (X) d.X = X; moveGhost(d.X);
}
function gumType(g, x, y) {                             // Griff nur angeklickt: Zahl eintippen, wie in Rhino
  if (g.t === 'free') return; const f = $('num'), i = $('numv'); $('numl').textContent = g.t === 'move' ? `${'XYZ'[g.i]} in ${unit()}` : g.t === 'rot' ? 'Winkel °' : 'Faktor'; i.value = ''; f.hidden = false; const b = $('view').getBoundingClientRect(); f.style.left = Math.max(4, Math.min(b.width - 230, x + 12)) + 'px'; f.style.top = Math.max(4, Math.min(b.height - 54, y + 10)) + 'px'; i.focus();
  f.onsubmit = ev => { ev.preventDefault(); const n = num(i.value); f.hidden = true; if (!isNaN(n) && !(g.t === 'scale' && n === 0)) { const all = g.t === 'scale' && shift; xform({ move: 'Verschieben', rot: 'Drehen', scale: 'Skalieren' }[g.t], selected(), gumX(g, n, all)); } focus(); };
}

// ---------------------------------------------------------- Kontrollpunkte ---
function cvs(e) { if (e.cv) return e.cv; const g = e.type === 'PolylineCurve' ? e.geo : e.geo.toNurbsCurve(), n = e.type === 'PolylineCurve' ? g.pointCount : g.points.count, p = []; for (let i = 0; i < n; i++) p.push(A(e.type === 'PolylineCurve' ? g.point(i) : g.points.get(i))); return e.cv = { p, closed: n > 2 && V.dist(p[0], p[n - 1]) < 1e-9 }; }
function cvHit(v, x, y) { let b = null, d = coarse ? 22 : 9; for (const id of cvOn) { const e = D.ent.get(id); if (e && visible(e)) cvs(e).p.forEach((p, i) => { const q = v.toScreen(p); if (q) { const k = Math.hypot(q[0] - x, q[1] - y); if (k < d) { d = k; b = { e, i, p }; } } }); } return b; }
function cvMove(h, p) {
  const e = h.e, poly = e.type === 'PolylineCurve', g = poly ? e.geo.duplicate() : e.geo.toNurbsCurve(), c = cvs(e), n = c.p.length, ids = c.closed && (h.i === 0 || h.i === n - 1) ? [0, n - 1] : [h.i];
  for (const i of ids) if (poly) g.setPoint(i, P(p)); else { const w = g.points.getWeight(i); g.points.setPoint(i, p[0], p[1], p[2]); if (w !== 1) g.points.setWeight(i, w); } return g;
}

// ------------------------------------------------------- Maus und Finger ----
const ov = $('ov'); let drag = null; const ptr = new Map();
const vAt = (x, y) => { const i = shown().find(k => { const r = vps[k].rect; return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h; }); return i ?? act; };
const shown = () => page ? [4] : max >= 0 ? [max] : [0, 1, 2, 3];
// Ist ein Detail aktiv und nicht gesperrt, steuern Mausrad und Finger die Ansicht darin statt der Seite
const actDet = (x, y) => { const e = page && detAct && D.ent.get(detAct); return e && (x === undefined || inRect(e.det.vp.rect, x, y)) ? e : null; };
let detOld = null, detT = 0;
const detStart = e => { detOld ||= { e, vp: e.det.vp.clone() }; };
function detDone() {                                    // neue Ansicht im Detail übernehmen (als ein Schritt für Rückgängig)
  clearTimeout(detT); const o = detOld; detOld = null; if (!o || D.ent.get(o.e.id) !== o.e) return; const n = { ...o.e.det, vp: o.e.det.vp }, b = { ...o.e, det: { ...o.e.det, vp: o.vp } };
  commit('Detailansicht', [{ b, a: mkEntry(makeDetail(R, { ...n, vp: n.vp.clone() }, uf(), diag), o.e.attr.duplicate(), false, n) }]); layout();
}
function setDet(e, label, f) { const n = { ...e.det, vid: e.id, vp: e.det.vp.clone() }, at = e.attr.duplicate(); f(n, at); at.setUserString('RhinoEdit.Modus', n.vp.mode); commit(label, [{ b: e, a: mkEntry(makeDetail(R, { ...n, vp: n.vp.clone() }, uf(), diag), at, false, n) }]); layout(); }
const scaleOf = d => 2 * d.vp.size * uf() / d.h;        // Maßstabszahl: 50 bedeutet 1:50
const SCALES = [1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 2000, 5000];
const pos = e => { const b = ov.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
function activate(i) { if (i !== act) { act = i; layout(); } }
ov.addEventListener('pointerdown', e => {
  if (!D) return; if (e.pointerType !== 'touch') e.preventDefault(); safe(() => ov.setPointerCapture(e.pointerId)); $('num').hidden = true; closeMenu(); coarse = e.pointerType === 'touch'; const [x, y] = pos(e), i = vAt(x, y), v = vps[i]; ptr.set(e.pointerId, [x, y]); shift = e.shiftKey;
  if (coarse) document.activeElement?.blur?.(); else setTimeout(focus);
  if (coarse && ptr.size === 2) { if (drag?.k === 'gum' || drag?.k === 'move') ghost(null); const de = actDet(x, y), dn = de && !de.det.lock; if (dn) detStart(de); drag = { k: 'pinch', v: dn ? de.det.vp : v, det: dn }; prims = []; stage.prev.visible = false; if (get?.xf) stage.prev.visible = false; return touch(); }
  if (coarse && ptr.size > 2) return; activate(i); const st = { v, i, x, y, x0: x, y0: y, t: performance.now(), moved: false }, de = actDet(x, y);
  if (de && !get && !de.det.lock && (coarse || e.button)) { detStart(de); drag = { ...st, v: de.det.vp, k: 'nav', b: e.button, pan: !de.det.vp.persp || e.shiftKey || e.button === 1, zoom: e.ctrlKey, det: true }; return; }
  if (e.button === 2 || e.button === 1) { drag = { ...st, k: 'nav', b: e.button, pan: !v.persp || e.shiftKey || e.button === 1, zoom: e.ctrlKey }; return; }
  if (get?.type === 'point') { drag = { ...st, k: 'point' }; if (!coarse) { cursor = { v: i, x, y }; movePreview(); } return; }
  if (!get && !cur) { const c = cvHit(v, x, y); if (c) { drag = { ...st, k: 'cv', c }; return; } const g = gumHit(v, x, y); if (g) { drag = { ...st, k: 'gum', g }; return; } }
  if (get && get.type !== 'obj') return; const f = get?.filter, hit = pick(v, x, y, f);
  drag = { ...st, k: 'sel', hit, add: e.shiftKey || !!get || coarse, sub: e.ctrlKey || e.metaKey };
});
ov.addEventListener('pointermove', e => {
  if (!D) return; const [x, y] = pos(e); shift = e.shiftKey; alt = e.altKey; const old = ptr.get(e.pointerId);
  if (drag?.k === 'pinch' && old && ptr.size >= 2) {    // zwei Finger: schieben und zoomen zugleich
    const [a, b] = [...ptr.values()], m0 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d0 = Math.hypot(a[0] - b[0], a[1] - b[1]); ptr.set(e.pointerId, [x, y]); const [c, d] = [...ptr.values()], m1 = [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2], d1 = Math.hypot(c[0] - d[0], c[1] - d[1]);
    drag.v.pan(m1[0] - m0[0], m1[1] - m0[1]); if (d1 > 5) drag.v.zoom(d0 / d1, m1[0], m1[1]); return touch();
  }
  if (old) ptr.set(e.pointerId, [x, y]);
  if (!drag) { const i = vAt(x, y); cursor = { v: i, x, y }; if (get?.type === 'point') movePreview(); else { const p = vps[i].hitPlane(x, y, vps[i].pl.o, vps[i].pl.z); if (p) coords(p, vps[i]); hover(vps[i], x, y); } return; }
  const dx = x - drag.x, dy = y - drag.y, v = drag.v; if (!drag.moved && Math.hypot(x - drag.x0, y - drag.y0) < (coarse ? 9 : 4)) return; const first = !drag.moved; drag.moved = true; drag.x = x; drag.y = y;
  const nav = pan => { pan ? v.pan(dx, dy) : v.orbit(dx, dy); touch(); };
  if (drag.k === 'nav') { drag.zoom ? (v.zoom(1 + dy * .006, v.rect.x + v.rect.w / 2, v.rect.y + v.rect.h / 2), touch()) : nav(drag.pan); }
  else if (drag.k === 'point') { cursor = { v: drag.i, x, y: coarse ? y - 58 : y }; movePreview(); }     // Fadenkreuz über dem Finger, damit man sieht, was man trifft
  else if (drag.k === 'gum') { if (first) ghost(selected()); gumDrag(drag, v, x, y); }
  else if (drag.k === 'cv') { const r = pointAt(v, x, y, { base: drag.c.p }); if (!r) return; const q = r.s ? r.p : v.hitPlane(x, y, drag.c.p, v.persp ? [0, 0, 1] : v.pl.z); if (!q) return; drag.p = q; drag.s = r.s; safe(() => { const g = cvMove(drag.c, q); prims = buildParts(g, ctx)[0].crv.map(c => c.p); }); touch(); }
  else if (drag.k === 'sel') {
    if (coarse && !set.win) { drag.k = 'nav'; drag.pan = !v.persp; return nav(drag.pan); }                       // ein Finger: drehen bzw. schieben
    if (first && drag.hit && !get && !cur && !set.win) { if (!sel.has(drag.hit.id)) select([drag.hit.id], drag.add ? 'add' : 'set'); drag.k = 'move'; drag.a = v.hitPlane(drag.x0, drag.y0, v.pl.o, v.pl.z); if (!page) rebuild(); ghost(selected()); }
    if (drag.k === 'sel') drag.rect = true; touch();
  }
  if (drag.k === 'move' && drag.a) { const s = set.osnap && !e.altKey && osnap(v, x, y, 13, { noSelf: true }); let q = s ? s.p : v.hitPlane(x, y, v.pl.o, v.pl.z); if (!q) return; if (set.ortho !== shift) { const w = V.sub(q, drag.a), a = V.dot(w, v.pl.x), b = V.dot(w, v.pl.y); q = Math.abs(a) > Math.abs(b) ? V.mad(drag.a, v.pl.x, a) : V.mad(drag.a, v.pl.y, b); } let w = V.sub(q, drag.a); if (set.snap && !s) w = w.map(k => Math.round(k / step()) * step()); drag.s = s; drag.X = R.Transform.translation(...w); moveGhost(drag.X); }
});
let tapOk = false;                                       // war die letzte Berührung ein sauberer Tipp ohne Ziehen?
function up(e) {
  const had = ptr.delete(e.pointerId), d = drag; tapOk = !!d && !d.moved && d.k !== 'pinch'; if (!d || !had) return; const [x, y] = pos(e);
  if (d.k === 'pinch') { if (!ptr.size) { drag = null; if (d.det) detDone(); } return; } drag = null; if (d.k === 'nav' && d.det) { if (d.moved) detDone(); else detOld = null; if (d.moved || d.b !== 2) return; } if (e.type === 'pointercancel') { ghost(null); prims = []; return touch(); }
  if (d.k === 'nav' && !d.moved && d.b === 2) return enter();
  if (d.k === 'point' && get?.type === 'point') { if (!d.moved) { cursor = { v: d.i, x, y }; movePreview(); } if (!cursor?.p) return; const r = cursor.p; lastPt = r; const vi = d.i; if (coarse) cursor = null; else cursor.p = null; return answer({ p: r, v: vps[vi] }); }
  if (d.k === 'gum') { ghost(null); if (!d.moved) return gumType(d.g, x, y); if (d.X) xform({ move: 'Verschieben', free: 'Verschieben', rot: 'Drehen', scale: 'Skalieren' }[d.g.t], selected(), d.X, alt); return; }
  if (d.k === 'move') { ghost(null); if (d.X) xform('Verschieben', selected(), d.X, alt); return; }
  if (d.k === 'cv') { prims = []; if (d.p) { const n = mkEntry(cvMove(d.c, d.p), d.c.e.attr.duplicate()); commit('Kontrollpunkt verschieben', [{ b: d.c.e, a: n }]); } return touch(); }
  if (d.k === 'sel') {
    if (d.rect) { const es = pickWindow(d.v, [d.x0, d.y0], [x, y], get?.filter).map(k => k.id); select(es, d.sub ? 'sub' : d.add ? 'add' : 'set'); }
    else if (d.hit) { api.lastPick = { x, y, v: d.v }; select([d.hit.id], d.sub ? 'sub' : d.add ? 'toggle' : 'set'); if (get?.single && sel.size) answer([D.ent.get(d.hit.id)]); } else if (!get && !d.add || !get && coarse) select([]);
  }
}
ov.addEventListener('pointerup', up); ov.addEventListener('pointercancel', up); ov.addEventListener('contextmenu', e => e.preventDefault());
ov.addEventListener('wheel', e => { e.preventDefault(); if (!D) return; const [x, y] = pos(e), de = actDet(x, y), dn = de && !de.det.lock; if (dn) { detStart(de); clearTimeout(detT); detT = setTimeout(detDone, 400); } (dn ? de.det.vp : vps[vAt(x, y)]).zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 24 : 1))) * .0022), x, y); movePreview(); touch(); }, { passive: false });
let tapT = 0, tapId = null; ov.addEventListener('pointerup', e => {      // Doppelklick/Doppeltipp aktiviert ein Detail
  if (!page || get || cur || e.button || !tapOk) { tapT = 0; return; } const [x, y] = pos(e), d = dets().reverse().find(k => inRect(k.det.vp.rect, x, y)), id = d?.id || '', now = performance.now(); if (now - tapT < 380 && tapId === id) { tapT = 0; activateDet(d ? (detAct === d.id ? null : d) : null); } else { tapT = now; tapId = id; }
});
function activateDet(e) { if (detOld) detDone(); detAct = e?.id || null; if (e) { select([]); log(e.det.lock ? 'Detail ist gesperrt. In den Eigenschaften entsperren.' : 'Detail aktiv: verschieben und zoomen wie im Modell. Doppelklick beendet.'); } layout(); }
ov.addEventListener('pointerleave', () => { if (!drag && !coarse) { cursor = null; touch(); } });
let hv = null; function hover(v, x, y) { const g = gumHit(v, x, y), k = g ? g.t + (g.i ?? '') : cvHit(v, x, y) ? 'cv' : ''; if (k !== hv) { hv = k; ov.style.cursor = k ? 'pointer' : ''; touch(); } }

addEventListener('keydown', e => {
  if ($('dlg').open || !D) return; const t = e.target, inCmd = t === $('cin'), field = !inCmd && /INPUT|SELECT|TEXTAREA/.test(t.tagName), k = e.key, ctl = e.ctrlKey || e.metaKey; shift = e.shiftKey; alt = e.altKey;
  if (k === 'Escape') { e.preventDefault(); closeMenu(); if (field) t.blur(); if (drag) { drag = null; ghost(null); prims = []; return touch(); } return cancel(); }
  if (field) return;
  const F = { F3: () => showTab('props'), F7: () => run('RasterUmschalten'), F8: () => toggle('ortho'), F9: () => toggle('snap'), F10: () => run('PunkteEin'), F11: () => run('PunkteAus'), F2: () => $('hist').classList.toggle('big') }; if (F[k]) { e.preventDefault(); return F[k](); }
  if (ctl) { const C = { z: 'Rückgängig', y: 'Wiederherstellen', s: 'Speichern', o: 'Öffnen', n: 'Neu', a: 'AllesAuswählen', g: 'Gruppieren', h: 'Ausblenden', l: 'Sperren', j: 'Verbinden', m: 'MaxAnsicht', p: 'Drucken', c: 'InZwischenablage', v: 'Einfügen' }, c = C[k.toLowerCase()]; if (c && !(inCmd && $('cin').value && /[acv]/i.test(k))) { e.preventDefault(); run(e.shiftKey && c === 'Rückgängig' ? 'Wiederherstellen' : c); } return; }
  if (k === 'Delete' && !$('cin').value && !cur) return run('Löschen');
  if (!$('auto').hidden && (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Tab')) { e.preventDefault(); const b = [...$('auto').children]; b[autoI]?.classList.remove('on'); autoI = (autoI + (k === 'ArrowUp' ? -1 : 1) + b.length) % b.length; b[autoI].classList.add('on'); return; }
  if (k === 'Enter' || (k === ' ' && get?.type !== 'string')) { if (t.tagName === 'BUTTON' && !inCmd) return; e.preventDefault(); if (!$('auto').hidden) return $('auto').children[autoI].click(); return enter(); }
  if (k.length === 1 && k !== ' ' && !inCmd) $('cin').focus();       // lostippen geht immer, egal wo der Fokus gerade ist
});
addEventListener('keyup', e => { shift = e.shiftKey; alt = e.altKey; }); addEventListener('blur', () => { shift = alt = false; });

// ------------------------------------------- Überlagerung (2D) und Bild ------
const ox = ov.getContext('2d'); let W = 0, H = 0, dpr = 1;
const inPoly = (p, x, y) => p.every((a, i) => { const b = p[(i + 1) % p.length]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0; }) || p.every((a, i) => { const b = p[(i + 1) % p.length]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) <= 0; });
function textBox(v, t) { const f = textFrame(v, t); if (!f || f.h < 2) return null; const p = corners(f, .35); return (x, y) => inPoly(p, x, y); }
function drawText(v, t, col, halo) {                    // Text liegt schräg im Raum: Zeichenfläche passend verzerren
  const f = textFrame(v, t); if (!f || f.h < 3.2 || f.h > v.rect.h * .6) return;                    // zu klein zum Lesen, oder direkt vor der Kamera und dadurch riesig
  ox.font = `${t.bold ? '600 ' : ''}100px ${FONT}`; ox.fontKerning = 'none'; ox.textAlign = ['left', 'center', 'right'][f.ha]; ox.textBaseline = 'alphabetic'; ox.lineJoin = 'round';
  for (const l of f.lines) { ox.save(); ox.transform(f.X[0] * CAP / 100, f.X[1] * CAP / 100, -f.U[0] * CAP / 100, -f.U[1] * CAP / 100, f.a[0] + f.U[0] * l.k, f.a[1] + f.U[1] * l.k); if (halo) { ox.strokeStyle = halo; ox.lineWidth = 34; ox.strokeText(l.s, 0, 0); } ox.fillStyle = col; ox.fillText(l.s, 0, 0); ox.restore(); }
}
// Texte und Textpunkte einer Ansicht
function notes(v, filter, dark, halo) {
  for (const e of D.ent.values()) { if (!e.parts || !filter(e)) continue; const on = sel.has(e.id) && !paper; for (const q of e.parts) { if (q.texts.length) { let k = colorOf(e); if (dark) k = onDark(k); for (const t of q.texts) drawText(v, t, on ? '#ffd400' : `rgb(${k.r},${k.g},${k.b})`, halo); } for (const d of q.dots) { const s = v.toScreen(d.p); if (!s) continue; ox.font = `600 14px ${FONT}`; const w = ox.measureText(d.text).width + 14, k = colorOf(e); ox.fillStyle = on ? '#ffd400' : `rgb(${k.r},${k.g},${k.b})`; ox.beginPath(); ox.roundRect(s[0] - w / 2, s[1] - 10, w, 20, 10); ox.fill(); ox.fillStyle = on || lum(k) > .6 ? '#111' : '#fff'; ox.textAlign = 'center'; ox.textBaseline = 'middle'; ox.fillText(d.text, s[0], s[1] + .5); } } }
}
// --- Layoutseite auf dem Bildschirm --------------------------------------------
// Das Blatt wird mit genau demselben Maler gezeichnet wie der Druck: was du siehst, kommt
// auch aus dem Drucker. Weil das bei großen Modellen dauern kann, merken wir uns das fertige
// Bild. Beim Schieben und Zoomen ziehen wir nur dieses Bild mit und zeichnen es scharf nach,
// sobald die Finger kurz stillhalten.
const sheet = { cv: null, doc: -1, view: '', x: 0, y: 0, k: 1, t: 0 };
function paintSheet(v, pg) {
  const a = v.toScreen([0, pg.h, 0]), b = v.toScreen([pg.w, 0, 0]), px = (b[0] - a[0]) / pg.w, view = [page, a[0], a[1], px, W, H].map(q => typeof q === 'number' ? q.toFixed(2) : q).join(), doc = docNo + '|' + page;
  if (sheet.cv && sheet.doc === doc && sheet.view === view) return;
  if (sheet.cv && sheet.doc === doc && performance.now() < sheet.t) return;                                  // Ansicht bewegt sich noch: altes Bild weiterbenutzen
  if (sheet.cv && sheet.doc === doc && sheet.want !== view) { sheet.want = view; sheet.t = performance.now() + 120; setTimeout(touch, 130); return; }
  const x0 = Math.max(0, -a[0] / px), y0 = Math.max(0, -a[1] / px), x1 = Math.min(pg.w, (W - a[0]) / px), y1 = Math.min(pg.h, (H - a[1]) / px); if (x1 - x0 < .5 || y1 - y0 < .5) return;
  const k = px * dpr, cv = document.createElement('canvas'); cv.width = Math.ceil((x1 - x0) * k); cv.height = Math.ceil((y1 - y0) * k); const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.translate(-x0 * k, -y0 * k);
  onPaper(() => drawSheet(new CanvasPainter(c, k), pg, { ...PS, color: 'farbe', lw: 1, frames: false }, printCtx)); Object.assign(sheet, { cv, doc, view, x: x0, y: y0, k, want: '' });
}
function drawSheetOverlay(v) {
  const pg = curPage(); if (!pg) return; const a = v.toScreen([0, pg.h, 0]), b = v.toScreen([pg.w, 0, 0]), px = (b[0] - a[0]) / pg.w, live = actDet();
  ox.save(); ox.shadowColor = '#0006'; ox.shadowBlur = 24; ox.shadowOffsetY = 6; ox.fillStyle = '#fff'; ox.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ox.restore();
  if (sheet.cv && sheet.doc.endsWith(page)) { ox.imageSmoothingQuality = 'high'; const q = z => Math.round(z * dpr) / dpr; ox.drawImage(sheet.cv, q(a[0] + sheet.x * px), q(a[1] + sheet.y * px), sheet.cv.width / sheet.k * px, sheet.cv.height / sheet.k * px); }
  if (live) { const r = live.det.vp.rect; ox.save(); ox.beginPath(); ox.rect(r.x, r.y, r.w, r.h); ox.clip(); ox.clearRect(r.x, r.y, r.w, r.h); notes(live.det.vp, inDetail(live.det), false, '#fff'); ox.restore(); }   // im aktiven Detail schaut man direkt auf die 3D-Fläche dahinter
  for (const e of dets()) { const r = e.det.vp.rect, on = detAct === e.id; ox.strokeStyle = on ? '#0b6bcb' : '#0b6bcb55'; ox.lineWidth = on ? 2.5 : 1; ox.setLineDash(on ? [] : [5, 4]); ox.strokeRect(r.x, r.y, r.w, r.h); ox.setLineDash([]); }       // Rahmen nur zur Orientierung, wird nicht gedruckt
  const draw = (e, X, col) => { for (const q of parts(e)) { ox.strokeStyle = ox.fillStyle = col; ox.lineWidth = Math.max(1.4, Math.max(0, weight(e)) * px); for (const k of q.crv) { ox.beginPath(); k.p.forEach((p, i) => { const s = v.toScreen(X ? applyX(X, p) : p); i ? ox.lineTo(s[0], s[1]) : ox.moveTo(s[0], s[1]); }); ox.stroke(); } if (q.idx.length && (e.type === 'Hatch' || q.flat)) for (let i = 0; i < q.idx.length; i += 3) { ox.beginPath(); for (let n = 0; n < 3; n++) { const j = q.idx[i + n] * 3, w = [q.pos[j], q.pos[j + 1], q.pos[j + 2]], s = v.toScreen(X ? applyX(X, w) : w); n ? ox.lineTo(s[0], s[1]) : ox.moveTo(s[0], s[1]); } ox.fill(); } for (const p of q.pts) { const s = v.toScreen(X ? applyX(X, p) : p); ox.fillRect(s[0] - 2, s[1] - 2, 4, 4); } for (const t of q.texts) drawText(v, X ? { ...t, o: applyX(X, t.o), mid: t.mid && applyX(X, t.mid), x: V.sub(applyX(X, V.add(t.o, t.x)), applyX(X, t.o)), y: V.sub(applyX(X, V.add(t.o, t.y)), applyX(X, t.o)) } : t, col); } };
  for (const id of sel) { const e = D.ent.get(id); if (!e || !visible(e)) continue; draw(e, null, '#f08a00'); if (ghosting && ghostX) draw(e, ghostX, '#f08a00'); }
}
function overlay() {
  ox.setTransform(dpr, 0, 0, dpr, 0, 0); ox.clearRect(0, 0, W, H); const dark = isDark(), fg = dark && !page ? '#f2f3f4' : '#101113', c = gumball();
  for (const i of shown()) {
    const v = vps[i], r = v.rect; ox.save(); ox.beginPath(); ox.rect(r.x, r.y, r.w, r.h); ox.clip(); ox.lineJoin = 'round';
    if (page) drawSheetOverlay(v); else notes(v, visible, dark);
    // Achsenkreuz unten links
    if (!page) { const ax = v.axes(), bx = r.x + 30, by = r.y + r.h - 28; ox.font = '600 14px KatiUI,system-ui'; ox.textAlign = 'center'; ox.textBaseline = 'middle'; [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((a, k) => { const x = V.dot(a, ax.right), y = -V.dot(a, ax.up); if (Math.hypot(x, y) < .1) return; ox.strokeStyle = ox.fillStyle = GC[k]; ox.lineWidth = 1.6; ox.beginPath(); ox.moveTo(bx, by); ox.lineTo(bx + x * 18, by + y * 18); ox.stroke(); ox.fillText('xyz'[k], bx + x * 26, by + y * 26); }); }
    // Vorschau des laufenden Befehls
    if (prims.length) { ox.strokeStyle = fg; ox.lineWidth = 1.4; for (const p of prims) { ox.beginPath(); let on = false; for (const q of p) { const s = v.toScreen(q); if (!s) { on = false; continue; } on ? ox.lineTo(s[0], s[1]) : ox.moveTo(s[0], s[1]); on = true; } ox.stroke(); } }
    if (get?.base) { const s = v.toScreen(get.base); if (s) { ox.fillStyle = '#fff'; ox.strokeStyle = '#111'; ox.lineWidth = 1.4; ox.beginPath(); ox.arc(s[0], s[1], coarse ? 5 : 3, 0, 7); ox.fill(); ox.stroke(); } }
    for (const id of cvOn) { const e = D.ent.get(id); if (!e || !visible(e)) continue; const q = cvs(e).p.map(p => v.toScreen(p)); ox.setLineDash([4, 4]); ox.strokeStyle = fg; ox.lineWidth = 1; ox.beginPath(); q.forEach((s, k) => s && (k ? ox.lineTo(s[0], s[1]) : ox.moveTo(s[0], s[1]))); ox.stroke(); ox.setLineDash([]); const k = coarse ? 5 : 3.5; for (const s of q) if (s) { ox.fillStyle = '#ffd400'; ox.fillRect(s[0] - k, s[1] - k, 2 * k, 2 * k); ox.strokeRect(s[0] - k, s[1] - k, 2 * k, 2 * k); } }
    if (c && !(drag && drag.moved && drag.k !== 'nav' && drag.k !== 'pinch')) drawGum(v, c);
    if (drag?.rect && drag.i === i) { const win = drag.x >= drag.x0; ox.setLineDash(win ? [] : [6, 4]); ox.strokeStyle = fg; ox.lineWidth = 1; ox.fillStyle = win ? '#0b6bcb22' : '#2fa53a22'; const a = [drag.x0, drag.y0, drag.x - drag.x0, drag.y - drag.y0]; ox.fillRect(...a); ox.strokeRect(...a); ox.setLineDash([]); }
    ox.restore();
  }
  const s = drag?.s || (get?.type === 'point' && cursor?.s), tag = (x, y, t) => { ox.font = '500 14px KatiUI,system-ui'; const w = ox.measureText(t).width + 10; x = Math.min(x, W - w - 4); ox.fillStyle = '#14181fe6'; ox.beginPath(); ox.roundRect(x, y - 2, w, 24, 6); ox.fill(); ox.fillStyle = '#fff'; ox.textAlign = 'left'; ox.textBaseline = 'middle'; ox.fillText(t, x + 5, y + 10); };
  if (get?.type === 'point' && cursor?.p) { const v = vps[cursor.v], q = v.toScreen(cursor.p); if (q) { ox.strokeStyle = fg; ox.lineWidth = 1; const k = coarse ? 40 : 12; ox.beginPath(); ox.moveTo(q[0] - k, q[1]); ox.lineTo(q[0] + k, q[1]); ox.moveTo(q[0], q[1] - k); ox.lineTo(q[0], q[1] + k); ox.stroke(); if (s) { ox.strokeStyle = '#fff'; ox.lineWidth = 3; ox.strokeRect(q[0] - 5, q[1] - 5, 10, 10); ox.strokeStyle = '#111'; ox.lineWidth = 1.4; ox.strokeRect(q[0] - 5, q[1] - 5, 10, 10); } const tx = [s && OSN[s.k], get.base && fmt(V.dist(cursor.p, get.axis?.o || get.base), 2) + ' ' + unit()].filter(Boolean).join('  '); if (tx) tag(q[0] + 14, q[1] + 12, tx); } }
  if (drag?.txt && drag.moved) tag(drag.x + 16, drag.y - 34, drag.txt); if (drag?.s) { const q = drag.v.toScreen(drag.s.p); if (q) { ox.strokeStyle = '#fff'; ox.lineWidth = 2; ox.strokeRect(q[0] - 5, q[1] - 5, 10, 10); tag(q[0] + 10, q[1] + 10, OSN[drag.s.k]); } }
  if (max < 0 && !page) { ox.strokeStyle = dark ? '#15181c' : '#dfe3e9'; ox.lineWidth = 3; ox.beginPath(); ox.moveTo(W / 2, 0); ox.lineTo(W / 2, H); ox.moveTo(0, H / 2); ox.lineTo(W, H / 2); ox.stroke(); }
}
function drawGum(v, c) {
  for (const g of gumHandles(v, c)) {
    const hot = hv === g.t + (g.i ?? ''), k = coarse ? 1.35 : 1; ox.strokeStyle = ox.fillStyle = g.t === 'free' ? '#fff' : GC[g.i]; ox.lineWidth = (hot ? 4 : 2.4) * k;
    if (g.t === 'rot') { ox.beginPath(); g.p.forEach((p, i) => i ? ox.lineTo(p[0], p[1]) : ox.moveTo(p[0], p[1])); ox.stroke(); }
    if (g.t === 'move') { const a = Math.atan2(g.s[1] - g.q[1], g.s[0] - g.q[0]); ox.beginPath(); ox.moveTo(...g.q); ox.lineTo(g.s[0], g.s[1]); ox.stroke(); ox.save(); ox.translate(g.s[0], g.s[1]); ox.rotate(a); ox.beginPath(); ox.moveTo(9 * k, 0); ox.lineTo(-6 * k, -6 * k); ox.lineTo(-6 * k, 6 * k); ox.fill(); ox.restore(); }
    if (g.t === 'scale') { const s = (hot ? 6 : 4.5) * k; ox.fillRect(g.s[0] - s, g.s[1] - s, 2 * s, 2 * s); }
    if (g.t === 'free') { ox.beginPath(); ox.arc(g.s[0], g.s[1], (hot ? 6.5 : 5) * k, 0, 7); ox.fill(); ox.strokeStyle = '#333'; ox.lineWidth = 1.2; ox.stroke(); }
  }
}
function layout() {                                      // Ansichtsfenster anordnen: 2 x 2 oder eins groß
  const b = $('view').getBoundingClientRect(); if (b.width < 4) return; dpr = Math.min(2.5, devicePixelRatio || 1); W = b.width; H = b.height; ov.width = W * dpr; ov.height = H * dpr; stage?.resize(W, H);
  const w = W / 2, hh = H / 2; vps.forEach((v, i) => v.rect = max >= 0 || i === 4 ? { x: 0, y: 0, w: W, h: H } : { x: i % 2 * w, y: (i >> 1) * hh, w, h: hh });
  const pg = curPage(), da = actDet(); fill($('titles'), pg ? [h('button', { class: 'vtitle on', style: 'left:0;top:0', onclick: e => pageMenu(e.currentTarget) }, `${pg.name} ▾`), da && h('button', { class: 'vtitle', style: 'left:auto;right:0;top:0;background:var(--hot);color:var(--onhot)', onclick: () => activateDet(null) }, `Detail „${da.det.vp.name}“ aktiv: fertig`)]
    : shown().map(i => { const v = vps[i]; return h('button', { class: 'vtitle' + (i === act ? ' on' : ''), style: `left:${v.rect.x}px;top:${v.rect.y}px`, title: 'Klick: Anzeigemodus. Doppelklick: groß/klein', onclick: e => { activate(i); viewMenu(e.currentTarget?.isConnected ? e.currentTarget : $('titles').children[shown().indexOf(i)], i); }, ondblclick: () => { closeMenu(); toggleMax(i); } }, `${v.name} ▾`); }));
  const go = i => { openPage(null); if (i < 0) max = -1; else { act = i; if (max >= 0 || isPhone()) max = i; } layout(); };
  fill($('vtab'), h('button', { class: !page && max < 0 ? 'on' : '', onclick: () => go(-1) }, '4 Ansichten'), vps.slice(0, 4).map((v, i) => h('button', { class: !page && (max === i || (max < 0 && act === i)) ? 'on' : '', onclick: () => go(i), ondblclick: () => toggleMax(i) }, v.name)), (D?.pages || []).map(p => h('button', { class: 'pg' + (p.id === page ? ' on' : ''), onclick: () => openPage(p.id) }, p.name)), D && h('button', { class: 'add', title: 'Neues Layout', 'aria-label': 'Neues Layout', onclick: () => run('Layout') }, '+ Layout'));
  placeDetails(); touch();
}
// Lage der Details auf dem Bildschirm aus der Seitenansicht berechnen
function placeDetails() { if (!page) return; const v = vps[4]; v.update(Z0, 1000); for (const e of dets()) { const d = e.det, a = v.toScreen([d.x, d.y + d.h, 0]), b = v.toScreen([d.x + d.w, d.y, 0]); d.vp.rect = { x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1] }; d.vp.detail = true; } }
function openPage(id) {
  if (detOld) detDone(); if (id === page) return; if (cur) cancel(); page = id; detAct = null; paper = !!id; sel.clear(); cvOn.clear(); ghost(null);
  if (id) { if (act < 4) openPage.back = act; act = 4; layout(); fitPage(); } else { act = openPage.back ?? 1; layout(); } touch(true); showPrompt(); panels(); log(id ? `Layout „${curPage().name}“: Du zeichnest jetzt auf dem Papier in Millimetern.` : 'Modellbereich.');
}
function fitPage() { const p = curPage(), v = vps[4]; v.target = [p.w / 2, p.h / 2, 0]; v.size = Math.max(p.h / 2, p.w / 2 * H / W) * (isPhone() ? 1.04 : 1.08); layout(); }
function toggleMax(i) { if (page) return; act = i; max = max < 0 ? i : -1; layout(); }
function frame() {
  if (D && stage && !studioOpen() && (needDraw || needScene)) { needDraw = false; if (needScene) rebuild(); const dark = isDark(), bg = dark ? 0x23272d : 0xeceff2, sky = dark ? [0x39414b, 0x1b1f24] : [0xf7f9fb, 0xcfd7df], pg = curPage();
    if (pg) { placeDetails(); paintSheet(vps[4], pg); if (needScene) rebuild(); const a = vps[4].toScreen([0, pg.h, 0]), b = vps[4].toScreen([pg.w, 0, 0]); stage.fill(0, 0, W, H, dark ? 0x1b1e22 : 0xd3d9df); stage.fill(a[0], a[1], b[0] - a[0], b[1] - a[1], 0xffffff); const live = actDet(); if (live) { outline(live.det.vp); stage.render([live.det.vp], O, diag, { bg: 0xffffff, grid: false, iso: set.iso, edges: set.edges }); } }
    else { shown().forEach(i => outline(vps[i])); stage.render(shown().map(i => vps[i]), O, diag, { bg, sky, grid: set.grid, iso: set.iso, edges: set.edges }); }
    overlay(); }
  requestAnimationFrame(frame);
}

// ------------------------------------------------------ Menüs und Leisten ---
let menuEl = null; function closeMenu() { menuEl?.remove(); menuEl = null; }
function popup(at, items) {
  closeMenu(); menuEl = h('div', { class: 'drop', role: 'menu' }, items.map(i => i === '-' ? h('hr') : i.head ? h('b', {}, i.head) : h('button', { role: 'menuitem', class: i.on ? 'on' : '', onclick: () => { closeMenu(); i.run(); focus(); } }, i.t, i.k && h('kbd', {}, i.k)))); document.body.append(menuEl);
  const r = at.getBoundingClientRect(), m = menuEl.getBoundingClientRect(); menuEl.style.left = Math.max(4, Math.min(innerWidth - m.width - 6, r.left)) + 'px'; menuEl.style.top = Math.min(r.bottom, Math.max(4, innerHeight - m.height - 6)) + 'px';
}
addEventListener('pointerdown', e => { if (!$('hello').hidden && !e.target.closest('#hello')) $('hello').hidden = true; if (menuEl && !menuEl.contains(e.target) && !e.target.closest('#menu')) closeMenu(); if (!$('auto').hidden && !e.target.closest('#cmd')) $('auto').hidden = true; if ($('osn').classList.contains('show') && !e.target.closest('#osn,#sos')) $('osn').classList.remove('show'); }, true);
const items = l => l.map(n => n === '-' ? '-' : (c => ({ t: c.t || c.n, k: c.key, run: () => run(c) }))(cmds.find(c => c.n === n)));
function viewMenu(el, i) {
  const v = vps[i]; popup(el, [{ t: max < 0 ? 'Maximieren' : 'Alle vier Ansichten', run: () => toggleMax(i) }, { t: 'Zoom Grenzen', run: () => { v.fit(bbox(list().filter(visible)) || [[-50, -50, 0], [50, 50, 0]]); touch(); } }, '-', ...Object.entries(MODES).map(([k, t]) => ({ t, on: v.mode === k, run: () => { v.mode = k; layout(); panels(); } })), '-', { head: 'Ansicht setzen' }, ...Object.entries(VNAMES).map(([k, t]) => ({ t, on: v.type === k, run: () => { v.setType(k); v.fit(bbox(list().filter(visible)) || [[-50, -50, 0], [50, 50, 0]]); layout(); } }))]);
}
function toolBtn(n) { const c = cmds.find(k => k.n === n); return h('button', { class: 'tool' + (cur === c ? ' on' : ''), title: `${c.n} (${c.en})${c.key ? '  ' + c.key : ''}`, 'aria-label': c.n, onclick: () => { run(c); focus(); } }, icon(c.ic || c.n), h('span', {}, c.s || c.n)); }
function tools() { if (!cmds.length) return; const ph = isPhone(), T0 = ph ? MOBILE : TABS, k = Math.min(ttab, T0.length - 1); $('tnames').replaceChildren(...T0.map(([n], i) => h('button', { role: 'tab', class: i === k ? 'on' : '', onclick: () => { ttab = i; tools(); $('tbar').scrollLeft = 0; } }, n))); const sl = $('tbar').scrollLeft; $('tbar').replaceChildren(...T0[k][1].map(toolBtn)); $('tbar').scrollLeft = sl; if (!ph) $('side').replaceChildren(...SIDE.map(toolBtn)); $('mUndo').disabled = !undo.length; $('mRedo').disabled = !redo.length; $('mUndo').style.opacity = undo.length ? 1 : .35; $('mRedo').style.opacity = redo.length ? 1 : .35; }
function toggle(k) { set[k] = !set[k]; saveSet(); status(); touch(true); log(`${{ snap: 'Rasterfang', ortho: 'Ortho', planar: 'Planar', osnap: 'OFang', gumball: 'Gumball', win: 'Fensterauswahl per Finger' }[k]}: ${set[k] ? 'ein' : 'aus'}`); }
function status() {
  const tg = (k, t) => h('button', { class: 'tg' + (set[k] ? ' on' : ''), 'aria-pressed': String(!!set[k]), onclick: () => { toggle(k); focus(); } }, t), l = D.layers[D.cur], ph = isPhone();
  const sw = h('span', { id: 'sw' }); sw.style.background = `rgb(${l.col.r},${l.col.g},${l.col.b})`;
  fill($('stat'), h('span', { id: 'scp' }, 'KEbene'), h('span', { id: 'sxyz' }, 'x 0   y 0   z 0'), h('span', { id: 'sunit' }, (UNITS[D.unit] || ['Einheit?'])[0]), h('i'), h('button', { title: 'Aktuelle Ebene', onclick: () => showTab('layers') }, sw, l.name), h('i'), ph && h('button', { onclick: () => showTab('props') }, 'Eigenschaften'), ph && tg('win', 'Fenster'), tg('snap', 'Rasterfang'), tg('ortho', 'Ortho'), tg('planar', 'Planar'), tg('osnap', 'OFang'), h('button', { id: 'sos', title: 'Auswählen, woran der Cursor einrastet', onclick: () => $('osn').classList.toggle('show') }, 'Fangpunkte'), tg('gumball', 'Gumball'), ph && h('button', { onclick: () => showTab('view') }, 'Anzeige'));
  $('osn').replaceChildren(...Object.entries(OSN).map(([k, t]) => h('label', {}, h('input', { type: 'checkbox', checked: !!set.os[k], id: 'os-' + k, onchange: e => { set.os[k] = e.target.checked; saveSet(); } }), t)));
}

// ---------------------------------------------------------- Bedienfelder ----
const PT = { props: 'Eigenschaften', layers: 'Ebenen', mat: 'Material', view: 'Anzeige', notes: 'Notizen' };
function showTab(k) { ptab = k; if (isPhone()) $('pan').classList.add('show'); panels(); }
let pT = 0; function panels() { cancelAnimationFrame(pT); pT = requestAnimationFrame(drawPanels); }
function drawPanels() {
  if (!D) return; $('ptabs').replaceChildren(...Object.entries(PT).filter(([k]) => k !== 'notes' || ptab === 'notes').map(([k, t]) => h('button', { role: 'tab', class: k === ptab ? 'on' : '', onclick: () => showTab(k) }, t)), h('button', { id: 'pclose', onclick: () => $('pan').classList.remove('show'), 'aria-label': 'Schließen' }, '✕')); const b = $('pbody'), st = b.scrollTop; fill(b, { props: pProps, layers: pLayers, mat: pMat, view: pView, notes: pNotes }[ptab]()); b.scrollTop = st; tools(); status();
}
const row = (l, ...k) => h('div', { class: 'row' }, h('span', {}, l), ...k), hex = c => '#' + rgb(c).toString(16).padStart(6, '0'), unhex = s => ({ r: parseInt(s.slice(1, 3), 16), g: parseInt(s.slice(3, 5), 16), b: parseInt(s.slice(5, 7), 16), a: 255 });
const editSel = (label, f) => commit(label, selected().map(e => ({ b: e, a: withAttr(e, f) })));
function layPath(i) { let s = D.layers[i].name, p = D.layers[i].par, n = 0; while (p >= 0 && n++ < 20) { s = D.layers[p].name + ' / ' + s; p = D.layers[p].par; } return s; }
function pProps() {
  const es = selected(), u = unit(), da = actDet() || (es.length === 1 && es[0].det ? es[0] : null); if (da) return pDetail(da); if (page && !es.length) return pPage();
  if (!es.length) {
    const cnt = {}; for (const e of D.ent.values()) { const t = TYPES[e.type] || e.type; cnt[t] = (cnt[t] || 0) + 1; } const b = bbox(list().filter(visible));
    return [findPlans().length && !D.pages.length && h('div', { class: 'tip' }, h('span', {}, h('b', {}, 'Grundriss gefunden. '), 'Daraus wird mit einem Klick ein fertiges Planblatt mit Schriftfeld und Maßstab.'), h('button', { class: 'pri', onclick: () => run('Layout') }, 'Planblatt erstellen')), h('h3', {}, 'Dokument'), row('Datei', h('output', {}, D.name)), row('Format', h('output', {}, 'Rhino ' + (D.ver >= 50 ? D.ver / 10 : D.ver || 8))), row('Einheit', h('select', { id: 'punit', onchange: async e => { const k = +e.target.value, f = { 2: .001, 3: .01, 4: 1, 5: 1000, 8: .0254, 9: .3048 }, s = f[D.unit] / f[k], old = D.unit; if (s && D.ent.size && await ask('Modell mitskalieren?', `Soll das Modell um den Faktor ${fmt(s, 6)} skaliert werden, damit die echte Größe gleich bleibt?`, 'Skalieren')) { D.unit = k; commit('Einheit ändern', xchanges(list(), R.Transform.scale(P([0, 0, 0]), s))); measure(true); autoGrid(); run('ZoomAlles'); } else { D.unit = k; changed(); } log(`Einheit: ${UNITS[old]?.[0]} → ${UNITS[k][0]}`); } }, !UNITS[D.unit] && h('option', {}, 'andere'), ...Object.entries(UNITS).map(([k, v]) => h('option', { value: k, selected: +k === D.unit }, v[0])))),
      row('Rasterweite', h('input', { id: 'pgrid', inputmode: 'decimal', value: fmt(D.grid, 6), onchange: e => { const n = num(e.target.value); if (n > 0) { D.grid = n; stage.setGrid(n, isDark()); touch(); } } })), b && row('Gesamtmaß', h('output', {}, V.sub(b[1], b[0]).map(x => fmt(x, 2)).join(' × ') + ' ' + u)), h('h3', {}, `Inhalt: ${D.ent.size} Objekte`), ...Object.entries(cnt).map(([k, v]) => row(k, h('output', {}, String(v)))), !D.ent.size && h('p', { class: 'hint' }, 'Noch leer. Öffne eine Datei oder zeichne los.')].filter(Boolean);
  }
  const one = es.length === 1 ? es[0] : null, same = f => es.every(e => f(e) === f(es[0])), b = bbox(es), out = [h('h3', {}, one ? describe(one) : `${es.length} Objekte ausgewählt`)];
  out.push(row('Name', h('input', { id: 'pname', value: same(e => e.name) ? es[0].name : '', placeholder: same(e => e.name) ? 'ohne Namen' : 'verschieden', onchange: ev => editSel('Name ändern', a => { a.name = ev.target.value; }) })));
  out.push(row('Ebene', h('select', { id: 'play', onchange: ev => editSel('Ebene ändern', a => { a.layerIndex = +ev.target.value; }) }, !same(e => e.layer) && h('option', { value: '' }, 'verschieden'), ...D.layers.map((l, i) => l.del ? null : h('option', { value: String(i), selected: same(e => e.layer) && es[0].layer === i }, layPath(i))))));
  out.push(row('Farbe', h('span', { style: 'display:flex;gap:6px;align-items:center' }, h('input', { type: 'color', id: 'pcol', 'aria-label': 'Farbe', value: hex(colorOf(es[0])), onchange: ev => { const c = unhex(ev.target.value); editSel('Farbe ändern', a => { a.colorSource = R.ObjectColorSource.ColorFromObject; a.objectColor = c; }); } }), h('select', { id: 'pcs', onchange: ev => { if (ev.target.value === 'l') editSel('Farbe nach Ebene', a => { a.colorSource = R.ObjectColorSource.ColorFromLayer; }); else $('pcol').click(); } }, h('option', { value: 'l', selected: es[0].cs !== 1 }, 'Nach Ebene'), h('option', { value: 'o', selected: es[0].cs === 1 }, 'Eigene Farbe')))));
  const W = [0, .05, .09, .13, .18, .25, .35, .5, .7, 1, 1.4, 2]; out.push(row('Druckstärke', h('select', { id: 'ppw', onchange: ev => { const w = ev.target.value; editSel('Druckstärke', a => { if (w === 'l') a.plotWeightSource = R.ObjectPlotWeightSource.PlotWeightFromLayer; else { a.plotWeightSource = R.ObjectPlotWeightSource.PlotWeightFromObject; a.plotWeight = +w; } }); } }, h('option', { value: 'l', selected: es[0].pws !== 1 }, 'Nach Ebene'), ...W.map(w => h('option', { value: String(w), selected: es[0].pws === 1 && Math.abs(es[0].pw - w) < 1e-6 }, w ? fmt(w) + ' mm' : 'Standard')), h('option', { value: '-1', selected: es[0].pws === 1 && es[0].pw < 0 }, 'Nicht drucken'))));
  if (one?.type === 'TextEntity' || one?.type === 'TextDot') out.push(row('Text', h('textarea', { id: 'ptext', rows: 2, onchange: ev => { const g = one.geo.duplicate(); g.text = ev.target.value; commit('Text ändern', [{ b: one, a: mkEntry(g, one.attr.duplicate()) }]); } }, one.type === 'TextDot' ? one.geo.text : one.geo.plainText.replace(/\r/g, ''))), one.type === 'TextEntity' && row('Texthöhe', h('input', { id: 'pth', inputmode: 'decimal', value: fmt(parts(one)[0]?.texts[0]?.h || one.geo.textHeight), onchange: ev => { const n = num(ev.target.value); if (!(n > 0)) return; const g = one.geo.duplicate(); g.textHeight = n / (one.space ? 1 : safe(() => g.getDimensionStyle(ctx.dimStyle(g.dimensionStyleId)).dimensionScale, 1) || 1); commit('Texthöhe', [{ b: one, a: mkEntry(g, one.attr.duplicate()) }]); } })));
  if (one) { const d = details(one); if (d.length) out.push(h('h3', {}, 'Geometrie'), ...d.map(([k, v]) => row(k, h('output', {}, v)))); }
  if (b) {
    const s = V.sub(b[1], b[0]), c = V.mid(...b); out.push(h('h3', {}, 'Lage und Größe'), row('Größe X × Y × Z', h('output', {}, s.map(x => fmt(x, 2)).join(' × ') + ' ' + u)));
    ['X', 'Y', 'Z'].forEach((n, k) => out.push(row('Mitte ' + n, h('input', { id: 'pc' + n, inputmode: 'decimal', value: fmt(c[k]), onchange: ev => { const q = num(ev.target.value); if (isNaN(q)) return panels(); const t = [0, 0, 0]; t[k] = q - c[k]; xform('Verschieben', selected(), R.Transform.translation(...t)); } }))));
  }
  if (one) { const ut = safe(() => one.attr.getUserStrings(), []) || [], kv = ut.map(x => Array.isArray(x) ? x : typeof x === 'object' ? Object.values(x) : [x, one.attr.getUserString(x)]); if (kv.length) out.push(h('h3', {}, 'Benutzertext'), ...kv.map(([k, v]) => row(String(k), h('output', {}, String(v))))); }
  out.push(h('div', { class: 'btns' }, ...['Kopieren', 'Ausblenden', 'Sperren', 'ZoomAusgewählt', 'Löschen'].map(n => h('button', { onclick: () => run(n) }, n === 'ZoomAusgewählt' ? 'Zoom' : n)))); return out;
}
function describe(e) { const g = e.geo; if (e.type === 'Brep') return safe(() => g.isSolid, false) ? 'Geschlossener Volumenkörper' : g.faces.count === 1 ? 'Fläche' : 'Offener Flächenverband'; if (e.type === 'ArcCurve') return safe(() => g.isClosed, false) ? 'Kreis' : 'Bogen'; if (e.type === 'InstanceReferenceGeometry') return `Block „${D.idefs.get(g.parentIdefId)?.name || '?'}“`; return TYPES[e.type] || e.type; }
function details(e) {
  const g = e.geo, u = unit(), o = [], N = x => fmt(x) + ' ' + u;
  safe(() => {
    if (isCurve(e)) { o.push(['Länge', N(curveLength(g))], ['Geschlossen', g.isClosed ? 'ja' : 'nein']); if (e.type === 'NurbsCurve') o.push(['Grad', String(g.degree)], ['Kontrollpunkte', String(g.points.count)]); const a = !g.isLinear(1e-9) && g.tryGetArc(1e-4); if (a && a[0]) o.push(['Radius', N(a[1].Radius)], ['Durchmesser', N(a[1].Radius * 2)]); }
    if (e.type === 'Brep') o.push(['Flächen', String(g.faces.count)], ['Kanten', String(g.edges.count)]); if (e.type === 'Mesh') o.push(['Eckpunkte', String(g.vertices.count)], ['Netzflächen', String(g.faces.count)]);
    const q = parts(e).filter(p => p.idx.length); if (q.length) { const m = meshAreaVolume(q), solid = safe(() => g.isSolid ?? g.isClosed, false); o.push(['Oberfläche', '≈ ' + fmt(m.area, 2) + ' ' + u + '²']); if (solid) o.push(['Volumen', '≈ ' + fmt(m.vol, 2) + ' ' + u + '³']); }
    if (e.type === 'Point') o.push(['Koordinaten', A(g.location).map(x => fmt(x)).join(', ')]); 
  }); return o;
}
// Eigenschaften einer Detailansicht im Layout
function pDetail(e) {
  const d = e.det, v = d.vp, den = scaleOf(d), nice = SCALES.find(k => Math.abs(k - den) < k * 1e-4), box = (k, t) => row(t, h('input', { id: 'pd' + k, inputmode: 'decimal', value: fmt(d[k], 2), onchange: ev => { const n = num(ev.target.value); if (isNaN(n) || (/[wh]/.test(k) && n < 2)) return panels(); setDet(e, 'Detail ändern', q => { if (k === 'h') q.vp.size *= n / q.h; q[k] = n; }); } }));
  const setScale = k => setDet(e, 'Detailmaßstab', q => { q.vp.size = k * q.h / 2 / uf(); });
  return [h('h3', {}, 'Detail: ' + v.name), row('Ansicht', h('select', { id: 'pdv', onchange: ev => setDet(e, 'Detailansicht', q => { const t = ev.target.value; q.vp.setType(t); q.vp.rect = { x: 0, y: 0, w: q.w, h: q.h }; const b = bbox(list().filter(inDetail(q))); if (b) q.vp.fit(b); }) }, v.name === 'Ansicht' && h('option', { selected: true }, 'eigene'), ...Object.entries(VNAMES).map(([k, t]) => h('option', { value: k, selected: v.type === k && v.name !== 'Ansicht' }, t)))),
    row('Anzeige', h('select', { id: 'pdm', onchange: ev => setDet(e, 'Anzeigemodus', q => { q.vp.mode = ev.target.value; }) }, ...Object.entries(MODES).map(([k, t]) => h('option', { value: k, selected: v.mode === k }, t)))),
    v.persp ? h('p', { class: 'hint' }, 'Eine Perspektive hat keinen Maßstab.') : row('Maßstab', h('span', { style: 'display:flex;gap:6px;align-items:center' }, h('select', { id: 'pds', onchange: ev => ev.target.value && setScale(+ev.target.value) }, !nice && h('option', { value: '', selected: true }, '1:' + fmt(den, 1)), ...SCALES.map(k => h('option', { value: String(k), selected: k === nice }, '1:' + k))))), !v.persp && row('Eigener 1:', h('input', { id: 'pdc', inputmode: 'decimal', placeholder: 'z. B. 75', onchange: ev => { const n = num(ev.target.value); if (n > 0) setScale(n); } })),
    h('div', { class: 'btns' }, h('button', { onclick: () => { activateDet(detAct === e.id ? null : e); if (isPhone()) $('pan').classList.remove('show'); } }, detAct === e.id ? 'Fertig' : 'Ausschnitt verschieben'), h('button', { onclick: () => setDet(e, 'Detail einpassen', q => { q.vp.rect = { x: 0, y: 0, w: q.w, h: q.h }; const b = bbox(list().filter(inDetail(q))); if (b) q.vp.fit(b); }) }, 'Einpassen'), h('button', { onclick: () => { if (detAct === e.id) activateDet(null); commit('Detail löschen', [{ b: e, a: null }]); } }, 'Löschen')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'pdl', checked: !!d.lock, onchange: ev => setDet(e, 'Detail sperren', q => { q.lock = ev.target.checked; }) }), 'Ausschnitt sperren'), h('h3', {}, 'Ebenen in diesem Detail'), ...D.layers.map((l, i) => l.par < 0 && !l.del && layerOn(i) ? i : -1).filter(i => i >= 0).map(i => { const fam = D.layers.map((l, k) => k).filter(k => rootOf(k) === i), off = new Set(d.hide || []); return h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'pdh' + i, checked: fam.some(k => !off.has(k)), onchange: ev => setDet(e, 'Ebenen im Detail', q => { const n = new Set(q.hide || []); fam.forEach(k => ev.target.checked ? n.delete(k) : n.add(k)); q.hide = [...n]; }) }), h('span', {}, D.layers[i].name)); }), h('h3', {}, 'Rahmen auf dem Papier (mm)'), box('x', 'Links'), box('y', 'Unten'), box('w', 'Breite'), box('h', 'Höhe')].filter(Boolean);
}
const PAPER = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], A0: [841, 1189], A5: [148, 210] };
const paperName = (w, h0) => Object.keys(PAPER).find(k => Math.abs(PAPER[k][0] - Math.min(w, h0)) < 1 && Math.abs(PAPER[k][1] - Math.max(w, h0)) < 1);
const editPage = (label, f) => { commit(label, [], null, D.pages.map(p => { if (p.id !== page) return p; const n = { ...p, orig: false }; f(n); return n; })); fitPage(); };
function pPage() {
  const p = curPage(), nm = paperName(p.w, p.h), dim = (k, t) => row(t, h('input', { id: 'pp' + k, inputmode: 'decimal', value: fmt(p[k], 1), onchange: ev => { const n = num(ev.target.value); if (n >= 20 && n < 5000) editPage('Papiergröße', q => { q[k] = n; }); } }));
  return [h('h3', {}, 'Layout'), row('Name', h('input', { id: 'ppn', value: p.name, onchange: ev => ev.target.value.trim() && editPage('Layout umbenennen', q => { q.name = ev.target.value.trim(); }) })), row('Papier', h('select', { id: 'pps', onchange: ev => { const z = PAPER[ev.target.value]; if (z) editPage('Papiergröße', q => { const l = q.w > q.h; [q.w, q.h] = l ? [z[1], z[0]] : z; }); } }, !nm && h('option', { selected: true }, 'eigenes Maß'), ...Object.keys(PAPER).sort().map(k => h('option', { value: k, selected: k === nm }, k)))), row('Format', h('select', { id: 'ppo', onchange: () => editPage('Hoch/Quer', q => { [q.w, q.h] = [q.h, q.w]; }) }, h('option', { selected: p.w >= p.h }, 'Quer'), h('option', { selected: p.w < p.h }, 'Hoch'))), dim('w', 'Breite (mm)'), dim('h', 'Höhe (mm)'),
    h('div', { class: 'btns' }, ...[['Drucken', 'Drucken / PDF'], ['Detail', 'Detail hinzufügen'], ['Schriftfeld', 'Schriftfeld'], ['LayoutKopieren', 'Kopieren'], ['LayoutLöschen', 'Löschen']].map(([n, t]) => h('button', { class: n === 'Drucken' ? 'go' : '', onclick: () => run(n) }, t))), h('h3', {}, 'Details'), ...(dets().length ? dets().map(e => row(e.det.vp.name, h('button', { style: 'text-align:left;padding:4px 0;color:var(--hot);text-decoration:underline', onclick: () => select([e.id]) }, e.det.vp.persp ? 'Perspektive' : '1:' + fmt(scaleOf(e.det), 1)))) : [h('p', { class: 'hint' }, 'Noch kein Detail. Ein Detail ist ein Fenster ins Modell mit eigenem Maßstab.')])];
}
function pageMenu(el) { popup(el, [{ t: 'Drucken / PDF …', k: 'Strg+P', run: () => run('Drucken') }, { t: 'Detail hinzufügen', run: () => run('Detail') }, { t: 'Schriftfeld …', run: () => run('Schriftfeld') }, { t: 'Seite einpassen', run: fitPage }, '-', { t: 'Layout-Eigenschaften', run: () => { select([]); showTab('props'); } }, { t: 'Layout kopieren', run: () => run('LayoutKopieren') }, { t: 'Layout löschen', run: () => run('LayoutLöschen') }]); }

// ----------------------------------------------------------------- Layout ---
// Passt das Modell in ein Detail und nimmt den nächsten "runden" Maßstab
function fitDetail(d, den) { const v = d.vp, b = bbox(list().filter(inDetail(d))) || [[-50, -50, 0], [50, 50, 0]]; v.rect = { x: 0, y: 0, w: d.w, h: d.h }; v.fit(b); if (!v.persp) { const k = den || SCALES.find(q => q >= scaleOf(d) / 1.1) || Math.ceil(scaleOf(d) / 500) * 500; v.size = k * d.h / 2 / uf(); } return d; }
const mkDet = (d, pid) => { const a = new R.ObjectAttributes(); a.layerIndex = D.cur; a.objectId = d.vid = crypto.randomUUID(); a.space = R.ActiveSpace.PageSpace; a.viewportId = pid; a.setUserString('RhinoEdit.Modus', d.vp.mode); return { b: null, a: mkEntry(makeDetail(R, { ...d, vp: d.vp.clone() }, uf(), diag), a, false, d) }; };
// Text auf das Papier legen. grey = zurückhaltende Beschriftung der Felder
const paperAttr = (pid, w = .18, c = 0) => { const a = new R.ObjectAttributes(); a.layerIndex = D.cur; a.objectId = crypto.randomUUID(); a.space = R.ActiveSpace.PageSpace; a.viewportId = pid; a.colorSource = R.ObjectColorSource.ColorFromObject; a.objectColor = { r: c, g: c, b: c, a: 255 }; a.plotWeightSource = R.ObjectPlotWeightSource.PlotWeightFromObject; a.plotWeight = w; return a; };
function mkText(t, x, y, h0, pid, { bold = false, grey = 0, right = false } = {}) { const f = new R.File3dm(), id = f.objects.addText(t, new R.Plane(P([x, y, 0]), P([1, 0, 0]), P([0, 1, 0])), h0, 'Arial', bold, false, right ? R.TextJustification.BottomRight : R.TextJustification.BottomLeft, null); return { b: null, a: mkEntry(f.objects.findId(id).geometry.duplicate(), paperAttr(pid, .13, grey)), f }; }
// Zeichenrahmen und Schriftfeld in Anlehnung an DIN EN ISO 5457 und 7200: links breiterer
// Heftrand, Schriftfeld unten rechts. Alles sind normale Linien und Texte, die auch Rhino kennt.
const sheetFrame = pg => { const l = Math.min(pg.w, pg.h) > 290 ? 20 : 10; return { x: l, y: 10, w: pg.w - l - 10, h: pg.h - 20 }; };
const blockSize = pg => { const f = sheetFrame(pg); return Math.min(pg.w, pg.h) > 290 ? { w: 180, h: 36 } : { w: Math.min(150, f.w), h: 30 }; };
function titleBlock(pg, t) {
  const F = sheetFrame(pg), B = blockSize(pg), x = F.x + F.w - B.w, y = F.y, u = B.h / 36, ch = [], L = (w, ...q) => ch.push({ b: null, a: mkEntry(new R.PolylineCurve(q.map(k => P([...k, 0]))), paperAttr(pg.id, w)) });
  const fit = (v, max, h0) => Math.min(h0, max / (textWidth(v, true) * CAP * 1.2)), T1 = (v, X, Y, h0, max, o) => v && ch.push(mkText(v, X, Y, fit(v, max, h0), pg.id, o));     // zu lange Texte werden kleiner statt abgeschnitten
  L(.5, [F.x, F.y], [F.x + F.w, F.y], [F.x + F.w, F.y + F.h], [F.x, F.y + F.h], [F.x, F.y]); L(.35, [x, y], [x, y + B.h], [x + B.w, y + B.h]);
  const m = y + 12 * u, sp = x + B.w * .6, cell = B.w / 5; L(.25, [x, m], [x + B.w, m]); L(.18, [sp, m], [sp, y + B.h]); for (let i = 1; i < 5; i++) L(.18, [x + cell * i, y], [x + cell * i, m]);
  const cap = (v, X, Y) => T1(v, X, Y, 1.6, 60, { grey: 115 }), top = y + B.h; cap('Projekt', x + 2.5, top - 4.2); T1(t.proj, x + 2.5, top - 11.2 * u - .6, 4.4 * u, B.w * .6 - 5, { bold: true }); cap('Planinhalt', x + 2.5, m + 7.2 * u); T1(t.inh, x + 2.5, m + 2.4, 2.8, B.w * .6 - 5);
  if (t.firm) { cap('Planverfasser', sp + 2.5, top - 4.2); T1(t.firm, sp + 2.5, top - 9.6 * u - .6, 3 * u, B.w * .4 - 5, { bold: true }); }
  [['Maßstab', t.scale], ['Datum', t.date], ['Gezeichnet', t.who], ['Format', t.fmt || paperName(pg.w, pg.h) || `${fmt(pg.w)} × ${fmt(pg.h)}`], ['Blatt', t.no || String(D.pages.findIndex(p => p.id === pg.id) + 1 || D.pages.length + 1)]].forEach(([k, v], i) => { cap(k, x + cell * i + 2.5, m - 3.8); T1(v, x + cell * i + 2.5, y + 2.6 * u, (i ? 2.6 : 3.4) * u, cell - 4, { bold: !i }); });
  // Maßstabsleiste: stimmt auch noch, wenn jemand das PDF verkleinert ausdruckt
  const den = t.den || +String(t.scale || '').replace('1:', '').replace(',', '.'); if (den > 0 && UNITS[D.unit]) {
    const mm = 1 / den, un = D.unit === 2 || D.unit === 3 ? D.unit : 4, one = MM[un] * mm, w0 = B.w * .4 - 16, n = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, .5, .2].find(k => k * one <= w0); if (n) { const X = sp + 3, Y = m + 2.6 * u, W1 = n * one, k = String(n)[0] === '2' ? 4 : 5; for (let i = 0; i < k; i++) L(i % 2 ? .18 : 1.4, [X + W1 * i / k, Y], [X + W1 * (i + 1) / k, Y]); L(.18, [X, Y - .7], [X + W1, Y - .7], [X + W1, Y + .7], [X, Y + .7], [X, Y - .7]); for (const q of [0, .5, 1]) ch.push(mkText(fmt(n * q).replace('.', ',') + (q === 1 ? ' ' + UNITS[un][1] : ''), X + W1 * q - (q ? .8 : .5), Y + 1.6, 1.7, pg.id, { grey: 60 })); }
  }
  return ch;
}
// --- Grundrisse finden -----------------------------------------------------------
// Eine Hauptebene, deren Inhalt komplett flach liegt und Maße oder Texte enthält, ist ein
// 2D-Plan. Den bieten wir im Layout-Dialog direkt an und blenden den Rest des Modells dort aus.
const rootOf = i => { for (let n = 0; D.layers[i]?.par >= 0 && n < 50; n++) i = D.layers[i].par; return i; };
function findPlans() {
  if (findPlans.no === docNo) return findPlans.r; const g = new Map(); for (const e of D.ent.values()) if (shownModel(e)) { const k = rootOf(e.layer); (g.get(k) || g.set(k, []).get(k)).push(e); } const out = [];
  for (const [k, es] of g) { let notes = 0, z0 = 1e300, z1 = -1e300; for (const e of es) { parts(e); if (e.geo instanceof R.AnnotationBase) notes++; if (e.bb) { z0 = Math.min(z0, e.bb[0][2]); z1 = Math.max(z1, e.bb[1][2]); } } const b = bbox(es); if (!b || notes < 2 || z1 - z0 > V.dist(...b) * 1e-4) continue; out.push({ k, es, bb: b, name: D.layers[k].name.replace(/^[\d\s._-]+/, ''), hide: g.size > 1 ? D.layers.map((l, i) => i).filter(i => rootOf(i) !== k) : [] }); }
  findPlans.no = docNo; return findPlans.r = out.sort((a, b) => b.es.length - a.es.length);
}
// Legt einen flachen Inhalt so groß wie möglich aufs Blatt, ohne dass er ins Schriftfeld ragt.
// Erst wird das ganze Blatt versucht (Schriftfeld in einer freien Ecke), dann der Streifen darüber.
const groundLayers = () => D.layers.map((l, i) => i).filter(i => { for (let k = i, n = 0; k >= 0 && n++ < 20; k = D.layers[k].par) if (/umgebung|gelände|terrain|topogra|landschaft|arazi|çevre|environment|site\b|im boden|zemindeki|erdreich/i.test(D.layers[k].name)) return true; return false; });
function placePlan(pg, es, bb, den, block) {
  const F = sheetFrame(pg), k0 = uf(), bw = (bb[1][0] - bb[0][0]) * k0, bh = (bb[1][1] - bb[0][1]) * k0, pad = 5, area = { x: F.x, y: F.y + (block ? block.h : 0), w: F.w, h: F.h - (block ? block.h : 0) }, res = (k, r, cx, cy) => ({ den: k, r, t: [(bb[0][0] + bb[1][0]) / 2 + (r.x + r.w / 2 - cx) * k / k0, (bb[0][1] + bb[1][1]) / 2 + (r.y + r.h / 2 - cy) * k / k0, 0] });
  let boxes = null; const hits = (k, X, Y) => {               // X, Y = linke untere Ecke des Inhalts auf dem Papier
    boxes ||= es.flatMap(e => parts(e).flatMap(q => [...q.crv.flatMap(c => c.p.slice(1).map((p, i) => [Math.min(p[0], c.p[i][0]), Math.min(p[1], c.p[i][1]), Math.max(p[0], c.p[i][0]), Math.max(p[1], c.p[i][1])])), ...q.texts.map(t => { const c = textBounds(t); return [Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1])), Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1]))]; })]));
    const m = 4, x0 = F.x + F.w - block.w - m, y1 = F.y + block.h + m; return boxes.some(b => X + (b[2] - bb[0][0]) * k0 / k > x0 && Y + (b[1] - bb[0][1]) * k0 / k < y1); };
  for (const k of den ? [den] : SCALES) {
    const w = bw / k, h1 = bh / k; if (w <= area.w - 2 * pad && h1 <= area.h - 2 * pad) return res(k, area, area.x + area.w / 2, area.y + area.h / 2);
    if (block && w <= F.w - 2 * pad && h1 <= F.h - 2 * pad) for (const X of [F.x + (F.w - w) / 2, F.x + pad]) for (const Y of [F.y + F.h - pad - h1, F.y + (F.h - h1) / 2]) if (!hits(k, X, Y)) return res(k, F, X + w / 2, Y + h1 / 2);
  }
  const k = den || Math.ceil(Math.max(bw / (area.w - 2 * pad), bh / (area.h - 2 * pad)) / 100) * 100; return { ...res(k, area, area.x + area.w / 2, area.y + area.h / 2), tight: true };
}
const today = () => new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }), memo = JSON.parse(safe(() => localStorage.getItem('rhinoedit-schrift'), null) || '{}');
const field = (t, el) => h('div', { class: 'row' }, h('label', { for: el.id }, t), el), opt = (id, l, v, f) => h('select', { id, onchange: f }, ...l.map(([k, t]) => h('option', { value: String(k), selected: String(k) === String(v) }, t)));
function form(title, fields, yes, ok, extra) { const d = $('dlg'); d.className = 'dlg'; fill(d, h('h2', {}, title), fields, extra, h('div', { class: 'btns' }, h('button', { onclick: () => d.close() }, 'Abbrechen'), h('button', { class: 'go', onclick: () => { d.close(); try { ok(); } catch (x) { log('Fehler: ' + msg(x)); } } }, yes))); d.showModal(); d.scrollTop = 0; }
// Baut ein komplettes Blatt nach den Angaben aus dem Dialog, ohne es schon ins Dokument zu legen (für die Vorschau)
function buildSheet(c) {
  const plan = c.what[0] === 'p' ? findPlans()[+c.what.slice(1)] : null, flat = plan || (c.what === 'all' || c.what === 'sel' ? { es: c.what === 'sel' ? selected() : list().filter(shownModel), hide: [] } : null); if (flat && !flat.bb) flat.bb = bbox(flat.es);
  const make = pa => { const z = PAPER[pa], q = c.or === 'q', pg = { id: c.id, name: c.name || 'Layout', w: q ? z[1] : z[0], h: q ? z[0] : z[1], orig: false }, bl = c.frame ? blockSize(pg) : null; return { pg, bl, pl: flat?.bb && placePlan(pg, flat.es, flat.bb, c.den, bl) }; };
  // Papier "Automatisch": das kleinste Blatt, auf dem die Schrift noch gut lesbar ist
  const hs = flat ? flat.es.flatMap(e => parts(e).flatMap(q => q.texts.map(t => t.h * uf()))).sort((a, b) => a - b) : [], th = hs[Math.floor(hs.length * .3)] || 0; let pa = c.paper, m; if (pa === 'auto') { for (pa of ['A4', 'A3', 'A2', 'A1']) { m = make(pa); if (!th || !m.pl || (!m.pl.tight && th / m.pl.den >= 1.25)) break; } } else m = make(pa);
  const { pg, bl, pl } = m, ch = [], F = c.frame ? sheetFrame(pg) : { x: 10, y: 10, w: pg.w - 20, h: pg.h - 20 }; let den = 0;
  if (pl) { const v = new Viewport('top', plan ? 'wire' : 'tech'); v.size = pl.den * pl.r.h / 2 / uf(); v.target = [pl.t[0], pl.t[1], V.mid(...flat.bb)[2]]; den = pl.den; ch.push(mkDet({ x: pl.r.x, y: pl.r.y, w: pl.r.w, h: pl.r.h, lock: false, hide: flat.hide, vp: v }, pg.id)); }
  else if (c.what !== '0') {
    const n = +c.what, q = pg.w >= pg.h, tl = n > 1 && c.frame ? 7 : 0,     // tl = Platz für den Titel unter jeder Ansicht
      g = 4, pad = 5, x0 = F.x + pad, y0 = F.y + (bl ? bl.h : 0) + pad, w = F.w - 2 * pad, hh = F.y + F.h - pad - y0, first = vps[openPage.back ?? (act > 3 ? 1 : act)], plans = findPlans(), hide = plans.length && plans[0].hide.length ? D.layers.map((l, i) => i).filter(i => rootOf(i) === plans[0].k) : [];     // 3D-Ansichten ohne den danebenliegenden Plan
    if (!c.ground) { const no = new Set([...hide, ...groundLayers()]); if (list().some(e => shownModel(e) && !no.has(e.layer))) hide.splice(0, 1e9, ...no); }     // … und auf Wunsch ohne Gelände, dann wird das Gebäude größer
    const cells = n === 1 ? [[0, 0, w, hh]] : n === 2 ? (q ? [[0, 0, (w - g) / 2, hh], [(w + g) / 2, 0, (w - g) / 2, hh]] : [[0, (hh + g) / 2, w, (hh - g) / 2], [0, 0, w, (hh - g) / 2]]) : [0, 1, 2, 3].map(i => [i % 2 * (w + g) / 2, i < 2 ? (hh + g) / 2 : 0, (w - g) / 2, (hh - g) / 2]);
    const types = n === 1 ? [first.type] : n === 2 ? ['top', 'front'] : ['top', 'persp', 'front', 'right'], ds = cells.map((k, i) => fitDetail({ x: x0 + k[0], y: y0 + k[1] + tl, w: k[2], h: k[3] - tl, lock: false, hide, vp: new Viewport(types[i], types[i] === 'persp' ? 'shade' : 'tech') }, c.den));
    if (n === 1 && first.persp) Object.assign(ds[0].vp, { az: first.az, el: first.el, target: first.target.slice(), size: first.size, mode: first.mode === 'wire' ? 'shade' : first.mode });
    if (!c.den) { const par = ds.filter(d => !d.vp.persp), k = Math.max(0, ...par.map(scaleOf)); par.forEach(d => { d.vp.size = k * d.h / 2 / uf(); }); }     // alle Details in demselben Maßstab
    const p1 = ds.find(d => !d.vp.persp); den = p1 ? scaleOf(p1) : 0; ds.forEach(d => ch.push(mkDet(d, pg.id))); if (tl) ds.forEach(d => { const nm = d.vp.persp ? 'Perspektive' : 'Ansicht von ' + { top: 'oben', front: 'vorne', right: 'rechts' }[d.vp.type]; ch.push(mkText(nm, d.x + 2, d.y - tl + 2, 2.8, pg.id, { bold: true })); if (!d.vp.persp) ch.push(mkText('1:' + fmt(den, 1).replace('.', ','), d.x + 5 + textWidth(nm, true) * CAP * 2.8 * 1.1, d.y - tl + 2, 2.2, pg.id, { grey: 90 })); });
  }
  if (c.frame) ch.push(...titleBlock(pg, { proj: c.proj, inh: c.inh, firm: c.firm, who: c.who, date: today(), scale: den ? '1:' + fmt(den, 1).replace('.', ',') : 'ohne', den, fmt: pa }));
  return { pg, ch, den, pa, th: den ? th / den : 0, tight: pl?.tight };
}
function layoutDialog() {
  const plans = findPlans(), d = $('dlg'), what = [...plans.slice(0, 6).map((p, i) => ['p' + i, p.name]), ...(selected().length ? [['sel', 'Auswahl von oben']] : []), ['1', `Ansicht „${vps[openPage.back ?? (act > 3 ? 1 : act)].name}“`], ['4', '3D und drei Ansichten'], ['2', 'Oben und Vorne'], ['all', 'Ganzes Modell von oben'], ['0', 'Leere Seite']];
  const c = { id: crypto.randomUUID(), what: what[0][0], paper: 'auto', or: memo.or || 'q', den: 0, frame: true, ground: false, name: 'Layout ' + (D.pages.length + 1), proj: memo.projFor === D.name ? memo.proj : D.name.replace(/\.3dm$/i, '').replace(/ \(\d+\)$/, ''), firm: memo.firm || '', who: memo.who || '' };
  const title = () => { const n = label().split(/ - /)[0].slice(0, 28) || 'Layout'; let k = n, i = 2; while (D.pages.some(p => p.name === k)) k = `${n} ${i++}`; return k; };      // Name aus dem Inhalt, bei Bedarf mit Nummer
  const label = () => (what.find(w => w[0] === c.what)?.[1] || '').replace(/^Ansicht „(.*)“$/, '$1'); c.inh = plans.length ? label() : ''; if (plans.length) c.name = title();
  const cv = h('canvas', { id: 'lyc' }), info = h('p', { class: 'hint', id: 'lyh' }); let t = 0, S = null;
  const view = () => { try { S = buildSheet(c); } catch (x) { info.textContent = msg(x); return; } const b = cv.parentElement.getBoundingClientRect(), k = Math.min((b.width - 32) / S.pg.w, Math.max(120, b.height - 64) / S.pg.h), q = Math.min(2, devicePixelRatio || 1); cv.width = S.pg.w * k * q; cv.height = S.pg.h * k * q; cv.style.width = S.pg.w * k + 'px'; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); const es = S.ch.map(e => e.a);
    onPaper(() => drawSheet(new CanvasPainter(g, k * q), S.pg, { ...PS, color: 'farbe', lw: 1, frames: false }, { ...printCtx, paper: () => es }));
    fill(info, h('b', {}, `${S.pa} ${S.pg.w >= S.pg.h ? 'quer' : 'hoch'}${S.den ? ', 1:' + fmt(S.den, 1).replace('.', ',') : ''}`), S.tight ? '  Passt so nicht ganz aufs Blatt. Größeres Papier oder anderer Maßstab hilft.' : S.th && S.th < 1.25 ? `  Schrift wäre nur ${fmt(S.th, 1).replace('.', ',')} mm hoch und wird angehoben. Besser: größeres Papier.` : ''); info.classList.toggle('warn', !!(S.tight || (S.th && S.th < 1.25))); };
  const nm = h('input', { id: 'lyn', value: c.name, oninput: e => { c.name = e.target.value; } }), upd = (k, v) => { c[k] = v; clearTimeout(t); t = setTimeout(view, 90); }, inp = (id, k) => h('input', { id, value: c[k], oninput: e => upd(k, e.target.value) }), inh = inp('lyi', 'inh');
  const gl = groundLayers().length ? h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'lyg', onchange: e => upd('ground', e.target.checked) }), 'Gelände und Umgebung zeigen') : null; if (gl) gl.hidden = !/^[124]$/.test(c.what);
  const side = h('div', { class: 'pset' }, h('h3', {}, 'Inhalt'), field('Zeigen', opt('lyd', what, c.what, e => { const was = label(), wt = title(); upd('what', e.target.value); if (c.name === wt || /^Layout \d+$/.test(c.name)) nm.value = c.name = title(); if (gl) gl.hidden = !/^[124]$/.test(c.what); if (c.inh === was || !c.inh) { c.inh = c.what === '0' ? '' : label(); inh.value = c.inh; } })), field('Maßstab', opt('lys', [[0, 'Passend zum Papier'], ...SCALES.map(k => [k, '1:' + k])], 0, e => upd('den', +e.target.value))), gl,
    h('h3', {}, 'Papier'), field('Größe', opt('lyp', [['auto', 'Automatisch'], ...Object.keys(PAPER).sort().map(k => [k, k])], c.paper, e => upd('paper', e.target.value))), field('Format', opt('lyo', [['q', 'Querformat'], ['h', 'Hochformat']], c.or, e => upd('or', e.target.value))),
    h('h3', {}, 'Schriftfeld'), h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'lyt', checked: true, onchange: e => upd('frame', e.target.checked) }), 'Rahmen und Schriftfeld'), field('Projekt', inp('lypr', 'proj')), field('Planinhalt', inh), field('Verfasser', inp('lyf', 'firm')), field('Gezeichnet', inp('lyw', 'who')), field('Name des Layouts', nm));
  const go = () => { clearTimeout(t); try { S = buildSheet(c); } catch (x) { d.close(); return log('Fehler: ' + msg(x)); } d.close(); Object.assign(memo, { or: c.or, firm: c.firm, who: c.who, proj: c.proj, projFor: D.name }); safe(() => localStorage.setItem('rhinoedit-schrift', JSON.stringify(memo))); commit('Layout', S.ch, null, [...D.pages, S.pg]); if (isPhone()) $('pan').classList.remove('show'); openPage(S.pg.id); log(`Planblatt fertig: ${S.pa}${S.den ? ', Maßstab 1:' + fmt(S.den, 1).replace('.', ',') : ''}. Als PDF speichern: Drucken.`); };
  d.className = 'dlg print'; fill(d, h('h2', {}, 'Neues Layout'), h('div', { class: 'pgrid' }, h('div', { class: 'pview' }, cv, info), side), h('div', { class: 'btns' }, h('button', { onclick: () => d.close() }, 'Abbrechen'), h('button', { class: 'go', onclick: go }, 'Layout anlegen'))); d.onclose = () => { d.onclose = null; d.className = 'dlg'; }; d.showModal(); d.scrollTop = 0; setTimeout(view, 30);
}

// ---------------------------------------------------------------- Drucken ---
const PS = { minText: 1.8, src: null, paper: 'A4', or: 'q', area: 'view', win: null, den: 0, color: 'farbe', lw: 1, mode: '', iso: false, sil: true, frames: false, foot: true, margin: 10 };
const printCtx = { get O() { return O; }, get diag() { return diag; }, isFill, model: d => { const l = list().filter(inDetail(d)); l.det = d; l.flt = d?.hide?.join() || ''; return l; }, paper: id => list().filter(e => e.space === id && e.mode !== 1 && layerOn(e.layer)), parts, colorOf, weight, sheetView: pg => { const v = new Viewport('top', 'wire'); v.page = true; v.target = [pg.w / 2, pg.h / 2, 0]; v.size = pg.h / 2; return v; }, raster: (v, w, h0, k, es) => { if (sceneFlt !== (es?.flt || '')) rebuild(es?.det || null); outline(v); return stage.raster(v, w, h0, O, diag, { bg: 0xffffff, grid: false, iso: set.iso, edges: set.edges }, k); } };
// Stellt zusammen, was gedruckt wird: Liste von Blättern mit Größe und Mal-Funktion
function sheets() {
  if (PS.src === 'all') return D.pages.map(pg => ({ w: pg.w, h: pg.h, info: pg.name, draw: p => drawSheet(p, pg, PS, printCtx) }));
  const pg = D.pages.find(k => k.id === PS.src); if (pg) return [{ w: pg.w, h: pg.h, info: `${paperName(pg.w, pg.h) || ''} ${fmt(pg.w)} × ${fmt(pg.h)} mm, Maßstab wie im Layout`, draw: p => drawSheet(p, pg, PS, printCtx) }];
  const z = PAPER[PS.paper], [w, h0] = PS.or === 'q' ? [z[1], z[0]] : z, m = PS.margin, r = { x: m, y: m, w: w - 2 * m, h: h0 - 2 * m - (PS.foot ? 7 : 0) }, src = vps[+PS.src || 0], v = src.clone(), asp = r.w / r.h; if (PS.mode) v.mode = PS.mode;
  let hx = src.size * src.rect.w / src.rect.h, hy = src.size; if (PS.area === 'ext') { const b = bbox(list().filter(shownModel)); if (b) { v.rect = { ...r }; v.fit(b); hy = v.persp ? v.size : v.size / 1.12 * 1.02; hx = hy * asp; } } else if (PS.area === 'win' && PS.win) { const { right, up } = v.axes(), [a, b] = PS.win, d = V.sub(b, a); v.target = V.mid(a, b); hx = Math.abs(V.dot(d, right)) / 2; hy = Math.abs(V.dot(d, up)) / 2; }
  v.size = PS.den && !v.persp ? PS.den * r.h / 2 / uf() : Math.max(hy, hx / asp, 1e-6); const den = 2 * v.size * uf() / r.h, sc = v.persp ? 'Perspektive ohne Maßstab' : `Maßstab 1:${fmt(den, den < 20 ? 2 : 1)}`;
  return [{ w, h: h0, info: `${v.name}, ${sc}${PS.den || v.persp ? '' : ' (eingepasst)'}`, draw: p => { drawView(p, r, v.clone(), PS, printCtx); if (PS.foot) { const y = h0 - m, U = [0, -3.2]; p.path([[m, y - 5], [w - m, y - 5]], .13, '#777777'); p.text(D.name, [m, y], [3.2, 0], U, '#333333', 0); p.text(sc, [w / 2, y], [3.2, 0], U, '#333333', 1); p.text(today(), [w - m, y], [3.2, 0], U, '#333333', 2); } } }];
}
// Beim Malen fürs Papier: schwarze Linien bleiben schwarz, nichts ist gelb markiert
function onPaper(f) { const old = paper, was = sceneFlt; paper = true; if (!old || needScene || was) rebuild(null); try { return f(); } finally { paper = old; if (!old || sceneFlt || was) { needScene = true; touch(); } } }
async function makePDF() { const p = new PDF(D.name); onPaper(() => { for (const s of sheets()) { p.page(s.w, s.h); s.draw(p); } }); return p.bytes(); }
function printDialog(srcHint) {
  if (srcHint !== undefined || PS.src === null || (!['0', '1', '2', '3', 'all'].includes(PS.src) && !D.pages.some(p => p.id === PS.src))) PS.src = page || String(act > 3 ? 1 : act); return new Promise(res => {
    const d = $('dlg'), cv = h('canvas', { id: 'pvc' }), info = h('p', { class: 'hint', id: 'pvi' }), side = h('div', { class: 'pset' }), nav = h('div', { class: 'btns', style: 'justify-content:center;margin:4px' }); let n = 0, done = null, t = 0;
    const view = () => { let S; try { S = sheets(); } catch (x) { info.textContent = msg(x); return; } n = Math.max(0, Math.min(n, S.length - 1)); const s = S[n], b = cv.parentElement.getBoundingClientRect(), k = Math.min((b.width - 24) / s.w, (Math.max(150, b.height - 62)) / s.h), q = Math.min(2, devicePixelRatio || 1); cv.width = s.w * k * q; cv.height = s.h * k * q; cv.style.width = s.w * k + 'px'; cv.style.height = s.h * k + 'px'; const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); onPaper(() => s.draw(new CanvasPainter(c, k * q))); info.textContent = s.info; fill(nav, S.length > 1 && [h('button', { onclick: () => { n--; view(); } }, '‹'), h('span', { style: 'padding:6px' }, `Seite ${n + 1} von ${S.length}`), h('button', { onclick: () => { n++; view(); } }, '›')]); };
    const upd = (k, v, re) => { PS[k] = v; if (re) build(); clearTimeout(t); t = setTimeout(view, 60); }, sel1 = (id, l, k, re, cvt = x => x) => opt('ps' + id, l, PS[k], e => upd(k, cvt(e.target.value), re)), ck = (k, tx) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'pk' + k, checked: PS[k], onchange: e => upd(k, e.target.checked) }), tx);
    const build = () => { const lay = PS.src === 'all' || D.pages.some(p => p.id === PS.src), per = !lay && vps[+PS.src].persp; fill(side, h('h3', {}, 'Was'), field('Drucken', sel1('src', [...vps.slice(0, 4).map((v, i) => [i, 'Ansicht ' + v.name]), ...D.pages.map(p => [p.id, p.name]), ...(D.pages.length > 1 ? [['all', 'Alle Layouts']] : [])], 'src', true)),
      !lay && [h('h3', {}, 'Papier'), field('Größe', sel1('pa', Object.keys(PAPER).sort().map(k => [k, k]), 'paper')), field('Format', sel1('or', [['q', 'Querformat'], ['h', 'Hochformat']], 'or')), field('Rand (mm)', sel1('mg', [5, 10, 15, 20].map(k => [k, k]), 'margin', false, Number)), h('h3', {}, 'Ausschnitt und Maßstab'), field('Bereich', opt('psar', [['view', 'Wie am Bildschirm'], ['ext', 'Alles (Grenzen)'], ['win', 'Fenster aufziehen …']], PS.area, e => { if (e.target.value === 'win') { done = 'win'; d.close(); } else upd('area', e.target.value); })), per ? h('p', { class: 'hint' }, 'Perspektive wird ohne Maßstab gedruckt.') : [field('Maßstab', opt('pssc', [[0, 'Auf Papier einpassen'], ...SCALES.map(k => [k, '1:' + k]), ...(PS.den && !SCALES.includes(PS.den) ? [[PS.den, '1:' + PS.den]] : [])], PS.den, e => upd('den', +e.target.value))), field('Eigener 1:', h('input', { id: 'psdc', inputmode: 'decimal', placeholder: 'z. B. 75', onchange: e => { const k = num(e.target.value); if (k > 0) upd('den', k, true); } }))], field('Anzeige', sel1('mo', [['', 'Wie in der Ansicht'], ...Object.entries(MODES)], 'mode'))],
      h('h3', {}, 'Ausgabe'), field('Farbe', sel1('co', [['farbe', 'Farbe'], ['grau', 'Graustufen'], ['sw', 'Schwarzweiß']], 'color')), field('Linienstärke', sel1('lw', [[.5, '50 %'], [.75, '75 %'], [1, '100 %'], [1.5, '150 %'], [2, '200 %']], 'lw', false, Number)), h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'pkmin', checked: PS.minText > 0, onchange: e => { docNo++; upd('minText', e.target.checked ? 1.8 : 0); } }), 'Kleine Schrift lesbar machen (mind. 1,8 mm)'), ck('sil', 'Umrisslinien an Rundungen'), ck('iso', 'Isokurven mitdrucken'), lay ? ck('frames', 'Detailrahmen mitdrucken') : ck('foot', 'Fußzeile mit Name, Maßstab, Datum')); };
    d.className = 'dlg print'; fill(d, h('h2', {}, 'Drucken'), h('div', { class: 'pgrid' }, h('div', { class: 'pview' }, cv, nav, info), side), window.claude && h('p', { class: 'hint' }, 'In Claude gibt es keinen direkten Druckerzugriff: PDF speichern, öffnen und von dort drucken.'), h('div', { class: 'btns' }, h('button', { onclick: () => d.close() }, 'Schließen'), h('button', { class: window.claude ? 'go' : '', onclick: () => { done = 'pdf'; d.close(); } }, 'PDF speichern'), !window.claude && h('button', { class: 'go', onclick: () => { done = 'print'; d.close(); } }, 'Drucken')));
    build(); d.onclose = () => { d.onclose = null; d.className = 'dlg'; res(done); }; d.showModal(); d.scrollTop = 0; setTimeout(view, 30);
  });
}
async function doPrint() {
  for (let hint = null; ;) {
    const a = await printDialog(hint === null ? 1 : undefined); hint = 0; if (!a) return;
    if (a === 'win') { const i = +PS.src; if (page) openPage(null); act = i; if (max >= 0) max = i; layout(); const p = (await api.pt('Druckfenster: erste Ecke')).p, v = vps[act], { right, up } = v.axes(); PS.src = String(act); const q = (await api.pt('Druckfenster: andere Ecke', { base: p, preview: k => { const e = V.sub(k, p), x = V.dot(e, right), y = V.dot(e, up), A1 = V.mad(p, right, x); return [[p, A1, V.mad(A1, up, y), V.mad(p, up, y), p]]; } })).p; PS.win = [p, q]; PS.area = 'win'; continue; }
    const b = await busy('PDF wird erzeugt …', makePDF), n = (D.pages.find(p => p.id === PS.src) ? D.name.replace(/\.3dm$/i, '') + ' ' + D.pages.find(p => p.id === PS.src).name : D.name.replace(/\.3dm$/i, '')).replace(/[\\/:*?"<>|]/g, '-') + '.pdf', blob = new Blob([b], { type: 'application/pdf' });
    if (a === 'pdf') { if (await saveFile(n, blob)) log(`„${n}“ gespeichert.`); return; }
    if (window.NativeApp?.print) { NativeApp.print(n, await b64(blob)); return; }                            // Android-App: Druckdialog des Handys
    if (isPhone() || isIOS) { await saveFile(n, blob); return; }                                             // iPhone: Teilen-Menü hat "Drucken"
    const f = h('iframe', { style: 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0', src: URL.createObjectURL(blob) }); f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { saveFile(n, blob); } }; document.body.append(f); setTimeout(() => f.remove(), 180000); return;
  }
}
// ---------------------------------------------------------------- Vollbild ---
// PC und Android: echtes Vollbild des Browsers. iPhone erlaubt das Webseiten nicht;
// dort (und auf jedem Handy zusätzlich) blenden wir alle Leisten aus.
function fullscreen(on = !document.body.classList.contains('full')) {
  document.body.classList.toggle('full', on); document.body.classList.remove('tools'); const el = document.documentElement;
  if (window.NativeApp?.full) NativeApp.full(on); else if (on) { const q = el.requestFullscreen || el.webkitRequestFullscreen; if (q) Promise.resolve(q.call(el)).catch(() => { if (!isPhone()) { document.body.classList.remove('full'); log('Dieser Browser lässt hier kein Vollbild zu. Mit F11 (Mac: Ctrl+Cmd+F) geht es meistens trotzdem.'); } }); } else if (document.fullscreenElement) document.exitFullscreen?.();
  setTimeout(() => { layout(); if (page) fitPage(); }, 150);
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) document.body.classList.remove('full', 'tools'); setTimeout(layout, 60); });
const editLayers = (label, f, ch) => { const n = D.layers.map(l => ({ ...l })); f(n); commit(label, ch, n); };
function pLayers() {
  const eye = on => svg(on ? '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>' : '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM4 4l16 16"/>'), lock = on => svg(`<rect x="5" y="11" width="14" height="9" rx="1"/><path d="M8 11V8a4 4 0 0 1 ${on ? '8 0v3' : '7.7-1.5'}"/>`);
  const cnt = {}; for (const e of D.ent.values()) cnt[e.layer] = (cnt[e.layer] || 0) + 1; const rows = [];
  // Bei vielen Ebenen sind Unterebenen erst einmal zugeklappt, sonst sucht man ewig
  const kids = i => D.layers.map((k, j) => j).filter(j => D.layers[j].par === i && !D.layers[j].del), sum = i => (cnt[i] || 0) + kids(i).reduce((n, j) => n + sum(j), 0); D.open ||= new Set(D.layers.length > 24 ? [] : D.layers.map((l, i) => i)); for (let k = D.layers[D.cur]?.par, n = 0; k >= 0 && n++ < 20; k = D.layers[k].par) if (D.curSeen !== D.cur) D.open.add(k); D.curSeen = D.cur;
  const add = (i, d) => { const l = D.layers[i], ch = kids(i), op = D.open.has(i), n = op && ch.length ? cnt[i] || 0 : sum(i); rows.push(h('div', { class: 'lay' + (i === D.cur ? ' cur' : '') }, h('span', { style: `width:${d * 16}px` }),
    ch.length ? h('button', { class: 'fold' + (op ? ' open' : ''), 'aria-label': op ? 'Zuklappen' : 'Aufklappen', 'aria-expanded': String(op), onclick: () => { op ? D.open.delete(i) : D.open.add(i); panels(); } }, svg('<path d="M9 5l7 7-7 7"/>')) : h('span'),
    h('button', { class: 'nm' + (ch.length ? ' par' : '') + (i === D.cur ? ' now' : ''), title: `${l.name}\nKlick: zur aktuellen Ebene machen. Doppelklick: umbenennen`, onclick: () => cur1(i), ondblclick: () => rename(i) }, l.name, n ? h('small', {}, '  ' + n) : null), h('button', { class: l.vis ? '' : 'off', 'aria-label': 'Sichtbar', title: 'Ein/Aus', onclick: () => i === D.cur && l.vis ? log('Die aktuelle Ebene kann nicht ausgeschaltet werden.') : editLayers('Ebene ein/aus', n => { n[i].vis = !n[i].vis; }) }, eye(l.vis)), h('button', { class: l.lock ? '' : 'off', 'aria-label': 'Gesperrt', title: 'Sperren', onclick: () => editLayers('Ebene sperren', n => { n[i].lock = !n[i].lock; }) }, lock(l.lock)),
    h('input', { type: 'color', id: 'lc' + i, 'aria-label': 'Ebenenfarbe', value: hex(l.col), onchange: e => { const c = unhex(e.target.value); editLayers('Ebenenfarbe', n => { n[i].col = c; }); } }))); if (op) ch.forEach(j => add(j, d + 1)); };
  const cur1 = i => { if (i === D.cur) return; if (!layerOn(i) || D.layers[i].lock) return log('Diese Ebene ist ausgeschaltet oder gesperrt.'); D.cur = i; log('Aktuelle Ebene: ' + D.layers[i].name); clearTimeout(pLayers.t); pLayers.t = setTimeout(panels, 260); status(); };
  const rename = i => { clearTimeout(pLayers.t); textDialog('Ebene umbenennen', D.layers[i].name, s => editLayers('Ebene umbenennen', n => { n[i].name = s; })); };
  D.layers.forEach((l, i) => l.par < 0 && !l.del && add(i, 0)); const mk = par => textDialog(par < 0 ? 'Neue Ebene' : 'Neue Unterebene', `Ebene ${String(D.layers.length + 1).padStart(2, '0')}`, s => { editLayers('Neue Ebene', n => n.push(mkLayer(s, [{ r: 200, g: 60, b: 40, a: 255 }, { r: 30, g: 110, b: 200, a: 255 }, { r: 40, g: 140, b: 70, a: 255 }, { r: 150, g: 90, b: 190, a: 255 }][n.length % 4], par))); D.cur = D.layers.length - 1; panels(); });
  const del = async () => { const i = D.cur, fam = new Set([i]); for (let k = 0; k < 9; k++) D.layers.forEach((l, j) => fam.has(l.par) && fam.add(j)); const rest = D.layers.findIndex((l, j) => !l.del && !fam.has(j)); if (rest < 0) return log('Die letzte Ebene kann nicht gelöscht werden.'); const es = list().filter(e => fam.has(e.layer)); if (es.length && !await ask('Ebene löschen?', `„${D.layers[i].name}“ enthält ${es.length} Objekte. Sie werden mit gelöscht. Das lässt sich rückgängig machen.`, 'Löschen')) return; D.cur = rest; editLayers('Ebene löschen', n => fam.forEach(j => { n[j].del = true; }), es.map(e => ({ b: e, a: null }))); };
  const Lw = D.layers[D.cur].pw, pwSel = h('div', { class: 'row', style: 'margin-top:10px' }, h('label', { for: 'lpw' }, 'Druckstärke'), h('select', { id: 'lpw', onchange: ev => { const w = +ev.target.value, i = D.cur; editLayers('Druckstärke', n => { n[i].pw = w; }); } }, ...[0, .05, .09, .13, .18, .25, .35, .5, .7, 1, 1.4, 2, -1].map(w => h('option', { value: String(w), selected: Math.abs(Lw - w) < 1e-6 }, w < 0 ? 'Nicht drucken' : w ? fmt(w).replace('.', ',') + ' mm' : 'Automatisch (' + fmt(autoWeight(D.cur)).replace('.', ',') + ' mm)'))));
  return [h('div', { class: 'btns', style: 'margin-top:0' }, h('button', { onclick: () => mk(-1) }, 'Neu'), h('button', { onclick: () => mk(D.cur) }, 'Unterebene'), h('button', { onclick: () => rename(D.cur) }, 'Umbenennen'), h('button', { onclick: del }, 'Löschen')), ...rows, h('p', { class: 'hint' }, 'Der Punkt zeigt die aktuelle Ebene. Darauf wird gezeichnet.'), h('div', { class: 'btns' }, h('button', { onclick: () => select(list().filter(e => e.layer === D.cur && pickable(e)).map(e => e.id)) }, 'Objekte auswählen'), sel.size > 0 && h('button', { onclick: () => editSel('Ebene ändern', a => { a.layerIndex = D.cur; }) }, 'Auswahl hierher')), pwSel];
}
function pView() {
  const v = actDet()?.det.vp || vps[act], ck = (k, t) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'v-' + k, checked: !!set[k], onchange: e => { set[k] = e.target.checked; saveSet(); touch(); } }), t);
  return [h('h3', {}, `Anzeigemodus: ${v.name}`), ...Object.entries(MODES).map(([k, t]) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'vm', id: 'vm-' + k, checked: v.mode === k, onchange: () => { v.mode = k; touch(); } }), t)), h('div', { class: 'btns' }, h('button', { onclick: () => { vps.forEach(q => q.mode = v.mode); touch(); } }, 'Auf alle Ansichten')), h('h3', {}, 'Sichtbar'), ck('grid', 'Raster und Achsen'), ck('iso', 'Isokurven und Netzlinien'), ck('edges', 'Flächenkanten'), v.persp && !page && [h('h3', {}, 'Kamera'), row('Brennweite', h('select', { id: 'pfov', onchange: e => { api.fov(+e.target.value); } }, ...[14, 18, 24, 28, 35, 45, 50, 85, 120].map(m => h('option', { value: m, selected: Math.abs(12 / Math.tan(v.fov * Math.PI / 360) - m) < 2 }, m + ' mm')))), h('div', { class: 'btns' }, h('button', { onclick: () => run('Kamera') }, 'Standpunkt setzen'), h('button', { onclick: () => run('AnsichtSpeichern') }, 'Ansicht merken'))], D.views?.length > 0 && !page && [h('h3', {}, 'Gespeicherte Ansichten'), h('div', { class: 'vlist' }, D.views.map((w, i) => h('div', {}, h('button', { class: 'nm', onclick: () => { const q = vps[1], rc = q.rect, md = q.mode; Object.assign(q, w.v.clone(), { rect: rc, mode: md }); act = 1; if (max >= 0) max = 1; layout(); } }, w.name), h('button', { class: 'x', 'aria-label': w.name + ' löschen', onclick: () => { D.views.splice(i, 1); api.dirty(); panels(); } }, '✕'))))]];
}
function pMat() {
  const ids = selected().filter(e => !e.space && parts(e).some(q => q.idx.length)).map(e => e.id), v = vps[act]; if (page) return [h('p', { class: 'hint' }, 'Materialien gibt es im Modell. Unten auf eine Ansicht tippen.')];
  return [!ids.length && h('p', { class: 'hint' }, 'Gilt für die aktuelle Ebene. Wähle Objekte aus, um einzelne Teile zu ändern.'), matPanel(api, ids.length ? { ids } : { layer: D.cur }, () => panels()), h('div', { class: 'btns' }, v.mode !== 'render' && v.persp && h('button', { onclick: () => api.mode('render') }, 'In der Ansicht zeigen'), h('button', { class: 'go', onclick: () => run('Rendern') }, 'Rendern'))];
}
function pNotes() { return [h('h3', {}, 'Notizen in der Datei'), h('textarea', { id: 'pnotes', rows: 12, onchange: e => { D.notes = e.target.value; changed(); } }, D.notes)]; }
function textDialog(t, val, ok) { const d = $('dlg'), i = h('input', { id: 'txt', value: val, 'aria-label': t }), go = () => { const s = i.value.trim(); d.close(); if (s) ok(s); }; i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } }; d.replaceChildren(h('h2', {}, t), i, h('div', { class: 'btns' }, h('button', { onclick: () => d.close() }, 'Abbrechen'), h('button', { class: 'go', onclick: go }, 'OK'))); d.showModal(); i.select(); }
export const svg = s => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${s}</svg>`; return t.content.firstChild; };

// ------------------------------- Schnittstelle, die alle Befehle benutzen ---
const api = {
  get O() { return O; }, get diag() { return diag; },
  // Für den Raytracer (studio.js): alle sichtbaren Körper samt Farbe und Material
  matColor, colorOf, fileMat: e => safe(() => { const own = e.attr.materialSource.value === R.ObjectMaterialSource.MaterialFromObject.value, i = own ? e.attr.materialIndex : D.layers[e.layer].mat; return i < 0 ? null : D.file.allMaterials.findIndex(i); }, null),
  svg, panels: () => panels(), get views() { return D.views; }, dirty() { dirty = true; autosave(); title(); }, get ext() { return bbox([...D.ent.values()].filter(shownModel)); }, studio: tab => openStudio(api, tab), saveView: v => { saveView(api, v); panels(); }, fov: mm => { const v = vps[act].persp ? vps[act] : vps[1], D0 = v.dist; v.fov = 2 * Math.atan(12 / mm) * 180 / Math.PI; v.size = D0 * Math.tan(v.fov * Math.PI / 360); touch(); },
  layerCount: i => { let n = 0; for (const e of D.ent.values()) if (e.layer === i) n++; return n; },
  solids() { const out = []; for (const e of D.ent.values()) if (shownModel(e) && e.type !== 'Hatch') for (const q of parts(e)) if (q.idx.length && !q.note && !(q.flat && isFill(e))) out.push({ e, q }); return out; },
  get R() { return R; }, get D() { return D; }, get vps() { return vps; }, get act() { return act; }, get vp() { return vps[act]; }, set, V, P, A, h, fmt, unit, log, list, selected, select, visible, locked, pickable, isCurve, parts, bbox, commit, xform, xchanges, mkEntry, newAttr, withAttr, ghost, moveGhost, run, toggle, touch, cvOn, curveLength, meshAreaVolume, buildParts, ctx, layout, ask,
  v8, get page() { return page; }, get pages() { return D.pages; }, get step() { return step(); }, uf, dets, setDet, scaleOf, actDet, openPage, fitDetail, mkDet, titleBlock, layoutDialog, doPrint, fullscreen, fitPage, form, field, opt, memo, today, curPage, makePDF, PS, saveAs, saveFile, toBytes, toSpace, closedMesh, crease, num, msg, busy, shownModel, layerOn, textDialog, editLayers, stage: () => stage, get lastPt() { return lastPt; },
  // Punkt abfragen; liefert { p } oder { num } oder { opt } oder { enter }
  async pt(prompt, o = {}) { const r = await ask4({ type: 'point', prompt, ...o }); if (r.p) lastPt = r.p; return r; },
  // Objekte abfragen; eine passende Vorauswahl wird sofort benutzt
  async obs(prompt, filter = () => true, o = {}) { const pre = selected().filter(filter); if (pre.length && !o.fresh) return pre; if (o.fresh || sel.size) select([]); const r = await ask4({ type: 'obj', prompt, filter, ...o }); return r; },
  async num(prompt, o = {}) { return ask4({ type: 'number', prompt, ...o }); }, async str(prompt, o = {}) { return ask4({ type: 'string', prompt, ...o }); },
  add(label, geos, like) { const es = (Array.isArray(geos) ? geos : [geos]).filter(Boolean).map(g => mkEntry(g, newAttr(like))); if (!es.length) { log('Daraus lässt sich nichts erzeugen.'); return []; } if (locked(es[0]) || !visible(es[0])) log('Hinweis: Die aktuelle Ebene ist gesperrt oder ausgeschaltet.'); commit(label, es.map(a => ({ b: null, a }))); return es; },
  undo: () => stepBack(undo, redo, 0), redo: () => stepBack(redo, undo, 1), setSel: s => { sel = s; touch(true); panels(); },
  fit(all, es) { if (page && !es) { const e = actDet(); if (e) return setDet(e, 'Detail einpassen', q => { q.vp.rect = { x: 0, y: 0, w: q.w, h: q.h }; const b = bbox(list().filter(inDetail(q))); if (b) q.vp.fit(b); }); return fitPage(); } const b = bbox(es || list().filter(visible)); if (!b) return log('Nichts zum Zoomen da.'); if (V.dist(...b) < 1e-6) { b[0] = V.sub(b[0], [1, 1, 1]); b[1] = V.add(b[1], [1, 1, 1]); } (all && !page ? vps.slice(0, 4) : [vps[act]]).forEach(v => v.fit(b)); touch(); },
  setView(i) { act = i; if (max >= 0) max = i; layout(); panels(); },
  max: () => toggleMax(act), four: () => { openPage(null); max = -1; layout(); }, mode: m => { const e = actDet() || (page && selected().find(k => k.det)); if (e) return setDet(e, 'Anzeigemodus', q => { q.vp.mode = m; }); if (page) return log('Erst ein Detail auswählen.'); vps[act].mode = m; layout(); panels(); }, viewType: t => { const e = actDet() || (page && selected().find(k => k.det)); if (e) return setDet(e, 'Detailansicht', q => { q.vp.setType(t); fitDetail(q, q.vp.persp ? 0 : scaleOf(e.det)); }); if (page) return log('Erst ein Detail auswählen.'); const v = vps[act]; v.setType(t); layout(); api.fit(false); }, grid: () => { set.grid = !set.grid; saveSet(); touch(); panels(); }, tab: showTab,
  async open() { const f = await pickFile(); if (f) openFile(f); }, save: saveDialog,
  async fresh() { if (dirty && !await ask('Neues Dokument?', `„${D.name}“ hat ungespeicherte Änderungen. Sie gehen verloren.`, 'Verwerfen')) return; loadBytes(newDoc(), 'Unbenannt.3dm'); autosave(); },
  async sample() { if (dirty && !await ask('Beispiel laden?', `„${D.name}“ hat ungespeicherte Änderungen. Sie gehen verloren.`, 'Verwerfen')) return; loadBytes(beispiel(api), 'Beispiel Schacht.3dm'); },
  async import() {                                      // zweite Datei in das offene Modell holen
    const f = await pickFile(); if (!f) return; const r = await readFile(f), q = R.File3dm.fromByteArray(r.bytes); if (!q) throw Error('Datei nicht lesbar.'); const lay = D.layers.map(l => ({ ...l })), map = [], src = [...q.layers], idx = new Map(src.map((l, i) => [l.id, i]));
    src.forEach((l, i) => { const par = idx.has(l.parentLayerId) ? map[idx.get(l.parentLayerId)] : -1; let k = lay.findIndex(m => !m.del && m.name === l.name && m.par === (par ?? -1)); if (k < 0) k = lay.push(mkLayer(l.name, l.color, par ?? -1)) - 1; map[i] = k; });
    const child = new Map(), defs = new Map(), top = []; for (const o of q.objects) { const e = mkEntry(o.geometry, o.attributes); (o.attributes.isInstanceDefinitionObject ? child.set(e.id, e) : top.push(e)); } for (const d of q.allInstanceDefinitions) defs.set(d.id, d.getObjectIds()); const ch = [], ids = []; let g0 = D.groups; D.groups += q.allGroups.count; const u = { 2: .001, 3: .01, 4: 1, 5: 1000, 8: .0254, 9: .3048 }, s = (u[q.settings.modelUnitSystem.value] || 0) / (u[D.unit] || 0);
    const put = (e, X) => { if (e.type === 'InstanceReferenceGeometry') { for (const id of defs.get(e.geo.parentIdefId) || []) { const c = child.get(id); if (c) put(c, X ? R.Transform.multiply(X, e.geo.xform) : e.geo.xform); } return; } const geo = e.geo.duplicate(), a = newAttr(e.attr); a.layerIndex = map[e.layer] ?? D.cur; a.mode = R.ObjectMode.Normal; a.removeFromAllGroups(); if (!X) e.groups.forEach(k => a.addToGroup(k + g0)); if (X) geo.transform(X); if (isFinite(s) && s > 0 && s !== 1) geo.transform(R.Transform.scale(P([0, 0, 0]), s)); const n = mkEntry(geo, a); ch.push({ b: null, a: n }); ids.push(n.id); };
    for (const e of top) safe(() => put(e, null)); commit('Importieren', ch, lay); select(ids); log(`${ch.length} Objekte aus „${r.name}“ importiert${defs.size ? ' (Blöcke aufgelöst)' : ''}.`); api.fit(true);
  },
  help() {
    const d = $('dlg'), ph = isPhone(), r = ph ? [['Ein Finger ziehen', 'Perspektive drehen, andere Ansichten schieben'], ['Zwei Finger', 'Schieben und zoomen'], ['Antippen', 'Auswählen, weiteres Tippen ergänzt. Ins Leere tippen: Auswahl aufheben'], ['Punkt setzen', 'Tippen, oder Finger ziehen: das Fadenkreuz steht über dem Finger und rastet am OFang ein. Loslassen setzt den Punkt'], ['Fenster', 'Schalter unten: Ein Finger zieht dann ein Auswahlfenster'], ['Gumball', 'Pfeile schieben, Bögen drehen, Würfel skalieren. Griff nur antippen: Wert eintippen'], ['Layout und Druck', 'Unten „+ Layout“ antippen. Detail doppelt antippen: Ausschnitt verschieben'], ['Fertig', 'wie Enter oder rechte Maustaste']] : [['Rechte Maustaste ziehen', 'Perspektive drehen, andere Ansichten schieben'], ['Umschalt + rechte Taste', 'Schieben'], ['Mausrad', 'Zoomen'], ['Rechtsklick, Enter, Leertaste', 'Bestätigen oder letzten Befehl wiederholen'], ['Links ziehen nach rechts / links', 'Fenster- / Kreuzen-Auswahl'], ['Gumball', 'Griff ziehen oder anklicken und Wert eintippen. Alt beim Loslassen kopiert'], ['Eingaben', '100 = Abstand, 10,20,5 = Koordinaten, @50,0 = relativ, 100<45 = Winkel'], ['Layout und Druck', 'Unten „+ Layout“. Doppelklick in ein Detail: Ausschnitt verschieben. Strg+P druckt mit Vorschau'], ['Tasten', 'F7 Raster, F8 Ortho, F9 Rasterfang, F10/F11 Punkte ein/aus, Entf Löschen, Esc Abbrechen']];
    d.replaceChildren(h('h2', {}, 'Bedienung'), h('table', {}, ...r.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b)))), h('p', { class: 'hint' }, 'Befehle gehen deutsch und englisch, z. B. Verschieben oder Move. Deine Datei bleibt auf diesem Gerät. Der letzte Stand wird im Browser gesichert, ersetzt aber das Speichern nicht.'), h('div', { class: 'btns' }, h('button', { class: 'go', onclick: () => d.close() }, 'Alles klar'))); d.showModal(); d.scrollTop = 0;
  },
};

// ------------------------------------------------------------------ Start ---
async function start() {
  // WASM = der C++-Kern von Rhino, für den Browser übersetzt. Beim Laden echten Fortschritt zeigen.
  const res = await fetch('rhino3dm.wasm'); if (!res.ok) throw Error('Rhino-Kern nicht gefunden (' + res.status + ')'); const rd = res.body.getReader(), ch = []; let n = 0; const total = 3748664;
  for (; ;) { const { done, value } = await rd.read(); if (done) break; ch.push(value); n += value.length; $('lbar').value = Math.min(1, n / total); $('lmsg').textContent = `Rhino-Kern wird geladen: ${(n / 1048576).toFixed(1).replace('.', ',')} von ${(total / 1048576).toFixed(1).replace('.', ',')} MB`; }
  const wasm = new Uint8Array(n); let o = 0; for (const c of ch) { wasm.set(c, o); o += c.length; }
  const ft = loadFonts().catch(x => console.warn('Schrift', x)); R = await rhino3dm({ wasmBinary: wasm.buffer }); await ft; setRhino(R); stage = new Stage($('gl')); cmds = makeCommands(api);
  vps = [new Viewport('top', 'wire'), new Viewport('persp', 'shade'), new Viewport('front', 'wire'), new Viewport('right', 'wire'), new Viewport('top', 'wire')]; vps[4].page = true; vps[4].name = 'Layout'; act = 1; if (isPhone()) max = 1;
  $('menus').append(...MENUS.map(([t, l]) => h('button', { onclick: e => popup(e.currentTarget, items(l)), onpointerenter: e => menuEl && e.pointerType === 'mouse' && popup(e.currentTarget, items(l)) }, t)));
  $('burger').onclick = e => menuEl ? closeMenu() : popup(e.currentTarget, MENUS.flatMap(([t, l]) => [{ head: t }, ...items(l).filter(i => i !== '-')]));
  $('mUndo').append(icon('Rückgängig')); $('mRedo').append(icon('Wiederherstellen')); $('mUndo').onclick = () => run('Rückgängig'); $('mRedo').onclick = () => run('Wiederherstellen'); $('mSave').append(icon('Speichern')); $('mSave').onclick = () => run('Speichern'); $('mFull').append(icon('Vollbild')); $('mFull').onclick = () => fullscreen(); $('fx').onclick = () => fullscreen(false); $('ft').onclick = () => { document.body.classList.toggle('tools'); setTimeout(layout, 30); }; $('ok').onclick = enter; $('esc').onclick = cancel; $('cin').oninput = suggest; $('hist').ondblclick = () => { $('hist').classList.toggle('big'); $('hist').scrollTop = 1e6; };
  $('dlg').addEventListener('close', () => { document.activeElement?.blur?.(); setTimeout(focus, 30); }); $('file').onchange = e => { picking?.(e.target.files[0]); picking = null; }; $('file').oncancel = () => { picking?.(null); picking = null; };
  let dc = 0; addEventListener('dragenter', e => { e.preventDefault(); dc++; $('drop').hidden = false; }); addEventListener('dragleave', () => { if (--dc <= 0) { dc = 0; $('drop').hidden = true; } }); addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); dc = 0; $('drop').hidden = true; openFile(e.dataTransfer.files[0]); });
  let ph = isPhone(); const ro = new ResizeObserver(() => { if (ph !== isPhone()) { ph = isPhone(); if (!page) max = ph ? act : -1; ttab = 0; $('pan').classList.remove('show'); showPrompt(); panels(); } layout(); }); ro.observe($('view'));
  const theme = () => { if (D) stage.setGrid(D.grid, isDark()); touch(true); }; matchMedia('(prefers-color-scheme:dark)').addEventListener('change', theme); const mo = new MutationObserver(theme); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  layout(); const old = await Promise.race([idb('readonly', s => s.get('last')).catch(() => null), new Promise(r => setTimeout(r, 1500))]);
  let ok = false; if (old?.bytes) try { loadBytes(new Uint8Array(old.bytes), old.name); dirty = !!old.dirty; title(); log('Letzten Stand wiederhergestellt. Neu anfangen: Datei > Neu.'); ok = true; } catch { }
  if (!ok) { loadBytes(beispiel(api), 'Beispiel Schacht.3dm'); log('Das ist ein Beispielmodell. Eigene Datei: Datei > Öffnen, oder hier hineinziehen.'); $('hello').hidden = false; $('hx').onclick = () => { $('hello').hidden = true; }; $('ho').onclick = () => { $('hello').hidden = true; api.open(); }; }
  $('load').hidden = true; showPrompt(); frame(); focus();
  // Installierte App: Datei, die mit dem Editor geöffnet wurde, direkt laden
  window.openFromApp = (name, data) => openFile(new File([data], name));
  // Zurück-Taste von Android: schließt erst Dialog, Menü, Bedienfeld, Vollbild oder Befehl. false = App darf in den Hintergrund
  window.onBack = () => { if ($('dlg').open) $('dlg').close(); else if (studioBack()) return true; else if (menuEl) closeMenu(); else if ($('pan').classList.contains('show')) $('pan').classList.remove('show'); else if ($('osn').classList.contains('show')) $('osn').classList.remove('show'); else if (cur || get || detAct || sel.size) cancel(); else if (document.body.classList.contains('full')) fullscreen(false); else if (page) openPage(null); else return false; return true; };
  window.NativeApp?.ready?.();
  window.launchQueue?.setConsumer(async p => { if (p.files?.length) openFile(await p.files[0].getFile()); });
}
start().catch(x => { console.error(x); $('lbar').hidden = true; $('lmsg').textContent = 'Start fehlgeschlagen: ' + (x?.message || x) + '. Bitte Seite neu laden.'; });
