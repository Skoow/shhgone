"use strict";
/* Shhgone, plateau de studio.
   Une seule prise de vue en WebGL2, sans bibliothèque : le défilement donne le temps de la scène.
   1. Maths  2. Formes  3. Lumière et matières (GLSL)  4. Scénario  5. Rendu  6. Repères HTML  7. Page */

/* ───────── 1. Maths ───────── */
const RAD = Math.PI / 180;
const borne = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mel = (a, b, t) => a + (b - a) * t;
const doux = (a, b, x) => { const t = borne((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const sortie = (t) => 1 - Math.pow(1 - borne(t), 4);

function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let l = 0; l < 4; l++)
    o[c * 4 + l] = a[l] * b[c * 4] + a[4 + l] * b[c * 4 + 1] + a[8 + l] * b[c * 4 + 2] + a[12 + l] * b[c * 4 + 3];
  return o;
}
/* Position, rotations (lacet, tangage, roulis, en degrés), échelle. */
function pose(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const [a, b, c] = [rx * RAD, ry * RAD, rz * RAD];
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  return new Float32Array([
    (cb * cc + sb * sa * sc) * sx, ca * sc * sx, (-sb * cc + cb * sa * sc) * sx, 0,
    (-cb * sc + sb * sa * cc) * sy, ca * cc * sy, (sb * sc + cb * sa * cc) * sy, 0,
    sb * ca * sz, -sa * sz, cb * ca * sz, 0, x, y, z, 1]);
}
const point = (m, x, y, z) => [0, 1, 2, 3].map((i) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i]);
/* Interpolation cubique monotone : la caméra ne s'arrête pas aux poses, mais ne dépasse jamais. */
function piste(cles) {
  const n = cles.length, X = cles.map((k) => k[0]), Y = cles.map((k) => k[1]), d = Y[0].length;
  const pente = (i, c) => (Y[i + 1][c] - Y[i][c]) / (X[i + 1] - X[i]);
  const T = X.map((_, i) => Y[0].map((_, c) => {
    if (i === 0 || i === n - 1) return 0;
    const a = pente(i - 1, c), b = pente(i, c);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  }));
  return (u) => {
    if (u <= X[0]) return Y[0];
    if (u >= X[n - 1]) return Y[n - 1];
    let i = 0; while (u > X[i + 1]) i++;
    const h = X[i + 1] - X[i], t = (u - X[i]) / h, t2 = t * t, t3 = t2 * t, r = new Array(d);
    for (let c = 0; c < d; c++)
      r[c] = (2 * t3 - 3 * t2 + 1) * Y[i][c] + (t3 - 2 * t2 + t) * h * T[i][c] + (3 * t2 - 2 * t3) * Y[i + 1][c] + (t3 - t2) * h * T[i + 1][c];
    return r;
  };
}
const lin = (hex) => [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));

/* ───────── 2. Formes ───────── */
/* Unité : le décimètre. Un téléphone de 72 × 150 × 8,2 mm ; écran 390 × 844. */
const L = 0.722, H = 1.5, E = 0.082, EL = 0.668, EH = EL * 844 / 390, PX = EL / 390, RC = 0.118;
const vide = () => ({ p: [], n: [], i: [] });

/* Rectangle arrondi, rayons par coin (haut gauche, haut droit, bas droit, bas gauche). */
function contour(l, h, r, seg = 9) {
  const R = Array.isArray(r) ? r : [r, r, r, r], o = [];
  [[1, 1, R[1], 0], [-1, 1, R[0], 90], [-1, -1, R[3], 180], [1, -1, R[2], 270]].forEach(([sx, sy, ray, a0]) => {
    const cx = sx * (l / 2 - ray), cy = sy * (h / 2 - ray);
    for (let k = 0; k <= seg; k++) { const a = (a0 + 90 * k / seg) * RAD; o.push([cx + ray * Math.cos(a), cy + ray * Math.sin(a), Math.cos(a), Math.sin(a)]); }
  });
  return o;
}
/* Fait courir un profil [retrait, z, normale dehors, normale z] le long du contour, puis ferme devant et derrière. */
function tour(g, c, profil, { devant = true, derriere = true, place = (x, y, z) => [x, y, z], tourne = place } = {}) {
  const n = c.length, base = g.p.length / 3;
  profil.forEach(([ret, z, no, nz]) => c.forEach(([x, y, nx, ny]) => {
    const l = Math.hypot(no, nz) || 1;
    g.p.push(...place(x - nx * ret, y - ny * ret, z)); g.n.push(...tourne(nx * no / l, ny * no / l, nz / l));
  }));
  for (let r = 0; r < profil.length - 1; r++) for (let k = 0; k < n; k++) {
    const a = base + r * n + k, b = base + r * n + (k + 1) % n;
    g.i.push(a, a + n, b, b, a + n, b + n);
  }
  const bouche = (pr, s) => {
    const o = g.p.length / 3; g.p.push(...place(0, 0, pr[1])); g.n.push(...tourne(0, 0, s));
    c.forEach(([x, y, nx, ny]) => { g.p.push(...place(x - nx * pr[0], y - ny * pr[0], pr[1])); g.n.push(...tourne(0, 0, s)); });
    for (let k = 0; k < n; k++) g.i.push(o, o + 1 + k, o + 1 + (k + 1) % n);
  };
  if (devant) bouche(profil[0], 1);
  if (derriere) bouche(profil[profil.length - 1], -1);
  return g;
}
/* Bord adouci : face avant à z1, arrière à z0, arrondi de rayon a. */
function profilDoux(z0, z1, a, pas = 4) {
  const o = [];
  for (let k = 0; k <= pas; k++) { const t = 90 * k / pas * RAD; o.push([a * (1 - Math.sin(t)), z1 - a * (1 - Math.cos(t)), Math.sin(t), Math.cos(t)]); }
  for (let k = 0; k <= pas; k++) { const t = 90 * k / pas * RAD; o.push([a * (1 - Math.cos(t)), z0 + a * (1 - Math.sin(t)), Math.cos(t), -Math.sin(t)]); }
  return o;
}
const bloc = (g, x, y, z0, z1, l, h, r, a = 0.004, seg = 5) =>
  tour(g, contour(l, h, r, seg), profilDoux(z0, z1, a, 3), { place: (X, Y, Z) => [X + x, Y + y, Z], tourne: (X, Y, Z) => [X, Y, Z] });

function formesTelephone() {
  const f = {};
  /* Cadre : lèvre polie, chanfrein, flanc très légèrement bombé, chanfrein, puis la cuve intérieure. */
  f.cadre = vide();
  tour(f.cadre, contour(L, H, RC, 14), [
    [.016, -.026, -1, .1], [.016, .037, -1, .1], [.0155, .0385, -.4, 1], [.0060, .0385, 0, 1], [.0050, .0383, .5, 1], [.0014, .0350, 1, .8], [.0006, .0338, 1, .35],
    [0, .022, 1, .16], [0, 0, 1, 0], [0, -.022, 1, -.16], [.0006, -.0338, 1, -.35], [.0014, -.0350, 1, -.8], [.0050, -.0383, .5, -1], [.0060, -.0385, 0, -1], [.0160, -.0385, 0, -1]],
    { devant: true, derriere: false });
  f.dos = tour(vide(), contour(L - .024, H - .024, RC - .012, 14), [[0, -.030, 1, 0], [0, -.0385, 1, -.1], [.0015, -.0405, 1, -.6], [.005, -.0418, .5, -1], [.010, -.0422, 0, -1]], { devant: false });
  f.verre = tour(vide(), contour(L - .024, H - .024, RC - .012, 14), [[.012, .0415, 0, 1], [.007, .0412, .25, 1], [.0025, .0398, .7, 1], [.0004, .0380, 1, .3], [0, .0350, 1, 0]], { derriere: false });
  f.ecran = tour(vide(), contour(EL + .010, EH + .010, .092, 12), profilDoux(.0262, .0345, .0014, 2));
  /* Boutons, sur les deux tranches. */
  f.boutons = vide();
  const bouton = (cote, y, h) => tour(f.boutons, contour(.030, h, .0149, 6), profilDoux(0, .0095, .003, 3),
    { derriere: false, place: (x, yy, z) => [cote * (L / 2 - .001 + z), y + yy, -x], tourne: (x, yy, z) => [cote * z, yy, -x] });
  bouton(-1, .455, .075); bouton(-1, .285, .145); bouton(-1, .105, .145); bouton(1, .235, .235);
  /* Bloc photo : un plateau, deux objectifs, un flash. */
  f.photo = bloc(vide(), .175, .565, -.0580, -.040, .285, .285, .080, .006, 9);
  f.bagues = vide(); f.lentilles = vide();
  [[.235, .625], [.115, .505]].forEach(([x, y]) => {
    tour(f.bagues, contour(.112, .112, .0559, 9), [[.010, -.0560, -1, -.2], [.010, -.0690, -1, -.2], [.0085, -.0705, -.2, -1], [.003, -.0705, .2, -1], [0, -.068, 1, -.3], [0, -.056, 1, 0]],
      { devant: false, derriere: false, place: (X, Y, Z) => [X + x, Y + y, Z], tourne: (X, Y, Z) => [X, Y, Z] });
    tour(f.lentilles, contour(.094, .094, .0469, 9), [[0, -.0655, 1, 0], [0, -.0670, 0, -1]], { devant: false, place: (X, Y, Z) => [X + x, Y + y, Z], tourne: (X, Y, Z) => [X, Y, Z] });
  });
  f.flash = bloc(vide(), .115, .625, -.0600, -.057, .040, .040, .0199, .001, 6);
  /* L'intérieur : platine, batterie, carte, blindages, puce. */
  f.platine = bloc(vide(), 0, 0, -.022, -.014, L - .046, H - .046, .092, .002, 9);
  f.batterie = bloc(vide(), .105, -.155, -.014, .014, .400, .930, .030, .005, 5);
  f.carte = vide();
  bloc(f.carte, -.215, -.075, -.014, -.006, .195, 1.12, .022, .0015); bloc(f.carte, 0, .520, -.014, -.006, .625, .250, .030, .0015);
  f.blocs = vide();
  [[-.215, -.300, .150, .250], [-.215, -.030, .150, .170], [-.225, -.530, .120, .130], [.080, .530, .170, .150], [-.075, .560, .080, .080], [-.075, .465, .080, .070]].forEach(([x, y, l, h]) => bloc(f.blocs, x, y, -.006, .010, l, h, .012, .0025));
  bloc(f.blocs, .235, .530, -.014, .018, .115, .150, .040, .004);
  bloc(f.blocs, 0, -.672, -.014, .006, .560, .070, .018, .003);
  f.puce = bloc(vide(), PUCE[0], PUCE[1], -.006, .016, .160, .160, .014, .0030);
  return f;
}
const PUCE = [-.215, .215];

/* ───────── 3. Lumière et matières ───────── */
/* Le décor réfléchi est calculé : ciel et sol du plateau, une grande boîte à lumière, deux bandes, un contre-jour, un drapeau noir. */
const GL_LUMIERE = `
uniform vec3 uCiel, uSol, uBoite, uBande, uOeil; uniform float uDrap;
float cadre(vec2 q, vec2 h, float e){ q=abs(q); return smoothstep(h.x+e,h.x-e,q.x)*smoothstep(h.y+e,h.y-e,q.y); }
vec3 decor(vec3 d, float r){
  float e=.02+r*.9;
  vec3 c=mix(uSol,uCiel,smoothstep(-.35-r*.4,.45+r*.5,d.y));
  c*=1.-uDrap*(1.-smoothstep(.04,.24+r*.6,abs(d.y-.05)));
  if(d.y>.02) c+=uBoite*cadre(d.xz/d.y-vec2(-.35,.45),vec2(1.05,.62),e/max(d.y,.25));
  if(d.x<-.02) c+=uBande*cadre(d.yz/-d.x-vec2(.35,.25),vec2(1.2,.20),e/max(-d.x,.3));
  if(d.x>.02) c+=uBande*.7*cadre(d.yz/d.x-vec2(.30,-.15),vec2(1.0,.10),e/max(d.x,.3));
  if(d.z<-.02) c+=uBande*.8*cadre(d.xy/-d.z-vec2(0.,.75),vec2(1.7,.12),e/max(-d.z,.3));
  return c;
}
vec3 gamma(vec3 c){ return pow(max(c,0.),vec3(1./2.2)); }
float grain(vec2 p){ return (fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))))-.5)/255.; }
float bte(vec2 p, vec2 h, float r){ vec2 q=abs(p)-h+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }`;
/* Une identité jetable s'évapore grain à grain, de haut en bas. */
const GL_EFFACE = `
uniform float uEfface;
void efface(vec3 l){ if(uEfface<=0.) return; float k=(l.y-mix(-1.35,.78,1.-uEfface))/.55; if(k>fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))) discard; }`;
const SOMMET = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
uniform mat4 uVP,uM; out vec3 vL,vW,vN,vNl;
void main(){ vL=aP; vNl=aN; vec4 w=uM*vec4(aP,1.); vW=w.xyz; vN=mat3(uM)*aN; gl_Position=uVP*w; }`;
const ENTETE = `#version 300 es
precision highp float; in vec3 vL,vW,vN,vNl; out vec4 o;` + GL_LUMIERE + GL_EFFACE;

const GLSL = {
  /* Plateau : sol, fond, ombres douces, reflet flou, couronne graduée du plateau tournant. */
  plateau: [`#version 300 es
layout(location=0) in vec2 aP; out vec2 vP; void main(){ vP=aP; gl_Position=vec4(aP,1.,1.); }`,
  `#version 300 es
precision highp float; in vec2 vP; out vec4 o;` + GL_LUMIERE + `
uniform vec3 uAx,uAy,uAz,uHaut,uBas,uPlateau; uniform sampler2D uOmbre,uReflet; uniform vec4 uZone; uniform vec2 uVue; uniform float uForceO,uForceR,uCouronne;
void main(){
  vec3 d=normalize(uAz+vP.x*uAx+vP.y*uAy);
  vec3 fond=mix(uBas,uHaut,smoothstep(-.05,.55,d.y)), c=fond;
  if(d.y<-.0005){
    float t=-uOeil.y/d.y; vec2 p=(uOeil+d*t).xz; float r=length(p-uZone.xy);
    float loin=smoothstep(2.2,8.5,r);
    vec3 s=uPlateau*(1.+.10*exp(-r*r*.35));
    vec2 q=(p-uZone.xy)/uZone.z*.5+.5;
    vec2 om=texture(uOmbre,q).rg; float bord=smoothstep(.5,.36,max(abs(q.x-.5),abs(q.y-.5)));
    s*=1.-bord*uForceO*(om.r*.55+om.g*.45);
    /* couronne : un cercle fin et ses graduations */
    float an=atan(p.x-uZone.x,p.y-uZone.y)*57.29578, fr=fwidth(r)*.9;
    float cercle=smoothstep(fr*1.6,0.,abs(r-1.62));
    float g5=abs(fract(an/3.+.5)-.5)*3.*r/57.3, g15=abs(fract(an/15.+.5)-.5)*15.*r/57.3;
    float lar=max(fr,.0035);
    float ticks=max(smoothstep(lar*1.6,lar*.4,g5)*step(1.66,r)*step(r,1.71), smoothstep(lar*1.6,lar*.4,g15)*step(1.66,r)*step(r,1.77));
    s=mix(s,s*uCouronne,.55*max(cercle,ticks)*smoothstep(.06,.02,fr));
    vec4 re=vec4(0.); for(int i=0;i<12;i++){ float a=float(i)*2.4, m=sqrt((float(i)+.5)/12.); re+=textureLod(uReflet,vP*.5+.5+vec2(cos(a),sin(a)*uVue.x/uVue.y)*m*.017,2.)/12.; }
    float fz=.35+.65*pow(1.-clamp(-d.y,0.,1.),2.);
    s=mix(s,re.rgb/max(re.a,.001),re.a*uForceR*fz);
    c=mix(s,fond,loin);
  }
  o=vec4(gamma(c)+grain(gl_FragCoord.xy),1.);
}`],
  /* Ombre au sol, calculée par marche vers la lampe et vers le ciel, dans une petite texture. */
  ombre: [`#version 300 es
layout(location=0) in vec2 aP; out vec2 vP; void main(){ vP=aP; gl_Position=vec4(aP,0.,1.); }`,
  `#version 300 es
precision highp float; in vec2 vP; out vec4 o; uniform mat4 uInv[4]; uniform vec4 uDemi[4]; uniform int uNb; uniform vec4 uZone;
float marche(vec3 p, vec3 l, vec3 b, float r, float k){
  float s=1.,t=.02; for(int i=0;i<12;i++){ vec3 q=abs(p+l*t)-b+r; float d=length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; s=min(s,.5+.5*d/(k*t+.01)); if(s<0.||t>3.4) break; t+=clamp(d,.03,.42); }
  s=clamp(s,0.,1.); return s*s*(3.-2.*s); }
void main(){
  vec3 p=vec3(uZone.x+vP.x*uZone.z,0.,uZone.y+vP.y*uZone.z); float a=1.,b=1.;
  for(int i=0;i<4;i++){ if(i>=uNb) break; mat4 m=uInv[i]; vec3 q=(m*vec4(p,1.)).xyz; float f=uDemi[i].w;
    a*=mix(1.,marche(q,mat3(m)*normalize(vec3(-.42,1.,.50)),uDemi[i].xyz,.035,.17),f);
    b*=mix(1.,marche(q,mat3(m)*vec3(0.,1.,0.),uDemi[i].xyz,.035,.75),f); }
  o=vec4(1.-a,1.-b,0.,1.);
}`],
  /* Métal, verre dépoli, carte électronique, objectifs. */
  matiere: [SOMMET, ENTETE + `
uniform vec3 uCouleur; uniform float uMetal,uRug; uniform int uGenre; uniform sampler2D uImage;
void main(){
  efface(vL); vec3 n=normalize(vN), v=normalize(uOeil-vW), base=uCouleur; float met=uMetal,rug=uRug,occ=1.; vec3 lueur=vec3(0.);
  if(uGenre==1){ /* cadre : bandes d'antenne, prise, haut-parleurs, cuve sombre */
    float ay=abs(abs(vL.y)-.585), ax=abs(abs(vL.x)-.215);
    if(vNl.z*vNl.z<.6){
      if((abs(vL.x)>.355&&ay<.006)||(abs(vL.y)>.744&&ax<.006)){ base*=.72; met=.3; rug=.5; }
      if(vL.y<-.744){ if(bte(vL.xz,vec2(.046,.0155),.0155)<0.){ base=vec3(.012); met=0.; occ=.25; }
        vec2 q=vec2(abs(vL.x)-.145,vL.z); q.x-=clamp(floor(q.x/.022+.5),-2.,2.)*.022; if(length(q)<.0072){ base=vec3(.012); met=0.; occ=.25; } }
    }
    if(vNl.z>.95&&vL.z<.0){ base=texture(uImage,vec2(vL.x/L_+.5,.5-vL.y/H_)).rgb; base*=base*1.3; met=.05; rug=.55; }
    if(abs(vL.x)<.346&&abs(vL.y)<.735&&abs(vNl.z)<.3) { base*=.16; rug=.5; }
  } else if(uGenre==2){ /* dos : le S poli dans le verre dépoli */
    if(vNl.z<-.9){ float m=texture(uImage,vec2(.5-vL.x/.30,.5-(vL.y+.02)/.30)).r*step(max(abs(vL.x),abs(vL.y+.02)),.15); base=mix(base,uCouleur*3.2+.10,m); rug=mix(rug,.10,m); met=mix(met,.9,m); }
  } else if(uGenre==3){ vec3 t=texture(uImage,vec2(vL.x/L_+.5,.5-vL.y/H_)).rgb; if(vNl.z>.6) base=t*sqrt(t)*(met>.5?1.5:1.25); }
  else if(uGenre==5){ if(vNl.z>.6){ base=texture(uImage,vec2(vL.x-PX_,PY_-vL.y)/.150+.5).rgb; lueur=base*base*.9; } }
  else if(uGenre==4){ vec2 c=vL.x>.175?vec2(.235,.625):vec2(.115,.505); float r=length(vL.xy-c); base=mix(vec3(.02,.035,.09),vec3(.004),smoothstep(.010,.030,r)); base+=vec3(.02,.05,.13)*smoothstep(.003,0.,abs(r-.024)); base*=1.-.8*smoothstep(.034,.036,r); rug=.03; }
  float nv=max(dot(n,v),.001); vec3 f0=mix(vec3(.045),base,met), f=f0+(max(vec3(1.-rug),f0)-f0)*pow(1.-nv,5.);
  vec3 irr=mix(uSol,uCiel,n.y*.5+.5)*.80+uBoite*.20*max(dot(n,normalize(vec3(-.42,1.,.50))),0.);
  vec3 c=(base*(1.-met)*irr+decor(reflect(-v,n),rug)*f)*occ+lueur;
  o=vec4(gamma(c)+grain(gl_FragCoord.xy),1.);
}`.replaceAll("L_", "0.722").replaceAll("H_", "1.5").replace("PX_", "(-.215)").replace("PY_", ".215")],
  /* La dalle : deux écrans et leur passage, l'habillage vidéo, l'ombre des bulles, les ondes de la sonnerie. */
  dalle: [SOMMET, ENTETE + `
uniform sampler2D uA,uB,uHabit; uniform float uPasse,uGlisse,uHab,uLum,uSonne,uT,uVid; uniform int uNbO; uniform vec4 uOmb[8]; uniform vec2 uOmbA[8];
vec3 image(sampler2D s, vec2 q){ return pow(texture(s,q).rgb,vec3(2.2)); }
void main(){
  efface(vL); vec2 p=vL.xy; vec2 q=vec2(p.x/${EL}+.5,.5-p.y/${EH.toFixed(5)});
  if(vNl.z<.7){ o=vec4(gamma(vec3(.02)+decor(reflect(-normalize(uOeil-vW),normalize(vN)),.3)*.1),1.); return; }
  float s=uPasse*uPasse*(3.-2.*uPasse); vec3 c;
  vec2 qv=(q-.5)*(1.-.035*uVid)+.5+uVid*vec2(sin(uT*.9)*.006+sin(uT*.37)*.007,sin(uT*.61)*.005);
  if(uGlisse>.5){ float x=1.-s; c=q.x>x?image(uB,vec2(q.x-x,q.y)):image(uA,vec2(q.x+s*.3,q.y))*(1.-.25*s*smoothstep(-.3,.0,q.x-x)); }
  else c=mix(image(uA,q),image(uB,uVid>0.?qv:q),s);
  if(uHab>0.){ vec4 h=texture(uHabit,q); c=mix(c,pow(h.rgb/max(h.a,.004),vec3(2.2)),h.a*uHab); }
  for(int i=0;i<8;i++){ if(i>=uNbO) break; float h=uOmbA[i].x; float d=bte(p-uOmb[i].xy,uOmb[i].zw,.030); float e=.004+h*.22; c*=1.-uOmbA[i].y*(1.-smoothstep(-e,e,d)); }
  if(uSonne>0.){ float r=length(p-vec2(0.,.022))/${PX.toFixed(7)}; for(int i=0;i<3;i++){ float k=fract(uT*.42+float(i)/3.); float R=104.+k*74.; c+=vec3(.55,.68,1.)*uSonne*.42*(1.-k)*(1.-k)*smoothstep(1.8,.3,abs(r-R)); } }
  o=vec4(gamma(c*uLum),1.);
}`],
  /* Verre de façade : bord noir, îlot, reflets du studio. */
  facade: [SOMMET, ENTETE + `
uniform float uVerre;
void main(){
  efface(vL); vec3 n=normalize(vN), v=normalize(uOeil-vW); float nv=abs(dot(n,v)); float f=.042+.958*pow(1.-nv,5.);
  /* seul ce qui dépasse l'ambiance se voit : le noir reste noir */
  vec3 r=max(decor(reflect(-v,n),.015)-uCiel*.82*nv,0.)*f; float d=bte(vL.xy,vec2(${EL / 2},${(EH / 2).toFixed(5)}),${(51 * PX).toFixed(5)}); float aa=max(fwidth(d),1e-5);
  float noir=smoothstep(-aa,aa,d); vec2 il=vL.xy-vec2(0.,${((422 - 27) * PX).toFixed(5)}); float di=bte(il,vec2(${(56 * PX).toFixed(5)},${(16 * PX).toFixed(5)}),${(16 * PX).toFixed(5)});
  noir=max(noir,smoothstep(aa,-aa,di)); vec3 c=vec3(.0012); float ob=length(il-vec2(.066,0.)); c+=vec3(.012,.022,.060)*smoothstep(.013,.006,ob);
  if(vNl.z<.5) noir=mix(1.,.35,uVerre);
  float a=max(noir,f*.9); r+=uVerre*(uCiel*.10+vec3(.10,.17,.34)*(smoothstep(-.012,-.001,d)+.35*smoothstep(.16,.0,abs(vL.x*.9+vL.y*.55-.12)))); c+=uVerre*vec3(.010,.020,.050);
  vec3 g=gamma(c*noir+r); o=vec4(g*max(a,1e-3),a);
  if(noir<.5){ vec3 k=gamma(r); float al=clamp(max(k.r,max(k.g,k.b)),0.,1.)*.2; al=max(al,uVerre*.20); o=vec4(min(k,vec3(1.))*al,al); }
}`],
  /* Bulle : une lame de verre qui porte le vrai dessin de l'app. Le contour de l'heure se vide ici. */
  lame: [`#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; uniform mat4 uVP,uM; uniform mat3 uR; out vec3 vL,vW,vN,vNl;
void main(){ vL=aP; vNl=aN; vec4 w=uM*vec4(aP,1.); vW=w.xyz; vN=uR*aN; gl_Position=uVP*w; }`,
  `#version 300 es
precision highp float; in vec3 vL,vW,vN,vNl; out vec4 o;` + GL_LUMIERE + `
uniform sampler2D uImage,uChiffre; uniform vec2 uTaille; uniform vec3 uTeinte; uniform vec4 uPil; uniform vec3 uTrait; uniform float uReste,uHaut,uPart,uLecture,uChif,uOp;
float fil(vec2 p, vec2 h, float reste, out float sur){ /* abscisse sur la pastille, depuis le haut, dans le sens horaire */
  float r=h.y, l=h.x-r, PI=3.14159265, P=4.*l+2.*PI*r, s;
  if(p.x>l) s=l+r*atan(p.x-l,-p.y); else if(p.x<-l) s=3.*l+PI*r+r*atan(-p.x-l,p.y);
  else s=p.y>0.?2.*l+PI*r-p.x:(p.x>=0.?p.x:P+p.x);
  sur=smoothstep(-.004,.004,s/P-(1.-reste)); return abs(bte(p,h,r)); }
void main(){
  vec3 n=normalize(vN), v=normalize(uOeil-vW); vec2 p=vec2(vL.x,-vL.y), q=p/uTaille+.5; float face=smoothstep(.55,.95,vNl.z);
  vec4 t=texture(uImage,clamp(q,.004,.996)); if(uChif>0.){ vec4 t2=texture(uChiffre,clamp(q,.004,.996)); t=mix(t,t2,smoothstep(-.04,.04,uChif*1.1-q.x-.05)); }
  vec3 teinte=mix(uTeinte,vec3(.004,.010,.034),step(.5,uChif)); vec3 c=t.rgb+gamma(teinte)*(1.-t.a);
  if(uPil.z>0.&&uReste<.999){ float sur; float d=fil(p+uTaille*.5-uPil.xy-uPil.zw*.5,uPil.zw*.5-.7,uReste,sur); float aa=max(fwidth(d),1e-5)*.7; c=mix(c,mix(vec3(.93,.36,.40),uTrait,smoothstep(.12,.45,uReste)),sur*smoothstep(1.05+aa,1.05-aa,d)); }
  if(uLecture>0.){ vec2 z=p+uTaille*.5; if(z.x>66.&&z.x<252.&&z.y>8.&&z.y<46.){ float b=c.b-c.r; c=mix(c,vec3(.11,.31,.75),smoothstep(.10,.18,b)*smoothstep(1.,-1.,z.x-66.-186.*uLecture)); } }
  c=pow(c,vec3(2.2)); c=mix(c,teinte,smoothstep(0.,.55,uPart)*.9);
  float nv=abs(dot(n,v)), f=.04+.96*pow(1.-nv,5.); vec3 re=decor(reflect(-v,n),.05);
  vec3 bord=mix(teinte*1.05,decor(refract(-v,n,.72),.10),.45);
  c=mix(bord,c,face)+re*f*mix(1.2,.30,face)*smoothstep(0.,.06,uHaut);
  float a=mix(.86,mix(1.,.965,smoothstep(.0,.2,uHaut)),face); a=min(1.,a+f*.5);
  a*=uOp*(1.-smoothstep(.45,1.,uPart+.35*(q.x-.5)*step(.001,uPart)));
  o=vec4(gamma(c)*a,a);
}`],
  /* Visage au trait : des rubans posés sur un relief. */
  trait: [`#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aQ; layout(location=2) in vec3 aS; /* côté, abscisse, groupe */
uniform mat4 uVP,uM; uniform vec2 uVue,uRegard; uniform float uLarg,uCligne; out vec3 vS; out float vY;
vec3 bouge(vec3 p){ if(aS.z==2.){ p.xy+=uRegard; } if(aS.z>=1.&&aS.z<=2.){ p.y=mix(.0135,p.y,1.-uCligne*.92); } return p; }
void main(){ vec4 a=uVP*uM*vec4(bouge(aP),1.), b=uVP*uM*vec4(bouge(aQ),1.); vec2 t=normalize((b.xy/b.w-a.xy/a.w)*uVue+1e-6); vec2 n=vec2(-t.y,t.x); a.xy+=n*aS.x*(uLarg+1.)/uVue*a.w; gl_Position=a; vS=aS; vY=aP.y; }`,
  `#version 300 es
precision highp float; in vec3 vS; in float vY; out vec4 o; uniform vec3 uEncre,uVert; uniform float uLarg,uTrace,uOp,uBalai,uValide; uniform vec2 uGroupes;
void main(){ if(vS.z<uGroupes.x||vS.z>uGroupes.y) discard; float a=smoothstep(0.,1./max(uLarg,.5),1.-abs(vS.x))*uOp; a*=step(vS.y,uTrace);
  float b=exp(-pow((vY-uBalai)/.045,2.)); vec3 c=mix(mix(uEncre*.80,vec3(1.),b),uVert,uValide); a*=mix(.86,1.,b); o=vec4(c*a,a); }`],
};

/* ───────── 4. Scénario ───────── */
/* Neuf actes. u = numéro de l'acte + .7 × avancée dans sa partie fixe ; le reste est le passage au suivant. */
const ACTES = ["accueil", "ecrire", "appeler", "toi", "securite", "identites", "debut", "questions", "fin"];
const PART = .7;
const film = (cles) => piste(cles.map(([a, t, ...v]) => [a + PART * t, v]));

const LUMIERES = {
  clair: { haut: "#dbe5f5", bas: "#f4f7fc", plateau: "#eaf0f9", ciel: "#eef4ff", sol: "#c3cee2", boite: [2.5, 2.5, 2.5], bande: [1.5, 1.6, 1.75], drap: .62, ombre: .60, reflet: .20, couronne: .74 },
  bleu: { haut: "#153f9f", bas: "#1f56cf", plateau: "#1b4fc2", ciel: "#6f9bf5", sol: "#0f2f7a", boite: [2.3, 2.5, 2.9], bande: [1.5, 1.8, 2.5], drap: .45, ombre: .62, reflet: .16, couronne: 1.75 },
  nuit: { haut: "#040916", bas: "#0c1a38", plateau: "#0b1833", ciel: "#1d3158", sol: "#060d1c", boite: [1.25, 1.45, 1.9], bande: [1.1, 1.5, 2.4], drap: .3, ombre: .75, reflet: .16, couronne: 3.2 },
};
const plat = (l) => [...lin(l.haut), ...lin(l.bas), ...lin(l.plateau), ...lin(l.ciel), ...lin(l.sol), ...l.boite, ...l.bande, l.drap, l.ombre, l.reflet, l.couronne];
const [JOUR, BLEU, NUIT] = [plat(LUMIERES.clair), plat(LUMIERES.bleu), plat(LUMIERES.nuit)];
const pLumiere = piste([[0, JOUR], [1.76, JOUR], [1.9, BLEU], [2.78, BLEU], [2.94, NUIT], [4.76, NUIT], [4.9, JOUR], [9, JOUR]]);

/* caméra : lacet, tangage, distance, cible x y z, décalage x y */
const CAM_L = film([
  [0, 0, 0, 7, 4.62, 0, .86, 0, .40, -.08], [0, 1, 0, 8, 4.62, 0, .86, 0, .40, -.08],
  [1, 0, -8, 34, 4.3, 0, .48, 0, .22, -.10], [1, .18, -10, 44, 4.45, 0, .52, 0, .10, -.13], [1, .40, 8, 41, 4.45, 0, .55, 0, .10, -.13],
  [1, .54, 14, 38, 2.62, -.06, .92, .16, .24, -.10], [1, .68, 17, 36, 2.62, -.06, .92, .16, .24, -.10], [1, .84, -9, 42, 4.6, 0, .55, 0, .06, -.16], [1, 1, -14, 39, 4.6, 0, .55, 0, .06, -.16],
  [2, 0, 0, 5, 4.25, 0, .90, 0, 0, -.05], [2, .34, 0, 4, 4.15, 0, .90, 0, 0, -.05], [2, .62, 0, 6, 4.55, 0, .88, 0, 0, -.05], [2, 1, 4, 6, 4.45, 0, .88, 0, 0, -.05],
  [3, 0, 0, 0, 1.70, .98, .97, 0, .46, -.02], [3, .52, 0, 0, 1.56, .98, .97, 0, .46, -.02], [3, .60, 0, 0, 1.56, .98, .97, 0, .46, -.02], [3, .82, -10, 6, 4.3, -.50, .90, 0, .10, -.05], [3, 1, -14, 7, 4.2, -.50, .90, 0, .10, -.05],
  [4, 0, -26, 20, 5.1, 0, .92, 0, .20, -.06], [4, .20, -32, 21, 5.5, 0, .96, 0, .14, -.13], [4, .55, -46, 20, 5.4, 0, .96, 0, .14, -.13], [4, .74, -20, 10, 4.5, 0, .90, 0, -.56, -.05], [4, 1, -12, 8, 4.5, 0, .90, 0, -.56, -.05],
  [5, 0, 0, 6, 6.15, 0, .86, 0, 0, -.22], [5, 1, 0, 7, 6.0, 0, .86, 0, 0, -.22],
  [6, 0, 0, 6, 5.75, 0, .86, 0, 0, .085], [6, 1, 0, 6, 5.75, 0, .86, 0, 0, .085],
  [7, 0, -20, 28, 5.6, 0, .34, 0, -.64, -.04], [7, 1, -10, 26, 5.6, 0, .34, 0, -.64, -.04],
  [8, 0, 0, 5, 4.3, 0, .90, 0, .38, -.05], [8, 1, 4, 6, 4.2, 0, .90, 0, .38, .02]]);
const CAM_P = film([
  [0, 0, 0, 7, 5.0, 0, .86, 0, .03, -.62], [0, 1, 0, 8, 5.0, 0, .86, 0, .03, -.60],
  [1, 0, -8, 36, 6.4, 0, .50, 0, 0, -.24], [1, .18, -8, 46, 6.7, 0, .55, 0, 0, -.13], [1, .40, 6, 43, 6.6, 0, .58, 0, 0, -.13],
  [1, .54, 8, 40, 4.7, -.04, .92, .14, 0, .20], [1, .68, 10, 38, 4.7, -.04, .92, .14, 0, .20], [1, .84, -6, 44, 7.0, 0, .58, 0, 0, -.18], [1, 1, -9, 41, 7.0, 0, .58, 0, 0, -.18],
  [2, 0, 0, 5, 5.6, 0, .90, 0, 0, -.14], [2, .34, 0, 4, 5.5, 0, .90, 0, 0, -.14], [2, .62, 0, 5, 7.7, 0, .88, 0, 0, .10], [2, 1, 3, 5, 7.6, 0, .88, 0, 0, .10],
  [3, 0, 0, 0, 2.25, .98, .96, 0, 0, -.01], [3, .52, 0, 0, 2.12, .98, .96, 0, 0, -.01], [3, .60, 0, 0, 2.12, .98, .96, 0, 0, -.01], [3, .82, -8, 5, 5.6, -.50, .90, 0, 0, -.14], [3, 1, -10, 6, 5.5, -.50, .90, 0, 0, -.14],
  [4, 0, -26, 22, 7.8, 0, .92, 0, 0, -.14], [4, .20, -32, 24, 8.9, 0, .96, 0, 0, -.16], [4, .55, -46, 23, 8.8, 0, .96, 0, 0, -.16], [4, .74, -16, 10, 7.0, 0, .90, 0, 0, 2.9], [4, .94, -10, 9, 7.0, 0, .90, 0, 0, 2.9], [4, 1, -8, 9, 7.0, 0, .90, 0, 0, 2.7],
  [5, 0, 0, 2, 12.4, 0, 1.45, 0, 0, -.22], [5, 1, 0, 2, 12.4, 0, 1.45, 0, 0, -.22],
  [6, 0, 0, 6, 7.5, 0, .84, 0, 0, .10], [6, 1, 0, 6, 7.5, 0, .84, 0, 0, .10],
  [7, 0, -10, 12, 6, 0, .6, 0, 0, 2.6], [7, 1, -6, 12, 6, 0, .6, 0, 0, 2.6],
  [8, 0, 0, 5, 5.0, 0, .92, 0, .03, -.58], [8, 1, 3, 6, 5.0, 0, .92, 0, .03, -.52]]);

/* téléphones : x y z, tangage, lacet, roulis */
const TEL_A = film([
  [0, 0, 0, .93, 0, -5, -27, 3], [0, 1, 0, .93, 0, -8, -20, 3],
  [1, 0, 0, .42, 0, -66, 6, -3], [1, .18, 0, .26, 0, -82, 8, -5], [1, .40, 0, .26, 0, -82, 8, -5], [1, .54, 0, .26, 0, -78, 6, -3], [1, .68, 0, .26, 0, -78, 6, -3], [1, .84, 0, .28, 0, -78, 8, -5], [1, 1, 0, .32, 0, -74, 10, -5],
  [2, 0, 0, .92, 0, -2, 12, 0], [2, .34, 0, .92, 0, 0, -8, 0], [2, .62, -.98, .90, 0, -2, 26, 0], [2, 1, -.98, .90, 0, -2, 21, 0],
  [3, 0, .85, 3.3, -.2, 0, 40, 0], [3, .60, .85, 3.3, -.2, 0, 40, 0], [3, .82, -.50, .92, .05, -4, 12, -2], [3, 1, -.50, .92, .05, -4, 6, -2],
  [4, 0, 0, 1.0, 0, -58, 4, -6], [4, .20, 0, .88, 0, -90, 0, 0], [4, .55, 0, .88, 0, -90, 0, 0], [4, .74, 0, .92, 0, -8, 14, -3], [4, 1, 0, .92, 0, -5, 20, -3],
  [5, 0, -1.23, .92, 0, -2, 16, 0], [5, 1, -1.23, .92, 0, -2, 16, 0],
  [6, 0, -1.22, .90, 0, -5, 18, -2], [6, .30, -1.22, .90, 0, -5, 14, -2], [6, .50, 0, .90, 0, -5, 0, 0], [6, .64, 0, .90, 0, -5, -4, 0], [6, .86, 1.22, .90, 0, -5, -20, 2], [6, 1, 1.22, .90, 0, -5, -22, 2],
  [7, 0, 0, .12, 0, 84, 200, 8], [7, 1, 0, .12, 0, 84, 214, 8],
  [8, 0, 0, .93, 0, -5, -22, 3], [8, 1, 0, .93, 0, -6, -16, 2]]);
const TEL_A_P = film([
  [0, 0, 0, .93, 0, -5, -22, 3], [0, 1, 0, .93, 0, -8, -16, 3],
  [1, 0, 0, .42, 0, -66, 6, -3], [1, .18, 0, .26, 0, -80, 8, -6], [1, .40, 0, .26, 0, -80, 8, -6], [1, .54, 0, .26, 0, -76, 6, -3], [1, .68, 0, .26, 0, -76, 6, -3], [1, .84, 0, .28, 0, -72, 10, -8], [1, 1, 0, .32, 0, -68, 12, -8],
  [2, 0, 0, .92, 0, -2, 14, 0], [2, .34, 0, .92, 0, 0, -6, 0], [2, .62, -.40, .90, 0, -2, 20, 0], [2, 1, -.40, .90, 0, -2, 17, 0],
  [3, 0, -1.9, .90, -.6, 0, 40, 0], [3, .60, -1.9, .90, -.6, 0, 40, 0], [3, .82, -.50, .92, .05, -4, 10, -2], [3, 1, -.50, .92, .05, -4, 6, -2],
  [4, 0, 0, 1.0, 0, -58, 4, -6], [4, .20, 0, .88, 0, -90, 0, 0], [4, .55, 0, .88, 0, -90, 0, 0], [4, .74, 0, .92, 0, -8, 16, -3], [4, 1, 0, .92, 0, -5, 18, -3],
  [5, 0, -.52, 2.42, 0, -2, 10, 0], [5, 1, -.52, 2.42, 0, -2, 10, 0],
  [6, 0, 0, .90, 0, -5, 16, -2], [6, .30, 0, .90, 0, -5, 10, -2], [6, .52, 0, .90, 0, -5, 0, 0], [6, .64, 0, .90, 0, -5, -4, 0], [6, .86, .36, .90, 0, -5, -14, 2], [6, 1, .36, .90, 0, -5, -16, 2],
  [7, 0, 0, .3, 0, 84, 200, 8], [7, 1, 0, .3, 0, 84, 214, 8],
  [8, 0, 0, .93, 0, -5, -18, 3], [8, 1, 0, .93, 0, -6, -13, 2]]);
/* le deuxième appareil : celui de Lina, puis une identité, puis l'appareil qui scanne */
const TEL_B = film([
  [2, .30, 3.0, .92, -.4, 0, -70, 0], [2, .62, .98, .90, 0, -2, -26, 0], [2, 1, .98, .90, 0, -2, -17, 0],
  [3, 0, .98, .90, 0, 0, 0, 0], [3, .60, .98, .90, 0, 0, 0, 0], [3, .86, 2.6, .90, -1.3, 0, -46, 0], [3, 1, 4.2, .90, -1.8, 0, -60, 0]]);
const TEL_B_P = film([
  [2, .30, 1.9, .92, -.4, 0, -70, 0], [2, .62, .40, .90, 0, -2, -20, 0], [2, 1, .40, .90, 0, -2, -13, 0],
  [3, 0, .98, .90, 0, 0, 0, 0], [3, .60, .98, .90, 0, 0, 0, 0], [3, .82, 2.4, .90, -1.2, 0, -46, 0], [3, 1, 3.0, .90, -1.8, 0, -60, 0]]);

const pEclate = film([[3, 1, 0], [4, .04, .10], [4, .20, 1], [4, .55, 1], [4, .72, 0]]);
const pEventail = film([[4, 1, 0], [5, .02, 1], [5, 1, 1]]);
const pJetables = film([[5, .52, 0], [5, .92, 1]]);

/* Bulles : largeur, hauteur, pastille de l'heure, rayons, place dans l'écran (en points de l'app). */
const BLEUE = "#1f5bd0", BLANCHE = "#ffffff", CLE = "#cbdcf7";
const BULLES = {
  heure: { l: 285.47, h: 86.53, pil: [230.78, 58.53, 45.69, 20], x: 12, y: 116, c: BLANCHE },
  dessert: { l: 248.17, h: 66.27, pil: [139.48, 36.27, 99.69, 22], x: 129.83, y: 209.5, c: BLEUE, moi: 1 },
  pris: { l: 238, h: 206, pil: [185.31, 178, 45.69, 20], x: 12, y: 283, c: BLANCHE },
  vocal: { l: 264, h: 84, pil: null, x: 12, y: 496, c: BLANCHE },
  code: { l: 216, h: 64.27, pil: [161.31, 36.27, 45.69, 20], x: 12, y: 587, c: BLANCHE },
  ponton: { l: 215.81, h: 64.27, pil: [137.12, 36.27, 69.69, 20], x: 162.19, y: 692, c: BLEUE, moi: 1 },
  jedessert: { l: 200.08, h: 64.27, pil: [121.39, 36.27, 69.69, 20], x: 177.92, y: 124, c: BLEUE, moi: 1 },
  pain: { l: 147.86, h: 82.48, pil: [93.17, 54.48, 45.69, 20], x: 12, y: 196, c: BLANCHE },
  sondage: { l: 258, h: 233.48, pil: [203.31, 205.48, 45.69, 20], x: 12, y: 286, c: BLANCHE },
  papa: { l: 153.08, h: 82.48, pil: [98.39, 54.48, 45.69, 20], x: 12, y: 527, c: BLANCHE },
  question: { l: 264, h: 142.14, pil: [209.31, 114.14, 45.69, 20], x: 63, y: 351, c: CLE },
  rdv: { l: 268, h: 162.39, pil: null, x: 61, y: 341, c: CLE, moi: 1 },
};
const IMAGES = {
  conv: "img/e-conv.webp", groupe: "img/e-groupe.webp", perso: "img/e-perso.webp", travail: "img/e-travail.webp", velo: "img/e-velo.webp", asso: "img/e-asso.webp",
  entrant: "img/e-entrant.webp", demande: "img/e-demande.webp", verifie: "img/e-verifie.webp", qr: "img/e-qr.webp", nom: "img/e-nom.webp", nuit: "img/e-nuit.webp",
  lina: "img/e-lina.webp", hugo: "img/e-hugo.webp", uilina: "img/e-ui-lina.webp", uihugo: "img/e-ui-hugo.webp",
  heure: "img/b-heure.webp", dessert: "img/b-dessert.webp", pris: "img/b-pris.webp", vocal: "img/b-vocal.webp", code: "img/b-code.webp", ponton: "img/b-ponton.webp",
  jedessert: "img/b-jedessert.webp", pain: "img/b-pain.webp", sondage: "img/b-sondage.webp", papa: "img/b-papa.webp", question: "img/b-question.webp", rdv: "img/b-rdv.webp",
};
const PREMIERES = ["conv", "heure", "dessert", "pris", "vocal", "code", "ponton"];

/* ───────── 5. Rendu ───────── */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const calme = matchMedia("(prefers-reduced-motion: reduce)");

class Studio {
  constructor(toile) {
    this.toile = toile;
    const gl = this.gl = toile.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: false });
    if (!gl) throw new Error("WebGL2 absent");
    this.aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    this.prog = {}; for (const k in GLSL) this.prog[k] = this.programme(...GLSL[k]);
    this.ecran = this.tampon(new Float32Array([-1, -1, 3, -1, -1, 3]), 2);
    this.tel = {}; const f = formesTelephone(); for (const k in f) this.tel[k] = this.maille(f[k]);
    this.lames = {};
    for (const k in BULLES) {
      const b = BULLES[k]; this.lames[k] = this.maille(tour(vide(), contour(b.l, b.h, b.moi ? [21, 21, 6, 21] : [21, 21, 21, 6], 8), this.profilLame(), { derriere: false }));
      b.teinte = lin(b.c); b.trait = b.moi ? [1, 1, 1] : [.05, .11, .25];
    }
    this.visage = this.rubans();
    this.tex = {}; this.attente = this.unie([226, 236, 252, 255]);
    this.tex.puce = this.dessin(1, 1, () => {});
    this.cible = { ombre: this.surface(288, 288), reflet: null };
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  profilLame() { return [[2.4, 1, 0, 1], [1.4, .93, .35, 1], [.45, .72, .8, .7], [0, .45, 1, 0], [.5, 0, 1, -.4]]; }
  programme(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i), nom = a.name.replace("[0]", ""); u[nom] = [gl.getUniformLocation(p, a.name), a.type]; }
    return { p, u };
  }
  met(P, v) {
    const gl = this.gl;
    for (const k in v) {
      const c = P.u[k]; if (!c) continue; const [l, t] = c, x = v[k];
      if (t === gl.FLOAT) gl.uniform1f(l, x); else if (t === gl.INT || t === gl.SAMPLER_2D) gl.uniform1i(l, x);
      else if (t === gl.FLOAT_VEC2) gl.uniform2fv(l, x); else if (t === gl.FLOAT_VEC3) gl.uniform3fv(l, x); else if (t === gl.FLOAT_VEC4) gl.uniform4fv(l, x);
      else if (t === gl.FLOAT_MAT3) gl.uniformMatrix3fv(l, false, x); else gl.uniformMatrix4fv(l, false, x);
    }
  }
  tampon(d, n) { const gl = this.gl, v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, n, gl.FLOAT, false, 0, 0); return v; }
  maille(g) {
    const gl = this.gl, v = gl.createVertexArray(); gl.bindVertexArray(v);
    [g.p, g.n].forEach((d, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.i), gl.STATIC_DRAW);
    return { v, n: g.i.length };
  }
  trace(m) { const gl = this.gl; gl.bindVertexArray(m.v); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); }
  reglages(mip) {
    const gl = this.gl; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mip) { gl.generateMipmap(gl.TEXTURE_2D); if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
  }
  unie(c) { const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(c)); this.reglages(); return t; }
  image(src) { const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); this.reglages(true); return t; }
  dessin(l, h, f) { const c = document.createElement("canvas"); c.width = l; c.height = h; f(c.getContext("2d")); return this.image(c); }
  surface(l, h, mip) {
    const gl = this.gl, t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, l, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); this.reglages(mip);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    if (mip) { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, l, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, r); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); return { t, f, l, h };
  }
  async charge(noms) {
    await Promise.all(noms.map(async (n) => { if (this.tex[n]) return; const i = new Image(); i.src = IMAGES[n]; await i.decode(); this.tex[n] = this.image(i); }));
  }
  /* Le visage : tracés SVG échantillonnés, puis posés sur un relief. Groupes : 0 tête, 1 yeux, 2 iris, 3 cadre, 4 cercle et coche. */
  rubans() {
    const T = [
      [0, "M71 112C68 158 82 200 120 214C158 200 172 158 169 112"], [0, "M114 60C98 90 84 100 71 118"], [0, "M114 60C132 88 154 96 169 118"],
      [0, "M120 42C76 40 52 74 52 122C52 166 50 200 36 236"], [0, "M120 42C164 40 188 74 188 122C188 166 190 200 204 236"],
      [0, "M114 60C92 78 66 104 63 140C61 176 64 204 58 240"], [0, "M114 60C146 78 174 104 177 140C179 176 176 204 182 240"],
      [0, "M83 121C90 114 101 113 109 118"], [0, "M131 118C139 113 150 114 157 121"],
      [0, "M116 140C115 152 109 160 111 166C114 171 124 171 128 167"], [0, "M101 186C109 181 116 181 120 183C124 181 131 181 139 186C131 197 109 197 101 186"], [0, "M101 186C112 189 128 189 139 186"],
      [0, "M101 206C101 224 99 232 91 238C70 247 44 252 30 276"], [0, "M139 206C139 224 141 232 149 238C170 247 196 252 210 276"], [0, "M96 236C106 250 134 250 144 236"],
      [1, "M82 136C88 127 101 126 109 137C102 142 90 143 82 136"], [1, "M131 137C139 126 152 127 158 136C150 143 138 142 131 137"], [1, "M82 136C88 124 101 123 109 137"], [1, "M131 137C139 123 152 124 158 136"],
      [2, "M101 134A5.500 5.500 0 1 1 90 134A5.500 5.500 0 1 1 101 134"], [2, "M150 134A5.500 5.500 0 1 1 139 134A5.500 5.500 0 1 1 150 134"],
      [3, "M4 74V46A38 38 0 0 1 42 8H70"], [3, "M170 8H198A38 38 0 0 1 236 46V74"], [3, "M236 212V240A38 38 0 0 1 198 278H170"], [3, "M70 278H42A38 38 0 0 1 4 240V212"],
      [4, "M120 26A117 117 0 0 1 120 260A117 117 0 0 1 120 26"], [5, "M76 146L107 177L166 114"]];
    const K = .00190, P = [], Q = [], S = [], I = [];
    const relief = (x, y, g) => g === 3 ? .10 : g >= 4 ? .06 : .070 * Math.sqrt(Math.max(0, 1 - ((x - 120) / 74) ** 2 - ((y - 138) / 118) ** 2));
    for (const [g, d] of T) {
      const e = document.createElementNS("http://www.w3.org/2000/svg", "path"); e.setAttribute("d", d); const lon = e.getTotalLength(), n = Math.max(12, Math.ceil(lon / 3)), pts = [];
      for (let i = 0; i <= n; i++) { const p = e.getPointAtLength(lon * i / n); pts.push([(p.x - 120) * K, (143 - p.y) * K, relief(p.x, p.y, g)]); }
      pts.forEach((p, i) => { const s = i < n ? pts[i + 1] : [2 * p[0] - pts[i - 1][0], 2 * p[1] - pts[i - 1][1], 2 * p[2] - pts[i - 1][2]]; const b = P.length / 3; for (const c of [-1, 1]) { P.push(...p); Q.push(...s); S.push(c, i / n, g); } if (i < n) I.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); });
    }
    const gl = this.gl, v = gl.createVertexArray(); gl.bindVertexArray(v);
    [P, Q, S].forEach((d, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(I), gl.STATIC_DRAW);
    return { v, n: I.length };
  }
  /* Textures dessinées ici : le S du dos, la carte électronique, la puce, le message chiffré, le champ de saisie. */
  dessine() {
    const S = new Path2D("M77 22H37.500a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47");
    const logo = (x, k, coul, pt) => { x.save(); x.scale(k, k); x.lineWidth = 10.5; x.lineCap = x.lineJoin = "round"; x.strokeStyle = coul; x.stroke(S); x.fillStyle = pt; x.beginPath(); x.arc(23.5, 78, 5.6, 0, 7); x.fill(); x.restore(); };
    this.tex.logo = this.dessin(256, 256, (x) => { x.fillStyle = "#000"; x.fillRect(0, 0, 256, 256); logo(x, 2.56, "#fff", "#fff"); });
    /* hasard reproductible : la même carte à chaque visite */
    let g = 7; const al = () => (g = (g * 16807) % 2147483647) / 2147483647;
const X = (v) => (v / L + .5) * 722, Y = (v) => (.5 - v / H) * 1500;
    const pave = (x, cx, cy, l, h, ray, plein, bord) => { x.beginPath(); x.roundRect(X(cx - l / 2), Y(cy + h / 2), l * 1000, h * 1000, ray); if (plein) { x.fillStyle = plein; x.fill(); } if (bord) { x.strokeStyle = bord; x.stroke(); } };
    const vis = (x, cx, cy) => { x.fillStyle = "#8c9ab4"; x.beginPath(); x.arc(X(cx), Y(cy), 8, 0, 7); x.fill(); x.strokeStyle = "#2a3448"; x.lineWidth = 2; x.beginPath(); x.moveTo(X(cx) - 4, Y(cy)); x.lineTo(X(cx) + 4, Y(cy)); x.moveTo(X(cx), Y(cy) - 4); x.lineTo(X(cx), Y(cy) + 4); x.stroke(); };
    this.tex.carte = this.dessin(722, 1500, (x) => {
      x.fillStyle = "#39455d"; x.fillRect(0, 0, 722, 1500);
      [[-.305, .695], [.305, .695], [-.305, -.62], [.315, .34], [.315, -.645]].forEach(([a, b]) => vis(x, a, b));
      /* circuit : deux plaques, leurs pistes, leurs composants */
      x.save(); x.beginPath(); x.rect(X(-.3125), Y(.645), 625, 250); x.rect(X(-.3125), Y(.485), 195, 1120); x.clip(); x.fillStyle = "#10264d"; x.fillRect(0, 0, 722, 1500); x.lineWidth = 1.6; x.lineJoin = "round";
      for (let k = 0; k < 260; k++) {
        const haut = k % 3 === 0; let a = haut ? X(-.29 + al() * .58) : X(-.305 + al() * .18), b = haut ? Y(.40 + al() * .24) : Y(-.62 + al() * 1.1);
        x.strokeStyle = ["#2d5596", "#3b70bd", "#254579"][k % 3]; x.beginPath(); x.moveTo(a, b);
        for (let s = 0; s < 3; s++) { const d = (al() - .5) * 90; if (s % 2) { a += d; b += Math.abs(d) * (al() > .5 ? 1 : -1); } else if (al() > .5) a += d; else b += d; x.lineTo(a, b); }
        x.stroke(); x.fillStyle = "#e0bd6c"; x.beginPath(); x.arc(a, b, 2.3, 0, 7); x.fill();
      }
      x.strokeStyle = "#8fb4ff"; x.lineWidth = 2.2; for (let k = 0; k < 9; k++) { const a = X(PUCE[0]) - 48 + k * 12; x.beginPath(); x.moveTo(a, Y(PUCE[1])); x.lineTo(a, Y(PUCE[1] - .10)); x.lineTo(a + (k - 4) * 3, Y(PUCE[1] - .16)); x.stroke(); }
      for (let k = 0; k < 230; k++) { const haut = k % 2; x.fillStyle = ["#c6d0e0", "#3a4252", "#b08a4c"][k % 3]; const a = haut ? X(-.30 + al() * .59) : X(-.305 + al() * .175), b = haut ? Y(.40 + al() * .235) : Y(-.62 + al() * 1.05), v = al() > .5; x.fillRect(a, b, v ? 5 : 10, v ? 10 : 5); }
      x.restore();
      /* blindages : tôle percée et liseré */
      x.lineWidth = 2; for (const [cx, cy, l, h] of [[-.215, -.300, .150, .250], [-.215, -.030, .150, .170], [-.225, -.530, .120, .130], [.080, .530, .170, .150], [-.075, .560, .080, .080], [-.075, .465, .080, .070]]) {
        pave(x, cx, cy, l, h, 12, "#a9b4c8"); pave(x, cx, cy, l - .022, h - .022, 7, "#97a3ba", "#6d7a94"); x.fillStyle = "#6d7a94";
        for (let a = -l / 2 + .026; a < l / 2 - .02; a += .016) for (let b = h / 2 - .026; b > h / 2 - .06; b -= .012) { x.beginPath(); x.arc(X(cx + a), Y(cy + b), 2.2, 0, 7); x.fill(); }
      }
      pave(x, .235, .530, .115, .150, 30, "#4a566e", "#8b99b4"); [.045, -.035].forEach((d) => { x.fillStyle = "#0a1020"; x.beginPath(); x.arc(X(.235), Y(.530 + d), 27, 0, 7); x.fill(); x.strokeStyle = "#7f93bb"; x.stroke(); });
      pave(x, 0, -.672, .560, .070, 18, "#7e8aa2", "#5a667f"); for (let k = 0; k < 24; k++) { x.fillStyle = "#4a566e"; x.fillRect(X(-.24) + k * 20, Y(-.655), 9, 34); }
      /* batterie : film, étiquette, languettes, nappe */
      pave(x, .105, -.155, .400, .930, 26, "#2a3347"); pave(x, .105, -.155, .350, .880, 12, null, "#56637f"); x.save(); x.translate(X(.105), Y(-.10)); x.save(); x.translate(-62, -200); logo(x, 1.24, "#7f8eae", "#8fb4ff"); x.restore();
      x.fillStyle = "#7f8eae"; x.font = "600 22px Texte, sans-serif"; x.textAlign = "center"; x.fillText("Batterie", 0, -30); x.fillStyle = "#56637f"; for (let k = 0; k < 5; k++) x.fillRect(-120, 10 + k * 18, [240, 200, 226, 150, 190][k], 5); x.restore();
      x.fillStyle = "#c98f3a"; x.fillRect(X(-.02), Y(.325), 60, 24); for (let k = 0; k < 6; k++) { x.fillStyle = "#f2cf86"; x.fillRect(X(-.012) + k * 8, Y(.319), 4, 12); }
    });
    /* fond de la coque : bobine de charge, aimants, nervures */
    this.tex.cuve = this.dessin(722, 1500, (x) => {
      x.fillStyle = "#3d4a66"; x.fillRect(0, 0, 722, 1500); x.strokeStyle = "#4d5c7c"; x.lineWidth = 3; for (let k = 1; k < 9; k++) { x.beginPath(); x.moveTo(40, k * 168); x.lineTo(682, k * 168); x.stroke(); }
      x.save(); x.translate(361, 780); x.fillStyle = "#2b3650"; x.beginPath(); x.arc(0, 0, 232, 0, 7); x.fill(); x.strokeStyle = "#c98f3a"; x.lineWidth = 4; for (let k = 0; k < 13; k++) { x.beginPath(); x.arc(0, 0, 90 + k * 7.5, 0, 7); x.stroke(); }
      for (let k = 0; k < 26; k++) { x.save(); x.rotate(k / 26 * 6.2832); x.fillStyle = "#93a2bf"; x.fillRect(-22, -224, 44, 22); x.restore(); } x.restore();
      x.fillStyle = "#c98f3a"; x.fillRect(340, 995, 14, 250); x.fillRect(366, 995, 14, 250); pave(x, 0, -.545, .16, .06, 8, "#1b2436", "#7f8eae");
      pave(x, .175, .565, .27, .27, 60, "#28324a", "#6b7a99"); [[.235, .625], [.115, .505]].forEach(([a, b]) => { x.fillStyle = "#0a1020"; x.beginPath(); x.arc(X(a), Y(b), 52, 0, 7); x.fill(); x.stroke(); }); [[-.29, .68], [-.29, -.68], [.29, -.68], [-.29, 0], [.29, 0]].forEach(([a, b]) => vis(x, a, b));
    });
    this.tex.puce = this.dessin(256, 256, (x) => {
      x.fillStyle = "#10203f"; x.fillRect(0, 0, 256, 256); x.strokeStyle = "#5b8df0"; x.lineWidth = 3; x.strokeRect(16, 16, 224, 224); x.strokeStyle = "#2c4f92"; x.lineWidth = 2; x.strokeRect(28, 28, 200, 200);
      x.save(); x.translate(60, 52); logo(x, 1.36, "#dbe7ff", "#8fb4ff"); x.restore(); x.fillStyle = "#8fb4ff"; x.beginPath(); x.arc(42, 214, 6, 0, 7); x.fill();
    });
    this.tex.chiffre = this.dessin(648, 193, (x) => {
      x.scale(3, 3); x.fillStyle = "#0d1f45"; x.fillRect(0, 0, 216, 65); x.font = "600 12.5px ui-monospace, Menlo, Consolas, monospace"; x.fillStyle = "#a9c6ff";
      ["9f3c 71e0 b45a 08d7", "c2 6e19 f7a4 3d5b e0", "51 8bc6 2f90 d4 7a13"].forEach((t, i) => x.fillText(t, 14, 19 + i * 17));
    });
    this.champ = document.createElement("canvas"); this.champ.width = 594; this.champ.height = 150; this.ecrit("");
    this.lames.champ = this.maille(tour(vide(), contour(198, 50, 24.9, 8), [[0, .2, 0, 1], [0, 0, 1, 0]], { derriere: false }));
  }
  ecrit(t, curseur) {
    const cle = t + (curseur ? "|" : ""); if (cle === this.saisi) return; this.saisi = cle;
    const x = this.champ.getContext("2d"), gl = this.gl; x.setTransform(3, 0, 0, 3, 0, 0); x.clearRect(0, 0, 198, 50); x.fillStyle = "#fff"; x.beginPath(); x.roundRect(0, 0, 198, 50, 25); x.fill();
    x.font = "400 16.5px Texte, system-ui, sans-serif"; x.textBaseline = "middle"; x.fillStyle = t || curseur ? "#0b1f4a" : "#5d6f92";
    x.save(); x.beginPath(); x.rect(14, 0, 170, 50); x.clip(); const l = x.measureText(t).width, d = Math.min(0, 162 - l); x.fillText(t || (curseur ? "" : "Message"), 16 + d, 26); if (curseur) { x.fillStyle = "#1c4fc0"; x.fillRect(17.5 + l + d, 15, 2, 20); } x.restore();
    if (this.tex.champ) gl.deleteTexture(this.tex.champ); this.tex.champ = this.image(this.champ);
  }
  taille(l, h, dpr) {
    const L2 = Math.round(l * dpr), H2 = Math.round(h * dpr); if (this.toile.width === L2 && this.toile.height === H2) return;
    this.toile.width = L2; this.toile.height = H2; const gl = this.gl;
    if (this.cible.reflet) { gl.deleteFramebuffer(this.cible.reflet.f); gl.deleteTexture(this.cible.reflet.t); }
    const rl = Math.min(640, L2 >> 1); this.cible.reflet = this.surface(rl, Math.max(2, Math.round(rl * h / l)), true);
  }
  /* Caméra en orbite, avec décalage d'objectif pour laisser la place au texte. */
  camera([lacet, tang, dist, tx, ty, tz, dx, dy], rapport) {
    const a = lacet * RAD, b = tang * RAD, f = 1 / Math.tan(12 * RAD);
    const z = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)], x = [Math.cos(a), 0, -Math.sin(a)], y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const o = [tx + z[0] * dist, ty + z[1] * dist, tz + z[2] * dist], d = (v) => -(v[0] * o[0] + v[1] * o[1] + v[2] * o[2]);
    const V = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1], n = .08, lo = 40;
    const Pj = [f / rapport, 0, 0, 0, 0, f, 0, 0, -dx, -dy, (lo + n) / (n - lo), -1, 0, 0, 2 * lo * n / (n - lo), 0];
    this.VP = mul(Pj, V); this.oeil = o;
    const kx = rapport / f, ky = 1 / f; /* rayon = -z + (p - décalage) */
    this.ax = x.map((v) => v * kx); this.ay = y.map((v) => v * ky); this.az = z.map((v, i) => -v - dx * this.ax[i] - dy * this.ay[i]);
  }
  commun(P, VP = this.VP) { const l = this.lum; return this.gl.useProgram(P.p), this.met(P, { uVP: VP, uOeil: this.oeil, uCiel: l.slice(9, 12), uSol: l.slice(12, 15), uBoite: l.slice(15, 18), uBande: l.slice(18, 21), uDrap: l[21] }), P; }
  lie(n, t) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, (typeof t === "string" ? this.tex[t] : t) || this.attente); }

  /* Un téléphone, en parties opaques. */
  corps(t, VP, leger) {
    const P = this.commun(this.prog.matiere, VP), e = t.eclate, T = this.tel;
    const a = (dz) => dz ? mul(t.M, pose(0, 0, dz)) : t.M;
    const m = (nom, M, c, met, rug, genre = 0, tex) => { if (tex) this.lie(0, tex); this.met(P, { uM: M, uCouleur: c, uMetal: met, uRug: rug, uGenre: genre, uImage: 0, uEfface: t.part || 0 }); this.trace(T[nom]); };
    const bas = a(-.42 * e);
    m("cadre", bas, [.50, .56, .68], 1, .20, 1, "cuve"); m("boutons", bas, [.52, .58, .70], 1, .22);
    m("dos", bas, [.030, .085, .270], .15, .42, 2, "logo");
    if (!leger) { m("photo", bas, [.040, .105, .310], .2, .20); m("bagues", bas, [.45, .52, .66], 1, .16); m("lentilles", bas, [0, 0, 0], 0, .03, 4); m("flash", bas, [.9, .86, .74], 0, .3); }
    if (e > .002) {
      for (const [n, c, met, rug] of [["platine", [.10, .12, .16], .05, .50], ["batterie", [.02, .024, .034], .05, .50], ["carte", [.02, .05, .11], .05, .50], ["blocs", [.40, .44, .52], .30, .40]]) m(n, t.M, c, met, rug, 3, "carte");
      this.lie(0, "puce"); this.met(P, { uM: t.M, uCouleur: [.06, .12, .27], uMetal: .2, uRug: .22, uGenre: 5, uImage: 0 }); this.trace(T.puce);
    }
    const D = this.commun(this.prog.dalle, VP), s = t.ecran, o = t.ombres || [];
    this.lie(0, s.a); this.lie(1, s.b || s.a); this.lie(2, s.habit);
    this.met(D, { uM: a(.36 * e), uA: 0, uB: 1, uHabit: 2, uPasse: s.passe || 0, uGlisse: s.glisse || 0, uHab: s.hab || 0, uLum: s.lum ?? 1, uSonne: s.sonne || 0, uT: this.temps % 1000, uVid: s.vid || 0, uNbO: o.length, uEfface: t.part || 0 });
    if (o.length) this.met(D, { uOmb: new Float32Array(o.flatMap((v) => v[0])), uOmbA: new Float32Array(o.flatMap((v) => v[1])) });
    this.trace(T.ecran);
  }
  facade(t, VP) { const P = this.commun(this.prog.facade, VP); this.met(P, { uM: t.eclate ? mul(t.M, pose(0, 0, .78 * t.eclate)) : t.M, uVerre: t.eclate, uEfface: t.part || 0 }); this.trace(this.tel.verre); }
  lame(b) {
    const P = this.commun(this.prog.lame), M = b.M; this.lie(0, b.nom); this.lie(1, "chiffre"); const c = BULLES[b.nom] || CHAMP;
    const n = (i) => { const l = Math.hypot(M[i], M[i + 1], M[i + 2]) || 1; return [M[i] / l, M[i + 1] / l, M[i + 2] / l]; };
    this.met(P, { uM: M, uR: [...n(0), ...n(4), ...n(8)], uImage: 0, uChiffre: 1, uTaille: [c.l, c.h], uTeinte: c.teinte, uPil: c.pil || [0, 0, 0, 0], uTrait: c.trait, uReste: b.reste ?? 1, uHaut: b.haut || 0, uPart: b.part || 0, uLecture: b.lecture || 0, uChif: b.chif || 0, uOp: b.op ?? 1 });
    this.trace(this.lames[b.nom]);
  }
  rend(sc) {
    const gl = this.gl, { tels, lames } = sc; this.temps = sc.t; this.lum = sc.lum; this.camera(sc.cam, sc.rapport);
    const zone = [sc.centre[0], sc.centre[1], 3.1, 0];
    /* 1. ombre au sol */
    this.lie(0, this.attente); this.lie(1, this.attente);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    let P = this.prog.ombre; gl.useProgram(P.p); gl.bindFramebuffer(gl.FRAMEBUFFER, this.cible.ombre.f); gl.viewport(0, 0, 288, 288);
    const inv = new Float32Array(64), dem = new Float32Array(16);
    tels.slice(0, 4).forEach((t, i) => { inv.set(inverse(t.M), i * 16); dem.set([L / 2, H / 2, E / 2 + .3 * t.eclate, 1 - (t.part || 0)], i * 4); });
    this.met(P, { uInv: inv, uDemi: dem, uNb: tels.length, uZone: zone }); gl.bindVertexArray(this.ecran); gl.drawArrays(gl.TRIANGLES, 0, 3);
    /* 2. reflet : la scène retournée, en petit, avec ses réductions pour le flou */
    const R = this.cible.reflet; gl.bindFramebuffer(gl.FRAMEBUFFER, R.f); gl.viewport(0, 0, R.l, R.h); gl.clearColor(0, 0, 0, 0); gl.enable(gl.DEPTH_TEST); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (sc.lum[23] > 0 && !sc.dedans) { const V = mul(this.VP, pose(0, 0, 0, 0, 0, 0, 1, -1, 1)); tels.forEach((t) => this.corps(t, V, true)); }
    gl.bindTexture(gl.TEXTURE_2D, R.t); gl.generateMipmap(gl.TEXTURE_2D); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    /* 3. image */
    gl.viewport(0, 0, this.toile.width, this.toile.height); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.DEPTH_TEST);
    P = this.commun(this.prog.plateau); const l = sc.lum; this.lie(0, this.cible.ombre.t); this.lie(1, R.t);
    this.met(P, { uAx: this.ax, uAy: this.ay, uAz: this.az, uHaut: l.slice(0, 3), uBas: l.slice(3, 6), uPlateau: l.slice(6, 9), uOmbre: 0, uReflet: 1, uZone: zone, uVue: [this.toile.width, this.toile.height], uForceO: l[22], uForceR: l[23] * (1 - .8 * (tels[0].eclate || 0)), uCouronne: l[24] });
    gl.bindVertexArray(this.ecran); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.DEPTH_TEST);
    tels.forEach((t) => this.corps(t, this.VP));
    gl.enable(gl.BLEND); const loin = (M) => -Math.hypot(M[12] - this.oeil[0], M[13] - this.oeil[1], M[14] - this.oeil[2]);
    lames.filter((b) => b.pose).forEach((b) => this.lame(b));
    gl.depthMask(false); [...tels].sort((a, b) => loin(a.M) - loin(b.M)).forEach((t) => this.facade(t, this.VP)); gl.depthMask(true);
    lames.filter((b) => !b.pose).sort((a, b) => loin(a.M) - loin(b.M)).forEach((b) => this.lame(b));
    if (sc.visage) { const v = sc.visage, Q = this.prog.trait; gl.useProgram(Q.p); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.visage.v);
      for (const q of v.traits) { this.met(Q, { uVP: this.VP, uM: v.M, uVue: [this.toile.width, this.toile.height], uRegard: v.regard, uCligne: v.cligne, uLarg: v.larg * this.toile.width / innerWidth, uEncre: v.encre || [.80, .88, 1], uVert: [.38, .89, .60], uBalai: v.balai, ...q }); gl.drawElements(gl.TRIANGLES, this.visage.n, gl.UNSIGNED_SHORT, 0); }
      gl.enable(gl.DEPTH_TEST); }
    gl.disable(gl.BLEND);
  }
  /* Point du monde vers la page, en pixels CSS. */
  projette(p) { const c = point(this.VP, ...p), w = Math.max(c[3], .001); return [(c[0] / w * .5 + .5) * innerWidth, (.5 - c[1] / w * .5) * this.toile.clientHeight]; }
}
const CHAMP = { l: 198, h: 50, x: 67.5, y: 774, teinte: [1, 1, 1], trait: [0, 0, 0] };
/* Inverse d'une pose sans échelle. */
function inverse(m) { const [x, y, z] = [m[12], m[13], m[14]]; return [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, -(m[0] * x + m[1] * y + m[2] * z), -(m[4] * x + m[5] * y + m[6] * z), -(m[8] * x + m[9] * y + m[10] * z), 1]; }

/* ───────── La scène, image par image ───────── */
const etat = { u: 0, vu: 0, px: 0, py: 0, gx: 0, gy: 0, vx: 0, portrait: false, duree: 1, depuis: 0, plein: 0, t0: 0 };
const local = (u, a) => (u - a) / PART;

/* La conversation de l'accueil : une boucle de vingt secondes, où les messages arrivent, vieillissent et s'effacent. */
const ARRIVEES = { heure: [-2, 13.4], dessert: [-1.6, 14.0], pris: [-1.2, 14.6], vocal: [1.2, 15.2], code: [3.2, 15.8], ponton: [7.0, 16.4] };
function accueil(t) {
  const T = 20, c = t % T, tour1 = t < T, r = {};
  for (const k in ARRIVEES) {
    const [a, b] = ARRIVEES[k], retard = a < 0 ? (tour1 ? -5 : a + 2.4) : a;
    const v = c > b + 1.1 ? 1 : 0; r[k] = { vol: 1 - sortie((c - retard) / 1.05), part: v ? 1 : borne((c - b) / 1.0), reste: borne(1 - (c - Math.max(retard, 0)) / (b - Math.max(retard, 0))) };
    if (c < retard) r[k].vol = 1;
  }
  const f = "On se retrouve au ponton", n = Math.floor(borne((c - 4.6) / 2.0) * f.length);
  r.texte = c > 4.4 && c < 7.0 ? f.slice(0, n) : ""; r.curseur = c > 4.2 && c < 7.0 && (c * 1.8 % 1 < .6 || (c > 4.6 && c < 6.6));
  return r;
}
/* Dès l'accueil, quelques bulles ne touchent plus tout à fait l'écran. */
const VEILLE = { heure: 0, dessert: .05, pris: .09, vocal: 0, code: .06, ponton: .10 };
/* Où flotte chaque lame dans l'acte « Écrire » : hauteur, écart, avance le long du téléphone, roulis. */
const LEVEE = { heure: [.14, -.06, .10, 0], dessert: [.34, .30, .03, -3], pris: [.52, -.42, -.02, 4], vocal: [.24, -.34, -.12, -3], code: [.78, .16, -.02, 0], ponton: [.18, .30, -.02, 3] };
const LEVEE_P = { heure: [.12, -.02, .02, 0], dessert: [.36, .05, .05, -2], pris: [.56, -.05, .06, 2], vocal: [.22, .02, -.05, -1], code: [.80, .05, -.14, 0], ponton: [.16, .04, -.05, 2] };
const LEVEE2 = { jedessert: [.12, .16, .04, 0], pain: [.20, -.20, .06, 0], sondage: [.42, .04, -.04, 0], papa: [.16, -.14, -.10, 0], question: [.70, -1.02, -.10, 5], rdv: [.60, 1.04, -.16, -5] };
const LEVEE2_P = { jedessert: [.12, .02, .03, 0], pain: [.16, 0, .02, 0], sondage: [.36, 0, .02, 0], papa: [.12, 0, -.03, 0], question: [1.02, -.06, .22, 2], rdv: [.66, .08, -.42, -2] };

const matLame = (M, nom, haut, dx = 0, dy = 0, r = 0, ep = 1, vers = 0) => {
  const b = BULLES[nom] || CHAMP, x = (b.x + b.l / 2 - 195) * PX + dx, y = (422 - b.y - b.h / 2) * PX + dy;
  return mul(M, pose(x, y, .0350 + haut, vers, 0, r, PX, PX, mel(.0006, .020, borne(haut * 8)) * ep));
};
const ancres = {};

function scene(t) {
  const e = etat, u = e.u, P = e.portrait, s1 = local(u, 1), s2 = local(u, 2), s3 = local(u, 3), s4 = local(u, 4), s5 = local(u, 5), s6 = local(u, 6);
  const cam = [...(P ? CAM_P : CAM_L)(u)];
  if (!P) cam[2] *= borne(1.58 / e.rapport, 1, 1.32); else {
    /* petit téléphone : le texte prend plus de place, la scène recule et descend */
    const court = borne((760 - innerHeight) / 120), milieu = doux(.5, 1, u) * (1 - doux(7.2, 7.8, u));
    cam[2] *= borne(.50 / e.rapport, .84, 1.1) * (1 + court * milieu * mel(.42, .24, Math.max(.1 * doux(2.8, 3, u) * (1 - doux(3.4, 3.6, u)), doux(4.8, 5, u) * (1 - doux(5.75, 6, u))))); cam[7] -= court * (.13 * (1 - milieu) + .03);
  }
  cam[0] += e.px * 2.6; cam[1] += e.py * 1.4;
  const tels = [], lames = [], sc = { t, cam, rapport: e.rapport, lum: pLumiere(u), tels, lames, centre: [0, 0] };
  const flotte = (k) => Math.sin(t * .8 + k * 1.7), calmeLa = u > 1 && u < 1.72 ? .35 : 1;

  /* Téléphone A, celui de Hugo */
  const a = (P ? TEL_A_P : TEL_A)(u), sonne = doux(2.02, 2.08, u) * (1 - doux(2.24, 2.28, u)), libre = 1 - doux(.5, 1, u) + doux(7.6, 8, u);
  const vibre = sonne * (Math.sin(t * 74) * .35) * (Math.sin(t * 2.6) > .2 ? 1 : 0);
  const A = { M: pose(a[0], a[1] + .012 * flotte(0) * calmeLa, a[2], a[3] + e.py * 2, a[4] + e.px * 5 + e.gx * libre, a[5] + vibre + .5 * flotte(1) * calmeLa), eclate: borne(pEclate(u)[0]), part: 0, ombres: [] };
  if (u < 1.55) A.ecran = { a: "conv" };
  else if (u < 1.98) A.ecran = { a: "conv", b: "groupe", passe: doux(1 + .70 * PART, 1 + .78 * PART, u), glisse: 1 };
  else if (u < 2.24) A.ecran = { a: "groupe", b: "entrant", passe: doux(1.985, 2.02, u), sonne };
  else if (u < 3.2) A.ecran = { a: "entrant", b: "lina", passe: doux(2.255, 2.31, u), sonne, habit: "uilina", hab: doux(2.27, 2.32, u), vid: 1 };
  else if (u < 4) A.ecran = { a: "verifie", b: "nuit", passe: doux(3.76, 3.86, u) };
  else if (u < 4.72) A.ecran = { a: "nuit", lum: mel(1, .92, A.eclate) };
  else if (u < 6) A.ecran = { a: "nuit", b: "perso", passe: doux(4.78, 4.9, u) };
  else if (u < 7) A.ecran = s6 < .5 ? { a: "perso", b: "nom", passe: doux(5.86, 5.97, u) || 1 } : { a: "nom", b: "qr", passe: doux(6 + .66 * PART, 6 + .74 * PART, u), glisse: 1 };
  else A.ecran = { a: "qr", b: "conv", passe: u > 7.5 ? 1 : 0 };
  if (u >= 5.97 && u < 6 + .5 * PART) A.ecran = { a: "nom" };
  tels.push(A); sc.centre = [mel(a[0] * .5, 0, .5), 0];

  /* Conversation : posée sur l'écran, ou en couches au-dessus */
  const surFin = u > 7.5; if (!surFin) e.tf = t;
  if (u < 1.62 || surFin) {
    const c = accueil(surFin ? t - e.tf + 24.5 : t - e.t0), plein = surFin ? 0 : doux(.12, .55, u); const lev = P ? LEVEE_P : LEVEE;
    const monte = surFin ? 0 : doux(1 + .03 * PART, 1 + .26 * PART, u) * (1 - doux(1 + .60 * PART, 1 + .72 * PART, u)), gros = doux(1 + .40 * PART, 1 + .54 * PART, u);
    const range = 1 - doux(1 + .64 * PART, 1 + .73 * PART, u);
    let i = 0;
    for (const k in ARRIVEES) {
      const q = c[k], vol = q.vol * (1 - plein), partC = q.part * (1 - plein), [h, dx, dy, r] = lev[k];
      const ordre = borne(monte * 1.6 - i * .10); const m = ordre * ordre * (3 - 2 * ordre); i++;
      if (vol > .995 || partC > .995) continue;
      const vit = [0, .45, .16, .10][e.duree] || .16;
      let reste = mel(q.reste, .82 - i * .06, plein), part = partC;
      if (k === "code" && u > 1.02 && !surFin) { const g = borne((s1 - .16) / .48), acc = (t - e.depuis) * vit; reste = e.depuis ? borne(1 - acc % 1.35) : 1 - g; reste = Math.min(reste, 1 - borne((s1 - .44) / .20) * (e.depuis ? 0 : 1)); part = Math.max(doux(.60, .69, s1), e.depuis ? doux(1.04, 1.2, acc % 1.35) : 0); }
      const veille = VEILLE[k] * (1 - borne(monte * 3)) * (1 - vol);
      const autres = k === "code" ? 1 : 1 - .55 * gros;
      const haut = veille + h * m * autres + vol * 1.15 + partC * .10, tilt = r * m + vol * (BULLES[k].moi ? 10 : -10);
      const M = matLame(A.M, k, haut + .006 * flotte(i) * m, dx * m + vol * (BULLES[k].moi ? .5 : -.5) + e.px * h * .05 * m, dy * m - vol * .25, tilt, 1, 24 * m);
      const op = (1 - doux(.7, 1, vol)) * (k === "code" || surFin ? 1 : mel(1, range, doux(1.40, 1.44, u)));
      if (op < .01) continue;
      lames.push({ nom: k, M, haut, pose: haut < .005, part, reste, op, lecture: k === "vocal" ? (m > .4 ? (t * .12) % 1 : borne((t * .12) % 1.6)) : 0 });
      if (haut > .002) A.ombres.push([[M[12], 0, 0, 0], [haut, 0]]), ombreDe(A, k, haut, dx * m, dy * m, .20 * op * (1 - part));
      if (k === "code") { ancres.code = point(M, BULLES.code.l / 2 - 1, 8, 1); ancres.timer = point(M, BULLES.code.l / 2 - 1, -BULLES.code.h / 2 + 18, 1); }
      if (k === "pris") ancres.pris = point(M, -BULLES.pris.l / 2 + 3, -BULLES.pris.h / 2 + 18, 1);
      if (k === "dessert") ancres.dessert = point(M, BULLES.dessert.l / 2 - 1, -BULLES.dessert.h / 2 + 18, 1);
      if (k === "vocal") ancres.vocal = point(M, -BULLES.vocal.l / 2 + 3, -BULLES.vocal.h / 2 + 18, 1);
    }
    studio.ecrit(c.texte && plein < .3 ? c.texte : "", c.curseur && plein < .3);
    lames.unshift({ nom: "champ", M: matLame(A.M, "champ", 0, 0, 0, 0, .3), pose: true, haut: 0 });
    ancres.badge = point(A.M, (183 - 195) * PX, (422 - 67.5) * PX, .04);
  }
  if (u > 1.5 && u < 2.03) {
    const entre = doux(1 + .72 * PART, 1 + .80 * PART, u), leve = doux(1 + .76 * PART, 1 + .90 * PART, u) * (1 - doux(1.78, 1.94, u)), fini = doux(1.985, 2.015, u), lev = P ? LEVEE2_P : LEVEE2; let i = 0;
    for (const k in lev) {
      const [h, dx, dy, r] = lev[k], seul = k === "question" || k === "rdv"; const o = borne(leve * 1.5 - i * .08), m = o * o * (3 - 2 * o); i++;
      const haut = h * m + (seul ? (1 - m) * (h + .5) : 0), op = (seul ? doux(.05, .5, m) : entre) * (1 - fini); if (op < .01) continue;
      const M = matLame(A.M, k, haut + .008 * flotte(i) * m, seul ? dx * mel(1.5, 1, m) : dx * m + (1 - entre) * EL, dy * (seul ? 1 : m), r * m, 1, 24 * m);
      lames.push({ nom: k, M, haut, pose: haut < .005, op, reste: .7 - i * .05 }); if (!seul && haut > .002) ombreDe(A, k, haut, dx * m, dy * m, .20 * op);
      ancres[k] = P && k !== "rdv" ? point(M, -BULLES[k].l / 2 + 2, k === "sondage" ? -60 : 0, 1) : point(M, seul ? 0 : BULLES[k].l / 2 - 14, k === "sondage" ? 50 : seul ? -BULLES[k].h / 2 : 0, 1);
    }
  }
  A.ombres = A.ombres.filter((o) => o[1][1] > 0).slice(0, 8);

  /* Téléphone B, celui de Lina */
  if (u > 2.2 && u < 3.98) {
    const b = (P ? TEL_B_P : TEL_B)(u), B = { M: pose(b[0], b[1] + .012 * flotte(3) * (1 - doux(2.8, 3, u)), b[2], b[3], b[4] + (u < 2.9 ? e.px * 5 : 0), b[5]), eclate: 0, part: 0 };
    B.ecran = u < 2.72 ? { a: "hugo", b: "hugo", passe: 1, vid: 1, habit: "uihugo", hab: 1 } : { a: "hugo", b: "demande", passe: doux(2.74, 2.88, u), habit: "uihugo", hab: 1 - doux(2.74, 2.84, u) };
    tels.push(B); 
    if (u > 2.86) {
      const oui = doux(.40, .48, s3), op = doux(2.9, 3.0, u) * (1 - doux(.66, .76, s3)), cl = Math.pow(Math.max(0, Math.sin(t * 1.15)), 60), ap = doux(.10, .34, s3);
      const trait = doux(2.90, 3.04, u);
      sc.visage = { M: mul(B.M, pose(0, .045, .05, e.py * 9 * (1 - oui), e.px * 14 * (1 - oui) + 5 * Math.sin(t * .5) * (1 - oui), 0, mel(1.0, .94, oui) * (P ? .84 : 1))), regard: [(1 - ap) * .009 * Math.sin(t * .9) + e.px * .006, (1 - ap) * .003 - e.py * .004], cligne: cl, larg: P ? 1.35 : 1.9, balai: ap > 0 && oui < 1 ? .27 * Math.cos(t * 2.4) : 9,
        traits: [{ uGroupes: [-.5, 2.5], uTrace: trait, uOp: op * (1 - .72 * oui), uValide: oui * .4 }, { uGroupes: [2.5, 3.5], uTrace: 1, uOp: op * (1 - oui), uValide: 0 }, { uGroupes: [3.5, 4.5], uTrace: doux(.38, .50, s3), uOp: op, uValide: 1, uBalai: 9 }, { uGroupes: [4.5, 5.5], uTrace: doux(.46, .54, s3), uOp: op, uValide: 1, uBalai: 9 }] };
      ancres.oeil = point(sc.visage.M, .055, .018, .07); ancres.cadre = point(sc.visage.M, .22, -.13, .1);
      sc.dedans = s3 > -.05 && s3 < .62;
    }
  }
  if (u > 3.4 && u < 3.98) ancres.verifie = point(A.M, .14, -.06, .045);

  /* Vue éclatée : les ancres, et le message qui traverse la puce */
  if (u > 3.9 && u < 4.8) {
    const x = A.eclate; ancres.verre = point(A.M, .30, .60, .041 + .78 * x); ancres.ecran = point(A.M, -.33, -.20, .035 + .36 * x); ancres.puce = point(A.M, PUCE[0], PUCE[1], .016); ancres.coque = point(A.M, .34, -.45, -.42 * x);
    const k = borne((s4 - .24) / .34);
    if (k > 0 && k < 1) {
      const z = piste([[0, [.36, 0]], [.34, [.030, 0]], [.54, [.024, 0]], [.66, [-.12, .10]], [.84, [-.22, .60]], [1, [-.22, .85]]])(k), sort = z[1];
      const M = mul(A.M, pose(PUCE[0] + .03 + sort * -.9, PUCE[1] - sort * .1, z[0] + .04, 0, 0, 0, PX * .9, PX * .9, .018)); lames.push({ nom: "ponton", M, haut: .3, op: doux(0, .08, k) * (1 - doux(.88, 1, k)), chif: doux(.38, .56, k), reste: 1 });
      ancres.message = point(M, 90, 0, 1);
    }
  }
  /* Quatre identités : trois copies sortent du premier téléphone */
  if (u > 4.78 && u < 6.02) {
    const v = pEventail(u)[0], ret = 1 - doux(5.76, 5.97, u), j = pJetables(u)[0];
    const places = P ? [[-.52, 0, 2.42], [.52, 0, 2.42], [-.52, 0, .50], [.52, 0, .50]] : [[-1.23, 0, .92], [-.41, 0, .92], [.41, 0, .92], [1.23, 0, .92]], noms = ["perso", "travail", "velo", "asso"];
    const f = places.map(([x, z, y], i) => [mel(a[0], x, v * (i ? 1 : ret)), mel(a[1], y, v) + .012 * flotte(i), mel(a[2], z, v * (i ? 1 : ret))]);
    for (let i = 1; i < 4; i++) {
      const part = i > 1 ? j : 1 - ret; if (part > .99 || v < .02) continue;
      const L2 = P ? [10, -10, 10, -10][i] : [16, 5, -5, -16][i];
      tels.push({ M: pose(f[i][0], f[i][1], f[i][2], mel(a[3], -2, v), mel(a[4], L2 + e.px * 5, v), mel(a[5], 0, v)), eclate: 0, part: part * 1.02, ecran: { a: v < .3 ? "nuit" : noms[i], lum: 1 } });
    }
    [A, ...tels.slice(1)].forEach((T) => { const i = T === A ? 0 : noms.indexOf(T.ecran.a); if (i >= 0) ancres["id" + i] = point(T.M, 0, -H / 2, 0); });
  }
  /* Deuxième geste : le regard qui ouvre le compte */
  if (u > 6.24 && u < 6.50) {
    const ap = doux(6.27, 6.34, u), oui = doux(6.38, 6.42, u), op = ap * (1 - doux(6.44, 6.49, u));
    sc.visage = { M: mul(A.M, pose(0, .10, .30, e.py * 8, e.px * 12 + 6 * Math.sin(t * .5) * (1 - oui), 0, 1.12)), regard: [0, 0], cligne: Math.pow(Math.max(0, Math.sin(t * 1.15)), 60), larg: P ? 1.4 : 2, balai: 9, encre: [.78, .87, 1],
      traits: [{ uGroupes: [-.5, 2.5], uTrace: doux(6.26, 6.36, u), uOp: op * (1 - .6 * oui), uValide: 0 }, { uGroupes: [2.5, 3.5], uTrace: 1, uOp: op * (1 - oui), uValide: 0 }, { uGroupes: [3.5, 5.5], uTrace: oui, uOp: op, uValide: 1 }] };
  }
  if (u > 6.58 && u < 6.96) sc.visage = { M: mul(A.M, pose(0, (422 - 458) * PX, .06 + .01 * Math.sin(t * 3), 0, 0, 0, .90 + .02 * Math.sin(t * 3))), regard: [0, 0], cligne: 0, larg: P ? 1.8 : 2.6, balai: 9, encre: [.11, .31, .75], traits: [{ uGroupes: [2.5, 3.5], uTrace: 1, uOp: doux(6.60, 6.66, u) * (1 - doux(6.88, 6.95, u)), uValide: 0 }] };
  /* Le proche qui scanne : on voit son dos */
  if (u > 6 + .60 * PART && u < 6.98) {
    const v = doux(6 + .66 * PART, 6 + .88 * PART, u), w = doux(6.74, 6.95, u);
    tels.push({ M: P ? pose(mel(-2.4, -.52, v) - w * 2, .84, .12, 4, mel(130, 205, v), 5) : pose(mel(-3.6, .12, v) - w * 1.4, .92, .1, 3, mel(270, 214, v), 4), eclate: 0, part: 0, ecran: { a: "perso" } });
  }
  return sc;
}
function ombreDe(A, k, haut, dx, dy, force) { const b = BULLES[k]; A.ombres.push([[(b.x + b.l / 2 - 195) * PX + dx + haut * .22, (422 - b.y - b.h / 2) * PX + dy - haut * .16, b.l / 2 * PX, b.h / 2 * PX], [haut, force * (1 - borne(haut * .55))]]); }

/* ───────── 6. Repères : des lignes justes entre le texte et l'objet ───────── */
let reperes = [], morceaux = [], gestes = [], sections = [], studio;
function mesure() {
  sections = ACTES.map((id) => { const s = document.getElementById(id); return { s, y: s.offsetTop, h: s.offsetHeight }; });
  etat.portrait = innerWidth / innerHeight < .86; etat.rapport = innerWidth / hauteurToile(); document.body.classList.toggle("portrait", etat.portrait);
}
const hauteurToile = () => studio ? studio.toile.clientHeight : innerHeight;
function positionU(y) {
  const h = hauteurToile(); let i = sections.length - 1; while (i > 0 && y < sections[i].y) i--;
  const s = sections[i], fixe = Math.max(1, s.h - h), d = y - s.y;
  if (i === sections.length - 1) return i + PART * borne(d / fixe);
  return d < fixe ? i + PART * d / fixe : i + PART + (1 - PART) * borne((d - fixe) / (s.h - fixe));
}
function placeReperes() {
  const vues = [];
  for (const r of reperes) {
    const v = local(etat.u, r.acte), vis = borne(Math.min((v - r.de) / .05, (r.a - v) / .04)), A = ancres[r.ancre];
    if (vis !== r.vis || !r.el.offsetWidth) { r.vis = vis; r.el.style.setProperty("--v", vis.toFixed(3)); r.el.classList.toggle("la", vis > 0); r.g.style.display = vis > 0 && r.el.offsetWidth ? "" : "none"; }
    if (vis > 0 && A && r.el.offsetWidth) vues.push([r, studio.projette(A)]);
  }
  const boites = vues.map(([r]) => (r.poignee || r.el).getBoundingClientRect());
  vues.forEach(([r, [x, y]], i) => {
    const b = boites[i], cote = etat.portrait && r.etroit || r.cote; let x0, y0, x1, y1;
    if (cote === "g") { x0 = b.right + 10; y0 = b.top + Math.min(15, b.height / 2); x1 = Math.max(x0 + 14, x0 + (x - x0) * .35); y1 = y0; }
    else if (cote === "d") { x0 = b.left - 10; y0 = b.top + Math.min(15, b.height / 2); x1 = Math.min(x0 - 14, x0 + (x - x0) * .35); y1 = y0; }
    else { x0 = b.left + b.width / 2; y0 = cote === "h" ? b.bottom + 6 : b.top - 6; x1 = x0; y1 = y0 + (y - y0) * .4; }
    const d = Math.hypot(x - x1, y - y1) || 1, X = x - (x - x1) / d * 6, Y = y - (y - y1) / d * 6;
    r.ligne.setAttribute("d", `M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}L${X.toFixed(1)} ${Y.toFixed(1)}`); r.ligne.style.strokeDashoffset = 1 - r.vis;
    r.rond.setAttribute("cx", x.toFixed(1)); r.rond.setAttribute("cy", y.toFixed(1)); r.rond.style.opacity = r.vis;
  });
  for (const m of morceaux) { const v = local(etat.u, m.acte), k = borne(Math.min((v - m.de) / .07, (m.a - v) / .05)); if (k !== m.k) { m.k = k; m.el.style.setProperty("--v", k.toFixed(3)); m.el.classList.toggle("la", k > 0); } }
  for (const g of gestes) { const k = doux(g.de - .04, g.de + .24, local(etat.u, 6)); if (k !== g.k) { g.k = k; g.el.style.setProperty("--v", k.toFixed(3)); } }
}

/* ───────── 7. Page ───────── */
function theme() {
  const u = etat.vu, t = u > 1.84 && u < 2.85 ? "bleu" : u >= 2.85 && u < 4.84 ? "nuit" : "clair";
  if (document.body.dataset.lumiere !== t) { document.body.dataset.lumiere = t; $("meta[name=theme-color]").content = { clair: "#eef3fb", bleu: "#1c4fc0", nuit: "#071022" }[t]; }
  $("header").classList.toggle("bas", scrollY > 30);
}
function defiler() { etat.vu = positionU(scrollY); theme(); reveille(); }
let tourne = false, dernier = 0, lents = 0, vites = 0, echelle = 1, repos = 0;
function reveille() { repos = 0; if (!tourne && studio?.pret && !document.hidden && !document.body.classList.contains("fixe")) { tourne = true; dernier = performance.now(); requestAnimationFrame(boucle); } }
function dimensionne() { studio.taille(innerWidth, hauteurToile(), Math.min(devicePixelRatio || 1, 2) * echelle); }
function boucle(ms) {
  if (document.hidden || document.body.classList.contains("fixe")) { tourne = false; return; }
  const dt = Math.min(.1, Math.max(.001, (ms - dernier) / 1000)); dernier = ms; const e = etat, k = 1 - Math.exp(-dt * 9), d = e.vu - e.u;
  e.u = Math.abs(d) > 1.2 ? e.vu - Math.sign(d) * .5 : Math.abs(d) < 1e-5 ? e.vu : e.u + d * k;
  e.px += (e.cx - e.px) * (1 - Math.exp(-dt * 4)) || 0; e.py += (e.cy - e.py) * (1 - Math.exp(-dt * 4)) || 0;
  if (!e.tient) { e.gx += -e.gx * (1 - Math.exp(-dt * 2.2)); }
  /* résolution adaptée : on baisse si l'image tarde, on remonte si elle a de la marge (avant le rendu, car changer la taille vide la toile) */
  if (dt > .024) { lents++; vites = 0; } else if (dt < .0175) { vites++; lents = Math.max(0, lents - 1); }
  if (lents > 24 && echelle > .55) { echelle = Math.max(.55, echelle * .85); lents = 0; dimensionne(); } else if (vites > 420 && echelle < 1) { echelle = Math.min(1, echelle * 1.12); vites = 0; dimensionne(); }
  studio.rend(scene(ms / 1000)); placeReperes(); $("#toile").classList.add("vive");
  /* devant les questions, plus rien ne bouge : la boucle s'arrête */
  repos = e.u >= 7 && e.u < 7.7 && Math.abs(e.vu - e.u) < 1e-4 ? repos + 1 : 0;
  if (repos > 12) { tourne = false; return; }
  requestAnimationFrame(boucle);
}
function prepareReperes() {
  const svg = $("#lignes"), NS = "http://www.w3.org/2000/svg";
  reperes = $$("[data-ancre]").map((el) => {
    const [de, a] = el.dataset.t.split(" ").map(Number), g = document.createElementNS(NS, "g"), ligne = document.createElementNS(NS, "path"), rond = document.createElementNS(NS, "circle");
    ligne.setAttribute("pathLength", 1); rond.setAttribute("r", 5); g.append(ligne, rond); g.style.display = "none"; svg.append(g);
    return { el, poignee: $("b", el), ancre: el.dataset.ancre, cote: el.dataset.cote, etroit: el.dataset.etroit, acte: ACTES.indexOf(el.closest("section").id), de, a, g, ligne, rond, vis: -1 };
  });
  gestes = $$("[data-de]").map((el) => ({ el, de: +el.dataset.de }));
  morceaux = $$("[data-t]:not([data-ancre])").map((el) => { const [de, a] = el.dataset.t.split(" ").map(Number); return { el, de, a, acte: ACTES.indexOf(el.closest("section").id), k: -1 }; });
}
/* La même phrase, en clair puis chiffrée, avec le vrai chiffrement du navigateur. */
async function chiffre() {
  const z = $("#bloc"); if (!z || !window.crypto?.subtle) return;
  const cle = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt"]), iv = crypto.getRandomValues(new Uint8Array(12));
  const o = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cle, new TextEncoder().encode("On se retrouve au ponton".padEnd(64))));
  z.textContent = [...o].map((v) => v.toString(16).padStart(2, "0")).join("").match(/.{4}/g).join(" ");
}
function fixe() { document.body.classList.add("fixe"); $$("[data-t]").forEach((x) => { x.style.removeProperty("--v"); }); }

async function commence() {
  const menu = $("#menu"), ouvre = (o) => { document.body.classList.toggle("menu", o); menu.setAttribute("aria-expanded", o); menu.setAttribute("aria-label", o ? "Fermer le menu" : "Ouvrir le menu"); };
  menu.onclick = () => ouvre(!document.body.classList.contains("menu")); $$("header nav a, header .bout").forEach((a) => a.addEventListener("click", () => ouvre(false)));
  addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("menu")) { ouvre(false); menu.focus(); } });
  chiffre().catch(() => {});
  $$("[name=duree]").forEach((r) => r.addEventListener("change", () => { etat.duree = +r.value; etat.depuis = performance.now() / 1000; $("#dureetexte").textContent = r.dataset.dit; reveille(); }));
  mesure(); addEventListener("scroll", () => studio?.pret ? defiler() : $("header").classList.toggle("bas", scrollY > 30), { passive: true });
  if (calme.matches) return fixe();
  try {
    studio = new Studio($("#toile")); prepareReperes(); dimensionne();
    await Promise.all([document.fonts.load("400 16px Texte"), studio.charge(PREMIERES)]);
    studio.dessine(); studio.pret = true;
  } catch (err) { console.info("Version fixe :", err.message); return fixe(); }
  document.body.classList.add("studio"); mesure(); etat.vu = etat.u = positionU(scrollY); etat.t0 = performance.now() / 1000; etat.cx = etat.cy = 0; defiler();
  studio.charge(Object.keys(IMAGES)).then(reveille).catch(() => {});
  addEventListener("resize", () => { mesure(); dimensionne(); defiler(); }); new ResizeObserver(() => { mesure(); defiler(); }).observe($("main"));
  /* au clavier, la page se place au moment où l'élément visé est à l'écran */
  document.addEventListener("focusin", (e) => {
    const m = morceaux.find((x) => x.el.contains(e.target)); if (!m || m.acte === 7 || !e.target.matches(":focus-visible")) return;
    const s = sections[m.acte], v = (m.de + Math.min(m.a, 1)) / 2; scrollTo({ top: s.y + v * Math.max(1, s.h - hauteurToile()), behavior: "instant" });
  });
  document.addEventListener("visibilitychange", reveille);
  studio.toile.addEventListener("webglcontextlost", (e) => { e.preventDefault(); studio.pret = false; fixe(); });
  calme.addEventListener("change", () => calme.matches ? fixe() : location.reload());
  if (matchMedia("(hover: hover)").matches) addEventListener("pointermove", (e) => { etat.cx = e.clientX / innerWidth * 2 - 1; etat.cy = e.clientY / innerHeight * 2 - 1; if (etat.tient) { etat.gx = borne((e.clientX - etat.tient) * .28, -70, 70); } reveille(); }, { passive: true });
  /* à la souris, on peut faire tourner l'appareil ; il revient tout seul */
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" && e.button === 0 && !e.target.closest("a,button,input,label,summary,p,h1,h2,h3,li") && (etat.u < .7 || etat.u > 7.9)) { etat.tient = e.clientX; document.body.classList.add("tient"); e.preventDefault(); } });
  addEventListener("pointerup", () => { etat.tient = 0; document.body.classList.remove("tient"); });
}
commence();
