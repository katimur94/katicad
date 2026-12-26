// ============================================================================
// view.js – Ansichtsfenster: Kameras, Raster, Zeichnen mit WebGL (three.js).
//
// Trick für die vier Ansichten: Es gibt nur EINE WebGL-Fläche. Sie wird viermal
// hintereinander bemalt, jedes Mal in einem anderen Viertel ("Scissor") und mit
// einer anderen Kamera. Das ist viel sparsamer als vier getrennte Flächen.
// ============================================================================
import { GLSL, NOISE, noiseData } from './material.js';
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

// Material für die Ansicht "Gerendert": three.js rechnet Licht und Schatten, unsere Muster (material.js) liefern Farbe, Glanz und Relief
const patMemo = new WeakMap(), patUni = { unit: { value: 1 }, noise: { value: null } };
function patMat(q, env) {
  let m = patMemo.get(q); if (m) return m; const gl = q.kind === 2 || q.kind === 3; m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: q.rough, metalness: q.kind === 1 ? 1 : 0, side: T.DoubleSide, transparent: gl, opacity: q.kind === 2 ? .22 : q.kind === 3 ? .6 : 1, depthWrite: !gl, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, envMap: env, envMapIntensity: q.kind === 1 ? 1.1 : gl ? .9 : .35 }); if (q.kind === 4) { m.emissive = new T.Color(...q.a); m.emissiveIntensity = .9; }
  const v4 = (a, w) => ({ value: new T.Vector4(...a, w) }), u = { kA: v4(q.a, q.pat), kB: v4(q.b, q.scale), kD: v4(q.dir, q.rnd), kC: { value: new T.Vector4(...q.cyl) }, kX: { value: q.bump }, kU: patUni.unit, kN: patUni.noise }; if (!patUni.noise.value) { const t = patUni.noise.value = new T.Data3DTexture(noiseData(), NOISE, NOISE, NOISE); t.format = T.RedFormat; t.unpackAlignment = 1; t.minFilter = t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping; t.needsUpdate = true; }
  m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vKp; uniform float kU;').replace('#include <project_vertex>', '#include <project_vertex>\nvKp=(modelMatrix*vec4(transformed,1.)).xyz*kU;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vKp; uniform vec4 kA,kB,kC,kD; uniform float kX;\n' + GLSL).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ vec3 nw=inverseTransformDirection(normal,viewMatrix),kc; float kr=roughnessFactor; ksurf(int(kA.w),vKp,kD.xyz,kC,kB.w,kA.rgb,kB.rgb,kX,kD.w,length(fwidth(vKp))*.8,3,nw,kc,kr); diffuseColor.rgb=kc; roughnessFactor=kr; normal=normalize((viewMatrix*vec4(nw,0.)).xyz); }'); };
  m.customProgramCacheKey = () => 'kati'; patMemo.set(q, m); return m;
}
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
    // Perspektive: Vorne liegende Ecken wirken größer. Darum die acht Ecken wirklich projizieren und nachstellen.
    if (this.persp) for (let n = 0; n < 5; n++) {
      const { d } = this.axes(), D = this.dist, eye = V.mad(this.target, d, D), k = this.size / D, asp = this.rect.w / this.rect.h; let a = [1e9, 1e9], b = [-1e9, -1e9], ok = true;
      for (let i = 0; i < 8; i++) { const q = V.sub([bb[i & 1][0], bb[i >> 1 & 1][1], bb[i >> 2 & 1][2]], eye), z = -V.dot(q, d); if (z < D * .02) { ok = false; break; } const x = V.dot(q, right) / z / k, y = V.dot(q, up) / z / k; a = [Math.min(a[0], x), Math.min(a[1], y)]; b = [Math.max(b[0], x), Math.max(b[1], y)]; }
      if (!ok) { this.size *= 1.4; continue; } this.target = V.mad(V.mad(this.target, right, (a[0] + b[0]) / 2 * this.size), up, (a[1] + b[1]) / 2 * this.size); this.size *= Math.max((b[1] - a[1]) / 2, (b[0] - a[0]) / 2 / asp) * 1.07;
    }
  }
}

// --- Szene ------------------------------------------------------------------
// Kanten ausblenden, wenn sie zu eng liegen: Ein Dach aus 240 Ziegelreihen wäre von weitem
// nur noch ein schwarzer Fleck. Jede Linie kennt deshalb die Größe ihres Bauteils (fade).
// Der Grafikchip rechnet aus, wie viele Pixel das gerade sind, und zeichnet sie passend blass.
const fadeUni = { thr: { value: 1.3 }, floor: { value: 0 } };
const FADE = `float pxu = resolutionY * projectionMatrix[1][1] / (2.0 * max(1e-6, FW)); vFade = mix(fadeFloor, 1.0, smoothstep(2.2 * fadeThr, 11.0 * fadeThr, fade * pxu));`;
function withFade(m, res, thin) {
  m.onBeforeCompile = q => {
    Object.assign(q.uniforms, { resolutionY: res, fadeThr: fadeUni.thr, fadeFloor: fadeUni.floor }); const head = 'attribute float fade; uniform float resolutionY, fadeThr, fadeFloor; varying float vFade;\n';
    q.vertexShader = head + (thin ? q.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + FADE.replace('FW', 'gl_Position.w')) : q.vertexShader.replace('// clip space', FADE.replace('FW', '(projectionMatrix * start).w') + '\n// clip space'));
    q.fragmentShader = 'varying float vFade;\n' + (thin ? q.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'if (vFade < .02) discard; vec4 diffuseColor = vec4( diffuse, opacity * vFade );') : q.fragmentShader.replace('float alpha = opacity;', 'if (vFade < .02) discard; float alpha = opacity * vFade;'));
  }; m.customProgramCacheKey = () => 'fade' + thin; return m;
}
export class Stage {
  constructor(canvas) {
    this.r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true }); this.r.setPixelRatio(Math.min(2, devicePixelRatio)); this.r.autoClear = false; this.r.shadowMap.enabled = true; this.r.shadowMap.type = T.PCFSoftShadowMap; this.r.shadowMap.autoUpdate = false; this.resY = { value: 800 };
    // Drei Lichter wie im Fotostudio: weiches Himmelslicht, ein Licht neben der Kamera, eine feste Sonne
    this.scene = new T.Scene(); this.head = new T.DirectionalLight(0xffffff, 1); this.sun = new T.DirectionalLight(0xfff4e2, 1); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.radius = 3; this.amb = new T.HemisphereLight(0xffffff, 0x9aa0a8, 1); this.scene.add(this.head, this.head.target, this.sun, this.sun.target, this.amb);
    this.objs = new T.Group(); this.lines = new T.Group(); this.prev = new T.Group(); this.prev.matrixAutoUpdate = false; this.scene.add(this.objs, this.lines, this.prev);
    this.floor = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShadowMaterial({ opacity: .2 })); this.floor.receiveShadow = true; this.floor.visible = false; this.scene.add(this.floor);
    this.grid = new T.Group(); this.grid.matrixAutoUpdate = false; this.scene.add(this.grid); this.mats = new Map();
    // Farbverlauf als Hintergrund der Perspektive: ein Rechteck, das immer das ganze Fenster füllt
    this.sky = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { a: { value: new T.Color() }, b: { value: new T.Color() } }, vertexShader: 'varying float y; void main(){ y = position.y * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'uniform vec3 a, b; varying float y; void main(){ gl_FragColor = vec4(mix(b, a, smoothstep(0., 1., y)), 1.); }' })); this.sky.frustumCulled = false; this.skyS = new T.Scene(); this.skyS.add(this.sky);
  }
  resize(w, h) { this.w = w; this.h = h; this.r.setSize(w, h, false); }
  // Raster: 'n' Linien nach jeder Seite, jede fünfte kräftiger, Achsen rot und grün. Zum Rand hin läuft es weich aus.
  setGrid(step, dark, n = 70) {
    this.step = step; this.grid.children.forEach(c => { c.geometry.dispose(); c.material.dispose(); }); this.grid.clear(); const a = [], b = [], L = n * step;
    for (let i = -n; i <= n; i++) if (i) { const t = i % 5 ? a : b, k = i * step; t.push(k, -L, 0, k, L, 0, -L, k, 0, L, k, 0); }
    const mk = (p, c, o) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); const l = new T.LineSegments(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: { value: new T.Color(c).convertLinearToSRGB() }, o: { value: o }, L: { value: L } }, vertexShader: 'varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform vec3 c; uniform float o, L; varying vec2 p; void main(){ gl_FragColor = vec4(c, o * (1. - smoothstep(.45 * L, .98 * L, length(p)))); }' })); l.renderOrder = -1; l.frustumCulled = false; this.grid.add(l); return l; };
    const ink = dark ? 0xaab4c2 : 0x5c6b80; mk(a, ink, dark ? .09 : .13); mk(b, ink, dark ? .2 : .26);
    this.ax = [mk([-L, 0, 0, L, 0, 0], 0xd0433c, .75), mk([0, -L, 0, 0, L, 0], 0x3c9a4b, .75)]; this.gridL = L;
  }
  mat(key, make) { let m = this.mats.get(key); if (!m) this.mats.set(key, m = make()); return m; }
  // Material je nach Anzeigemodus
  // Kleine Kunstwelt (heller Himmel, dunkler Boden), die sich in Metall und Glas spiegelt
  env() { if (this._env) return this._env; const g = new T.PMREMGenerator(this.r), sc = new T.Scene(), m = new T.Mesh(new T.SphereGeometry(10, 32, 24), new T.ShaderMaterial({ side: T.BackSide, vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 d;void main(){vec3 n=normalize(d);vec3 c=mix(vec3(.95,.97,1.),vec3(.35,.55,.9),smoothstep(0.,.7,n.y));if(n.y<0.)c=mix(vec3(.6,.6,.56),vec3(.2,.2,.18),smoothstep(0.,-.3,n.y));gl_FragColor=vec4(c,1.);}' })); sc.add(m); this._env = g.fromScene(sc, .02).texture; g.dispose(); return this._env; }
  // Muster-Shader im Hintergrund vorbereiten (dauert auf Windows ein paar Sekunden). Bis dahin zeigen wir einfache Farben
  warm(q) {
    if (this.patWait) return; this.patWait = true; const g = new T.Group(), v = new T.PerspectiveCamera(), geo = new T.PlaneGeometry(1, 1); for (const k of [0, 2]) { const m = new T.Mesh(geo, patMat({ ...q, kind: k }, this.env())); m.receiveShadow = m.castShadow = true; g.add(m); }
    this.r.compileAsync(g, v, this.scene).catch(x => console.warn('Muster', x)).then(() => { this.patOk = true; geo.dispose(); this.onReady?.(); });
  }
  meshMat(mode, o, opt, mesh) {
    if (mode === 'render' && !o.hatch && !o.sel && o.key && this.matOf) { const q = this.matOf(mesh); if (q) { patUni.unit.value = this.unitM || 1; if (this.patOk) return patMat(q, this.env()); this.warm(q); } }
    if (mode === 'tech' || o.hatch) { const k = o.sel ? 0xffc53d : o.hatch ? o.col : opt.bg; return this.mat('b' + k, () => new T.MeshBasicMaterial({ color: k, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })); }
    const ren = mode === 'render', c = o.sel ? 0xffc53d : mode === 'arctic' ? 0xf6f6f4 : ren ? o.rcol : o.col, op = mode === 'ghost' ? .4 : mode === 'xray' ? .2 : mode === 'arctic' ? 1 : o.alpha ?? 1;
    return this.mat([ren ? 'r' : 's', c, op, o.flat].join(), () => new T.MeshStandardMaterial({ color: c, roughness: op < 1 ? .15 : ren ? .62 : .8, metalness: 0, side: T.DoubleSide, transparent: op < 1, opacity: op, depthWrite: op === 1, flatShading: !!o.flat, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  }
  // Fasst alle Linien einer Art zu EINEM Paket zusammen: tausende Kurven = ein Zeichenbefehl
  // fade = Bauteilgröße je Liniensegment (siehe oben), ohne Angabe wird nichts ausgeblendet
  batch(pos, col, width, opt = {}) {
    const fade = opt.fade;
    if (pos.length > 1.2e6) {                          // sehr viele Segmente: einfache 1-Pixel-Linien, die schafft auch ein Handy
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); if (col) g.setAttribute('color', new T.BufferAttribute(col, 3)); if (fade) { const f = new Float32Array(pos.length / 3); for (let i = 0; i < f.length; i++) f[i] = fade[i >> 1]; g.setAttribute('fade', new T.BufferAttribute(f, 1)); }
      const m = new T.LineBasicMaterial({ vertexColors: !!col, color: opt.color ?? 0xffffff, transparent: !!fade || !!opt.opacity, opacity: opt.opacity ?? 1 }), l = new T.LineSegments(g, fade ? withFade(m, this.resY, true) : m); l.frustumCulled = false; return l;
    }
    const g = new LineSegmentsGeometry(); g.setPositions(pos); if (col) g.setColors(col); if (fade) g.setAttribute('fade', new T.InstancedBufferAttribute(fade, 1));
    const m = new LineMaterial({ vertexColors: !!col, color: opt.color ?? 0xffffff, linewidth: width, transparent: !!fade || !!opt.opacity, opacity: opt.opacity ?? 1, depthTest: opt.depthTest ?? true }), l = new LineSegments2(g, fade ? withFade(m, this.resY, false) : m); l.frustumCulled = false; return l;
  }
  points(pos, col, size) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3)); const p = new T.Points(g, new T.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true })); p.frustumCulled = false; return p; }
  free(group) { group.traverse(o => { if (o.isLine || o.isPoints || o.isLineSegments2) { o.geometry.dispose(); o.material.dispose(); } }); group.clear(); this.shadowOld = true; }
  // Schatten neu berechnen: Die Sonne "fotografiert" das Modell einmal von oben. Nur nötig, wenn sich etwas geändert hat.
  shade() {
    if (!this.shadowOld) return; this.shadowOld = false; const b = new T.Box3(), t = new T.Box3(); for (const m of this.objs.children) { if (m.userData.hatch) continue; m.geometry.boundingBox || m.geometry.computeBoundingBox(); b.union(t.copy(m.geometry.boundingBox)); } if (b.isEmpty()) return;
    const c = b.getCenter(new T.Vector3()), R = b.getSize(new T.Vector3()).length() / 2 || 1, k = this.sun.shadow.camera; const q = this.sunDir || [-.4, -.49, .76], z = Math.max(q[2], .22); this.sun.position.set(c.x + q[0] * R * 2.2, c.y + q[1] * R * 2.2, c.z + z * R * 2.2); this.sun.target.position.copy(c); this.sun.updateMatrixWorld(); this.sun.target.updateMatrixWorld();
    k.left = k.bottom = -R; k.right = k.top = R; k.near = R * .1; k.far = R * 4; k.updateProjectionMatrix(); this.sun.shadow.normalBias = R * .0011; this.sun.shadow.bias = -.0004; this.floor.scale.set(R * 8, R * 8, 1); this.floor.position.set(c.x, c.y, b.min.z - R * .002); this.floor.updateMatrixWorld(); this.r.shadowMap.needsUpdate = true;
  }
  render(vps, O, diag, opt) {
    const r = this.r; r.setScissorTest(true); this.resY.value = 0; const soft = v => v.mode === 'render' || v.mode === 'arctic'; if (vps.some(soft)) this.shade();
    for (const v of vps) {
      // Bei Details zählt nur der Teil, der im Fenster und auf dem Bildschirm liegt
      const q0 = v.rect, X = Math.max(0, q0.x), Y = Math.max(0, q0.y), crop = v.detail ? { x: X, y: Y, w: Math.min(this.w, q0.x + q0.w) - X, h: Math.min(this.h, q0.y + q0.h) - Y } : null; if (crop && (crop.w < 1 || crop.h < 1)) continue;
      const { x, y, w, h } = crop || q0; v.update(O, diag, crop); r.setViewport(x, this.h - y - h, w, h); r.setScissor(x, this.h - y - h, w, h); r.setClearColor(opt.bg, 1); r.clear(); this.resY.value = h; fadeUni.thr.value = 1.3 * (opt.k || 1);
      if (v.persp && opt.sky) { this.sky.material.uniforms.a.value.set(opt.sky[0]).convertLinearToSRGB(); this.sky.material.uniforms.b.value.set(opt.sky[1]).convertLinearToSRGB(); r.render(this.skyS, v.cam); }
      const { d, up, right } = v.axes(), l = V.add(V.add(d, V.mul(up, .45)), V.mul(right, -.4)), S = soft(v); this.head.position.set(...l); this.head.target.position.set(0, 0, 0); this.head.updateMatrixWorld(); this.head.target.updateMatrixWorld();
      this.head.intensity = S ? .55 : 1.55; this.sun.intensity = S ? 2.5 : .75; this.amb.intensity = v.mode === 'arctic' ? 1.7 : S ? 1.45 : 1.5; this.sun.color.set(v.mode === 'arctic' ? 0xffffff : 0xfff4e2); if (v.mode === 'arctic') { this.sun.intensity = 1.5; this.head.intensity = .3; } this.floor.visible = S && !v.detail && (v.persp ? v.eye[2] - O[2] > this.floor.position.z : v.type === 'top');
      // Raster auf die KEbene dieser Ansicht legen; bei weit entfernten Koordinaten in die Nähe des Modells rücken
      const p = v.pl, q = V.sub(O, p.o), s = this.step * 5, far = V.len(O) > 0, gx = far ? Math.round(V.dot(q, p.x) / s) * s : 0, gy = far ? Math.round(V.dot(q, p.y) / s) * s : 0, o = V.sub(V.mad(V.mad(V.mad(p.o, p.x, gx), p.y, gy), p.z, far && !v.persp ? V.dot(q, p.z) : 0), O);
      this.grid.visible = opt.grid && !v.detail && !S; this.ax.forEach(a => a.visible = !far); this.grid.matrix.makeBasis(new T.Vector3(...p.x), new T.Vector3(...p.y), new T.Vector3(...p.z)).setPosition(...o); this.grid.matrixWorldNeedsUpdate = true;
      const wire = v.mode === 'wire'; fadeUni.floor.value = wire ? .14 : v.mode === 'tech' ? .2 : 0;
      for (const g of [this.objs, this.prev]) for (const m of g.children) if (m.isMesh && !m.isLineSegments2) { m.visible = !wire || !!m.userData.hatch; if (m.visible) { m.material = this.meshMat(v.mode, m.userData, opt, m); m.receiveShadow = S; m.castShadow = !m.userData.hatch && !(m.userData.alpha < 1); } }
      for (const m of this.lines.children) { const k = m.userData.k; m.visible = k === 'sil' ? m.userData.v === v && v.mode === 'tech' : k === 'edgeWire' ? wire : k === 'edgeDark' ? !wire && !S && (opt.edges || v.mode === 'tech') : k === 'iso' ? wire && opt.iso : true; }
      r.render(this.scene, v.cam);
    }
  }
  // Eine Fläche einfarbig füllen (graue Umgebung und weißes Papier beim Layout)
  fill(x, y, w, h, color) { const r = this.r, X = Math.max(0, x), Y = Math.max(0, y), W = Math.min(this.w, x + w) - X, H = Math.min(this.h, y + h) - Y; if (W < 1 || H < 1) return; r.setScissorTest(true); r.setScissor(X, this.h - Y - H, W, H); r.setClearColor(color, 1); r.clear(); }
  // Hochauflösendes Bild einer Ansicht für Druck und "BildSpeichern". k = Faktor für die Linienstärke
  raster(v, w, h, O, diag, opt, k = 1) {
    const r = this.r, W = this.w, H = this.h, old = v.rect, det = v.detail, mats = this.lines.children.filter(l => l.isLineSegments2); mats.forEach(l => l.material.linewidth *= k);
    r.setPixelRatio(1); this.resize(w, h); v.rect = { x: 0, y: 0, w, h }; v.detail = false; this.render([v], O, diag, { ...opt, k });
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(r.domElement, 0, 0);
    mats.forEach(l => l.material.linewidth /= k); v.rect = old; v.detail = det; r.setPixelRatio(Math.min(2, devicePixelRatio)); this.resize(W, H); return c;
  }
}
export { T };
