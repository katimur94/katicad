// ============================================================================
// render.js – der Raytracer (genauer: ein "Path Tracer") von KatiCAD.
//
// So entsteht ein fotorealistisches Bild: Für jeden Bildpunkt schicken wir einen
// Sehstrahl in die Szene. Trifft er eine Fläche, fragen wir "Scheint hier die
// Sonne hin?" (Schattenstrahl) und schicken den Strahl in eine zufällige Richtung
// weiter, so wie Licht wirklich von Wand zu Wand springt. Ein einzelner Durchgang
// rauscht stark. Der Mittelwert aus vielen Durchgängen wird das saubere Bild.
//
// Alles rechnet die Grafikkarte über WebGL2. Damit ein Strahl nicht eine halbe
// Million Dreiecke prüfen muss, liegen sie in einem Baum aus Kisten (BVH): Trifft
// der Strahl eine Kiste nicht, fallen alle Dreiecke darin mit einem Test weg.
// ============================================================================
import { GLSL, NOISE, noiseData } from './material.js';

// ---------------------------------------------------------------- BVH-Baum ---
// Bewusst ohne Zugriffe nach außen geschrieben: Der Text dieser Funktion läuft in einem
// eigenen Hintergrund-Prozess (Worker), damit die App beim Aufbau nicht einfriert.
// tri = 9 Zahlen je Dreieck. Ergebnis: nodes (8 Zahlen je Kiste) und order (neue Reihenfolge der Dreiecke)
function buildBVH(tri) {
  const n = tri.length / 9, B = 16, bb = new Float32Array(n * 6), ce = new Float32Array(n * 3), order = new Uint32Array(n);
  for (let i = 0; i < n; i++) { order[i] = i; for (let k = 0; k < 3; k++) { const a = tri[i * 9 + k], b = tri[i * 9 + 3 + k], c = tri[i * 9 + 6 + k], lo = Math.min(a, b, c), hi = Math.max(a, b, c); bb[i * 6 + k] = lo; bb[i * 6 + 3 + k] = hi; ce[i * 3 + k] = (lo + hi) / 2; } }
  const nodes = new Float32Array(Math.max(4, 4 * n + 8) * 8); let used = 2;       // Knoten 0 = Wurzel, 1 bleibt frei (Geschwister liegen immer paarweise)
  const box = (id, s, e) => { let a = 1e30, b = 1e30, c = 1e30, x = -1e30, y = -1e30, z = -1e30; for (let i = s; i < e; i++) { const j = order[i] * 6; if (bb[j] < a) a = bb[j]; if (bb[j + 1] < b) b = bb[j + 1]; if (bb[j + 2] < c) c = bb[j + 2]; if (bb[j + 3] > x) x = bb[j + 3]; if (bb[j + 4] > y) y = bb[j + 4]; if (bb[j + 5] > z) z = bb[j + 5]; } const o = id * 8; nodes[o] = a; nodes[o + 1] = b; nodes[o + 2] = c; nodes[o + 4] = x; nodes[o + 5] = y; nodes[o + 6] = z; };
  const cnt = new Int32Array(B), lo = new Float32Array(B * 3), hi = new Float32Array(B * 3), rA = new Float32Array(B), rN = new Int32Array(B), todo = [0, 0, n, 0];
  const area = (x, y, z) => x * y + y * z + z * x;
  while (todo.length) {
    const depth = todo.pop(), e = todo.pop(), s = todo.pop(), id = todo.pop(), m = e - s, o = id * 8; box(id, s, e);
    if (m <= 2) { nodes[o + 3] = s; nodes[o + 7] = m; continue; }
    // Bester Schnitt nach der Oberflächen-Regel: kleine Kisten mit vielen Dreiecken sind gut
    let best = 1e30, axis = -1, cut = 0, c0 = 0, ck = 0; const force = depth + Math.ceil(Math.log2(m / 2)) >= 36, P = area(nodes[o + 4] - nodes[o], nodes[o + 5] - nodes[o + 1], nodes[o + 6] - nodes[o + 2]) || 1e-20;
    if (!force) for (let k = 0; k < 3; k++) {
      let a = 1e30, b = -1e30; for (let i = s; i < e; i++) { const c = ce[order[i] * 3 + k]; if (c < a) a = c; if (c > b) b = c; } if (b - a < 1e-7) continue; const f = B * .9999 / (b - a); cnt.fill(0); lo.fill(1e30); hi.fill(-1e30);
      for (let i = s; i < e; i++) { const t = order[i], q = (ce[t * 3 + k] - a) * f | 0, j = t * 6, w = q * 3; cnt[q]++; for (let d = 0; d < 3; d++) { if (bb[j + d] < lo[w + d]) lo[w + d] = bb[j + d]; if (bb[j + 3 + d] > hi[w + d]) hi[w + d] = bb[j + 3 + d]; } }
      let x0 = 1e30, y0 = 1e30, z0 = 1e30, x1 = -1e30, y1 = -1e30, z1 = -1e30, c = 0;
      for (let q = B - 1; q > 0; q--) { const w = q * 3; c += cnt[q]; if (cnt[q]) { x0 = Math.min(x0, lo[w]); y0 = Math.min(y0, lo[w + 1]); z0 = Math.min(z0, lo[w + 2]); x1 = Math.max(x1, hi[w]); y1 = Math.max(y1, hi[w + 1]); z1 = Math.max(z1, hi[w + 2]); } rN[q] = c; rA[q] = c ? area(x1 - x0, y1 - y0, z1 - z0) : 0; }
      x0 = y0 = z0 = 1e30; x1 = y1 = z1 = -1e30; c = 0;
      for (let q = 0; q < B - 1; q++) { const w = q * 3; c += cnt[q]; if (cnt[q]) { x0 = Math.min(x0, lo[w]); y0 = Math.min(y0, lo[w + 1]); z0 = Math.min(z0, lo[w + 2]); x1 = Math.max(x1, hi[w]); y1 = Math.max(y1, hi[w + 1]); z1 = Math.max(z1, hi[w + 2]); } if (!c || !rN[q + 1]) continue; const v = 1.2 + (area(x1 - x0, y1 - y0, z1 - z0) * c + rA[q + 1] * rN[q + 1]) / P; if (v < best) { best = v; axis = k; cut = q; c0 = a; ck = f; } }
    }
    if (m <= 4 && best >= m) { nodes[o + 3] = s; nodes[o + 7] = m; continue; }
    let i = s, j = e - 1;
    if (axis >= 0) { while (i <= j) { const t = order[i]; if (((ce[t * 3 + axis] - c0) * ck | 0) <= cut) i++; else { order[i] = order[j]; order[j] = t; j--; } } }
    if (axis < 0 || i === s || i === e) { let k = 0, w = -1; for (let d = 0; d < 3; d++) { const x = nodes[o + 4 + d] - nodes[o + d]; if (x > w) { w = x; k = d; } } const sub = order.slice(s, e).sort((a, b) => ce[a * 3 + k] - ce[b * 3 + k]); order.set(sub, s); i = s + e >> 1; }
    const l = used; used += 2; nodes[o + 3] = l; nodes[o + 7] = 0; todo.push(l + 1, i, e, depth + 1, l, s, i, depth + 1);
  }
  if (nodes[7] > 0) { nodes.copyWithin(16, 0, 8); nodes.set([1e30, 1e30, 1e30, 0, -1e30, -1e30, -1e30, 1], 24); nodes[3] = 2; nodes[7] = 0; used = Math.max(used, 4); }    // Wurzel ist nie selbst ein Blatt
  return { nodes: nodes.slice(0, used * 8), order };
}
// Im Hintergrund bauen; klappt das nicht (manche Umgebungen verbieten Worker), eben direkt
function bvhAsync(tri) {
  return new Promise(ok => {
    let w, done = false; const direct = () => { if (!done) { done = true; w?.terminate(); setTimeout(() => ok(buildBVH(tri)), 20); } };
    try {
      const url = URL.createObjectURL(new Blob([`${buildBVH};onmessage=e=>{const r=buildBVH(e.data);postMessage(r,[r.nodes.buffer,r.order.buffer])}`], { type: 'text/javascript' }));
      w = new Worker(url); w.onmessage = e => { if (done) return; done = true; w.terminate(); URL.revokeObjectURL(url); ok(e.data); }; w.onerror = e => { e.preventDefault?.(); direct(); }; w.postMessage(tri);
    } catch { direct(); }
  });
}

// ---------------------------------------------------------- Shader-Programme ---
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D;
const float PI=3.14159265359;
`;
const VERT = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0,1); }`;
const DIRUV = `vec2 dir2uv(vec3 d){ return vec2(atan(d.y,d.x)/(2.*PI)+.5,sign(d.z)*sqrt(abs(asin(clamp(d.z,-1.,1.))/(PI*.5)))*.5+.5); }
vec3 uv2dir(vec2 u){ float a=(u.x-.5)*2.*PI,s=u.y*2.-1.,e=sign(s)*s*s*PI*.5; return vec3(cos(a)*cos(e),sin(a)*cos(e),sin(e)); }`;   // am Horizont feiner aufgelöst, dort ändert sich der Himmel am schnellsten

// Der Himmel: Sonnenlicht wird an Luftteilchen gestreut (blau stärker als rot), an Dunst nach vorn,
// und Ozon schluckt Gelb. Genau daraus ergeben sich blauer Mittag, rotes Abendlicht und die blaue Stunde.
// Diese Streuung ändert sich nur langsam über den Himmel. Deshalb reicht eine kleine Tabelle: 65 Schritte Abstand
// zur Sonne mal 64 Höhen, dreimal übereinander (Luft, Dunst, vielfach gestreutes Licht). Dauert ein paar Millisekunden.
const SW_ = 65, SH_ = 64;
function skyTable(sD, mie) {
  const RG = 6360, RT = 6460, BR = [5.802e-3, 13.558e-3, 33.1e-3], BO = [.65e-3, 1.881e-3, .085e-3], NH = 32, NM = 256, lut = new Float32Array(NH * NM * 3), od3 = h => [Math.exp(-h / 8), Math.exp(-h / 1.2), Math.max(0, 1 - Math.abs(h - 25) / 15)];
  for (let i = 0; i < NH; i++) for (let j = 0; j < NM; j++) { const h = 100 * (i / (NH - 1)) ** 2, z = RG + h + .001, mu = j / (NM - 1) * 2 - 1, b = z * mu; if (mu < 0 && b * b - z * z + RG * RG > 0) continue; const L = -b + Math.sqrt(Math.max(0, b * b - z * z + RT * RT)), o = [0, 0, 0]; for (let k = 0; k < 12; k++) { const t = L * (k + .5) / 12, d = od3(Math.max(0, Math.sqrt(z * z + t * t + 2 * t * b) - RG)); for (let q = 0; q < 3; q++) o[q] += d[q] * L / 12; } for (let q = 0; q < 3; q++) lut[(i * NM + j) * 3 + q] = Math.exp(-(BR[q] * o[0] + 4.4e-3 * mie * o[1] + BO[q] * o[2])); }
  const out = new Float32Array(SW_ * SH_ * 3 * 4), sa = Math.hypot(sD[0], sD[1]), S = [0, 0, 0];
  for (let y = 0; y < SH_; y++) for (let x = 0; x < SW_; x++) {
    const el = Math.max(.0015, (y / (SH_ - 1)) ** 2 * Math.PI / 2), a = x / (SW_ - 1) * Math.PI, ce = Math.cos(el), d = [Math.cos(a) * ce, Math.sin(a) * ce, Math.sin(el)], p = RG + .15, b = p * d[2], L = -b + Math.sqrt(b * b - p * p + RT * RT), od = [0, 0, 0], R = [0, 0, 0], M = [0, 0, 0], V = [0, 0, 0]; let t0 = 0;
    for (let i = 0; i < 28; i++) {
      const t1 = L * ((i + 1) / 28) ** 2.2, dt = t1 - t0, t = (t0 + t1) / 2; t0 = t1; const X = d[0] * t, Y = d[1] * t, Z = p + d[2] * t, l = Math.sqrt(X * X + Y * Y + Z * Z), h = Math.max(0, l - RG), n = od3(h), mu = (X * sa + Z * sD[2]) / l; for (let q = 0; q < 3; q++) od[q] += n[q] * dt;
      const fi = Math.min(NH - 1.001, Math.sqrt(h / 100) * (NH - 1)), fj = Math.min(NM - 1.001, (mu + 1) / 2 * (NM - 1)), i0 = fi | 0, j0 = fj | 0, u = fi - i0, v = fj - j0, k = (i0 * NM + j0) * 3; let am = Math.min(1, Math.max(0, (mu + .32) / .67)); am = am * am * (3 - 2 * am); am *= am;
      for (let q = 0; q < 3; q++) { const s = (lut[k + q] * (1 - v) + lut[k + 3 + q] * v) * (1 - u) + (lut[k + NM * 3 + q] * (1 - v) + lut[k + NM * 3 + 3 + q] * v) * u, T = Math.exp(-(BR[q] * od[0] + 4.4e-3 * mie * od[1] + BO[q] * od[2])) * dt, mr = 4e-3 * mie * n[1]; R[q] += T * s * BR[q] * n[0]; M[q] += T * s * mr; V[q] += T * (BR[q] * n[0] + mr) * am * .045 * [.75, .92, 1.15][q]; }
    }
    [R, M, V].forEach((c, k) => out.set([...c.map(v => v * 26), 1], ((k * SH_ + y) * SW_ + x) * 4));
  }
  return out;
}
const SKY = HEAD + GLSL + DIRUV + `
uniform sampler2D tB; uniform vec2 uRes; uniform vec3 sD; uniform vec4 uS; uniform vec3 uSunE,uZen; uniform float uHills,uDim; out vec4 o; // uS: Art, Dunst, Wolken, Drehung
vec3 atmo(vec3 d){ float e=sqrt(asin(clamp(d.z,.0015,1.))/(PI*.5)),u=acos(clamp(dot(normalize(d.xy+1e-6),normalize(sD.xy+1e-6)),-1.,1.))/PI,mu=dot(normalize(vec3(d.xy,max(d.z,.0015))),sD),g=.78,g2=g*g; vec2 q=vec2((u*64.+.5)/65.,(e*63.+.5)/192.); float pr=3./(16.*PI)*(1.+mu*mu),pm=3./(8.*PI)*(1.-g2)*(1.+mu*mu)/((2.+g2)*pow(1.+g2-2.*g*mu,1.5));
  return textureLod(tB,q,0.).rgb*pr+textureLod(tB,q+vec2(0,1./3.),0.).rgb*pm+textureLod(tB,q+vec2(0,2./3.),0.).rgb; }
void main(){ vec3 d=uv2dir(gl_FragCoord.xy/uRes); vec3 c=vec3(0); float day=smoothstep(-.12,.5,asin(clamp(sD.z,-1.,1.)));
  if(uS.x>2.5){ float h=d.z*.5+.5; c=mix(vec3(.62,.63,.65),vec3(1.02),smoothstep(.35,.95,h)); c+=1.6*smoothstep(.55,.98,dot(d,normalize(sD+vec3(0,0,.35))))*vec3(1.,.985,.96); if(d.z<0.) c=mix(vec3(.72),vec3(.5),-d.z); o=vec4(c*3.,1); return; }
  bool grau=uS.x>1.5; vec2 dn=normalize(d.xy+1e-6); vec3 hz; 
  if(grau){ float z=max(d.z,0.); float n=kf(vec3(d.xy/(z+.25)*1.3,2.))-.5; c=vec3(.93,.97,1.03)*(1.+2.*z)/3.*(2.6*day+.015)*(1.+.28*n*smoothstep(0.,.25,z)); hz=c; }
  else { c=atmo(d); hz=atmo(vec3(dn,.02));
    if(uS.z>0.){ vec3 e=normalize(vec3(d.xy,max(d.z,.001))); vec2 q=e.xy/(e.z+.075); float ca=cos(uS.w),sa=sin(uS.w); mat2 R=mat2(ca,sa,-sa,ca); q=R*q; vec2 sq=R*normalize(sD.xy+1e-4); vec3 p1=vec3(q*.62,1.7); float w=kf(p1*1.7+vec3(4.)); float n=0.,n2=0.; for(int i=0;i<2;i++){ vec3 pp=i==0?p1:p1+vec3(sq*.16,.05); n2=kf(pp+w*.55)*.62+kf(pp*3.1+w)*.38; if(i==0) n=n2; }
      float th=mix(.68,.4,uS.z),a=smoothstep(th,th+.2,n)*smoothstep(.015,.2,d.z); float sh=clamp(.62+(n-n2)*3.2,.18,1.15)*mix(1.,.72,smoothstep(th+.1,th+.4,n)); vec3 cl=uSunE*(.20+.22*pow(max(dot(d,sD),0.),6.))*sh+uZen*1.15+vec3(.0015); c=mix(c,cl,a*.94); } }
  if(d.z<0.) c=mix(hz,vec3(.34,.33,.3)*(uSunE*max(sD.z,0.)/PI+hz*.6),smoothstep(0.,.12,-d.z));
  if(uHills>0.&&d.z>-.02) for(int i=0;i<2;i++){ float f=float(i); float h=(.012+.062*pow(kf(vec3(dn*(3.1+f*4.3),f*9.+uS.w)),1.6)*(1.-.45*f)+.0035*kn(vec3(dn*(60.+90.*f),f)))*uHills; float m=smoothstep(h+.0016,h-.0016,d.z); float t=kn(vec3(dn*(220.+f*200.),d.z*260.)); vec3 g=mix(vec3(.055,.085,.045),vec3(.035,.055,.03),t)*(uSunE*max(sD.z*.7+.12,0.)/PI*1.2+hz*1.1); c=mix(c,mix(g,hz,.62-.3*f),m); }
  if(!grau) c=c*uDim+vec3(.00010,.00015,.00030);         // Dämmerung: Das Himmelslicht fällt sehr schnell, bei -6 Grad auf ein Zwanzigstel
  o=vec4(max(c,0.),1); }`;

const TRACE = HEAD + GLSL + DIRUV + `
uniform sampler2D tN,tT,tM,tL,tSky,tA; uniform usampler2D tS; uniform int uMode; // uMode: 0 = Bild, 1 = Materialfarbe, 2 = Richtung und Tiefe (beides fürs Entrauschen)
uniform int uIter,uSteps,uMaxN; uniform float uEps; uniform int uN,uMaxB,uLampN,uGroundI,uClay; uniform uint uSeed; uniform vec2 uRes,uOff,uLens; uniform vec3 cE,cR,cU,cD; uniform vec4 cP;
uniform vec3 sD,sC; uniform float sA,uExp,uClamp,uLampS,uPS,uHaze,uGround,uLampOn; uniform vec4 uCut; uniform vec3 uCutC; uniform bool uCutOn; uniform int uPortN; uniform vec2 uPP; // uPP: Anteil der Strahlen auf Fenster, 1 / gesamte Glasfläche
// Absichtlich nur EIN Ausgabekanal: Bei mehreren übersetzt Windows alles beim ersten Zeichnen ein zweites Mal und friert dabei ein
out vec4 o0;
vec3 skyAt(vec3 d);
#define FT(s,i) texelFetch(s,ivec2((i)&2047,(i)>>11),0)
// --- Zufall: pro Bildpunkt gemischte, aber gleichmäßig verteilte Zahlenfolge. Rauscht viel weniger als "echter" Zufall
uint hsh(uint x){ x^=x>>16; x*=0x7feb352du; x^=x>>15; x*=0x846ca68bu; x^=x>>16; return x; }
uint rev(uint v){ v=((v>>1)&0x55555555u)|((v&0x55555555u)<<1); v=((v>>2)&0x33333333u)|((v&0x33333333u)<<2); v=((v>>4)&0x0F0F0F0Fu)|((v&0x0F0F0F0Fu)<<4); v=((v>>8)&0x00FF00FFu)|((v&0x00FF00FFu)<<8); return (v>>16)|(v<<16); }
uint pix; uint dm=0u;
vec2 rnd2(){ uint s=hsh(pix+dm*0x9E3779B9u); dm++; uint x=rev(uint(uN)); x+=s; x^=x*0x6c50b47cu; x^=x*0xb82f1e52u; x^=x*0xc7afe638u; x^=x*0x8d22f6e6u; x=rev(x); return vec2(hsh(s)+x*3242174889u,hsh(s^0x5bd1e995u)+x*2447445414u)*2.3283064365386963e-10; }
// x hoch 5 ohne pow(): Dort ergibt schon -0,0000001 (Rundung) eine ungültige Zahl
float p5(float x){ x=clamp(x,0.,1.); float y=x*x; return y*y*x; }
// Ungültige Zahl? Am Bitmuster geprüft, denn isnan() streicht der Windows-Übersetzer als "überflüssig" weg
bool bad(vec3 v){ uvec3 u=floatBitsToUint(v)&0x7f800000u; return any(equal(u,uvec3(0x7f800000u))); }
// --- Strahl gegen Szene ---
vec3 nBox(vec3 a,vec3 b,vec3 ro,vec3 iv,out float nr){ vec3 t0=(a-ro)*iv,t1=(b-ro)*iv,mn=min(t0,t1),mx=max(t0,t1); nr=max(max(mn.x,mn.y),max(mn.z,0.)); return vec3(nr,min(mx.x,min(mx.y,mx.z)),0); }
struct Hit{ float t; vec2 uv; int id; bool back; vec3 ng; };
// any = true: Schattenstrahl. Bricht beim ersten undurchsichtigen Treffer ab, Glas dämpft nur (tr)
bool scene(vec3 ro,vec3 rd,float tmax,bool any,out Hit h,out vec3 tr,out float gl){
  gl=0.; tr=vec3(1); h.t=tmax; h.id=-1; h.uv=vec2(0); h.back=false; h.ng=vec3(0,0,1); vec3 iv=1./(rd+vec3(equal(rd,vec3(0)))*1e-12); int st[40]; int sp=0,cur=int(FT(tN,0).w);
  for(int guard=0;guard<uMaxN;guard++){
    vec4 a0=FT(tN,cur*2),b0=FT(tN,cur*2+1),a1=FT(tN,cur*2+2),b1=FT(tN,cur*2+3); float n0,n1; vec3 q0=nBox(a0.xyz,b0.xyz,ro,iv,n0),q1=nBox(a1.xyz,b1.xyz,ro,iv,n1);
    bool h0=q0.x<=min(q0.y*1.0000004,h.t),h1=q1.x<=min(q1.y*1.0000004,h.t); ivec2 r0=ivec2(0),r1=ivec2(0);
    if(h0&&b0.w>0.){ r0=ivec2(a0.w,b0.w); h0=false; } if(h1&&b1.w>0.){ r1=ivec2(a1.w,b1.w); h1=false; }
    for(int i=0;i<r0.y+r1.y;i++){ int id=i<r0.y?r0.x+i:r1.x+i-r0.y; vec4 v=FT(tT,id*3); vec3 e1=FT(tT,id*3+1).xyz,e2=FT(tT,id*3+2).xyz,p=cross(rd,e2); float det=dot(e1,p); if(det==0.) continue; float f=1./det; vec3 s=ro-v.xyz; float u=dot(s,p)*f; if(u<0.||u>1.) continue; vec3 q=cross(s,e1); float w=dot(rd,q)*f; if(w<0.||u+w>1.) continue; float t=dot(e2,q)*f; if(t<=0.||t>=h.t) continue;
      if(uCutOn&&dot(ro+rd*t,uCut.xyz)>uCut.w) continue;
      if(any){ int k=int(v.w); if(k==0){ tr=vec3(0); return true; } if(k==1){ vec3 g=normalize(cross(e1,e2)); float c=abs(dot(g,rd)); float F=.04+.96*p5(1.-c); gl+=t*t/max(c,.02); vec4 m=FT(tM,int(FT(tS,id).w)*5); tr*=mix(vec3(1),m.rgb,.5)*(1.-F)*(m.w>2.5?.62:1.); } }
      else { h.t=t; h.uv=vec2(u,w); h.id=id; h.back=det<0.; h.ng=cross(e1,e2); } }
    if(h0&&h1){ int A=int(a0.w),B=int(a1.w); if(n0<n1){ st[sp++]=B; cur=A; } else { st[sp++]=A; cur=B; } } else if(h0) cur=int(a0.w); else if(h1) cur=int(a1.w); else { if(sp==0) break; cur=st[--sp]; }
  }
  return h.id>=0;
}
vec3 skyAt(vec3 d){ return textureLod(tSky,dir2uv(d),0.).rgb*uExp; }
vec3 oct(uint u){ vec2 e=unpackSnorm2x16(u); vec3 v=vec3(e,1.-abs(e.x)-abs(e.y)); if(v.z<0.) v.xy=(1.-abs(v.yx))*vec2(v.x>=0.?1.:-1.,v.y>=0.?1.:-1.); return normalize(v); }
void basis(vec3 n,out vec3 t,out vec3 b){ float s=n.z>=0.?1.:-1.,a=-1./(s+n.z),c=n.x*n.y*a; t=vec3(1.+s*n.x*n.x*a,s*c,-s*n.x); b=vec3(c,s+n.y*n.y*a,-n.y); }
float D(float a,float nh){ float a2=a*a,d=nh*nh*(a2-1.)+1.; return a2/(PI*d*d); }
float G1(float a,float c){ float a2=a*a; return 2.*c/(c+sqrt(a2+(1.-a2)*c*c)); }
// Wie viel Licht aus Richtung l wird zum Betrachter v geworfen? (matter Anteil + Glanz nach GGX)
vec3 brdf(vec3 n,vec3 v,vec3 l,vec3 dif,vec3 F0,float ro,bool gloss){ float nl=dot(n,l),nv=max(dot(n,v),1e-3); if(nl<=0.) return vec3(0); vec3 h=normalize(v+l); float vh=max(dot(v,h),0.); vec3 F=F0+(1.-F0)*p5(1.-vh); vec3 r=dif*(1.-F)/PI; if(gloss){ float a=ro*ro; r+=F*D(a,max(dot(n,h),0.))*G1(a,nv)*G1(a,nl)/(4.*nv*nl); } return r*nl; }
float lum(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
vec3 lim(vec3 c,float m){ float l=lum(c); return l>m?c*(m/l):c; }
void main(){
  ivec2 px=ivec2(gl_FragCoord.xy); vec2 P=gl_FragCoord.xy-.5+uOff; pix=hsh(uint(P.x)+hsh(uint(P.y)+uSeed));
  vec2 j=rnd2(); j=vec2(j.x<.5?sqrt(2.*j.x)-1.:1.-sqrt(2.-2.*j.x),j.y<.5?sqrt(2.*j.y)-1.:1.-sqrt(2.-2.*j.y))*.85; vec2 q=(P+.5+j)/uRes*2.-1.; float pa=2.*cP.y/uRes.y;
  vec3 ro=cE,rd; if(cP.w>.5){ ro+=cR*q.x*cP.x+cU*q.y*cP.y; rd=cD; } else { rd=cD+cR*q.x*cP.x+cU*(q.y*cP.y+cP.z); if(uLens.x>0.){ vec2 r=rnd2(); float a=r.x*2.*PI,s=sqrt(r.y)*uLens.x; vec3 o=cR*cos(a)*s+cU*sin(a)*s; ro+=o; rd=rd*uLens.y-o; } rd=normalize(rd); }
  vec3 L=vec3(0),T=vec3(1),fA=vec3(1),fN=vec3(0); float fD=0.,cov=0.,foot=0.,dist=0.,gs,pb=0.,pl=0.,dl=0.; bool sharp=true,rein=true,feat=false,capped=false,rs=uMode==0&&(uN&3)==3,mir=false,glas=false; int b=0; // rs = Durchgang für Spiegelungen im Glas
  if(uCutOn){ float a=dot(ro,uCut.xyz)-uCut.w,c=dot(rd,uCut.xyz); if(a>0.&&c<0.&&!(uGroundI>=0&&rd.z<0.&&(uGround-ro.z)/rd.z<a/-c)){ ro+=rd*(a/-c); dist+=a/-c; capped=true; } } // der Boden davor bleibt stehen
  // Jeder Umlauf verfolgt genau einen Strahl: entweder den Lichtweg weiter oder (shadow) den Schattenstrahl zur Lichtquelle.
  // So steht der große Suchcode nur einmal im Programm, sonst braucht Windows minutenlang zum Übersetzen.
  bool shadow=false,dead=false,port=false,first=true; vec3 nro=vec3(0),nrd=vec3(0),pend=vec3(0); float tmax=1e9,pd=0.;
  for(int it=0;it<uIter;it++){
    Hit h; vec3 tr; bool ok=scene(ro,rd,tmax,shadow,h,tr,gs);
    if(shadow){ if(!ok){ if(port){ pend*=skyAt(rd)/(uPP.x*gs*uPP.y+pd+1e-6); if(uGroundI>=0&&rd.z<0.) pend=vec3(0); } vec3 a=pend*tr; L+=b>1?lim(a,uClamp):a; } shadow=false; tmax=1e9; ro=nro; rd=nrd; if(dead) break; continue; }
    float tg=1e9; bool gr=false; if(uGroundI>=0&&rd.z<0.&&ro.z>uGround){ tg=(uGround-ro.z)/rd.z; if(tg<h.t) gr=true; }
    if(!ok&&!gr){ if(glas&&rs&&!mir) break; vec3 s=skyAt(rd); if(sharp&&rein&&!first&&dot(rd,sD)>cos(max(sA,.012))) s+=sC/(PI*max(sA,.012)*max(sA,.012)); float w=b>0&&!sharp&&uPP.x>0.?pb/(pb+uPP.x*pl*uPP.y):1.; L+=T*w*(b>0?lim(s,uClamp*3.):s); break; }
    float t=gr?tg:h.t; dist+=t; dl+=t; vec3 p=ro+rd*t,ng=vec3(0,0,1),n=ng; int mi=uGroundI; 
    if(gr) h.back=false; else { uvec4 s=FT(tS,h.id); mi=int(s.w); ng=normalize(h.ng); n=normalize(oct(s.x)*(1.-h.uv.x-h.uv.y)+oct(s.y)*h.uv.x+oct(s.z)*h.uv.y); }
    vec4 m0=FT(tM,mi*5),m1=FT(tM,mi*5+1),m2=FT(tM,mi*5+2),m3=FT(tM,mi*5+3),m4=FT(tM,mi*5+4); int kind=int(m0.w); bool closed=m3.w>=1.; m3.w=fract(m3.w);
    // Schnitt: Sehen wir direkt an der Schnittebene die Rückseite eines Körpers, sind wir in seinem Inneren -> Schnittfläche zeichnen
    if(capped&&!gr&&h.back&&kind!=2&&kind!=3&&first&&closed){ p=ro; ng=n=uCut.xyz; dist-=h.t; t=0.; m0=vec4(uCutC,0); m1.w=.9; m2=vec4(0); kind=0; } capped=false;
    if(dot(ng,rd)>0.) ng=-ng; if(dot(n,ng)<0.) n=-n; 
    float eps=uEps+1e-6*(abs(p.x)+abs(p.y)+abs(p.z)); foot=first?(cP.w>.5?pa:pa*dist)/max(abs(dot(ng,rd)),.12):foot+t*(sharp?pa:.08);
    if(gr&&first){ float hz=1.-exp(-pow(dist/uHaze,1.5)); L+=T*hz*skyAt(normalize(vec3(rd.xy,.012))); T*=1.-hz; if(hz>.996){ cov=1.; break; } }
    bool f0=first; first=false;
    if(kind==4){ vec3 e=m0.rgb*m2.w*uExp*uLampOn; if(sharp&&rein) L+=T*lim(e,b>0?uClamp:60.); if(!feat){ fA=vec3(1); fN=n; fD=dist; cov=1.; } if(uLampOn>.5) break; kind=0; m0.rgb=vec3(.9); }
    if(kind==2||kind==3){ // Glas: spiegeln oder hindurch (dünne Scheibe). Milchglas streut dabei
      float c=abs(dot(n,rd)),F=kind==2?.04+.96*p5(1.-c):.06,q=F; vec2 r=rnd2(); if(kind==2&&b==0&&!mir&&!feat){ if(!glas){ glas=true; T*=rs?4.:4./3.; } q=rs?.5:0.; }
      if(r.x<q){ T*=F/q; mir=true; rd=reflect(rd,n); if(dot(rd,ng)<0.) rd=reflect(rd,ng); ro=p+ng*eps; } else { T*=mix(vec3(1),m0.rgb,.5)*((1.-F)/(1.-q)); ro=p-ng*eps; pl+=dl*dl/max(c,.02); if(kind==3){ vec2 u=rnd2(); float z=1.-2.*u.x,a=u.y*2.*PI,s=sqrt(1.-z*z); rd=normalize(rd+vec3(s*cos(a),s*sin(a),z)*m1.w*1.4); if(dot(rd,ng)>0.) rd=-ng; } }
      if(kind==2) cov=2.; else { if(!feat){ feat=true; fA=vec3(1); fN=n; fD=dist; cov=1.; if(uMode>0) break; } b++; if(b>uMaxB) break; } continue; }
    if(glas&&rs&&!mir){ T=vec3(0); break; }
    // Material auswerten
    vec3 c; float rgh=m1.w; int pat=int(m2.x); if(uClay==1&&!(kind==1&&rgh<.02)){ m0.rgb=vec3(.74); rgh=.9; kind=0; pat=0; } ksurf(pat,p,m3.xyz,m4,m2.y,m0.rgb,m1.rgb,m2.z,m3.w,foot,b==0?uSteps:1,n,c,rgh);
    if(dot(n,rd)>-.02) n=normalize(n-rd*(dot(n,rd)+.03)); vec3 v=-rd,dif=kind==1?vec3(0):c,F0=kind==1?c:kind==5?vec3(.025):vec3(.04);
    if(!feat&&!(kind==1&&rgh<.08)){ feat=true; fA=kind==1?mix(vec3(.4),c,.6):max(c,vec3(.02)); fN=n; fD=dist; } cov=glas?2.:1.; if(uMode>0&&feat) break;
    if(b>=uMaxB) break;
    bool gloss=rgh>=.1,leaf=kind==6; vec3 tx,ty,sx=sD; basis(n,tx,ty);
    // Direktes Licht: Sonne, eine Lampe oder ein Fenster (nach Wichtigkeit gelost). Der Schattenstrahl läuft im nächsten Umlauf
    vec2 r=rnd2(),r2=rnd2(); vec3 l=sD; float dm_=1e9; vec3 E=vec3(0); port=false;
    if(r.x<uPS){ float a=r2.x*2.*PI,z=1.-r2.y*(1.-cos(sA)),s=sqrt(max(0.,1.-z*z)); vec3 ux,uy; basis(sD,ux,uy); l=normalize(ux*cos(a)*s+uy*sin(a)*s+sD*z); E=l.z>0.?sC/uPS:vec3(0); }
    else { port=uPortN>0&&r.x>=1.-uPP.x; int cnt=port?uPortN:uLampN; if(cnt>0&&(port||uLampOn>.5)){ float k=r2.x*float(cnt); int i=min(int(k),cnt-1); vec4 al=FT(tL,(port?uLampN:0)+i); int id=int(fract(k)<al.x?al.z:al.w); vec3 v0=FT(tT,id*3).xyz,e1=FT(tT,id*3+1).xyz,e2=FT(tT,id*3+2).xyz; float s=sqrt(fract(r2.y*7919.+r.x*131.)); vec3 dv=v0+e1*(1.-s)+e2*(r2.y*s)-p; float d2=dot(dv,dv); l=dv/sqrt(d2);
      if(port) E=vec3(1); else { dm_=sqrt(d2)-uEps*10.; E=FT(tM,int(FT(tS,id).w)*5).rgb*uLampS*uExp*abs(dot(normalize(cross(e1,e2)),l))/max(d2,.0025)/(1.-uPS-uPP.x); } } }
    float side=dot(ng,l); vec3 f=leaf?dif/PI*(.55*max(dot(n,l),0.)+.45*max(-dot(n,l),0.)):side>0.?brdf(n,v,l,dif,F0,rgh,gloss):vec3(0); pend=T*f*E; pd=max(dot(n,l),0.)/PI*.96; vec3 sro=p+(side>0.?ng:-ng)*eps;
    // Weiter in eine neue Richtung
    float fv=F0.x+(1.-F0.x)*p5(1.-max(dot(n,v),0.))*(1.-.75*rgh),ps=kind==1?1.:clamp(max(fv,.04)/(max(fv,.04)+lum(dif)*(1.-fv)+1e-4),.05,.95); r=rnd2(); vec2 pk=rnd2(); b++; dead=false; nrd=n;
    if(pk.x<ps){ float a=max(rgh*rgh,.0004); vec3 V=vec3(dot(v,tx),dot(v,ty),max(dot(v,n),1e-3)); vec3 Vh=normalize(vec3(a*V.xy,V.z)); float ph=2.*PI*r.x,z=(1.-r.y)*(1.+Vh.z)-Vh.z,s=sqrt(clamp(1.-z*z,0.,1.)); vec3 H=vec3(s*cos(ph),s*sin(ph),z)+Vh; H=normalize(vec3(a*H.xy,max(H.z,1e-6))); vec3 Ld=reflect(-V,H); nrd=normalize(tx*Ld.x+ty*Ld.y+n*max(Ld.z,1e-4)); if(Ld.z<=0.||dot(nrd,ng)<=0.) dead=true; pb=a<.02?1e6:D(a,H.z)*G1(a,V.z)/(4.*V.z)*ps; vec3 F=F0+(1.-F0)*p5(1.-max(dot(V,H),0.)); T*=F*G1(a,max(Ld.z,1e-3))/ps; sharp=!gloss; nro=p+ng*eps; }
    else { float a=2.*PI*r.x,s=sqrt(r.y); vec3 d=normalize(tx*cos(a)*s+ty*sin(a)*s+n*sqrt(1.-r.y)); if(leaf&&pk.y<.45) d=-d; else if(dot(d,ng)<=0.) d=reflect(d,ng); nrd=d; T*=dif*(1.-fv)/(1.-ps); pb=max(dot(d,n),0.)/PI*(1.-ps); sharp=false; nro=p+(dot(d,ng)>0.?ng:-ng)*eps; }
    if(!sharp) rein=false; pl=0.; dl=0.;     // rein: bisher nur Spiegel. Lichtflecken, die erst über eine matte Fläche und dann über Metall zur Sonne laufen (Kaustiken), findet der Zufall fast nie. Sie würden als weiße Sprenkel stehen bleiben
    if(b>2){ float k=min(.96,max(T.x,max(T.y,T.z))); if(fract(pk.y*37.+r.x*17.)>k) dead=true; T/=max(k,1e-4); }
    if(pend.x+pend.y+pend.z>1e-7){ shadow=true; tmax=dm_; ro=sro; rd=l; } else { if(dead) break; ro=nro; rd=nrd; }
  }
  if(bad(L)) L=vec3(0); if(bad(fN)) fN=vec3(0,0,1); if(bad(fA)) fA=vec3(1); L=min(L,vec3(400)); float y=lum(L); if(glas) cov=2.; vec4 A=uMode==0?vec4(L,y*y):uMode==1?vec4(fA,cov):vec4(fN,fD); o0=uN>0?mix(texelFetch(tA,px,0),A,1./float(uN+1)):A;
}`;

// Entrauschen: Jeder Bildpunkt wird mit ähnlichen Nachbarn gemittelt (gleiche Fläche, gleiche Richtung, gleiche Tiefe).
// Die Materialfarbe rechnen wir vorher heraus, damit Fugen und Maserung scharf bleiben. Je mehr Durchgänge, desto weniger greift der Filter.
const DENOISE = HEAD + `uniform sampler2D tC,tA1,tA2; uniform int uPass,uStep; uniform float uN,uK,uPx; out vec4 o; float lum(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
vec3 alb(ivec2 p){ return max(texelFetch(tA1,p,0).rgb,vec3(.03)); }
void main(){ ivec2 p=ivec2(gl_FragCoord.xy),sz=textureSize(tC,0);
  if(uPass==0){ vec4 c=texelFetch(tC,p,0); vec3 a=alb(p); float l0=lum(c.rgb),v=max(c.a-l0*l0,0.); float mx=0.,s=0.,s2=0.,n=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ if(x==0&&y==0) continue; ivec2 q=clamp(p+ivec2(x,y),ivec2(0),sz-1); float l=lum(texelFetch(tC,q,0).rgb); mx=max(mx,l); s+=l; s2+=l*l; n++; } s/=n; s2=max(s2/n-s*s,0.);
    if(uN<6.) v=max(v,s2*uN); float se=v/uN; if(texelFetch(tA1,p,0).a>1.05) se=s2*.6; if(l0>mx*1.15&&se>.0004*l0*l0) c.rgb*=mx*1.15/l0; vec3 d=c.rgb/a; float la=lum(a); o=vec4(d,se/(la*la)); return; }
  vec4 c=texelFetch(tC,p,0),g=texelFetch(tA2,p,0); vec3 a0=texelFetch(tA1,p,0).rgb; float vf=0.,vw=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ float w=(x==0?2.:1.)*(y==0?2.:1.); vf+=w*texelFetch(tC,clamp(p+ivec2(x,y),ivec2(0),sz-1),0).a; vw+=w; } vf/=vw;
  float l0=lum(c.rgb),sl=uK*sqrt(max(vf,0.))+1e-5; const float K[3]=float[3](.375,.25,.0625); vec3 s=c.rgb*.140625; float w=.140625,sv=c.a*.140625*.140625; float nl=length(g.xyz),eg=smoothstep(.9,.995,nl);
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ if(x==0&&y==0) continue; ivec2 q=p+ivec2(x,y)*uStep; if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,sz))) continue; vec4 h=texelFetch(tC,q,0),gq=texelFetch(tA2,q,0); float k=K[abs(x)]*K[abs(y)];
    float wn=nl<.2?(length(gq.xyz)<.2?1.:0.):pow(max(0.,dot(g.xyz,gq.xyz)/(nl*max(length(gq.xyz),1e-3))),mix(3.,32.,eg)); float wd=exp(-abs(g.w-gq.w)/((.02*g.w+uPx*g.w*float(uStep)*6.+1e-3)*mix(30.,1.,eg))); vec3 da=texelFetch(tA1,q,0).rgb-a0; float wl=exp(-abs(lum(h.rgb)-l0)/sl); float z=k*wn*wd*wl*exp(-dot(da,da)*6.); s+=h.rgb*z; sv+=h.a*z*z; w+=z; }
  o=vec4(s/w,sv/(w*w)); }`;

// Fertigbild: Belichtung, Kontrast, Farbtemperatur und Tonwertkurve (macht aus grellem Licht ein angenehmes Foto)
const TONE = HEAD + `uniform sampler2D tC,tA1; uniform ivec2 uO; uniform vec4 uAdj; uniform vec4 uAdj2; uniform vec2 uRes,uOff; uniform int uCurve; uniform bool uDemod,uAlpha; out vec4 o; // uAdj: Belichtung, Kontrast, Wärme, Sättigung
vec3 agx(vec3 v){ const mat3 A=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104); v=A*v; v=clamp(log2(max(v,1e-10)),-12.47393,4.026069); v=(v+12.47393)/16.5; vec3 x2=v*v,x4=x2*x2; v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232;
  v=pow(max(v,0.),vec3(1.14)); float l=dot(v,vec3(.2126,.7152,.0722)); v=l+1.08*(v-l); const mat3 B=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); v=B*v; return pow(max(v,0.),vec3(2.2)); }
vec3 aces(vec3 c){ const mat3 A=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777),B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); c=A*(c*1.35); c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081); return B*c; }
vec3 neut(vec3 c){ float x=min(c.r,min(c.g,c.b)),f=x<.08?x-6.25*x*x:.04; c-=f; float p=max(c.r,max(c.g,c.b)); if(p<.76) return c; float d=.24,n=1.-d*d/(p+d-.76); c*=n/p; float g=1.-1./(.15*(p-n)+1.); return mix(c,vec3(n),g); }
void main(){ ivec2 p=ivec2(gl_FragCoord.xy)+uO; vec3 c=texelFetch(tC,p,0).rgb; vec4 a=texelFetch(tA1,p,0); if(uDemod) c*=max(a.rgb,vec3(.03)); c*=uAdj.x*vec3(1.+.34*uAdj.z,1.+.02*uAdj.z,1.-.38*uAdj.z);
  vec2 q=((vec2(p)+uOff)/uRes*2.-1.); c*=1.-uAdj2.x*.5*smoothstep(.3,1.9,dot(q,q)); c=uCurve==0?agx(c*1.18):uCurve==1?aces(c):neut(c*1.1); c=clamp(c,0.,1.); vec3 s=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c)); s=mix(s,mix(s,s*s*(3.-2.*s),clamp(uAdj.y,0.,1.)),1.); if(uAdj.y<0.) s=mix(s,vec3(.5),-uAdj.y*.5); s=mix(vec3(dot(s,vec3(.2126,.7152,.0722))),s,1.+uAdj.w);
  float d=fract(52.9829189*fract(dot(vec2(p),vec2(.06711056,.00583715))))-.5; s+=d/255.; float al=uAlpha?clamp(a.a,0.,1.):1.; o=vec4(clamp(s,0.,1.)*al,al); }`;

function noiseTex(gl) { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, NOISE, NOISE, NOISE, 0, gl.RED, gl.UNSIGNED_BYTE, noiseData()); for (const a of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, a, gl.LINEAR); for (const a of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, a, gl.REPEAT); return t; }
// --------------------------------------------------------------- Raytracer ---
const octa = (x, y, z) => { const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; x /= l; y /= l; if (z < 0) { const a = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1), b = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = a; y = b; } return ((Math.round(y * 32767) & 0xffff) << 16 | Math.round(x * 32767) & 0xffff) >>> 0; };
const wait = ms => new Promise(r => setTimeout(r, ms));
// Kürzeste Pause, die der Browser hergibt. Timer dauern mindestens 4 ms (im Hintergrund viel länger), eine Nachricht an sich selbst kommt sofort an
const post = new MessageChannel(), queue = []; post.port1.onmessage = () => queue.shift()?.(); let pause = 0; const tick = () => ++pause % 8 ? new Promise(r => { queue.push(r); post.port2.postMessage(0); }) : wait(1);
// Durchlässigkeit der Luft Richtung Sonne: Je tiefer sie steht, desto länger der Weg und desto röter das Licht
export function sunLight(el, haze) {
  if (el < -.015) return [0, 0, 0]; const RG = 6360, d = [Math.cos(el), Math.sin(Math.max(el, .001))], p = RG + .15, b = p * d[1], L = -b + Math.sqrt(b * b - p * p + 6460 ** 2), n = 60; let r = 0, m = 0, o = 0;
  for (let i = 0; i < n; i++) { const t = L * (i + .5) / n, h = Math.max(0, Math.hypot(d[0] * t, p + d[1] * t) - RG); r += Math.exp(-h / 8) * L / n; m += Math.exp(-h / 1.2) * L / n; o += Math.max(0, 1 - Math.abs(h - 25) / 15) * L / n; }
  const f = Math.min(1, Math.max(0, (el + .015) / .03)); return [[5.802, .65], [13.558, 1.881], [33.1, .085]].map(([a, c]) => 20 * f * Math.exp(-(a * r + 4.4 * haze * m + c * o) * 1e-3));
}

export class Tracer {
  constructor() {
    this.cv = document.createElement('canvas'); const gl = this.gl = this.cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw Error('Dieses Gerät kann kein WebGL2. Fürs Rendern bitte Chrome, Edge oder Safari ab Version 15 benutzen.');
    this.f32 = !!gl.getExtension('EXT_color_buffer_float'); if (!this.f32 && !gl.getExtension('EXT_color_buffer_half_float')) throw Error('Die Grafikkarte dieses Geräts ist fürs Rendern zu alt.');
    this.cv.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; }); gl.bindVertexArray(gl.createVertexArray()); this.tex = {}; this.prog = {}; this.n = 0; this.cost = 0; this.turn = 0; this.maxT = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  }
  // Programme übersetzen, ohne die Oberfläche zu blockieren (der große Shader braucht ein paar Sekunden)
  async init() {
    const gl = this.gl, par = gl.getExtension('KHR_parallel_shader_compile'), mk = (k, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); p['s' + t] = h; } gl.linkProgram(p); this.prog[k] = p; };
    mk('sky', SKY); mk('den', DENOISE); mk('tone', TONE); mk('trace', TRACE); if (par) for (const p of Object.values(this.prog)) while (!gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR)) await wait(30); else await wait(30);
    for (const [k, p] of Object.entries(this.prog)) { if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('Shader ' + k + ': ' + (gl.getShaderInfoLog(p['s' + gl.FRAGMENT_SHADER]) || gl.getProgramInfoLog(p) || 'unbekannt').slice(0, 600)); p.u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); let unit = 0; for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i), loc = gl.getUniformLocation(p, a.name); p.u[a.name] = { loc, type: a.type, unit: a.type === gl.SAMPLER_2D || a.type === gl.SAMPLER_3D || a.type === gl.UNSIGNED_INT_SAMPLER_2D ? unit++ : -1 }; } }
    this.noise = noiseTex(gl); return this;
  }
  use(k, u) {
    const gl = this.gl, p = this.prog[k]; gl.useProgram(p);
    for (const [n, v] of Object.entries(u)) { const q = p.u[n]; if (!q) continue; const l = q.loc; if (q.unit >= 0) { gl.activeTexture(gl.TEXTURE0 + q.unit); gl.bindTexture(q.type === gl.SAMPLER_3D ? gl.TEXTURE_3D : gl.TEXTURE_2D, v); gl.uniform1i(l, q.unit); continue; }
      switch (q.type) { case gl.FLOAT: gl.uniform1f(l, v); break; case gl.FLOAT_VEC2: gl.uniform2fv(l, v); break; case gl.FLOAT_VEC3: gl.uniform3fv(l, v); break; case gl.FLOAT_VEC4: gl.uniform4fv(l, v); break; case gl.INT: case gl.BOOL: gl.uniform1i(l, +v); break; case gl.INT_VEC2: gl.uniform2iv(l, v); break; case gl.UNSIGNED_INT: gl.uniform1ui(l, v); } }
  }
  data(k, arr, int, per = 4) {                          // Zahlenliste als Textur ablegen (2048 Werte je Zeile)
    const gl = this.gl, n = Math.max(1, Math.ceil(arr.length / per)), h = Math.ceil(n / 2048), A = int ? Uint32Array : Float32Array, full = arr.length === 2048 * h * 4 ? arr : (() => { const a = new A(2048 * h * 4); a.set(arr); return a; })(); if (h > this.maxT) throw Error('Das Modell hat zu viele Dreiecke für dieses Gerät.');
    if (this.tex[k]) gl.deleteTexture(this.tex[k]); const t = this.tex[k] = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, int ? gl.RGBA32UI : gl.RGBA32F, 2048, h, 0, int ? gl.RGBA_INTEGER : gl.RGBA, int ? gl.UNSIGNED_INT : gl.FLOAT, full); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
  }
  target(w, h, kinds) {                                 // Zeichenfläche mit einer oder mehreren Texturen
    const gl = this.gl, f = gl.createFramebuffer(), t = kinds.map(k => { const x = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, x); k === 32 ? gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null) : gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); const m = k === 'sky' ? gl.LINEAR : gl.NEAREST; for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, m], [gl.TEXTURE_MAG_FILTER, m], [gl.TEXTURE_WRAP_S, k === 'sky' ? gl.REPEAT : gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b); return x; });
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); t.forEach((x, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0)); gl.drawBuffers(t.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; return { f, t, w, h, ok };
  }
  drop(...l) { for (const r of l.flat(3)) if (r) { r.t.forEach(x => this.gl.deleteTexture(x)); this.gl.deleteFramebuffer(r.f); } }
  draw(to, x, y, w, h) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, to?.f || null); gl.viewport(0, 0, to ? to.w : this.cv.width, to ? to.h : this.cv.height); gl.disable(gl.BLEND); gl.enable(gl.SCISSOR_TEST); gl.scissor(x, y, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  // Szene übernehmen. parts: [{ pos, nrm, idx, inst }] in Metern, insts: Materialdaten je Bauteil (siehe instData)
  async setScene(parts, insts) {
    let n = 0; for (const q of parts) n += q.idx.length / 3; const tri = new Float32Array(n * 9), nr = new Uint32Array(n * 4), lampA = [], portA = []; let k = 0;
    for (const { pos, nrm, idx, inst } of parts) {
      // Geschlossener Körper? Dann heben sich alle Flächenrichtungen auf. Das Vorzeichen des Volumens sagt, ob "außen" stimmt
      let X = 0, Y = 0, Z = 0, S0 = 0, vol = 0; const p0 = [pos[0], pos[1], pos[2]], ori = new Int8Array(idx.length / 3); for (let i = 0; i < idx.length; i += 3) { const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ax = pos[a] - p0[0], ay = pos[a + 1] - p0[1], az = pos[a + 2] - p0[2], bx = pos[b] - p0[0], by = pos[b + 1] - p0[1], bz = pos[b + 2] - p0[2], cx = pos[c] - p0[0], cy = pos[c + 1] - p0[1], cz = pos[c + 2] - p0[2]; let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); const l = Math.hypot(nx, ny, nz); if (!(l > 0)) continue; let sg = 1; if (nrm) sg = nx * (nrm[a] + nrm[b] + nrm[c]) + ny * (nrm[a + 1] + nrm[b + 1] + nrm[c + 1]) + nz * (nrm[a + 2] + nrm[b + 2] + nrm[c + 2]) < 0 ? -1 : 1; ori[i / 3] = sg; X += nx * sg; Y += ny * sg; Z += nz * sg; S0 += l; vol += sg * (ax * nx + ay * ny + az * nz); }
      const inv = vol < 0 ? -1 : 1; insts[inst].closed = Math.hypot(X, Y, Z) < S0 * 2e-3 && Math.abs(vol) > 1e-12;
      for (let i = 0; i < idx.length; i += 3) {
      const flip = ori[i / 3] * inv < 0, a = idx[i] * 3, b = idx[i + (flip ? 2 : 1)] * 3, c = idx[i + (flip ? 1 : 2)] * 3, o = k * 9; for (let d = 0; d < 3; d++) { tri[o + d] = pos[a + d]; tri[o + 3 + d] = pos[b + d]; tri[o + 6 + d] = pos[c + d]; }
      const ux = tri[o + 3] - tri[o], uy = tri[o + 4] - tri[o + 1], uz = tri[o + 5] - tri[o + 2], vx = tri[o + 6] - tri[o], vy = tri[o + 7] - tri[o + 1], vz = tri[o + 8] - tri[o + 2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz); if (!(l > 1e-12)) continue;
      if (nrm) for (let j = 0; j < 3; j++) { const q = [a, b, c][j], x = nrm[q], y = nrm[q + 1], z = nrm[q + 2], s = x * nx + y * ny + z * nz < 0 ? -1 : 1; nr[k * 4 + j] = x * x + y * y + z * z > .25 ? octa(x * s, y * s, z * s) : octa(nx, ny, nz); } else nr[k * 4] = nr[k * 4 + 1] = nr[k * 4 + 2] = octa(nx, ny, nz);
      nr[k * 4 + 3] = inst; const kd = insts[inst].kind; if (kd === 4) lampA.push([k, l / 2, inst]); else if (kd === 2 || kd === 3) portA.push([k, l / 2]); k++;
    } }
    const used = k ? tri.subarray(0, k * 9) : new Float32Array([0, 0, -1e6, 1, 0, -1e6, 0, 1, -1e6]), keep = used.slice(), { nodes, order } = await bvhAsync(keep); if (this.lost) return; const m = order.length, T3 = new Float32Array(m * 12), S = new Uint32Array(m * 4), back = new Uint32Array(m);
    for (let i = 0; i < m; i++) { const s = order[i] * 9, o = i * 12; back[order[i]] = i; for (let d = 0; d < 3; d++) { const v = used[s + d]; T3[o + d] = v; T3[o + 4 + d] = used[s + 3 + d] - v; T3[o + 8 + d] = used[s + 6 + d] - v; } S.set(nr.subarray(order[i] * 4, order[i] * 4 + 4), i * 4); }
    this.data('N', nodes); this.tris = k; this.S = S; this.T3 = T3; this.diag = k ? Math.hypot(nodes[4] - nodes[0], nodes[5] - nodes[1], nodes[6] - nodes[2]) : 1; this.nodes = nodes; this.portTri = portA.map(([t, a]) => [back[t], a]); this.lampTri = lampA.map(([t, a, i]) => [back[t], a, i]); this.bb = nodes.slice(0, 7); this.data('S', S, true); this.setInsts(insts);
  }
  // Materialien (ohne die Geometrie anzufassen, damit eine Farbänderung sofort sichtbar ist)
  setInsts(insts) {
    if (this.insts && this.insts !== insts && this.insts.length === insts.length) insts.forEach((m, i) => { m.closed ??= this.insts[i].closed; }); this.insts = insts; const { S, T3 } = this; for (let i = 0; i < S.length / 4; i++) { const k = insts[S[i * 4 + 3]].kind; T3[i * 12 + 3] = k === 2 || k === 3 ? 1 : k === 4 ? 2 : 0; } this.data('T', T3); this.setLamps();
  }
  setLamps(lm = this.lm || 800) {
    this.lm = lm; const { insts, lampTri } = this, area = new Map(); for (const [, a, i] of lampTri) area.set(i, (area.get(i) || 0) + a); const M = new Float32Array(insts.length * 20);
    insts.forEach((m, i) => { const L = m.kind === 4 ? Math.min(40, lm * (m.glow || 1) / (2 * Math.PI * Math.max(area.get(i) || 1, 1e-4)) / 6400) : 0; M.set([...m.a, m.kind, ...m.b, m.rough, m.pat, m.scale, m.bump, L, ...m.dir, m.rnd * .999 + (m.closed ? 1 : 0), ...m.cyl], i * 20); m.L = L; }); this.data('M', M);
    // Lampen auslosen: helle und große Dreiecke öfter (Alias-Tabelle, ein Griff je Los)
    const alias = (w, id) => { const n = w.length, sum = w.reduce((a, b) => a + b, 0), al = new Float32Array(n * 4), lo = [], hi = [], p = w.map(x => x * n / (sum || 1)); p.forEach((x, i) => (x < 1 ? lo : hi).push(i)); while (lo.length && hi.length) { const a = lo.pop(), b = hi.pop(); al.set([p[a], 0, id[a], id[b]], a * 4); p[b] += p[a] - 1; (p[b] < 1 ? lo : hi).push(b); } for (const i of [...lo, ...hi]) al.set([1, 0, id[i], id[i]], i * 4); return { al, sum }; };
    const l = alias(lampTri.map(([, a, i]) => a * insts[i].L), lampTri.map(x => x[0])), q = alias(this.portTri.map(x => x[1]), this.portTri.map(x => x[0])), both = new Float32Array(Math.max(4, l.al.length + q.al.length)); both.set(l.al); both.set(q.al, l.al.length); this.data('L', both); this.lampSum = l.sum; this.lampN = lampTri.length; this.glassA = q.sum; this.portN = this.portTri.length;
  }
  // Einen einzelnen Strahl auf dem Prozessor verfolgen (für Scharfstellen, Antippen und "Stehen wir im Haus?"). glass = Glas zählt als Hindernis
  cast(o, d, glass = false) {
    const N = this.nodes, T = this.T3, st = [N[3]]; let best = 1e30, id = -1;
    while (st.length) { const c = st.pop(); for (let k = c; k < c + 2; k++) { const q = k * 8; let a = 0, z = best; for (let x = 0; x < 3; x++) { const i = 1 / (d[x] || 1e-12), u = (N[q + x] - o[x]) * i, v = (N[q + 4 + x] - o[x]) * i; a = Math.max(a, Math.min(u, v)); z = Math.min(z, Math.max(u, v)); } if (a > z) continue; const n = N[q + 7]; if (!n) { st.push(N[q + 3]); continue; }
      for (let i = N[q + 3]; i < N[q + 3] + n; i++) { const j = i * 12; if (!glass && T[j + 3] === 1) continue; const ax = T[j + 4], ay = T[j + 5], az = T[j + 6], bx = T[j + 8], by = T[j + 9], bz = T[j + 10], px = d[1] * bz - d[2] * by, py = d[2] * bx - d[0] * bz, pz = d[0] * by - d[1] * bx, f = 1 / (ax * px + ay * py + az * pz), sx = o[0] - T[j], sy = o[1] - T[j + 1], sz = o[2] - T[j + 2], u = (sx * px + sy * py + sz * pz) * f; if (!(u >= 0 && u <= 1)) continue; const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, w = (d[0] * qx + d[1] * qy + d[2] * qz) * f; if (w < 0 || u + w > 1) continue; const t = (bx * qx + by * qy + bz * qz) * f; if (t > 1e-5 && t < best) { best = t; id = i; } } } }
    return id < 0 ? null : { t: best, id, inst: this.S[id * 4 + 3] };
  }
  indoor(eye) { let n = 0; for (let i = 0; i < 48; i++) { const z = (i + .5) / 48, a = i * 2.39996, s = Math.sqrt(1 - z * z); if (this.cast(eye, [Math.cos(a) * s, Math.sin(a) * s, z])) n++; } return n / 48 > .7; }
  // Himmel und Sonne. o: { sky: 0 klar, 1 Wolken, 2 bedeckt, 3 Studio, haze, clouds, rot, dir: Richtung zur Sonne, soft: Schattenweichheit in Grad, power }
  setSky(o) {
    const gl = this.gl, el = Math.asin(o.dir[2]), E = o.sky >= 3 ? [5, 4.9, 4.7] : sunLight(el, o.haze), sig = [...o.dir, o.haze].join(); this.skyRT ||= this.target(1024, 512, ['sky']);
    if (sig !== this.skySig) { this.skySig = sig; const t = skyTable(o.dir, o.haze); this.zen = [0, 1, 2].map(q => { const at = k => t[(((k + 1) * SH_ - 1) * SW_) * 4 + q], mu = o.dir[2], g = .78, g2 = g * g; return at(0) * 3 / (16 * Math.PI) * (1 + mu * mu) + at(1) * 3 / (8 * Math.PI) * (1 - g2) * (1 + mu * mu) / ((2 + g2) * (1 + g2 - 2 * g * mu) ** 1.5) + at(2); }); this.skyTab ||= gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.skyTab); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, SW_, SH_ * 3, 0, gl.RGBA, gl.FLOAT, t); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b); }
    const q = Math.max(0, 3 - el * 180 / Math.PI) / 5.2; this.use('sky', { kN: this.noise, tB: this.skyTab, uZen: this.zen, uDim: Math.exp(-q * q), uRes: [1024, 512], sD: o.dir, uS: [o.sky, o.haze, o.sky === 1 ? o.clouds : 0, o.rot || 0], uSunE: E, uHills: o.hills ?? 1 }); this.draw(this.skyRT, 0, 0, 1024, 512);
    this.mood = o.sky >= 3 ? 1.25 : .36 + .64 * Math.min(1, Math.max(0, (el + .07) / .24)); this.sun = { dir: o.dir, E: E.map(x => x * (o.sky === 2 ? 0 : o.sky === 1 ? 1 - .25 * o.clouds : 1) * (o.power ?? 1)), ang: Math.max(.0047, (o.soft || .27) * Math.PI / 180 * (o.sky >= 3 ? 12 : 1)) };
  }
  // Bildgröße festlegen: full = ganzes Bild, x/y/w/h = Ausschnitt davon (große Bilder rechnen wir in Kacheln)
  size(full, x = 0, y = 0, w = full[0], h = full[1]) {
    this.full = full; this.off = [x, y]; if (this.w !== w || this.h !== h || !this.P) {
      this.dropBuf(); this.w = w; this.h = h; const mk = k => { let t = k === 32 && this.f32 && !this.no32 ? this.target(w, h, [32]) : null; if (t && !t.ok) { this.drop(t); t = null; this.no32 = true; } t ||= this.target(w, h, [16]); if (!t.ok) throw Error('Zu wenig Grafikspeicher für diese Bildgröße.'); return t; };
      this.P = [[mk(32), mk(32)], [mk(16), mk(16)], [mk(16), mk(16)]]; this.X = mk(16); this.Y = mk(16);          // je ein Paar (fertig, nächster) für Bild, Materialfarbe, Richtung und Tiefe
    } this.reset();
  }
  dropBuf() { this.drop(this.P || [], this.X, this.Y); this.P = this.X = this.Y = null; }
  reset() { this.n = 0; this.cy = 0; this.ph = 0; }
  uniforms() {
    const c = this.cam, s = this.sun, o = this.opt, t = this.tex, lamp = o.lamps && this.lampN > 0, sp = s.E[0] + s.E[1] + s.E[2] > .0005, pp = this.inside && this.portN ? sp || lamp ? .5 : .97 : 0; return { tN: t.N, tT: t.T, tM: t.M, tL: t.L, tS: t.S, tSky: this.skyRT.t[0], uMaxB: o.bounces, uIter: o.bounces * 2 + 14, uSteps: 3, uMaxN: 4096, uEps: Math.min(2e-4, Math.max(1e-7, this.diag * 1e-5)), kN: this.noise, uLampN: this.lampN, uGroundI: o.ground ? this.insts.length - 1 : -1, uGround: o.groundZ, uClay: o.clay ? 1 : 0, uSeed: 7, uRes: this.full, uOff: this.off, uLens: c.lens, cE: c.eye, cR: c.right, cU: c.up, cD: c.fwd, cP: c.p, sD: s.dir, sC: s.E.map(x => x * this.exp), sA: s.ang, uExp: this.exp, uClamp: o.clamp || 8, uLampS: this.lampSum || 0, uPS: (1 - pp) * (lamp ? sp ? .55 : 0 : 1), uPortN: pp ? this.portN : 0, uPP: [pp, 1 / (this.glassA || 1)], uHaze: o.haze, uLampOn: lamp ? 1 : 0, uCut: o.cut || [0, 0, 1, 1e9], uCutOn: !!o.cut, uCutC: o.cutCol || [.05, .055, .06] };
  }
  // Einen Teil des nächsten Durchgangs rechnen. Zeilenblöcke, damit weder Browser noch Grafiktreiber hängen bleiben
  async step(ms = 24) {
    const gl = this.gl, u = this.uniforms(); let left = this.budget ||= Math.max(4096, 30000), t0 = performance.now(), px = 0;
    while (left > 0) {
      const rows = Math.max(1, Math.min(this.h - this.cy, Math.ceil(left / this.w))), q = this.P[this.ph]; this.use('trace', { ...u, uMode: this.ph, uN: this.n, tA: q[0].t[0] }); this.draw(q[1], 0, this.cy, this.w, rows); this.cy += rows; const w = this.ph ? .15 : 1; px += rows * this.w * w; left -= rows * this.w * w;
      if (this.cy >= this.h) { this.cy = 0; q.reverse(); if (this.n < 24 && this.ph < 2) { this.ph++; continue; } this.ph = 0; this.n++; break; }      // Farbe und Richtung sind nach 24 Durchgängen genau genug
    }
    await this.done(); const all = Math.max(.5, performance.now() - t0);
    // Der Browser meldet "fertig" oft erst verspätet, besonders wenn das Fenster verdeckt ist. Diese reine Wartezeit messen wir
    // ab und zu mit einem leeren Auftrag und ziehen sie ab, sonst bekäme die Grafikkarte viel zu kleine Aufgaben.
    if (this.turn++ % 12 === 0) { const a = performance.now(); await this.done(); const l = performance.now() - a; this.lat = this.lat === undefined ? l : this.lat * .6 + l * .4; }
    const dt = Math.max(all - this.lat, all * .15, .4), goal = Math.min(160, Math.max(ms, this.lat * 2)); this.cost = this.cost ? this.cost * .85 + all / px * .15 : all / px; this.budget = Math.min(6e6, Math.max(this.w * 2, this.budget * Math.min(1.8, Math.max(.35, goal / dt)))); return this.n;
  }
  // Warten, bis die Grafikkarte alles abgearbeitet hat, ohne die Oberfläche zu blockieren
  async done() {
    const gl = this.gl, f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); while (f && !this.lost) { const r = gl.clientWaitSync(f, 0, 0); if (r === gl.ALREADY_SIGNALED || r === gl.CONDITION_SATISFIED || r === gl.WAIT_FAILED) break; await tick(); } gl.deleteSync(f); if (this.lost) throw Error('Die Grafikkarte wurde zurückgesetzt. Bitte das Rendern neu öffnen.');
  }
  // Belichtung messen: kleines Probebild, Helligkeit wie bei einer Kamera mitteln
  async meter() {
    const { full, off, w, h, P, X, Y } = this, gl = this.gl, k = 96 / Math.max(...full), fw = Math.max(8, Math.round(full[0] * k)), fh = Math.max(8, Math.round(full[1] * k)); this.P = this.X = this.Y = null; this.exp = 1; const cl = this.opt.clamp; this.opt.clamp = 1e4; this.size([fw, fh]); const a = new Float32Array(fw * fh * 4), b = new Float32Array(fw * fh * 4), N = 8; let g = 1;
    // Erst über Felder von 8 x 8 Punkten mitteln (sonst täuscht das Rauschen), dann der Mittelwert der Helligkeitsstufen. Rechnen, bis sich nichts mehr ändert
    for (let last = 0, goal = 8; goal <= 64; goal *= 2) {
      while (this.n < goal) await this.step(80); [a, b].forEach((q, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, this.P[i][0].f); gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, 0, fw, fh, gl.RGBA, gl.FLOAT, q); }); const v = [];
      for (let y = 0; y < fh; y += N) for (let x = 0; x < fw; x += N) { let l = 0, c = 0, m = 0; for (let q = y; q < Math.min(fh, y + N); q++) for (let r = x; r < Math.min(fw, x + N); r++) { const k = (q * fw + r) * 4; l += Math.min(50, a[k] * .2126 + a[k + 1] * .7152 + a[k + 2] * .0722); c += Math.min(1, b[k + 3]); m++; } v.push([Math.log(l / m + 1e-6), m * (.3 + .7 * c / m)]); }
      v.sort((p, q) => p[0] - q[0]); let s = 0, w = 0; v.slice(Math.floor(v.length * .08), Math.ceil(v.length * .94)).forEach(([l, q]) => { s += l * q; w += q; }); g = Math.exp(s / w); if (Math.abs(Math.log(g / (last || 1e-9))) < .08) break; last = g;
    }
    this.exp = Math.min(3e4, .21 * (this.mood ?? 1) / g); this.opt.clamp = cl;
    this.dropBuf(); Object.assign(this, { P, X, Y, w, h, full, off }); this.reset(); return this.exp;
  }
  // Ergebnis auf die Leinwand: entrauschen (abschaltbar) und Tonwerte. crop = Bereich ohne den Überlapp-Rand
  show(adj, crop = [0, 0, this.w, this.h]) {
    if (!this.n) return; const [x, y, w, h] = crop; const [C, F, G] = this.P.map(q => q[0].t[0]); let src = C; const den = adj.denoise !== false;
    if (den) { const px = this.cam.p[3] ? 0 : 2 * this.cam.p[1] / this.full[1]; let a = this.X, b = this.Y; this.use('den', { tC: C, tA1: F, tA2: G, uPass: 0, uN: this.n, uPx: px }); this.draw(a, 0, 0, this.w, this.h); const it = this.n < 200 ? 5 : 4; for (let i = 0; i < it; i++) { this.use('den', { tC: a.t[0], tA1: F, tA2: G, uPass: 1, uStep: 1 << i, uN: this.n, uK: (adj.smooth ?? 1) * 5 / (1 + i * .35), uPx: px }); this.draw(b, 0, 0, this.w, this.h);[a, b] = [b, a]; } src = a.t[0]; }
    if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; } this.use('tone', { tC: src, tA1: F, uO: [x, y], uAdj: [2 ** (adj.ev || 0), adj.contrast || 0, adj.warm || 0, adj.sat || 0], uAdj2: [adj.vignette || 0, 0, 0, 0], uRes: this.full, uOff: this.off, uCurve: adj.curve || 0, uDemod: den, uAlpha: !!adj.alpha }); this.draw(null, 0, 0, w, h);
  }
  free() { const gl = this.gl; this.dropBuf(); this.drop(this.skyRT); Object.values(this.tex).forEach(t => gl.deleteTexture(t)); this.tex = {}; this.skyRT = null; this.S = this.T3 = null; gl.getExtension('WEBGL_lose_context')?.loseContext(); this.lost = true; }
}

// Vorschau-Kugeln der Materialbibliothek: ein kleines Extra-Programm mit einfachem Studiolicht, dieselben Muster
const BALL = HEAD + GLSL + `uniform vec4 m0,m1,m2,m3; uniform float uR; out vec4 o;
vec3 env(vec3 d){ vec3 c=mix(vec3(.30,.29,.28),vec3(.82,.86,.92),smoothstep(-.25,.35,d.z)); c+=1.7*smoothstep(.86,.97,dot(d,normalize(vec3(-.55,-.6,.75)))); c*=1.-.5*smoothstep(.02,.0,abs(d.z+.02)); return c; }
void main(){ vec2 q=(gl_FragCoord.xy/uR*2.-1.)*1.06; float r=length(q); if(r>1.){ o=vec4(0); return; } vec3 n=vec3(q.x,-sqrt(1.-r*r),q.y); float a=.35,ca=cos(a),sa=sin(a); vec3 v=vec3(0,-1,0); vec3 g=n,c; float ro=m1.w; int kind=int(m0.w); vec3 N=vec3(0,-1,0); 
  vec3 p=vec3(atan(n.x,-n.y)*.24,0.,asin(n.z)*.24)*1.25+vec3(.31,.02,.17); vec3 b=N; ksurf(int(m2.x),p,normalize(vec3(.25,0,1)),vec4(0),m2.y,m0.rgb,m1.rgb,m2.z*.8,.37,.0022,3,b,c,ro); n=normalize(n+vec3(b.x,0,b.z)*.8);
  vec3 L=normalize(vec3(-.55,-.7,.8)); float nl=max(dot(n,L),0.),nv=max(dot(n,v),.02); vec3 h=normalize(L+v),R=reflect(-v,n); vec3 F0=kind==1?c:vec3(.04); float al=max(ro*ro,.003),nh=max(dot(n,h),0.),dd=nh*nh*(al*al-1.)+1.,D=al*al/(PI*dd*dd); vec3 F=F0+(1.-F0)*pow(1.-nv,5.)*(1.-ro); 
  vec3 col=(kind==1?vec3(0):c)*(nl*1.5+.42*(n.z*.5+.5)+.12)+min(D,24.)*F0*nl*.6+F*mix(env(R),vec3(.6),ro)*(kind==1?1.05:.9);
  if(kind==2||kind==3){ col=mix(env(-v+n*.5)*mix(vec3(1),m0.rgb,.8),env(R),F.x+.06)*(kind==3?.95:1.); col=mix(col,vec3(.8),kind==3?.45:0.); } if(kind==4) col=m0.rgb*(1.15+.9*pow(nv,2.)); 
  col=col/(1.+col*.28); col=pow(clamp(col,0.,1.),vec3(1./2.2)); float e=1.-smoothstep(1.-2.4/uR,1.,r); o=vec4(col*e,e); }`;
export async function swatches(list, px = 96) {
  const cv = document.createElement('canvas'); cv.width = cv.height = px; const gl = cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false }); if (!gl) return new Map(); const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, BALL]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); } gl.linkProgram(p); const par = gl.getExtension('KHR_parallel_shader_compile'); while (par && !gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR)) await wait(30); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn('Materialkugeln', gl.getProgramInfoLog(p)); return new Map(); }
  gl.useProgram(p); noiseTex(gl); gl.bindVertexArray(gl.createVertexArray()); gl.viewport(0, 0, px, px); const u = n => gl.getUniformLocation(p, n), out = new Map(), c2 = document.createElement('canvas'); c2.width = c2.height = px; const x = c2.getContext('2d'); gl.uniform1f(u('uR'), px);
  for (const [id, m] of list) { gl.uniform4f(u('m0'), ...m.a, m.kind); gl.uniform4f(u('m1'), ...m.b, m.rough); gl.uniform4f(u('m2'), m.pat, m.scale, m.bump, 0); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3); x.clearRect(0, 0, px, px); x.drawImage(cv, 0, 0); out.set(id, c2.toDataURL()); } gl.getExtension('WEBGL_lose_context')?.loseContext(); return out;
}
