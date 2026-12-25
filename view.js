// ============================================================================
// view.js – Ansichtsfenster: Kameras, Raster, Zeichnen mit WebGL (three.js).
//
// Trick für die vier Ansichten: Es gibt nur EINE WebGL-Fläche. Sie wird viermal
// hintereinander bemalt, jedes Mal in einem anderen Viertel ("Scissor") und mit
// einer anderen Kamera. Das ist viel sparsamer als vier getrennte Flächen.
// ============================================================================
import * as T from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { V } from './geo.js';

export const MODES = { wire: 'Drahtmodell', shade: 'Schattiert', render: 'Gerendert', ghost: 'Geistmodus', xray: 'Röntgen', tech: 'Technisch', arctic: 'Arktisch' };

// Jede Ansicht hat eine Konstruktionsebene (KEbene): Ursprung o, Achsen x, y, z
const PLANE = {
  top: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, bottom: { x: [1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] },
  front: { x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, back: { x: [-1, 0, 0], y: [0, 0, 1], z: [0, 1, 0] },
  right: { x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] }, left: { x: [0, -1, 0], y: [0, 0, 1], z: [-1, 0, 0] }, persp: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } };
export const VNAMES = { persp: 'Perspektive', top: 'Oben', bottom: 'Unten', front: 'Vorne', back: 'Hinten', right: 'Rechts', left: 'Links' };

export class Viewport {
  constructor(type, mode) { this.mode = mode; this.rect = { x: 0, y: 0, w: 10, h: 10 }; this.target = [0, 0, 0]; this.size = 100; this.az = -Math.PI / 3.2; this.el = 0.5; this.fov = 30; this.setType(type); }
  // Kopie, z. B. zum Drucken, ohne das Original zu verstellen
  clone() { const v = new Viewport(this.type, this.mode); Object.assign(v, { name: this.name, pl: this.pl, view: this.view, target: this.target.slice(), size: this.size, az: this.az, el: this.el, fov: this.fov, rect: { ...this.rect } }); return v; }
  // Freie Blickrichtung (für Details aus fremden Dateien): passt sie zu einer Standardansicht, nehmen wir deren Namen
  setPlane(x, y, z) { const t = Object.keys(PLANE).find(k => k !== 'persp' && V.dot(PLANE[k].x, x) > .9999 && V.dot(PLANE[k].y, y) > .9999) || 'top'; this.setType(t); if (V.dot(PLANE[t].x, x) < .9999 || V.dot(PLANE[t].y, y) < .9999) { this.name = 'Ansicht'; this.view = { x, y, z }; } }
  setType(t) { this.type = t; this.name = VNAMES[t]; this.pl = { o: [0, 0, 0], ...PLANE[t] }; this.view = { ...PLANE[t] }; /* view = Blickachsen, pl = KEbene (die kann man verstellen) */ this.persp = t === 'persp'; this.cam = this.persp ? new T.PerspectiveCamera(30, 1, 1, 1000) : new T.OrthographicCamera(); this.cam.matrixAutoUpdate = false; }
  // Blickrichtung (vom Ziel zur Kamera) und "oben" der Kamera
  axes() {
    if (!this.persp) return { d: this.view.z, up: this.view.y, right: this.view.x };
    const c = Math.cos(this.el), d = [Math.cos(this.az) * c, Math.sin(this.az) * c, Math.sin(this.el)], right = [-Math.sin(this.az), Math.cos(this.az), 0];
    return { d, right, up: V.cross(d, right) };
  }
  get dist() { return this.size / Math.tan(this.fov / 2 * Math.PI / 180); }      // size = halbe Bildhöhe in Modelleinheiten am Ziel
  // O = Verschiebung des Nullpunkts (siehe app.js), diag = Größe des Modells
  // crop = { x, y, w, h }: nur diesen Teil des Rechtecks zeichnen (nötig, wenn ein Detail größer als der Bildschirm ist)
  update(O, diag, crop) {
    if (this.page) O = [0, 0, 0];
    const { d, up, right } = this.axes(), c = this.cam, asp = this.rect.w / this.rect.h, far = Math.max(diag * 3, this.size * 20);
    const D = this.persp ? this.dist : far, pos = V.sub(V.mad(this.target, d, D), O); this.eye = V.mad(this.target, d, D);
    c.matrix.makeBasis(new T.Vector3(...right), new T.Vector3(...up), new T.Vector3(...d)).setPosition(...pos);
    if (this.persp) { c.fov = this.fov; c.aspect = asp; c.near = Math.max(D / 200, (D - diag * 1.5) / 4); c.far = D + far; } else { c.left = -this.size * asp; c.right = this.size * asp; c.top = this.size; c.bottom = -this.size; c.near = 0; c.far = 2 * far; }
    c.updateProjectionMatrix(); c.matrixWorld.copy(c.matrix); c.matrixWorldInverse.copy(c.matrix).invert(); c.matrixWorldNeedsUpdate = false;
    this.m = new T.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements; this.O = O;
    if (crop) { const r = this.rect, sx = r.w / crop.w, sy = r.h / crop.h, k = new T.Matrix4().set(sx, 0, 0, sx * (1 - 2 * (crop.x - r.x + crop.w / 2) / r.w), 0, sy, 0, -sy * (1 - 2 * (crop.y - r.y + crop.h / 2) / r.h), 0, 0, 1, 0, 0, 0, 0, 1); c.projectionMatrix.premultiply(k); c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); }
  }
  // Modellpunkt -> Bildschirm. Ergebnis [x, y, Tiefe in Modelleinheiten] oder null, wenn er hinter der Kamera liegt.
  toScreen(p) { const O = this.O; return this.proj(p[0] - O[0], p[1] - O[1], p[2] - O[2]); }
  proj(x, y, z) {
    const m = this.m, w = m[3] * x + m[7] * y + m[11] * z + m[15]; if (w <= 1e-9) return null;
    return [this.rect.x + ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) * this.rect.w / 2, this.rect.y + (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * this.rect.h / 2, this.persp ? w : ((m[2] * x + m[6] * y + m[10] * z + m[14]) + 1) / 2 * this.cam.far];
  }
  // Bildschirmpunkt -> Sehstrahl { o: Startpunkt, d: Richtung }
  ray(sx, sy) {
    const { d, up, right } = this.axes(), nx = ((sx - this.rect.x) / this.rect.w * 2 - 1) * this.size * this.rect.w / this.rect.h, ny = (1 - (sy - this.rect.y) / this.rect.h * 2) * this.size;
    const on = V.mad(V.mad(this.target, right, nx), up, ny);
    return this.persp ? { o: this.eye, d: V.norm(V.sub(on, this.eye)) } : { o: V.mad(on, d, this.size * 10), d: V.mul(d, -1) };
  }
  hitPlane(sx, sy, o, n) { const r = this.ray(sx, sy), k = V.dot(r.d, n); if (Math.abs(k) < 1e-4) return null; const t = V.dot(V.sub(o, r.o), n) / k; return this.persp && t < 0 ? null : V.mad(r.o, r.d, t); }
  // Wie viele Modelleinheiten sind ein Pixel an der Stelle p?
  pxAt(p) { const k = 2 * this.size / this.rect.h; return this.persp ? k * Math.max(1e-6, V.dot(V.sub(this.eye, p), this.axes().d) / this.dist) : k; }
  pan(dx, dy) { const { up, right } = this.axes(), k = 2 * this.size / this.rect.h; this.target = V.mad(V.mad(this.target, right, -dx * k), up, dy * k); }
  orbit(dx, dy) { this.az -= dx * 0.008; this.el = Math.max(-1.55, Math.min(1.55, this.el + dy * 0.008)); }
  zoom(f, sx, sy) {                                   // auf die Mausposition zoomen
    const { d } = this.axes(), a = this.hitPlane(sx, sy, this.target, d); this.size = Math.max(1e-6, this.size * f); if (!a) return;
    this.target = V.add(a, V.mul(V.sub(this.target, a), f));
  }
  fit(bb) {                                           // "Zoom Grenzen": Begrenzungsbox bildfüllend zeigen
    const c = V.mid(bb[0], bb[1]), { up, right } = this.axes(); let w = 0, h = 0;
    for (let i = 0; i < 8; i++) { const q = V.sub([bb[i & 1][0], bb[i >> 1 & 1][1], bb[i >> 2 & 1][2]], c); w = Math.max(w, Math.abs(V.dot(q, right))); h = Math.max(h, Math.abs(V.dot(q, up))); }
    this.target = c; this.size = Math.max(h, w * this.rect.h / this.rect.w, 1e-3) * (this.persp ? 1.22 : 1.12);
  }
}

// --- Szene ------------------------------------------------------------------
export class Stage {
  constructor(canvas) {
    this.r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true }); this.r.setPixelRatio(Math.min(2, devicePixelRatio)); this.r.autoClear = false;
    this.scene = new T.Scene(); this.head = new T.DirectionalLight(0xffffff, 2.1); this.amb = new T.HemisphereLight(0xffffff, 0x8a8f96, 1.25); this.scene.add(this.head, this.head.target, this.amb);
    this.objs = new T.Group(); this.lines = new T.Group(); this.prev = new T.Group(); this.prev.matrixAutoUpdate = false; this.scene.add(this.objs, this.lines, this.prev);
    this.grid = new T.Group(); this.grid.matrixAutoUpdate = false; this.scene.add(this.grid); this.mats = new Map();
  }
  resize(w, h) { this.w = w; this.h = h; this.r.setSize(w, h, false); }
  // Raster: 'n' Linien nach jeder Seite, jede fünfte kräftiger, Achsen rot und grün
  setGrid(step, dark, n = 70) {
    this.step = step; this.grid.children.forEach(c => c.geometry.dispose()); this.grid.clear(); const a = [], b = [], L = n * step;
    for (let i = -n; i <= n; i++) if (i) { const t = i % 5 ? a : b, k = i * step; t.push(k, -L, 0, k, L, 0, -L, k, 0, L, k, 0); }
    const mk = (p, c) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); const l = new T.LineSegments(g, new T.LineBasicMaterial({ color: c, depthWrite: false })); l.renderOrder = -1; l.frustumCulled = false; this.grid.add(l); return l; };
    mk(a, dark ? 0x565a60 : 0x9aa0a8); mk(b, dark ? 0x686d74 : 0x868c94);
    this.ax = [mk([-L, 0, 0, L, 0, 0], 0xb5403c), mk([0, -L, 0, 0, L, 0], 0x3f8f45)]; this.gridL = L;
  }
  mat(key, make) { let m = this.mats.get(key); if (!m) this.mats.set(key, m = make()); return m; }
  // Material je nach Anzeigemodus
  meshMat(mode, o, opt) {
    if (mode === 'tech' || o.hatch) { const k = o.sel ? 0xffe14a : o.hatch ? o.col : opt.bg; return this.mat('b' + k, () => new T.MeshBasicMaterial({ color: k, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })); }
    const c = o.sel ? 0xffe14a : mode === 'arctic' ? 0xf4f4f2 : mode === 'render' ? o.rcol : o.col, op = mode === 'ghost' ? .42 : mode === 'xray' ? .22 : o.alpha ?? 1;
    return this.mat([mode === 'render' ? 'r' : 's', c, op, o.flat].join(), () => new T.MeshStandardMaterial({ color: c, roughness: mode === 'render' ? .55 : .85, metalness: 0, side: T.DoubleSide, transparent: op < 1, opacity: op, depthWrite: op === 1, flatShading: !!o.flat, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  }
  // Fasst alle Linien einer Art zu EINEM Paket zusammen: tausende Kurven = ein Zeichenbefehl
  batch(pos, col, width, opt = {}) {
    if (pos.length > 1.2e6) {                          // sehr viele Segmente: einfache 1-Pixel-Linien, die schafft auch ein Handy
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); if (col) g.setAttribute('color', new T.BufferAttribute(col, 3));
      const l = new T.LineSegments(g, new T.LineBasicMaterial({ vertexColors: !!col, color: opt.color ?? 0xffffff })); l.frustumCulled = false; return l;
    }
    const g = new LineSegmentsGeometry(); g.setPositions(pos); if (col) g.setColors(col);
    const l = new LineSegments2(g, new LineMaterial({ vertexColors: !!col, color: opt.color ?? 0xffffff, linewidth: width, transparent: !!opt.opacity, opacity: opt.opacity ?? 1, depthTest: opt.depthTest ?? true })); l.frustumCulled = false; return l;
  }
  points(pos, col, size) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3)); const p = new T.Points(g, new T.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true })); p.frustumCulled = false; return p; }
  free(group) { group.traverse(o => { if (o.isLine || o.isPoints || o.isLineSegments2) { o.geometry.dispose(); o.material.dispose(); } }); group.clear(); }
  render(vps, O, diag, opt) {
    const r = this.r; r.setScissorTest(true);
    for (const v of vps) {
      // Bei Details zählt nur der Teil, der im Fenster und auf dem Bildschirm liegt
      const q0 = v.rect, X = Math.max(0, q0.x), Y = Math.max(0, q0.y), crop = v.detail ? { x: X, y: Y, w: Math.min(this.w, q0.x + q0.w) - X, h: Math.min(this.h, q0.y + q0.h) - Y } : null; if (crop && (crop.w < 1 || crop.h < 1)) continue;
      const { x, y, w, h } = crop || q0; v.update(O, diag, crop); r.setViewport(x, this.h - y - h, w, h); r.setScissor(x, this.h - y - h, w, h); r.setClearColor(opt.bg, 1); r.clear();
      const { d, up, right } = v.axes(), l = V.add(V.add(d, V.mul(up, .35)), V.mul(right, -.3)); this.head.position.set(...l); this.head.target.position.set(0, 0, 0); this.head.updateMatrixWorld(); this.head.target.updateMatrixWorld();
      // Raster auf die KEbene dieser Ansicht legen; bei weit entfernten Koordinaten in die Nähe des Modells rücken
      const p = v.pl, q = V.sub(O, p.o), s = this.step * 5, far = V.len(O) > 0, gx = far ? Math.round(V.dot(q, p.x) / s) * s : 0, gy = far ? Math.round(V.dot(q, p.y) / s) * s : 0, o = V.sub(V.mad(V.mad(V.mad(p.o, p.x, gx), p.y, gy), p.z, far && !v.persp ? V.dot(q, p.z) : 0), O);
      this.grid.visible = opt.grid && !v.detail; this.ax.forEach(a => a.visible = !far); this.grid.matrix.makeBasis(new T.Vector3(...p.x), new T.Vector3(...p.y), new T.Vector3(...p.z)).setPosition(...o); this.grid.matrixWorldNeedsUpdate = true;
      const wire = v.mode === 'wire';
      for (const g of [this.objs, this.prev]) for (const m of g.children) if (m.isMesh && !m.isLineSegments2) { m.visible = !wire || !!m.userData.hatch; if (m.visible) m.material = this.meshMat(v.mode, m.userData, opt); }
      for (const m of this.lines.children) { const k = m.userData.k; m.visible = k === 'sil' ? m.userData.v === v && v.mode === 'tech' : k === 'edgeWire' ? wire : k === 'edgeDark' ? !wire && v.mode !== 'render' && v.mode !== 'arctic' && (opt.edges || v.mode === 'tech') : k === 'iso' ? (wire || v.mode === 'shade') && opt.iso : true; }
      r.render(this.scene, v.cam);
    }
  }
  // Eine Fläche einfarbig füllen (graue Umgebung und weißes Papier beim Layout)
  fill(x, y, w, h, color) { const r = this.r, X = Math.max(0, x), Y = Math.max(0, y), W = Math.min(this.w, x + w) - X, H = Math.min(this.h, y + h) - Y; if (W < 1 || H < 1) return; r.setScissorTest(true); r.setScissor(X, this.h - Y - H, W, H); r.setClearColor(color, 1); r.clear(); }
  // Hochauflösendes Bild einer Ansicht für Druck und "BildSpeichern". k = Faktor für die Linienstärke
  raster(v, w, h, O, diag, opt, k = 1) {
    const r = this.r, W = this.w, H = this.h, old = v.rect, det = v.detail, mats = this.lines.children.filter(l => l.isLineSegments2); mats.forEach(l => l.material.linewidth *= k);
    r.setPixelRatio(1); this.resize(w, h); v.rect = { x: 0, y: 0, w, h }; v.detail = false; this.render([v], O, diag, opt);
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(r.domElement, 0, 0);
    mats.forEach(l => l.material.linewidth /= k); v.rect = old; v.detail = det; r.setPixelRatio(Math.min(2, devicePixelRatio)); this.resize(W, H); return c;
  }
}
export { T };
