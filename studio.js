// ============================================================================
// studio.js – alles rund ums Rendern: Szene aus dem Rhino-Modell bauen,
// Kamera und Sonnenstand berechnen, Render-Fenster und Material-Bedienfeld.
// Die eigentliche Lichtrechnung steht in render.js, die Materialien in material.js.
// ============================================================================
import { MATS, guess, lin, hexRGB } from './material.js';
import { V } from './geo.js';
import { Tracer, swatches } from './render.js';

const KEY = 'KatiCAD.Material';                          // unter diesem Namen steht das Material in der .3dm-Datei
const hex2 = c => '#' + [c.r, c.g, c.b].map(x => Math.round(x).toString(16).padStart(2, '0')).join('');
const parse = s => { try { const o = JSON.parse(s); return o && MATS[o.id] ? o : null; } catch { return MATS[s] ? { id: s } : null; } };

// --- Welches Material hat ein Objekt? ----------------------------------------
// Reihenfolge: am Objekt zugewiesen > an der Ebene zugewiesen > am Ebenennamen erkannt > Farbe der Ebene
export function layerSpec(D, i) { for (let k = i, n = 0; k >= 0 && n++ < 20; k = D.layers[k].par) { const s = D.layers[k].km && parse(D.layers[k].km); if (s) return { ...s, from: k }; } return null; }
export function autoSpec(c, e) {
  const { D } = c; let id = guess(e.name); for (let k = e.layer, n = 0; k >= 0 && !id && n++ < 20; k = D.layers[k]?.par ?? -1) id = guess(D.layers[k]?.name);
  const m = c.matColor(e), fm = c.fileMat(e); if (!id && fm?.transparency > .3) id = 'glas';
  // Hat das Teil eine eigene Farbe, muss sie zum Material passen: rötliches Gelände ist Erde, ein graues Möbel kein Holz
  const own = e.cs === 1 ? m || e.oc : null; if (own) { const { r, g, b } = own, sat = Math.max(r, g, b) - Math.min(r, g, b), braun = r > g + 12 && g > b + 8 && r - b > 34 && r - b < 125 && b > 20; if (id === 'rasen') id = r - g > 18 ? 'erde' : sat < 22 ? 'kies' : 'rasen'; else if (id === 'laub') id = g >= r ? 'laub' : braun ? 'holzfarbe' : sat > 90 && b > g ? 'laub' : 'farbe'; else if (id === 'holzfarbe' && !braun) id = 'seide'; }
  if (id === 'ziegel' && c.layerCount(e.layer) > 40) id = 'ziegelreihe';                         // Ziegelreihen sind schon als Körper gezeichnet
  let col = m; if (!col && !id) { const k = c.colorOf(e), hi = Math.max(k.r, k.g, k.b), lo = Math.min(k.r, k.g, k.b); col = hi < 40 ? { r: 196, g: 196, b: 194 } : { r: k.r * .75 + (hi + lo) * .125, g: k.g * .75 + (hi + lo) * .125, b: k.b * .75 + (hi + lo) * .125 }; }
  return { id: id || 'farbe', auto: true, ...(col ? { col: hex2(col) } : {}) };
}
export function specOf(c, e) { const own = parse(e.attr.getUserString(KEY) || ''); return own ? { ...own, own: true } : layerSpec(c.D, e.layer) || autoSpec(c, e); }

// Laufrichtung der Maserung = längste Ausdehnung des Bauteils. Dazu prüfen, ob es rund ist (Schacht, Rohr)
function shape(pos, nrm) {
  const n = pos.length / 3, st = Math.max(1, Math.floor(n / 400)) * 3; let c = [0, 0, 0], k = 0, lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30];
  for (let i = 0; i < pos.length; i += 3) for (let d = 0; d < 3; d++) { const x = pos[i + d]; if (x < lo[d]) lo[d] = x; if (x > hi[d]) hi[d] = x; } for (let i = 0; i < pos.length; i += st) { for (let d = 0; d < 3; d++) c[d] += pos[i + d]; k++; } c = c.map(x => x / k);
  const C = [0, 0, 0, 0, 0, 0]; for (let i = 0; i < pos.length; i += st) { const x = pos[i] - c[0], y = pos[i + 1] - c[1], z = pos[i + 2] - c[2]; C[0] += x * x; C[1] += y * y; C[2] += z * z; C[3] += x * y; C[4] += y * z; C[5] += x * z; }
  let d = [hi[0] - lo[0] + 1e-6, (hi[1] - lo[1]) * .97 + 1e-6, (hi[2] - lo[2]) * .94 + 1e-6]; for (let i = 0; i < 24; i++) { const [x, y, z] = d, v = [C[0] * x + C[3] * y + C[5] * z, C[3] * x + C[1] * y + C[4] * z, C[5] * x + C[4] * y + C[2] * z], l = Math.hypot(...v); if (!(l > 1e-20)) break; d = v.map(q => q / l); }
  d = V.norm(d); for (let i = 0; i < 3; i++) if (Math.abs(d[i]) > .985) d = [+(i === 0), +(i === 1), +(i === 2)]; const m = lo.map((x, i) => (x + hi[i]) / 2);
  const round = ax => { if (!nrm) return false; let ok = 0, all = 0, bins = new Set(); for (let i = 0; i < pos.length; i += st) { const N = [nrm[i], nrm[i + 1], nrm[i + 2]], a = V.dot(N, ax); if (Math.abs(a) > .2) continue; const p = [pos[i] - m[0], pos[i + 1] - m[1], pos[i + 2] - m[2]], r = V.mad(p, ax, -V.dot(p, ax)), l = V.len(r); if (l < 1e-6) continue; all++; if (Math.abs(V.dot(r, N)) / l > .985) { ok++; bins.add(N.map(x => Math.round(x * 2)).join()); } } return all > 8 && ok > all * .9 && bins.size > 5; };
  return { dir: d, cyl: round([0, 0, 1]) ? [...m, 1] : round(d) ? [...m, 2] : [0, 0, 0, 0] };
}
const hashId = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };
// Zahlen, die der Shader je Bauteil bekommt
export function instData(spec, sh = {}, id = '') {
  const m = MATS[spec.id] || MATS.farbe, c = hexRGB(spec.col || m.col), l = c.map(lin); let a = l, b = m.col2 ? hexRGB(m.col2).map(lin) : l.map(x => x * .5);
  if (m.kind === 2 || m.kind === 3) a = l.map(x => x * .45 + .55); if (spec.col && m.col2 && ['holz', 'nuss', 'eiche', 'kiefer', 'marmor', 'rasen', 'gfk'].includes(m.id) && m.col !== spec.col) b = m.id === 'marmor' ? b : l.map(x => x * .5);
  if (m.id === 'licht' && Math.max(...c) - Math.min(...c) < 70) a = l.map((x, i) => x * [1, .7, .4][i]);      // fast weiße Lampen bekommen den warmen Ton einer Glühlampe
  return { a, b, kind: m.kind, rough: spec.rough ?? m.rough, pat: m.pat, scale: spec.scale || 1 * m.scale, bump: m.bump * (spec.bump ?? 1), glow: spec.glow ?? 1, dir: sh.dir || [1, 0, 0], rnd: hashId(id), cyl: sh.cyl || [0, 0, 0, 0] };
}

// --- Szene einsammeln: alles Sichtbare mit Fläche, in Metern -------------------
export function collect(c, set) {
  const f = c.uf() / 1000, O = c.O, parts = [], insts = [], keys = [], names = [], cnt = new Map(), memo = new Map(); let lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30], ter = null;
  for (const { e, q } of c.solids()) {
    let g = q.rt; if (!g || g.f !== f || g.O !== O) { const pos = new Float32Array(q.pos.length); for (let i = 0; i < pos.length; i++) pos[i] = (q.pos[i] - O[i % 3]) * f; const nrm = q.nrm.length && !q.noNormals ? q.nrm : null; g = q.rt = { f, O, pos, nrm, ...shape(pos, nrm) }; }
    const o = q.color || e, own = !!o.attr?.getUserString?.(KEY), key = own ? o.id : [o.layer, o.name, o.cs === 1 || o.attr?.materialSource?.value === 1 ? o.id : ''].join('|'); let s = memo.get(key); if (!s) memo.set(key, s = specOf(c, o)); 
    parts.push({ pos: g.pos, nrm: g.nrm, idx: q.idx, inst: insts.length }); insts.push(instData(s, g, e.id)); const nr = cnt.get(e.id) || 0; cnt.set(e.id, nr + 1); keys.push(e.id + '/' + nr); names.push({ id: e.id, spec: s });
    for (let i = 0; i < g.pos.length; i += 3) for (let d = 0; d < 3; d++) { const x = g.pos[i + d]; if (x < lo[d]) lo[d] = x; if (x > hi[d]) hi[d] = x; }
    if (s.id === 'rasen' || /gelände|arazi|terrain/i.test(c.D.layers[o.layer]?.name || '')) { const z = []; for (let i = 0; i < g.pos.length; i += 3) z.push([g.pos[i], g.pos[i + 1], g.pos[i + 2]]); (ter ||= []).push(...z); }
  }
  // Höhe der endlosen Bodenfläche: am Rand des Geländes, sonst Unterkante des Modells
  let gz = lo[2]; if (ter) { let a = [1e9, 1e9], b = [-1e9, -1e9]; for (const p of ter) { a = [Math.min(a[0], p[0]), Math.min(a[1], p[1])]; b = [Math.max(b[0], p[0]), Math.max(b[1], p[1])]; } const e = ter.filter(p => Math.min(p[0] - a[0], p[1] - a[1], b[0] - p[0], b[1] - p[1]) < .02 * Math.max(b[0] - a[0], b[1] - a[1])).map(p => p[2]).sort((x, y) => y - x); if (e.length) gz = e[e.length >> 1]; }
  insts.push(instData({ id: set.groundMat || 'rasen', col: set.groundCol })); return { parts, insts, keys, names, lo, hi, gz: gz - .004 * Math.min(1, V.dist(lo, hi)), diag: parts.length ? V.dist(lo, hi) : 1, f };
}

// --- Sonnenstand -----------------------------------------------------------------
// Ort, Datum und Uhrzeit -> Höhe und Himmelsrichtung der Sonne (übliche Näherung, auf etwa 0,1° genau)
export const PLACES = { ahlen: ['Ahlen', 51.763, 7.891, 'Europe/Berlin'], dorsten: ['Dorsten', 51.66, 6.96, 'Europe/Berlin'], berlin: ['Berlin', 52.52, 13.4, 'Europe/Berlin'], hamburg: ['Hamburg', 53.55, 10, 'Europe/Berlin'], muenchen: ['München', 48.14, 11.58, 'Europe/Berlin'], bartin: ['Bartın', 41.635, 32.337, 'Europe/Istanbul'], istanbul: ['Istanbul', 41.01, 28.98, 'Europe/Istanbul'], ankara: ['Ankara', 39.93, 32.86, 'Europe/Istanbul'], antalya: ['Antalya', 36.9, 30.7, 'Europe/Istanbul'], wien: ['Wien', 48.21, 16.37, 'Europe/Vienna'], zuerich: ['Zürich', 47.38, 8.54, 'Europe/Zurich'] };
const tzOff = (utc, tz) => { try { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(utc)).map(x => [x.type, +x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(utc / 6e4) * 6e4; } catch { return 36e5; } };
export function sunAt(place, date, hour, north = 0) {
  const [, lat, lon, tz] = PLACES[place] || PLACES.ahlen, [y, m, d] = date.split('-').map(Number), loc = Date.UTC(y, m - 1, d) + hour * 36e5, utc = loc - tzOff(loc - tzOff(loc, tz), tz), r = Math.PI / 180;
  const n = utc / 864e5 - 10957.5, g = (357.528 + .9856003 * n) * r, q = 280.46 + .9856474 * n, L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, ep = (23.439 - 4e-7 * n) * r, dec = Math.asin(Math.sin(ep) * Math.sin(L)), ra = Math.atan2(Math.cos(ep) * Math.sin(L), Math.cos(L)), th = (280.46062 + 360.98564737 * n + lon) * r - ra;
  const el = Math.asin(Math.sin(lat * r) * Math.sin(dec) + Math.cos(lat * r) * Math.cos(dec) * Math.cos(th)), az = Math.atan2(-Math.sin(th), Math.tan(dec) * Math.cos(lat * r) - Math.sin(lat * r) * Math.cos(th));      // az ab Norden im Uhrzeigersinn
  const a = az + north * r, e2 = el + (el > -.02 ? .0083 * Math.exp(-el * 12) : 0); return { el: e2, az: (az / r + 360) % 360, dir: [Math.sin(a) * Math.cos(e2), Math.cos(a) * Math.cos(e2), Math.sin(e2)] };
}

// --- Kamera aus einem Ansichtsfenster ----------------------------------------------
// aspect = Seitenverhältnis des Bildes. o: { plumb: senkrechte Linien gerade, dof: Schärfentiefe (Blende in m), focus }
export function camera(v, c, aspect, o = {}) {
  const f = c.uf() / 1000, { d, up, right } = v.axes(), rel = p => V.mul(V.sub(p, c.O), f), va = v.rect.w / v.rect.h, k = aspect < va ? va / aspect : 1;
  if (!v.persp) { const s = v.size * f * Math.min(k, 1.6); return { eye: V.mad(rel(v.target), d, (c.diag + v.size * 4) * f), right, up, fwd: V.mul(d, -1), p: [s * aspect, s, 0, 1], lens: [0, 1] }; }
  const t = Math.tan(v.fov * Math.PI / 360) * Math.min(k, 1.6), eye = rel(V.mad(v.target, d, v.dist)), fwd = V.mul(d, -1), focus = (o.focus || v.dist * f), lens = [o.dof || 0, focus];
  if (o.plumb && Math.abs(v.el) < .9) { const h = V.norm([fwd[0], fwd[1], 0]); return { eye, right, up: [0, 0, 1], fwd: h, p: [t * aspect, t, fwd[2] / Math.hypot(fwd[0], fwd[1]), 0], lens }; }
  return { eye, right, up, fwd, p: [t * aspect, t, 0, 0], lens };
}

// ============================================================================
// Einstellungen. Sie werden mit in der .3dm-Datei gespeichert (Dokumenttext "KatiCAD.Studio").
// ============================================================================
const today = () => new Date().toISOString().slice(0, 10);
export const DEF = { sky: 1, clouds: .45, haze: 1, place: 'ahlen', date: today().slice(0, 4) + '-06-21', hour: 16, north: 0, soft: .3, lamps: 'auto', lm: 100, ground: true, groundMat: 'rasen', groundZ: 0, clay: false, cut: '', cutAt: .5, plumb: true, dof: 0, ev: 0, contrast: 0, warm: 0, sat: 0, vignette: .15, curve: 0, ratio: 0, out: 1920, spp: 200, alpha: false, png: false };
const RATIO = { 0: 'Wie Fenster', 1.7778: '16 : 9', 1.5: '3 : 2', 1.3333: '4 : 3', 1: 'Quadrat', 1.4142: 'A4 / A3 quer', .7071: 'A4 / A3 hoch', .5625: '9 : 16 (Handy)' };
const OUT = { 1280: 'Klein (1280)', 1920: 'Full HD (1920)', 2560: 'Groß (2560)', 3840: '4K (3840)', 4961: 'Druck A3 (4961)' }, QUAL = { 40: 'Entwurf', 200: 'Gut', 600: 'Sehr gut', 2000: 'Höchste' };
const DIRS = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'], clock = t => `${String(Math.floor(t + 1e-6)).padStart(2, '0')}:${String(Math.round((t % 1) * 60) % 60).padStart(2, '0')}`;
export const settings = c => c.D.rt ||= { ...DEF, ...(c.diag * c.uf() / 1000 < 3 ? { sky: 3, groundMat: 'farbe', groundCol: '#e9e9e6' } : {}) };
const $ = id => document.getElementById(id), kids = l => l.flat(9).filter(x => x !== false && x !== null && x !== undefined);
const spec2 = o => { const s = { id: o.id }; for (const k of ['col', 'rough', 'scale', 'bump', 'glow']) if (o[k] !== undefined && o[k] !== null) s[k] = o[k]; return JSON.stringify(s); };

// --- Material zuweisen: an die Auswahl oder an eine Ebene. Läuft über commit, ist also mit Rückgängig rückholbar
export function assign(c, target, spec) {
  const v = spec ? spec2(spec) : ''; if (target.layer !== undefined) { if ((c.D.layers[target.layer].km || '') !== v) c.editLayers('Material', n => { n[target.layer].km = v; }); }
  else { const es = target.ids.map(i => c.D.ent.get(i)).filter(Boolean); c.commit('Material', es.map(b => ({ b, a: c.withAttr(b, a => { a.setUserString(KEY, v); }) }))); }
  c.touch(true);
}
// Dasselbe als Rhino-Material, damit Rhino, Enscape und Co. wenigstens Farbe, Glanz und Durchsicht übernehmen
export function rhinoMat(R, spec, txt) {
  const m = MATS[spec.id], [r, g, b] = hexRGB(spec.col || m.col), q = new R.Material(); q.name = m.name; q.diffuseColor = { r, g, b, a: 255 }; const ro = spec.rough ?? m.rough; q.shine = Math.round((1 - ro) * 255); if (m.kind === 2 || m.kind === 3) { q.transparency = m.kind === 2 ? .85 : .5; q.indexOfRefraction = 1.5; } if (m.kind === 1) q.reflectivity = .8; if (m.kind === 4) q.emissionColor = { r, g, b, a: 255 };
  try { q.toPhysicallyBased(); const p = q.physicallyBased(); p.baseColor = { r: r / 255, g: g / 255, b: b / 255, a: 1 }; p.roughness = ro; p.metallic = m.kind === 1 ? 1 : 0; if (m.kind === 2 || m.kind === 3) { p.opacity = m.kind === 2 ? .1 : .4; p.opacityIOR = 1.5; } } catch { } q.setUserString(KEY, txt); return q;
}
let SW = null; const swatch = async () => SW ||= await swatches(Object.values(MATS).map(m => [m.id, instData({ id: m.id })])).catch(() => new Map());
const chip = (h, id) => { const e = h('span', { class: 'sw' }); e.style.background = MATS[id]?.col; swatch().then(m => { if (m.get(id)) e.style.background = `url(${m.get(id)}) center/cover`; }); return e; };
// Bedienfeld: aktuelles Material, Feineinstellung und Bibliothek. Wird im Renderfenster und rechts im Programm benutzt
let matMode = 'auto', matOpen = 'Wand';
export function matPanel(c, target, done) {
  const { h } = c, one = target.ids ? c.D.ent.get(target.ids[0]) : null, layer = target.layer ?? one?.layer ?? c.D.cur, ids = target.ids?.length ? target.ids : null; if (!ids) matMode = 'layer'; else if (matMode === 'auto') matMode = 'layer';
  const T = matMode === 'layer' || !ids ? { layer } : { ids }, probe = ids ? one : [...c.D.ent.values()].find(e => e.layer === layer), cur = matMode === 'layer' ? layerSpec(c.D, layer) || (probe ? autoSpec(c, probe) : { id: guess(c.D.layers[layer].name) || 'farbe', auto: true }) : specOf(c, one), m = MATS[cur.id], put = s => { assign(c, T, s); done?.(); }, now = { ...cur, col: cur.col || m.col };
  const sl = (t, k, a, b, st, v, f) => h('label', { class: 'sl' }, h('span', {}, t), h('output', {}, f(v)), h('input', { type: 'range', id: 'ms-' + k, min: a, max: b, step: st, value: v, oninput: e => { e.target.previousSibling.textContent = f(+e.target.value); }, onchange: e => put({ ...now, [k]: +e.target.value }) }));
  const groups = [...new Set(Object.values(MATS).map(x => x.group))]; if (!groups.includes(matOpen)) matOpen = m.group;
  return kids([
    ids && h('div', { class: 'seg' }, h('button', { class: matMode === 'layer' ? 'on' : '', onclick: () => { matMode = 'layer'; done?.(true); c.panels(); } }, 'Ganze Ebene'), h('button', { class: matMode === 'obj' ? 'on' : '', onclick: () => { matMode = 'obj'; done?.(true); c.panels(); } }, ids.length > 1 ? `Nur ${ids.length} Objekte` : 'Nur dieses Objekt')),
    h('div', { class: 'mcur' }, chip(h, cur.id), h('div', {}, h('b', {}, m.name), h('small', {}, matMode === 'layer' ? `Ebene ${c.D.layers[layer].name}` : one?.name || 'Auswahl', cur.auto ? ' (automatisch erkannt)' : '')), !cur.auto && h('button', { class: 'lnk', onclick: () => put(null) }, 'Zurücksetzen')),
    h('div', { class: 'row' }, h('span', {}, 'Farbe'), h('input', { type: 'color', id: 'ms-col', 'aria-label': 'Farbe', value: now.col, onchange: e => put({ ...now, col: e.target.value }) })),
    m.kind !== 2 && m.kind !== 4 && sl('Oberfläche', 'rough', 0, 1, .02, cur.rough ?? m.rough, x => x < .12 ? 'spiegelnd' : x < .35 ? 'glänzend' : x < .65 ? 'seidenmatt' : 'matt'), m.pat > 0 && m.pat !== 15 && sl('Mustergröße', 'scale', .25, 4, .05, cur.scale || m.scale, x => Math.round(x / m.scale * 100) + ' %'), m.kind === 4 && sl('Helligkeit', 'glow', .1, 5, .1, cur.glow ?? 1, x => Math.round(x * 100) + ' %'),
    h('div', { class: 'mtabs' }, groups.map(g => h('button', { class: g === matOpen ? 'on' : '', onclick: () => { matOpen = g; done?.(true); c.panels(); } }, g))),
    h('div', { class: 'mgrid' }, Object.values(MATS).filter(x => x.group === matOpen && x.id !== 'ziegelreihe').map(x => h('button', { class: x.id === cur.id ? 'on' : '', title: x.name, onclick: () => put({ id: x.id }) }, chip(h, x.id), h('span', {}, x.name))))]);
}

// ============================================================================
// Das Renderfenster: Live-Vorschau, die immer sauberer wird, daneben die Einstellungen
// ============================================================================
let S = null;                                            // Zustand des offenen Fensters
const phone = () => matchMedia('(max-width:820px),(max-height:520px)').matches;
export const studioOpen = () => !!S;
export async function openStudio(c, tab = 'licht') {
  if (S) { S.tab = tab; draw(); return; } if (!c.solids().length) throw Error('Hier ist noch nichts zum Rendern: Es gibt keine sichtbaren Flächen oder Körper.');
  const v = (c.vp.page ? c.vps[1] : c.vp).clone(), s = settings(c); if (!v.persp && c.vps[1].persp && v.type !== 'top') { /* Ansicht von vorn oder der Seite bleibt parallel */ }
  S = { c, v, s, tab, tr: null, live: true, scene: true, cam: true, light: true, sel: null, look: false, res: [], t0: 0, run: null }; const { h } = c;
  $('rw').hidden = false; document.body.classList.add('rendering'); build(); draw(); note('Raytracer wird vorbereitet … Beim ersten Mal dauert das ein paar Sekunden.');
  try { S.tr = await new Tracer().init(); if (!S) return; $('rv').prepend(S.tr.cv); S.tr.cv.id = 'rc'; events(S.tr.cv); loop(S); } catch (x) { console.error(x); note(x.message, true); }
}
export function closeStudio() {
  if (!S) return false; if (S.run) { S.run.stop = true; return true; } const { c, v } = S, t = S; S = null; t.tr?.free(); t.tr?.cv.remove(); t.res.forEach(r => URL.revokeObjectURL(r.url)); $('rw').hidden = true; document.body.classList.remove('rendering');
  if (v.persp) { const p = c.vps[1]; Object.assign(p, { target: v.target, size: v.size, az: v.az, el: v.el, fov: v.fov }); } c.store?.(); c.layout(); c.touch(true); return true;
}
const note = (t, err) => { const e = $('rn'); if (!e) return; e.textContent = t || ''; e.hidden = !t; e.classList.toggle('err', !!err); };
const lampsOn = s => s.lamps === 'on' || s.lamps === 'auto' && (s.sky === 3 ? false : sunAt(s.place, s.date, s.hour, s.north).el < .07);

// Szene, Licht und Kamera nur dann neu übergeben, wenn sich etwas geändert hat
async function sync(st) {
  const { c, s, tr, v } = st;
  if (st.scene) {
    const mat = st.scene === 'mat'; st.scene = false; if (!mat) { note('Modell wird vorbereitet …'); await new Promise(r => setTimeout(r, 30)); } const sc = collect(c, s), old = st.sc;
    if (mat && old && old.keys.length === sc.keys.length) { const at = new Map(sc.keys.map((k, i) => [k, i])); if (old.keys.every(k => at.has(k))) { const pick = l => old.keys.map(k => l[at.get(k)]); st.sc = { ...old, names: pick(sc.names) }; const ins = [...pick(sc.insts), sc.insts.at(-1)]; tr.setInsts(ins); if (ins.some((m, i) => (m.kind === 4) !== (st.kinds[i] === 4) || (m.kind === 2 || m.kind === 3) !== (st.kinds[i] === 2 || st.kinds[i] === 3))) { await tr.setScene(old.parts, ins); } st.kinds = ins.map(m => m.kind); note(''); st.light = true; } else st.sc = null; } else st.sc = null;
    if (!st.sc) { await tr.setScene(sc.parts, sc.insts); st.sc = sc; st.kinds = sc.insts.map(m => m.kind); note(''); } if (S !== st) return; st.light = true;
  }
  if (st.light) {
    st.light = false; const sc = st.sc, su = s.sky === 3 ? { el: .9, dir: V.norm([-.55, -.6, 1.05]) } : sunAt(s.place, s.date, s.hour, s.north); st.sun = su; tr.setSky({ sky: s.sky, haze: s.haze, clouds: s.clouds, rot: 1.7, dir: su.dir, soft: s.soft, hills: s.ground && s.sky !== 3 ? 1 : 0 }); tr.setLamps(36 * s.lm); st.meter = true;
    let cut = null; if (s.cut) { const a = s.cut === 'z' ? 2 : s.cut === 'x' ? 0 : 1, at = sc.lo[a] + (sc.hi[a] - sc.lo[a]) * s.cutAt, eye = camera(v, c, 1.5, s).eye, n = [0, 0, 0]; n[a] = a === 2 || eye[a] > at ? 1 : -1; cut = [...n, at * n[a]]; }
    tr.opt = { bounces: phone() ? 5 : 7, ground: s.ground && !(cut && s.cut === 'z' && cut[3] < sc.gz + s.groundZ), groundZ: sc.gz + s.groundZ, haze: s.sky === 3 ? Math.max(8, sc.diag * 3) : Math.max(300, sc.diag * 12), lamps: lampsOn(s), clay: s.clay, cut, clamp: 8 };
  }
}
const aspect = st => st.s.ratio || st.box[0] / st.box[1];
function frame(st) {                                     // verfügbaren Platz messen, Bild einpassen
  const b = $('rv').getBoundingClientRect(), a = st.s.ratio || b.width / b.height, w = Math.min(b.width, b.height * a), hh = w / a, e = st.tr.cv; st.box = [w, hh]; e.style.width = w + 'px'; e.style.height = hh + 'px'; e.style.left = (b.width - w) / 2 + 'px'; e.style.top = (b.height - hh) / 2 + 'px';
}
async function loop(st) {
  let shown = 0, tShow = 0, size = '';
  while (S === st) {
    try {
      if (!st.live || document.hidden) { st.parked = !st.live; await new Promise(r => setTimeout(r, 120)); continue; } st.parked = false;
      if (st.scene || st.light) { await sync(st); st.cam = true; } if (S !== st) return; const { tr, s, v, c } = st; frame(st); if (st.box[0] < 8 || st.box[1] < 8) { await new Promise(r => setTimeout(r, 120)); continue; }
      const moving = performance.now() < st.move, q = Math.min(devicePixelRatio || 1, phone() ? 1.5 : 1.25) * (moving ? st.lo || .4 : 1), W = Math.max(16, Math.round(st.box[0] * q)), H = Math.max(16, Math.round(st.box[1] * q)), key = W + 'x' + H;
      if (key !== size && Math.abs((st.asp || 0) - W / H) > .004) st.cam = true; st.asp = W / H;      // anderes Seitenverhältnis: Kamera neu berechnen, sonst wird das Bild verzerrt
      if (st.cam) { st.cam = false; tr.cam = camera(v, c, aspect(st), { plumb: s.plumb, dof: s.dof ? s.dof / 1000 : 0, focus: st.focus }); tr.inside = tr.indoor(tr.cam.eye); if (key !== size) { tr.size([W, H]); size = key; } else tr.reset(); shown = 0; st.t0 = performance.now(); }
      else if (key !== size) { tr.size([W, H]); size = key; shown = 0; st.t0 = performance.now(); }
      if (st.meter && !moving) { st.meter = false; const e0 = tr.exp; await tr.meter(); st.t0 = performance.now(); shown = 0; if (S !== st) return; }
      else if (tr.exp === undefined) await tr.meter();
      if (tr.n < 1500) { const n = await tr.step(moving ? 40 : 22); if (S !== st) return; const now = performance.now(); if (n > shown && (moving || n < 5 || now - tShow > Math.min(1500, 160 + n * 4)) || st.tone) { if (n) { tr.show(tone(s)); shown = n; tShow = now; st.tone = false; } } $('rs').textContent = moving ? 'Vorschau' : `Vorschau ${tr.n} von 1500`; }
      else { if (st.tone) { st.tone = false; tr.show(tone(s)); } else await new Promise(r => setTimeout(r, 60)); }
      if (moving) { const dt = tr.cost * W * H; st.lo = Math.max(.12, Math.min(.75, (st.lo || .4) * Math.min(1.15, Math.max(.8, Math.sqrt(38 / Math.max(6, dt)))))); }
      await new Promise(r => { const t = setTimeout(r, 70); requestAnimationFrame(() => { clearTimeout(t); r(); }); });      // nicht nur auf den Bildschirm warten: verdeckte Fenster bekommen kaum noch Bilder
    } catch (x) { if (S !== st) return; console.error(x); note(x.message || String(x), true); st.live = false; }
  }
}
const tone = s => ({ ev: s.ev, contrast: s.contrast, warm: s.warm, sat: s.sat, vignette: s.vignette, curve: s.curve, alpha: s.alpha });

// --- Endgültiges Bild. Große Bilder in Kacheln, damit auch ein Handy 4K schafft ---
async function finalRender(st, view, name) {
  const { tr, s, c } = st, a = aspect(st), long = s.out, W = Math.round(a >= 1 ? long : long * a), H = Math.round(a >= 1 ? long / a : long), out = document.createElement('canvas'); out.width = W; out.height = H; const x = out.getContext('2d'); if (!x) throw Error('Zu wenig Speicher für diese Bildgröße.');
  const run = st.run = { stop: !!st.run?.stop, t0: performance.now() }, lim = phone() ? 1.1e6 : 2.6e6, M = 24, tiles = []; if (W * H <= lim) tiles.push([0, 0, W, H]); else { const nx = Math.ceil(W / (phone() ? 720 : 1280)), ny = Math.ceil(H / (phone() ? 720 : 1024)); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const X = Math.round(W * i / nx), Y = Math.round(H * j / ny); tiles.push([X, Y, Math.round(W * (i + 1) / nx) - X, Math.round(H * (j + 1) / ny) - Y]); } tiles.sort((p, q) => Math.hypot(p[0] + p[2] / 2 - W / 2, p[1] + p[3] / 2 - H / 2) - Math.hypot(q[0] + q[2] / 2 - W / 2, q[1] + q[3] / 2 - H / 2)); }
  const big = $('ro'); big.replaceChildren(out); out.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain'; if (tiles.length > 1) { x.filter = 'none'; try { x.drawImage(tr.cv, 0, 0, W, H); } catch { } } big.hidden = false; let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch { }
  try {
    tr.cam = camera(view, c, W / H, { plumb: s.plumb, dof: s.dof ? s.dof / 1000 : 0, focus: st.focus }); tr.inside = tr.indoor(tr.cam.eye); if (view !== st.v) { tr.size([Math.round(480 * Math.min(1, a)), Math.round(480 / Math.max(1, a))]); await tr.meter(); } let done = 0; const all = tiles.length * s.spp;
    for (const [X, Y, w, hh] of tiles) {
      const m = tiles.length > 1 ? M : 0, x0 = Math.max(0, X - m), y0 = Math.max(0, Y - m), x1 = Math.min(W, X + w + m), y1 = Math.min(H, Y + hh + m); tr.size([W, H], x0, y0, x1 - x0, y1 - y0); let last = performance.now(), gap = 900; const put = () => { tr.show(tone(s), [X - x0, Y - y0, w, hh]); x.clearRect(X, H - Y - hh, w, hh); x.drawImage(tr.cv, X, H - Y - hh); };
      while (tr.n < s.spp) {
        await tr.step(phone() ? 45 : 60); if (S !== st || run.stop) throw 'stop'; const now = performance.now(), f = (done + tr.n + tr.cy / tr.h) / all, el = (now - run.t0) / 1000, rest = el / f - el; if (tr.n && now - last > gap) { put(); last = performance.now(); gap = Math.min(4000, Math.max(900, (last - now) * 25)); }      // Zwischenstand zeigen, aber nie mehr als etwa 4 % der Zeit dafür aufwenden if (now - (run.u || 0) > 200) { run.u = now; progress(f, `${name ? name + ': ' : ''}${Math.floor(f * 100)} %, noch ${el < 2 ? '…' : rest > 90 ? 'etwa ' + Math.round(rest / 60) + ' min' : Math.ceil(rest) + ' s'}`); }
        await new Promise(r => setTimeout(r, 0));
      }
      put(); done += s.spp;
    }
    const type = s.alpha || s.png ? 'image/png' : 'image/jpeg', blob = await new Promise(r => out.toBlob(r, type, .95)); if (!blob) throw Error('Das Bild ist für den Speicher dieses Geräts zu groß. Bitte eine kleinere Größe wählen.'); const n = st.res.length + 1, nm = `${c.D.name.replace(/\.3dm$/i, '')} ${name || 'Rendering ' + n}.${type === 'image/png' ? 'png' : 'jpg'}`.replace(/[\\/:*?"<>|]/g, '-'), r = { name: nm, blob, url: URL.createObjectURL(blob), W, H, sec: (performance.now() - run.t0) / 1000 }; st.res.push(r); return r;
  } catch (e) { if (e === 'stop') return null; throw e; } finally { st.run = null; lock?.release?.().catch(() => { }); progress(null); if (S === st) { st.cam = true; st.meter = view !== st.v; } }
}
function progress(f, t) { $('rb').hidden = f === null; if (f !== null) { $('rb').value = f; $('rs').textContent = t; } else $('rs').textContent = ''; }
async function start(views) {
  const st = S; if (!st || st.run || !st.tr || st.tr.exp === undefined) return; st.live = false; st.run = { stop: false }; draw(); while (S === st && !st.parked) await new Promise(r => setTimeout(r, 30));      // warten, bis die Vorschau die Grafikkarte freigegeben hat
  if (S !== st) return; progress(0, 'Wird gestartet …'); let last = null;      // run sofort setzen, damit „Abbrechen“ erscheint
  try { for (const [v, n] of views) { last = await finalRender(st, v, n); if (!last || S !== st) break; } } catch (x) { console.error(x); note(x.message || String(x), true); }
  st.run = null; if (S !== st) return; if (last) { st.show = last; st.tab = 'ausgabe'; st.c.log(`Rendering fertig: ${last.W} × ${last.H} Punkte in ${last.sec > 90 ? Math.round(last.sec / 60) + ' min' : Math.round(last.sec) + ' s'}.`); } else { $('ro').hidden = true; st.live = true; } draw();
}
const back = () => { S.show = null; $('ro').hidden = true; S.live = true; S.cam = true; draw(); };

// --- Oberfläche --------------------------------------------------------------
const TABS = { licht: 'Licht', kamera: 'Kamera', material: 'Material', stil: 'Stil', ausgabe: 'Ausgabe' };
function build() {
  const { h } = S.c; $('rw').replaceChildren(
    h('header', { id: 'rh' }, h('b', {}, 'Rendern'), h('span', { id: 'rs', role: 'status' }), h('progress', { id: 'rb', hidden: true, max: 1, value: 0 }), h('button', { id: 'rx', 'aria-label': 'Schließen', title: 'Zurück zum Modell', onclick: () => closeStudio() }, S.c.svg('<path d="M5 5l14 14M19 5L5 19"/>'))),
    h('div', { id: 'rv' }, h('div', { id: 'ro', hidden: true }), h('div', { id: 'rn', hidden: true })), h('aside', { id: 'rp' }, h('nav', { id: 'rt', role: 'tablist' }), h('div', { id: 'rd' }), h('div', { id: 'rf' })));
}
function draw() {
  if (!S) return; const st = S, { c, s, v } = st, { h } = c, set = (k, val, what = 'light') => { s[k] = val; c.dirty?.(); if (what === 'tone') st.tone = true; else if (what === 'cam') st.cam = true; else if (what === 'scene') st.scene = 'mat'; else if (what) st.light = true; };
  const sl = (t, k, a, b, step, f, what) => h('label', { class: 'sl' }, h('span', {}, t), h('output', {}, f(s[k])), h('input', { type: 'range', id: 'rs-' + k, min: a, max: b, step, value: s[k], oninput: e => { set(k, +e.target.value, what); e.target.previousSibling.textContent = f(s[k]); st.after?.(); } })), pc = x => Math.round(x * 100) + ' %', pm = x => (x > 0 ? '+' : '') + Math.round(x * 100);
  const seg = (k, o, what) => h('div', { class: 'seg' }, Object.entries(o).map(([a, t]) => h('button', { class: String(s[k]) === a ? 'on' : '', onclick: () => { set(k, typeof s[k] === 'number' ? +a : a, what); draw(); } }, t))), chk = (t, k, what) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'rc-' + k, checked: !!s[k], onchange: e => { set(k, e.target.checked, what); draw(); } }), t), sel = (t, k, o, what, num = false) => h('div', { class: 'row' }, h('label', { for: 'rq-' + k }, t), h('select', { id: 'rq-' + k, onchange: e => { set(k, num ? +e.target.value : e.target.value, what); draw(); } }, Object.entries(o).map(([a, n]) => h('option', { value: a, selected: String(s[k]) === a }, n))));
  const cam = () => { st.cam = true; }, P = {
    licht() {
      const info = h('p', { class: 'hint' }), tell = st.after = () => { const u = sunAt(s.place, s.date, s.hour, s.north); info.textContent = u.el > 0 ? `Sonne steht ${Math.round(u.el * 57.3)}° hoch im ${DIRS[Math.round(u.az / 45) % 8]}en.` : u.el > -.14 ? 'Dämmerung, die Sonne ist gerade unter dem Horizont.' : 'Nacht.'; const o = $('rs-hour')?.previousSibling; if (o) o.textContent = clock(s.hour) + ' Uhr'; }; setTimeout(tell);
      const find = (el, am) => { let best = 12, d = 9; for (let t = am ? 3 : 12; t <= (am ? 13 : 23.9); t += .05) { const q = Math.abs(sunAt(s.place, s.date, t, s.north).el * 57.3 - el); if (q < d) { d = q; best = t; } } return Math.round(best * 20) / 20; }, quick = (t, f) => h('button', { onclick: () => { set('hour', f()); draw(); } }, t);
      return [h('h3', {}, 'Himmel'), seg('sky', { 0: 'Klar', 1: 'Wolken', 2: 'Bedeckt', 3: 'Studio' }), s.sky === 1 && sl('Bewölkung', 'clouds', .1, 1, .05, pc), s.sky < 3 && [h('h3', {}, 'Sonne'), h('div', { class: 'quick' }, quick('Morgen', () => find(12, true)), quick('Mittag', () => 13), quick('Abendsonne', () => find(7)), quick('Blaue Stunde', () => find(-4)), quick('Nacht', () => 0)), sl('Uhrzeit', 'hour', 0, 23.95, .05, x => clock(x) + ' Uhr'), info, h('div', { class: 'row' }, h('label', { for: 'rs-date' }, 'Datum'), h('input', { type: 'date', id: 'rs-date', value: s.date, onchange: e => { if (e.target.value) { set('date', e.target.value); tell(); } } })), sel('Ort', 'place', Object.fromEntries(Object.entries(PLACES).map(([k, a]) => [k, a[0]]))), sl('Norden drehen', 'north', -180, 180, 5, x => x + '°'), sl('Dunst', 'haze', .3, 6, .1, x => x < 1.5 ? 'klar' : x < 3.5 ? 'diesig' : 'trüb')],
        sl('Weiche Schatten', 'soft', .27, 4, .05, x => x < .6 ? 'hart' : x < 2 ? 'weicher' : 'sehr weich'), h('h3', {}, 'Lampen im Modell'), st.tr?.lampN ? [seg('lamps', { auto: 'Automatisch', on: 'An', off: 'Aus' }), sl('Helligkeit', 'lm', 10, 400, 5, x => x + ' %')] : h('p', { class: 'hint' }, 'Gib einer Fläche das Material „Leuchte“, dann strahlt sie echtes Licht ab.'),
        h('h3', {}, 'Boden'), chk('Endlose Bodenfläche', 'ground'), s.ground && [h('div', { class: 'row' }, h('label', { for: 'rq-gm' }, 'Material'), h('select', { id: 'rq-gm', onchange: e => { s.groundMat = e.target.value; s.groundCol = e.target.value === 'farbe' ? '#e9e9e6' : undefined; st.scene = 'mat'; c.dirty?.(); } }, ['rasen', 'pflaster', 'asphalt', 'kies', 'erde', 'beton', 'wasser', 'farbe'].map(k => h('option', { value: k, selected: s.groundMat === k }, k === 'farbe' ? 'Weiß, matt' : MATS[k].name)))), sl('Höhe', 'groundZ', -3, 3, .05, x => (x > 0 ? '+' : '') + x.toFixed(2).replace('.', ',') + ' m')]];
    },
    kamera() {
      const mm = 12 / Math.tan(v.fov * Math.PI / 360), list = c.D.views || [];
      return [v.persp && [h('div', { class: 'seg' }, h('button', { class: st.look ? '' : 'on', onclick: () => { st.look = false; draw(); } }, 'Ums Modell drehen'), h('button', { class: st.look ? 'on' : '', onclick: () => { st.look = true; draw(); } }, 'Umsehen')), h('p', { class: 'hint' }, st.look ? 'Ziehen: Kopf drehen. Mausrad oder zwei Finger: vor und zurück gehen.' : 'Ziehen: drehen. Zwei Finger oder Umschalt: schieben. Mausrad: zoomen.'),
        h('label', { class: 'sl' }, h('span', {}, 'Brennweite'), h('output', {}, Math.round(mm) + ' mm'), h('input', { type: 'range', id: 'rs-mm', min: 14, max: 120, step: 1, value: Math.round(mm), oninput: e => { const f = 2 * Math.atan(12 / +e.target.value) * 180 / Math.PI, D = v.dist; v.fov = f; v.size = D * Math.tan(f * Math.PI / 360); e.target.previousSibling.textContent = e.target.value + ' mm'; cam(); } })), h('div', { class: 'quick' }, [['Innenraum', 18], ['Haus', 28], ['Natürlich', 45], ['Detail', 85]].map(([t, m]) => h('button', { onclick: () => { const D = v.dist; v.fov = 2 * Math.atan(12 / m) * 180 / Math.PI; v.size = D * Math.tan(v.fov * Math.PI / 360); cam(); draw(); } }, t))),
        chk('Senkrechte Linien bleiben gerade', 'plumb', 'cam'), sl('Unschärfe im Hintergrund', 'dof', 0, 60, 1, x => x ? x < 15 ? 'leicht' : x < 35 ? 'mittel' : 'stark' : 'aus', 'cam'), s.dof > 0 && h('p', { class: 'hint' }, 'Tippe im Bild auf die Stelle, die scharf sein soll.')], h('h3', {}, 'Gespeicherte Ansichten'), list.length ? h('div', { class: 'vlist' }, list.map((w, i) => h('div', {}, h('button', { class: 'nm', onclick: () => { Object.assign(v, w.v.clone(), { rect: v.rect }); cam(); draw(); } }, w.name), h('button', { class: 'x', 'aria-label': w.name + ' löschen', onclick: () => { list.splice(i, 1); c.dirty?.(); draw(); } }, '✕')))) : h('p', { class: 'hint' }, 'Noch keine. Sie werden mit der Datei gespeichert.'), h('div', { class: 'btns' }, h('button', { onclick: () => { saveView(c, v); draw(); } }, 'Diese Ansicht merken'))];
    },
    material() { return st.sel ? matPanel(c, { ids: [st.sel] }, ui => { if (!ui) { st.scene = 'mat'; } draw(); }) : [h('div', { class: 'tip' }, h('span', {}, h('b', {}, 'Tippe im Bild auf ein Bauteil. '), 'Dann kannst du hier sein Material ändern.')), h('p', { class: 'hint' }, 'Viele Materialien sind schon gesetzt: KatiCAD erkennt sie an den Namen deiner Ebenen.')]; },
    stil() {
      return [h('h3', {}, 'Darstellung'), h('div', { class: 'seg' }, h('button', { class: s.clay ? '' : 'on', onclick: () => { set('clay', false); draw(); } }, 'Fotorealistisch'), h('button', { class: s.clay ? 'on' : '', onclick: () => { set('clay', true); draw(); } }, 'Weißmodell')), h('h3', {}, 'Schnitt'), seg('cut', { '': 'Aus', z: 'Waagerecht', y: 'Längs', x: 'Quer' }), s.cut && [sl('Lage', 'cutAt', .01, .99, .005, x => { const a = s.cut === 'z' ? 2 : s.cut === 'x' ? 0 : 1, q = st.sc; return q ? ((q.lo[a] + (q.hi[a] - q.lo[a]) * x) + c.O[a] * c.uf() / 1000).toFixed(2).replace('.', ',') + ' m' : pc(x); }), h('p', { class: 'hint' }, 'Das Modell wird aufgeschnitten, Schnittflächen erscheinen dunkel.')],
        h('h3', {}, 'Bild'), sl('Helligkeit', 'ev', -3, 3, .05, x => (x > 0 ? '+' : '') + x.toFixed(1).replace('.', ',') + ' Blenden', 'tone'), sl('Kontrast', 'contrast', -1, 1, .05, pm, 'tone'), sl('Farbtemperatur', 'warm', -1, 1, .05, x => Math.abs(x) < .03 ? 'neutral' : x > 0 ? 'wärmer' : 'kühler', 'tone'), sl('Farbkraft', 'sat', -1, 1, .05, pm, 'tone'), sl('Randabdunklung', 'vignette', 0, 1, .05, pc, 'tone'), sel('Look', 'curve', { 0: 'Natürlich', 1: 'Kräftig (Film)', 2: 'Farbtreu' }, 'tone', true), h('div', { class: 'btns' }, h('button', { onclick: () => { for (const k of ['ev', 'contrast', 'warm', 'sat', 'vignette', 'curve']) s[k] = DEF[k]; st.tone = true; draw(); } }, 'Zurücksetzen'))];
    },
    ausgabe() {
      const a = st.box ? aspect(st) : 1.5, W = Math.round(a >= 1 ? s.out : s.out * a), H = Math.round(a >= 1 ? s.out / a : s.out), t = st.tr?.cost ? st.tr.cost * W * H * s.spp / 1000 : 0, list = c.D.views || [];
      return [sel('Format', 'ratio', RATIO, 'cam', true), sel('Größe', 'out', OUT, null, true), sel('Qualität', 'spp', QUAL, null, true), sel('Datei', 'png', { false: 'JPG (klein)', true: 'PNG (verlustfrei)' }, null), chk('Hintergrund durchsichtig (PNG)', 'alpha', 'tone'), h('p', { class: 'hint' }, `${W} × ${H} Bildpunkte${t ? `, auf diesem Gerät ungefähr ${t < 90 ? Math.max(1, Math.round(t)) + ' Sekunden' : Math.round(t / 60) + ' Minuten'}` : ''}.`), list.length > 1 && h('div', { class: 'btns' }, h('button', { onclick: () => start(list.map(w => [w.v, w.name])) }, `Alle ${list.length} Ansichten rendern`)), st.res.length > 0 && [h('h3', {}, 'Fertige Bilder'), h('div', { class: 'gal' }, st.res.map(r => h('button', { title: r.name, onclick: () => { st.live = false; st.show = r; showRes(r); draw(); } }, h('img', { src: r.url, alt: r.name }))))]];
    } };
  if (s.png === 'true') s.png = true; if (s.png === 'false') s.png = false;
  $('rt').replaceChildren(...Object.entries(TABS).map(([k, t]) => h('button', { role: 'tab', class: k === st.tab ? 'on' : '', 'aria-selected': String(k === st.tab), onclick: () => { const same = st.tab === k; st.tab = k; $('rw').classList.toggle('slim', phone() && same && !$('rw').classList.contains('slim')); draw(); } }, t)));
  const d = $('rd'), y = d.dataset.t === st.tab ? d.scrollTop : 0; st.after = null; d.dataset.t = st.tab; d.classList.toggle('off', !!st.run || !!st.show);
  d.replaceChildren(...kids(st.show ? [h('h3', {}, 'Rendering fertig'), h('p', { class: 'hint' }, `${st.show.W} × ${st.show.H} Bildpunkte, ${(st.show.blob.size / 1048576).toFixed(1).replace('.', ',')} MB`), st.res.length > 1 && h('div', { class: 'gal' }, st.res.map(r => h('button', { class: r === st.show ? 'on' : '', title: r.name, onclick: () => { st.show = r; showRes(r); draw(); } }, h('img', { src: r.url, alt: r.name }))))] : st.run ? [h('p', { class: 'hint' }, 'Das Bild wird gerechnet. Lass das Fenster so lange offen.')] : P[st.tab]()));
  d.classList.toggle('off', false); d.scrollTop = y;
  $('rf').replaceChildren(...kids(st.show ? [h('button', { onclick: back }, 'Weiter bearbeiten'), h('button', { class: 'go', onclick: async () => { const r = st.show; if (await c.saveFile(r.name, r.blob)) c.log(`„${r.name}“ gespeichert.`); } }, 'Bild speichern')] : st.run ? [h('button', { onclick: () => { st.run.stop = true; } }, 'Abbrechen')] : [h('button', { class: 'go', onclick: () => start([[v, '']]) }, 'Bild rendern')]));
}
const showRes = r => { const i = S.c.h('img', { src: r.url, alt: r.name }); $('ro').replaceChildren(i); $('ro').hidden = false; };
export function saveView(c, v, name) { const l = c.D.views ||= []; let n = l.length + 1; while (l.some(x => x.name === 'Ansicht ' + n)) n++; const w = v.clone(); l.push({ name: name || 'Ansicht ' + n, v: w }); c.dirty?.(); c.log(`„${l.at(-1).name}“ gemerkt.`); return l.at(-1); }

// --- Bedienung im Bild: drehen, schieben, zoomen, antippen ---
function events(cv) {
  const st = S, p = new Map(); let d = null; const { v, c } = st, go = () => { st.move = performance.now() + 260; st.cam = true; v.rect = { x: 0, y: 0, w: st.box[0], h: st.box[1] }; }, at = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const look = (dx, dy) => { const eye = V.mad(v.target, v.axes().d, v.dist), k = 2 * Math.tan(v.fov * Math.PI / 360) / st.box[1]; v.az += dx * k; v.el = Math.max(-1.5, Math.min(1.5, v.el + dy * k)); v.target = V.mad(eye, v.axes().d, -v.dist); }, walk = m => { const f = v.axes().d, q = Math.abs(v.el) < .9 ? V.norm([f[0], f[1], 0]) : f; v.target = V.mad(v.target, q, -m * 1000 / c.uf()); }, zoom = (f, x, y) => { if (st.look && v.persp) walk((1 - f) * Math.max(1.2, Math.min(6, v.dist * c.uf() / 1000 * .35))); else { v.rect = { x: 0, y: 0, w: st.box[0], h: st.box[1] }; v.zoom(f, x, y); } };
  cv.style.touchAction = 'none'; cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => { if (st.run || st.show) return; cv.setPointerCapture(e.pointerId); p.set(e.pointerId, at(e)); d = { x: e.clientX, y: e.clientY, b: e.button, m: false }; });
  cv.addEventListener('pointermove', e => {
    const o = p.get(e.pointerId); if (!o || !d) return; const q = at(e), dx = q[0] - o[0], dy = q[1] - o[1]; if (!d.m && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return; d.m = true;
    if (p.size === 2) { const [a, b] = [...p.values()], m0 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], l0 = Math.hypot(a[0] - b[0], a[1] - b[1]); p.set(e.pointerId, q); const [f, g] = [...p.values()], m1 = [(f[0] + g[0]) / 2, (f[1] + g[1]) / 2], l1 = Math.hypot(f[0] - g[0], f[1] - g[1]); v.rect = { x: 0, y: 0, w: st.box[0], h: st.box[1] }; v.pan(m1[0] - m0[0], m1[1] - m0[1]); if (l1 > 5) zoom(l0 / l1, ...m1); return go(); }
    p.set(e.pointerId, q); v.rect = { x: 0, y: 0, w: st.box[0], h: st.box[1] }; if (!v.persp || e.shiftKey || d.b === 1 || d.b === 2 && st.look) v.pan(dx, dy); else if (st.look) look(dx, dy); else v.orbit(dx, dy); go();
  });
  const up = e => { const had = p.delete(e.pointerId); if (had && d && !d.m && e.type === 'pointerup' && !p.size) tap(at(e)); if (!p.size) d = null; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); if (st.run || st.show) return; const [x, y] = at(e); zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 24 : 1))) * .0022), x, y); go(); }, { passive: false });
  const tap = ([x, y]) => {
    if (!st.sc || !st.tr.cam) return; const k = st.tr.cam, nx = x / st.box[0] * 2 - 1, ny = 1 - y / st.box[1] * 2; let o = k.eye, r; if (k.p[3]) { o = V.mad(V.mad(k.eye, k.right, nx * k.p[0]), k.up, ny * k.p[1]); r = k.fwd; } else r = V.norm(V.mad(V.mad(k.fwd, k.right, nx * k.p[0]), k.up, ny * k.p[1] + k.p[2]));
    const cut = st.tr.opt.cut; if (cut) { const a = V.dot(o, cut) - cut[3], b = V.dot(r, cut); if (a > 0) { if (b >= 0) return; o = V.mad(o, r, -a / b + 1e-4); } }
    const q = st.tr.cast(o, r, true), n = q && st.sc.names[q.inst]; if (q && st.s.dof) { const g = st.tr.cast(o, r) || q; st.focus = g.t * V.dot(r, k.fwd); st.cam = true; } if (!n || !c.D.ent.has(n.id)) return; if (st.tab === 'kamera' && st.s.dof) return; st.sel = n.id; st.tab = 'material'; $('rw').classList.remove('slim'); draw();
  };
}
addEventListener('keydown', e => {
  if (!S) return; e.stopImmediatePropagation(); if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.key !== 'Escape') return; if ($('dlg').open) return; if (e.key === 'Escape') { e.preventDefault(); S.show ? back() : closeStudio(); return; }
  const st = S, { v, c } = st, k = { ArrowUp: [0, 1], w: [0, 1], ArrowDown: [0, -1], s: [0, -1], ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0], q: [0, 0, -1], e: [0, 0, 1] }[e.key]; if (!k || !v.persp || st.run || st.show || e.ctrlKey || e.metaKey) return; e.preventDefault();      // laufen wie im Spiel: Pfeiltasten oder WASD, Q/E runter und hoch
  const { d, right } = v.axes(), f = V.norm([-d[0], -d[1], 0]), m = .25 * 1000 / c.uf() * (e.shiftKey ? 4 : 1); v.target = V.add(V.mad(V.mad(v.target, right, k[0] * m), f, k[1] * m), [0, 0, (k[2] || 0) * m]); st.move = performance.now() + 260; st.cam = true;
}, true);
// Zurück-Taste (Android) und Wechsel der Datei
export const studioBack = () => { if (!S) return false; if (S.show) back(); else closeStudio(); return true; };
export const studioChanged = () => { if (S) { S.scene = 'mat'; draw(); } };
export { MATS, KEY, parse as parseMat };
