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

// --- Die Muster als Shader-Programm (GLSL) ------------------------------------
// uv = Lage auf der Fläche in Metern (u waagerecht, v nach oben), p = Punkt im Raum in Metern.
// Ergebnis: Farbe, Rauheit und Höhe (daraus wird das Relief). foot = Größe eines Bildpunkts in Metern:
// Ist ein Pixel größer als das Muster, blenden wir auf die Durchschnittsfarbe über, sonst flimmert es.
export const GLSL = /* glsl */`
float kh(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float kh2(vec2 p){ return kh(vec3(p,7.31)); }
float kn(vec3 p){ vec3 i=floor(p),f=p-i; f=f*f*(3.-2.*f); return mix(mix(mix(kh(i),kh(i+vec3(1,0,0)),f.x),mix(kh(i+vec3(0,1,0)),kh(i+vec3(1,1,0)),f.x),f.y),mix(mix(kh(i+vec3(0,0,1)),kh(i+vec3(1,0,1)),f.x),mix(kh(i+vec3(0,1,1)),kh(i+vec3(1,1,1)),f.x),f.y),f.z); }
float kf(vec3 p){ return kn(p)*.5+kn(p*2.03+5.1)*.25+kn(p*4.01+9.7)*.125+kn(p*8.05+3.3)*.0625+.03; }
// Unregelmäßige Zellen (Steine, Kies): x = Abstand zum nächsten, y = zum zweitnächsten Kern, z = Zufallszahl der Zelle
vec3 kv(vec2 p){ vec2 i=floor(p),f=p-i; vec3 r=vec3(9.); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),c=i+g; vec2 o=g+.5+.42*(vec2(kh2(c),kh2(c+57.))*2.-1.)-f; float d=length(o); if(d<r.x){ r=vec3(d,r.x,kh2(c+11.)); } else if(d<r.y) r.y=d; } return r; }
float kfade(float size,float foot){ return clamp(size/(foot*1.5+1e-9)-.6,0.,1.); }
// Rechteckraster mit Fuge: liefert 0 in der Fuge, 1 auf dem Stein; id = Nummer des Steins
float kgrid(vec2 uv,vec2 sz,float off,float gap,out vec2 id){ vec2 q=uv/sz; float r=floor(q.y); q.x+=off*r; id=floor(q); vec2 f=(q-id)*sz; vec2 d=min(f,sz-f); return smoothstep(gap*.35,gap*.75,min(d.x,d.y)); }
void kpat(int k,vec2 uv,vec3 p,vec3 dir,float s,vec3 a,vec3 b,float rnd,float foot,out vec3 c,inout float ro,out float h){
  c=a; h=0.; vec2 id; p/=s; uv/=s; foot/=s;
  if(k==0){ return; }
  if(k==1){ float g=kf(p*70.); float f=kn(p*210.); h=(g*.0007+f*.0006)*kfade(.01,foot); c=a*(.95+.1*kf(p*.7))*(1.-.12*(.5-f)*kfade(.008,foot)); return; }
  if(k==2||k==3){ float g=kf(p*1.6),t=kf(p*11.); c=a*(.8+.26*g+.14*t); float po=smoothstep(.78,.86,kn(p*95.))*kfade(.01,foot); c*=1.-.35*po; h=-po*.002+t*.001; ro+=.12*(t-.5);
    if(k==3){ float m=kgrid(uv,vec2(2.5,1.25),0.,.012,id); c=mix(b,c*(.94+.12*kh2(id)),m); h+=m*.003; vec2 q=(uv/vec2(2.5,1.25)-id)*vec2(2.5,1.25); vec2 e=vec2(min(q.x,2.5-q.x)-.35,min(q.y,1.25-q.y)-.3); float l=smoothstep(.013,.017,length(e)); c*=mix(.35,1.,l); h-=(1.-l)*.008; } return; }
  if(k==4){ float m=kgrid(uv,vec2(.25,.0833),.5,.012,id),w=kfade(.05,foot),r=kh2(id); vec3 st=a*(.72+.55*r)*(.86+.28*kf(p*34.)); st=mix(st,st*vec3(.62,.6,.64),step(.86,kh2(id+31.))); c=mix(mix(b,a,.82),mix(b*(.8+.4*kn(p*160.)),st,m),w); h=(m*.006+kf(p*90.)*.0015*m)*w; ro=mix(.95,ro,m); return; }
  if(k==5){ float m=kgrid(uv,vec2(.3),0.,.004,id),w=kfade(.05,foot); c=mix(mix(b,a,.97),mix(b,a*(.965+.07*kh2(id))*(.97+.06*kf(p*6.)),m),w); h=m*.0015*w; ro=mix(.9,ro,m); return; }
  if(k==6||k==7){ // Holz: Maserung läuft in Richtung dir, Dielen bekommen zusätzlich Stöße
    vec3 q=p; vec2 g=vec2(dot(p,dir),0.); vec3 t=normalize(abs(dir.z)>.9?cross(dir,vec3(1,0,0)):cross(dir,vec3(0,0,1))),n=cross(dir,t); float x=dot(p,t),y=dot(p,n),m=1.,r=rnd; 
    if(k==6){ float wd=.14; float ro2=floor(x/wd); float l=g.x/1.9+kh2(vec2(ro2,3.)); vec2 cid=vec2(ro2,floor(l)); r=fract(kh2(cid)+rnd); float fx=x-ro2*wd; float fl=(l-cid.y)*1.9; m=smoothstep(.0008,.0024,min(min(fx,wd-fx),min(fl,1.9-fl))); }
    float ring=kn(vec3(g.x*.9+r*50.,x*11.+r*20.,y*11.)); float gr=.5+.5*sin((ring*9.+x*30.+r*9.)*2.2); float fine=kn(vec3(g.x*7.+r*31.,x*260.,y*260.)); float w=kfade(.004,foot);
    vec3 dk=dot(b,b)>0.&&k==7?b:a*.55; c=mix(dk,a,.55+.45*mix(.6,gr,kfade(.03,foot)))*(.82+.3*r)*(1.-.22*(fine-.35)*w); float w2=kfade(.02,foot); c=mix(c,b,(1.-m)*w2*(k==6?1.:0.)); h=(m*.002-fine*.0004*w)*w2; ro+=.12*(fine-.5); return; }
  if(k==8||k==20){ vec2 sz=vec2(.3,.34); vec2 q=uv/sz; float r=k==8?floor(q.y):0.; q.x+=.5*mod(r,2.)*0.; id=vec2(floor(q.x),r); float x=fract(q.x),y=fract(q.y),w=kfade(.12,foot),z=kh2(id+floor(rnd*97.));
    float wave=x<.68?sin(x/.68*3.14159):-.55*sin((x-.68)/.32*3.14159); h=(wave*.022+(k==8?(1.-y)*.02:0.))*w; c=a*(.78+.4*z)*(.9+.2*kf(p*18.)); c*=mix(1.,smoothstep(0.,.05,min(x,1.-x))*.45+.55,w); if(k==8) c*=mix(1.,smoothstep(0.,.07,y)*.6+.4,w); return; }
  if(k==9){ float w=kfade(.02,foot); float g=kf(p*.55),g2=kf(p*4.3+3.); float bl=kn(p*vec3(210.,210.,40.))*.6+kn(p*vec3(90.,90.,20.))*.4; c=mix(a,b,smoothstep(.35,.75,g)*.55)*(.72+.5*g2); c*=mix(1.,.62+.72*bl,w); h=bl*.012*w+g2*.012*kfade(.2,foot); return; }
  if(k==10){ float m=kgrid(uv,vec2(.2,.1),.5,.007,id),w=kfade(.04,foot); c=mix(mix(b,a,.85),mix(b*.8,a*(.78+.42*kh2(id))*(.85+.3*kf(p*28.)),m),w); h=(m*.006+kf(p*60.)*.002)*w; return; }
  if(k==11){ vec3 v=kv(uv*34.); float w=kfade(.025,foot); float d=clamp((v.y-v.x)*2.2,0.,1.); c=mix(mix(b,a,.75),mix(b*.5,a*(.6+.8*v.z),smoothstep(0.,.35,d)),w); h=sqrt(d)*.012*w; return; }
  if(k==12){ float g=kf(p*2.1),t=kf(p*24.); c=mix(b,a,g)*(.65+.7*t); h=t*.02*kfade(.03,foot); return; }
  if(k==13){ float g=kn(p*230.),w=kfade(.004,foot); c=a*(.86+.25*kf(p*.8))*mix(1.,.6+.85*g,w); h=g*.002*w; return; }
  if(k==14){ vec3 v=kv(uv*vec2(3.1,4.6)); float d=v.y-v.x,w=kfade(.1,foot),m=smoothstep(.05,.13,d); vec3 st=a*(.62+.7*v.z)*(.78+.42*kf(p*9.)); c=mix(mix(b,a,.85),mix(b*(.85+.3*kn(p*120.)),st,m),w); h=(m*.02+kf(p*14.)*.012*m)*w; return; }
  if(k==15){ vec3 t=normalize(abs(dir.z)>.9?cross(dir,vec3(1,0,0)):cross(dir,vec3(0,0,1))); float g=kn(vec3(dot(p,dir)*3.,dot(p,t)*900.,dot(p,cross(dir,t))*900.)); float w=kfade(.0015,foot); ro+=.16*(g-.5)*w; c=a*(1.-.1*g*w); return; }
  if(k==16){ vec2 q=uv*420.; float g=sin(q.x)*sin(q.y),w=kfade(.012,foot); c=a*(.9+.16*kf(p*5.))*(1.+.18*g*w); h=g*.0006*w; return; }
  if(k==17){ float g=kn(vec3(uv*vec2(60.,340.),1.)),g2=kn(vec3(uv*vec2(340.,60.),4.)); c=mix(b,a,.45+.55*max(g,g2))*(.88+.22*kf(p*3.)); h=g*.0004*kfade(.006,foot); return; }
  if(k==18){ float g=kf(p*1.4+kf(p*2.7)*1.7),v=1.-smoothstep(0.,.055,abs(g-.5)); float v2=1.-smoothstep(0.,.02,abs(kf(p*3.1+7.)-.52)); c=mix(a*(.94+.08*kf(p*5.)),b,v*.42+v2*.22); return; }
  if(k==19){ float m=kgrid(uv,vec2(.3,.2),.5,.004,id),w=kfade(.06,foot); float y=fract(uv.y/.2); c=a*(.7+.55*kh2(id))*(.85+.3*kf(p*vec3(30.))); c*=mix(1.,mix(.45,1.,m)*smoothstep(0.,.1,y),w); h=((1.-y)*.008+kf(p*26.)*.003)*w; return; }
  if(k==21){ h=(kn(vec3(p.xy*2.3,p.z))*.02+kn(vec3(p.xy*7.+3.,1.))*.006)*kfade(.2,foot); return; }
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
