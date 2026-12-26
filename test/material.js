// ============================================================================
// material.js – die Materialbibliothek.
//
// Ein Material besteht aus ein paar Zahlen (Farbe, Rauheit, Größe …) und einem
// Muster. Die Muster (Klinker, Dielen, Beton …) sind keine Fotos, sondern
// kleine Formeln, die auf der Grafikkarte laufen ("prozedural"). Vorteile:
//   - keine Bilddateien, die App bleibt klein
//   - scharf bei jeder Auflösung, auch bei einem A1-Plakat
//   - echte Maße: ein Klinker ist immer 24 x 7,1 cm groß
// Dieselben Formeln benutzt die Ansicht "Gerendert" und der Raytracer.
// ============================================================================

// Art des Materials (muss zu den Zahlen im Shader unten passen)
export const KIND = { fest: 0, metall: 1, glas: 2, milch: 3, licht: 4, wasser: 5, laub: 6 };
// Muster-Nummern
const P = { uni: 0, putz: 1, beton: 2, schalung: 3, klinker: 4, fliese: 5, dielen: 6, holz: 7, ziegel: 8, gras: 9, pflaster: 10, kies: 11, erde: 12, asphalt: 13, stein: 14, metall: 15, stoff: 16, gfk: 17, marmor: 18, schiefer: 19, ziegelreihe: 20, wasser: 21 };
// id: [Name, Gruppe, Farbe, Muster, Rauheit, Art, zweite Farbe (Fuge), Musterhöhe, Größe, Leuchtkraft]
const M = {
  farbe: ['Farbe matt', 'Farbe', '#d8d5cf', P.uni, .8], lack: ['Lack glänzend', 'Farbe', '#c9ced4', P.uni, .18], seide: ['Lack seidenmatt', 'Farbe', '#d5d7d9', P.uni, .42], keramik: ['Sanitärkeramik', 'Farbe', '#f4f4f1', P.uni, .08],
  putz: ['Putz fein', 'Wand', '#e9e5dc', P.putz, .92, 0, '#000000', .35], rauputz: ['Rauputz', 'Wand', '#dfe4e6', P.putz, .95, 0, '#000000', 1, 1.7], klinker: ['Klinker rot', 'Wand', '#94503b', P.klinker, .82, 0, '#a29a8d', .8], klinkerhell: ['Klinker hell', 'Wand', '#c9b595', P.klinker, .85, 0, '#cfc9bd', .8], kanalklinker: ['Kanalklinker', 'Wand', '#5b3a33', P.klinker, .45, 0, '#8d8a84', .7], beton: ['Beton', 'Wand', '#a9a7a1', P.beton, .85, 0, '#000000', .4], sichtbeton: ['Sichtbeton', 'Wand', '#b3b1ab', P.schalung, .62, 0, '#77756f', .5], naturstein: ['Naturstein', 'Wand', '#a39a8a', P.stein, .88, 0, '#c2bcae', 1],
  fliesen: ['Fliesen', 'Boden', '#e4e4df', P.fliese, .16, 0, '#b9b8b3', .5], feinstein: ['Feinsteinzeug 60 × 60', 'Boden', '#b9b5ac', P.fliese, .38, 0, '#918e87', .4, 2], dielen: ['Dielen Eiche', 'Boden', '#b98d5c', P.dielen, .45, 0, '#3a2716', .5], terrasse: ['Terrassendielen', 'Boden', '#8f6641', P.dielen, .7, 0, '#1c130b', .8], marmor: ['Marmor', 'Boden', '#e9e7e2', P.marmor, .12, 0, '#8d8f93', 0], pflaster: ['Pflaster', 'Boden', '#b7ab96', P.pflaster, .9, 0, '#8a806e', .9], asphalt: ['Asphalt', 'Boden', '#4a4b4d', P.asphalt, .93, 0, '#000000', .7], kies: ['Kies', 'Boden', '#a69c8b', P.kies, .95, 0, '#5d564b', 1], erde: ['Erde', 'Boden', '#6f5640', P.erde, 1, 0, '#4a3828', 1], rasen: ['Rasen', 'Boden', '#526730', P.gras, 1, 0, '#74763f', 1],
  ziegel: ['Dachziegel', 'Dach', '#a5492e', P.ziegel, .75, 0, '#000000', 1], ziegelreihe: ['Dachziegel (Reihen gezeichnet)', 'Dach', '#a5492e', P.ziegelreihe, .75, 0, '#000000', 1], schiefer: ['Schiefer', 'Dach', '#4b5058', P.schiefer, .55, 0, '#22252a', .8], blech: ['Stehfalzblech', 'Dach', '#7d858c', P.uni, .38, 1],
  eiche: ['Eiche', 'Holz', '#b78f5e', P.holz, .5, 0, '#7d5832', .3], kiefer: ['Kiefer', 'Holz', '#d5ab72', P.holz, .55, 0, '#a87540', .3], nuss: ['Nussbaum', 'Holz', '#6d4a31', P.holz, .42, 0, '#3f281a', .3], holzfarbe: ['Holz, Ebenenfarbe', 'Holz', '#8a5f3b', P.holz, .55, 0, '', .35],
  edelstahl: ['Edelstahl gebürstet', 'Metall', '#c8cacb', P.metall, .3, 1], chrom: ['Chrom', 'Metall', '#dfe1e3', P.uni, .05, 1], alu: ['Aluminium', 'Metall', '#d5d6d8', P.uni, .36, 1], stahl: ['Stahl lackiert', 'Metall', '#3b4346', P.uni, .38], guss: ['Gusseisen', 'Metall', '#3a3a3b', P.beton, .55, 1, '#000000', .6], kupfer: ['Kupfer', 'Metall', '#d98e68', P.uni, .24, 1], messing: ['Messing', 'Metall', '#dcb562', P.uni, .2, 1],
  glas: ['Klarglas', 'Glas und Wasser', '#eef6f6', P.uni, 0, 2], getoent: ['Glas getönt', 'Glas und Wasser', '#9fb5b8', P.uni, 0, 2], milchglas: ['Milchglas', 'Glas und Wasser', '#e8f0f0', P.uni, .35, 3], spiegel: ['Spiegel', 'Glas und Wasser', '#f0f2f2', P.uni, 0, 1], wasser: ['Wasser', 'Glas und Wasser', '#17383f', P.wasser, .02, 5, '#000000', .5],
  kunststoff: ['Kunststoff', 'Kanal und Technik', '#c4c7c9', P.uni, .32], kg: ['KG-Rohr orange', 'Kanal und Technik', '#c4601f', P.uni, .34], pe: ['PE schwarz', 'Kanal und Technik', '#1d1e20', P.uni, .4], steinzeug: ['Steinzeug glasiert', 'Kanal und Technik', '#6e3a25', P.uni, .14], gfk: ['GFK-Schlauchliner', 'Kanal und Technik', '#c9bd97', P.gfk, .22, 0, '#a08f63', .2], harz: ['Epoxidharz', 'Kanal und Technik', '#b08d57', P.uni, .1], gummi: ['Gummi', 'Kanal und Technik', '#26272a', P.uni, .7],
  stoff: ['Stoff', 'Weiteres', '#a7a198', P.stoff, 1, 0, '#000000', .6], laub: ['Laub', 'Weiteres', '#56752f', P.uni, .7, 6], licht: ['Leuchte warm', 'Weiteres', '#ffd9a0', P.uni, 1, 4, '#000000', 0, 1, 14], lichtkalt: ['Leuchte kalt', 'Weiteres', '#e6f0ff', P.uni, 1, 4, '#000000', 0, 1, 14],
};
export const MATS = Object.fromEntries(Object.entries(M).map(([id, [name, group, col, pat, rough, kind = 0, col2 = '#000000', bump = 0, scale = 1, glow = 0]]) => [id, { id, name, group, col, pat, rough, kind, col2, bump, scale, glow }]));

// Automatik: vom Ebenennamen aufs Material schließen (deutsch, englisch, türkisch). Reihenfolge = Wichtigkeit
const AUTO = [
  [/milchglas|buzlu|satin/i, 'milchglas'], [/spiegel|mirror|ayna/i, 'spiegel'], [/glas(?!ur)|glass|\bcam\b|verglas/i, 'glas'], [/leuchte|lampe|\blight|aydınlatma|\blamp/i, 'licht'], [/wasserfläche|teich|\bpool|havuz|\bwater\b/i, 'wasser'],
  [/naturstein|bruchstein|findling|trockenmauer/i, 'naturstein'], [/kanalklinker/i, 'kanalklinker'], [/klinker|mauerwerk|ziegelwand|brick|tuğla/i, 'klinker'], [/dachziegel|dachstein|kiremit|roof tile/i, 'ziegel'], [/schiefer|slate/i, 'schiefer'], [/rinne|fallrohr|blech|oluk/i, 'blech'],
  [/außenputz|aussenputz|rauputz|dış sıva|fassade|facade/i, 'rauputz'], [/putz|decke\b|decken|trockenbau|tavan|sıva|plaster/i, 'putz'], [/sichtbeton/i, 'sichtbeton'], [/terrassendiele|teras ahşab|decking/i, 'terrasse'], [/diele|parkett|laminat|parke|floorboard/i, 'dielen'],
  [/bodenfliese|zemin seramiği/i, 'feinstein'], [/fliese|\btile/i, 'fliesen'], [/keramik|sanitär|vitrifiye|ceramic/i, 'keramik'], [/armatur|batarya|chrom/i, 'chrom'], [/fensterbank|fensterbänke|denizlik|marmor|mermer|marble/i, 'marmor'], [/arbeitsplatte|tezgah|worktop/i, 'marmor'],
  [/gfk|liner|hutprofil|hütchen/i, 'gfk'], [/manschette|edelstahl|quick.?lock|stainless/i, 'edelstahl'], [/steinzeug|clay pipe/i, 'steinzeug'], [/schachtabdeckung|deckel|gusseisen|\bguss\b/i, 'guss'], [/abwasser|\bkg\b|atık su/i, 'kunststoff'], [/haltung|rohr|kanal|zulauf|stutzen|\bpipe|boru/i, 'kunststoff'],
  [/griff|beschl|metallteil|kol ve mente/i, 'edelstahl'], [/geländer|korkuluk|stahl|çelik|steel|garagentor|garaj kapısı/i, 'stahl'], [/rasen|gras|wiese|gel(ä|ae)nde|arazi|terrain|grass|\bçim/i, 'rasen'], [/pflanz|bitki|baum(?!eet)|strauch|hecke|laub|tree|plant/i, 'laub'], [/pflaster|gehweg|kaplama|paving/i, 'pflaster'], [/asphalt|straße|strasse|road/i, 'asphalt'], [/schotter|kies|gravel|stabilize/i, 'kies'], [/erdreich|\berde\b|soil|toprak/i, 'erde'],
  [/sparren|lattung|schalung|balken|pfette|pfosten|stirnbrett|holz|wood|ahşap|ahşab|zarge|türblatt|türblätter|blendrahmen|flügel|möbel|schrank|schränke|mobilya|dolap/i, 'holzfarbe'], [/estrich|beton|fundament|bodenplatte|schacht|bauwerk|mörtel|concrete|decke|temel|kolon|stütze/i, 'beton'], [/wand|wände|mauer|duvar|\bwall/i, 'putz'], [/auto|araba|\bcar\b|gerät|cihaz/i, 'lack']];
export const guess = name => AUTO.find(([x]) => x.test(name || ''))?.[1] || null;

// sRGB (0…255) -> lineares Licht. Rechnen muss man immer mit linearen Werten, sonst werden Mischungen zu dunkel.
export const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
export const hexRGB = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));

// --- Zufallswürfel ---------------------------------------------------------------
// 64 x 64 x 64 Zufallszahlen als 3D-Textur. Die Grafikkarte mischt Nachbarwerte beim Auslesen von selbst,
// so kostet ein weiches Rauschen einen einzigen Zugriff statt acht Formeln.
export const NOISE = 64; let cube = null;
export function noiseData() { if (cube) return cube; cube = new Uint8Array(NOISE ** 3); let s = 1234567; for (let i = 0; i < cube.length; i++) { s = Math.imul(s ^ s >>> 15, 2246822519) + 0x9e3779b9 | 0; let x = Math.imul(s ^ s >>> 13, 3266489917); cube[i] = (x ^ x >>> 16) >>> 0 & 255; } return cube; }

// --- Die Muster als Shader-Programm (GLSL) ------------------------------------
// uv = Lage auf der Fläche in Metern (u waagerecht, v nach oben), p = Punkt im Raum in Metern.
// Ergebnis: Farbe, Rauheit und Höhe (daraus wird das Relief). foot = Größe eines Bildpunkts in Metern:
// Ist ein Pixel größer als das Muster, blenden wir auf die Durchschnittsfarbe über, sonst flimmert es.
//
// Wichtig für Windows: Der dortige Übersetzer setzt jede Funktion an jeder Aufrufstelle komplett ein.
// Deshalb legt jedes Muster zuerst nur fest, WO es Rauschen und Fugen braucht (Teil 1), ausgewertet wird
// einmal für alle gemeinsam (Teil 2), und erst am Ende mischt jedes Muster seine Farbe (Teil 3).
export const GLSL = /* glsl */`
uniform highp sampler3D kN;
float kh(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float kh2(vec2 p){ return kh(vec3(p,7.31)); }
float kn(vec3 p){ vec3 i=floor(p),f=p-i; return textureLod(kN,(i+f*f*(3.-2.*f)+.5)/64.,0.).r; }
float kf(vec3 p){ return kn(p)*.5+kn(p*2.03+5.1)*.25+kn(p*4.01+9.7)*.125+kn(p*8.05+3.3)*.0625+.03; }
// Unregelmäßige Zellen (Steine, Kies): x = Abstand zum nächsten, y = zum zweitnächsten Kern, z = Zufallszahl der Zelle
vec3 kv(vec2 p){ vec2 i=floor(p),f=p-i; vec3 r=vec3(9.); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),c=i+g; vec2 o=g+.5+.42*(vec2(kh2(c),kh2(c+57.))*2.-1.)-f; float d=length(o); if(d<r.x) r=vec3(d,r.x,kh2(c+11.)); else if(d<r.y) r.y=d; } return r; }
float kfade(float size,float foot){ return clamp(size/(foot*1.5+1e-9)-.6,0.,1.); }
void kpat(int k,vec2 uv,vec3 p,vec3 dir,float s,vec3 a,vec3 b,float rnd,float foot,out vec3 c,inout float ro,out float h){
  c=a; h=0.; p/=s; uv/=s; foot/=s; 
  // Teil 1: Koordinaten. A = Wolken (grob bis fein), B und C = einfaches Rauschen, gs = Steingröße, gp = Fuge, w = Ausblenden
  vec3 qa=p,qb=p,qc=p; vec2 gs=vec2(1.),q=uv; float of=0.,gp=0.,ws=.01,cs=0.; vec3 cr=normalize(abs(dir.z)>.9?cross(dir,vec3(1,0,0)):cross(dir,vec3(0,0,1))),cn=cross(dir,cr); float gx=dot(p,dir),wx=dot(p,cr),wy=dot(p,cn),r=rnd,m=1.;
  if(k==1){ qa*=.7; qb*=210.; qc*=70.; } else if(k==2){ qa*=2.6; qb*=95.; qc*=11.; } else if(k==3){ qa*=2.6; qb*=95.; qc*=11.; gs=vec2(2.5,1.25); gp=.012; ws=1.; }
  else if(k==4){ qb*=90.; qc*=34.; gs=vec2(.25,.0833); of=.5; gp=.012; ws=.05; } else if(k==5){ qa*=6.; gs=vec2(.3); gp=.004; ws=.05; }
  else if(k==6||k==7){ if(k==6){ float row=floor(wx/.14),l=gx/1.9+kh2(vec2(row,3.)); r=fract(kh2(vec2(row,floor(l)))+rnd); float fx=wx-row*.14,fl=fract(l)*1.9; m=smoothstep(.0008,.0024,min(min(fx,.14-fx),min(fl,1.9-fl))); } qc=vec3(gx*.9+r*50.,wx*11.+r*20.,wy*11.); qb=vec3(gx*7.+r*31.,wx*260.,wy*260.); ws=.004; }
  else if(k==8||k==20){ gs=vec2(.3,k==8?.34:1e4); qc*=18.; ws=.12; } else if(k==9){ qa*=.55; qb*=vec3(210.,210.,40.); qc*=4.3; ws=.02; } else if(k==10){ qb*=60.; qc*=28.; gs=vec2(.2,.1); of=.5; gp=.007; ws=.04; }
  else if(k==11){ cs=34.; ws=.025; } else if(k==12){ qa*=2.1; qb*=60.; qc*=24.; ws=.03; } else if(k==13){ qa*=.8; qb*=230.; ws=.004; } else if(k==14){ q=uv*vec2(.67,1.); cs=4.6; qa*=9.; qb*=120.; qc*=14.; ws=.1; }
  else if(k==15){ qb=vec3(gx*3.,wx*900.,wy*900.); ws=.0015; } else if(k==16){ qa*=5.; ws=.012; } else if(k==17){ qa*=3.; qb=vec3(uv*vec2(60.,340.),1.); qc=vec3(uv*vec2(340.,60.),4.); ws=.006; } else if(k==18){ qa=p*1.4+kn(p*2.7)*1.7; qc=p*3.1+7.; }
  else if(k==19){ qb*=26.; qc*=30.; gs=vec2(.3,.2); of=.5; gp=.004; ws=.06; } else if(k==21){ qc=vec3(p.xy*2.3,p.z); qb=vec3(p.xy*7.+3.,1.); ws=.2; }
  // Teil 2: gemeinsam auswerten
  float A=kf(qa),B=kn(qb),C=kn(qc),w=kfade(ws,foot); vec2 g=uv/gs; g.x+=of*floor(g.y); vec2 id=floor(g),fr=(g-id)*gs,ed=min(fr,gs-fr); float z=kh2(id+(k==8||k==20?floor(rnd*97.):0.)); if(gp>0.) m=smoothstep(gp*.35,gp*.75,min(ed.x,ed.y)); vec3 v=vec3(0); if(cs>0.) v=kv(q*cs); g-=id;
  // Teil 3: Farbe und Höhe
  if(k==1){ h=(C*.0007+B*.0006)*w; c=a*(.95+.1*A)*(1.-.12*(.5-B)*w); }
  else if(k==2||k==3){ float po=smoothstep(.78,.9,B)*kfade(.01,foot); c=a*(.8+.3*A+.1*C)*(1.-.35*po); h=-po*.002+C*.0006; ro+=.1*(C-.5); if(k==3){ c=mix(b,c*(.94+.12*z),m); h+=m*.003; vec2 e=vec2(ed.x-.35,ed.y-.3); float l=smoothstep(.013,.017,length(e)); c*=mix(.35,1.,l); h-=(1.-l)*.008; } }
  else if(k==4){ vec3 st=a*(.72+.55*z)*(.84+.3*C); if(kh2(id+31.)>.86) st*=vec3(.62,.6,.64); c=mix(mix(b,a,.82),mix(b*(.8+.4*B),st,m),w); h=(m*.006+B*.0015*m)*w; ro=mix(.95,ro,m); }
  else if(k==5){ c=mix(mix(b,a,.97),mix(b,a*(.965+.07*z)*(.97+.06*A),m),w); h=m*.0015*w; ro=mix(.9,ro,m); }
  else if(k==6||k==7){ float gr=.5+.5*sin((C*9.+wx*30.+r*9.)*2.2),w2=kfade(.02,foot); vec3 dk=k==7?b:a*.55; c=mix(dk,a,.55+.45*mix(.6,gr,kfade(.03,foot)))*(.82+.3*r)*(1.-.22*(B-.35)*w); if(k==6) c=mix(c,b,(1.-m)*w2); h=(m*.002-B*.0004*w)*w2; ro+=.12*(B-.5)*w; }
  else if(k==8||k==20){ float x=g.x,y=g.y,wv=x<.68?sin(x/.68*3.14159):-.55*sin((x-.68)/.32*3.14159); h=wv*.022*w; c=a*(.78+.4*z)*(.9+.2*C)*mix(1.,smoothstep(0.,.05,min(x,1.-x))*.45+.55,w); if(k==8){ h+=(1.-y)*.02*w; c*=mix(1.,smoothstep(0.,.07,y)*.6+.4,w); } }
  else if(k==9){ c=mix(a,b,smoothstep(.35,.75,A)*.55)*(.74+.46*C)*mix(1.,.62+.72*B,w); h=B*.012*w+C*.012*kfade(.2,foot); }
  else if(k==10){ c=mix(mix(b,a,.85),mix(b*.8,a*(.78+.42*z)*(.85+.3*C),m),w); h=(m*.006+B*.002)*w; }
  else if(k==11){ float d=clamp((v.y-v.x)*2.2,0.,1.); c=mix(mix(b,a,.75),mix(b*.5,a*(.6+.8*v.z),smoothstep(0.,.35,d)),w); h=sqrt(d)*.012*w; }
  else if(k==12){ c=mix(b,a,A)*(.65+.4*C+.3*B); h=(C+B*.4)*.015*w; } else if(k==13){ c=a*(.86+.25*A)*mix(1.,.6+.85*B,w); h=B*.002*w; }
  else if(k==14){ float mm=smoothstep(.05,.13,v.y-v.x); vec3 st=a*(.62+.7*v.z)*(.78+.42*A); c=mix(mix(b,a,.85),mix(b*(.85+.3*B),st,mm),w); h=(mm*.02+C*.012*mm)*w; }
  else if(k==15){ ro+=.16*(B-.5)*w; c=a*(1.-.1*B*w); } else if(k==16){ float t=sin(uv.x*420.)*sin(uv.y*420.); c=a*(.9+.16*A)*(1.+.18*t*w); h=t*.0006*w; }
  else if(k==17){ c=mix(b,a,.45+.55*max(B,C))*(.88+.22*A); h=B*.0004*w; } else if(k==18){ float t=1.-smoothstep(0.,.055,abs(A-.5)),t2=1.-smoothstep(0.,.03,abs(C-.52)); c=mix(a*(.95+.06*B),b,t*.42+t2*.2); }
  else if(k==19){ c=a*(.7+.55*z)*(.85+.3*C)*mix(1.,mix(.45,1.,m)*smoothstep(0.,.1,g.y),w); h=((1.-g.y)*.008+B*.003)*w; } else if(k==21) h=(C*.02+B*.006)*w;
}
// Farbe, Rauheit und Normale eines Flächenpunkts. n = Flächennormale, wird vom Relief leicht gekippt.
// cyl = Mittelpunkt und Art der Abwicklung: 0 = ebene Fläche, 1 = rund um eine senkrechte Achse (Schacht), 2 = rund um dir (Rohr)
// Relief: Muster an drei eng benachbarten Stellen auswerten, aus den Höhenunterschieden folgt die Neigung.
// Das läuft absichtlich als Schleife: Grafiktreiber kopieren Funktionen an jede Aufrufstelle, dreimal wäre das Programm riesig.
void ksurf(int k,vec3 p,vec3 dir,vec4 cyl,float s,vec3 a,vec3 b,float bump,float rnd,float foot,int steps,inout vec3 n,out vec3 c,inout float ro){
  c=a; if(k==0) return;
  vec3 t,bt; vec2 uv;
  if(cyl.w>.5){ vec3 ax=cyl.w<1.5?vec3(0,0,1):dir,q=p-cyl.xyz; float v=dot(q,ax); vec3 r=q-ax*v; float R=max(length(r),1e-4); vec3 x=normalize(abs(ax.z)>.9?cross(ax,vec3(0,1,0)):cross(ax,vec3(0,0,1))),y=cross(ax,x); t=cross(ax,r/R); bt=ax; uv=vec2(atan(dot(r,y),dot(r,x))*R,v); if(abs(dot(n,ax))>.7){ bt=r/R; uv.y=R; } }   // Stirnfläche: Muster läuft im Kreis
  else { t=abs(n.z)>.985?vec3(1,0,0):normalize(vec3(-n.y,n.x,0.)); bt=cross(n,t); uv=vec2(dot(p,t),dot(p,bt)); }
  float e=max(.0012*s,foot*.6),h0=0.,hx=0.,hy=0.,r0=ro; vec3 c0=a;
  for(int i=0;i<steps;i++){ float h,r=r0; vec3 cc,d=i==1?t*e:i==2?bt*e:vec3(0); kpat(k,uv+(i==1?vec2(e,0):i==2?vec2(0,e):vec2(0)),p+d,dir,s,a,b,rnd,foot,cc,r,h); if(i==0){ c0=cc; ro=r; h0=h; hx=h; hy=h; if(bump<=0.) break; } else if(i==1) hx=h; else hy=h; }
  vec2 g=clamp(vec2(hx-h0,hy-h0)*s/e*bump*1.6,-1.2,1.2); n=normalize(n-t*g.x-bt*g.y);
  c=clamp(c0,0.,1.); ro=clamp(ro,.02,1.);
}`;
