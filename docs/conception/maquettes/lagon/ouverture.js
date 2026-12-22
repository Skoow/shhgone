// Le logo « S » : un trait, dont la fin se détache. Le même tracé sert à l'ouverture, au QR code et dans l'app.
const TRACE = "M77 22H37.500a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47";
const LOGO = `<svg class="logo" viewBox="0 0 100 100" aria-hidden="true"><path pathLength="1" d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500"/></svg>`;
const logoImage = (trait, point) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="none" stroke="${trait}" stroke-width="15" stroke-linecap="round" d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500" fill="${point}"/></svg>`);

const { OUVERTURES, OUVRE, ouverture, leve } = (() => {
// Le nom, dessiné sur mesure : chaque lettre a le trait rond du logo. [tracé, place]
const NOM = [[TRACE, -23.5], ["M0 17V78M0 58a20 20 0 0 1 40 0V78", 78], ["M0 17V78M0 58a20 20 0 0 1 40 0V78", 144], ["M40 58a20 20 0 1 0-40 0a20 20 0 1 0 40 0M40 38V83a18 18 0 0 1-18 18H9", 208], ["M40 58a20 20 0 1 0-40 0a20 20 0 1 0 40 0", 272], ["M0 38V78M0 58a20 20 0 0 1 40 0V78", 338], ["M0 58H40a20 20 0 1 0-6.500 14.800", 402]];
const PORTEE = 40, BORD = 44;
// Carte des distances au trait : la distance de chaque point au tracé le plus proche, une fois pour toutes.
function carte(traces, l, h) {
  const L = l + 2 * BORD, H = h + 2 * BORD, m = new Float32Array(L * H).fill(PORTEE), svg = document.createElementNS("http://www.w3.org/2000/svg", "path");
  const segment = (ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy || 1;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by) - PORTEE)); y < Math.min(H, Math.max(ay, by) + PORTEE); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - PORTEE)); x < Math.min(L, Math.max(ax, bx) + PORTEE); x++) {
      const k = Math.min(1, Math.max(0, ((x + .5 - ax) * dx + (y + .5 - ay) * dy) / n)), d = Math.hypot(x + .5 - ax - k * dx, y + .5 - ay - k * dy); if (d < m[y * L + x]) m[y * L + x] = d;
    }
  };
  for (const [d, x0] of traces) for (const t of d.match(/M[^M]+/g)) {
    svg.setAttribute("d", t); const n = svg.getTotalLength(), pas = Math.max(1, Math.ceil(n / 3)); let a = svg.getPointAtLength(0);
    for (let i = 1; i <= pas; i++) { const b = svg.getPointAtLength(n * i / pas); segment(a.x + x0 + BORD, a.y + BORD, b.x + x0 + BORD, b.y + BORD); a = b; }
  }
  return { m, L, H };
}
const VS = `#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;
// p : le point en pixels depuis le centre du logo ; q : l'instant, de 0 à 1 .
const FS = `#version 300 es
precision highp float;uniform sampler2D nom,sig;uniform vec2 ecran;uniform float q,t,e,dpr;uniform int mode;out vec4 sortie;
const float G=1.08;const vec3 NUIT=vec3(.043,.059,.130),ENCRE=vec3(.955,.965,1.);
float pas(float a,float b){return smoothstep(a,b,q);}
float dNom(vec2 p){vec2 u=(p/e+vec2(222.,56.)+${BORD}.)/vec2(textureSize(nom,0));return any(greaterThan(abs(u-.5),vec2(.5)))?${PORTEE}.:texture(nom,u).r;}
float dSig(vec2 p){vec2 u=(p/G+50.+${BORD}.)/vec2(textureSize(sig,0));return any(greaterThan(abs(u-.5),vec2(.5)))?${PORTEE}.:texture(sig,u).r;}
float h1(vec2 x){return fract(sin(dot(x,vec2(127.1,311.7)))*43758.5453);}
float bruit(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y);}
// Une matière souple, ton sur ton : de grands plis qui glissent vers la droite.
float plis(vec2 p){vec2 u=p/ecran.x;u.x-=t*.05;float w=u.y*1.5+.35*sin(u.x*3.1+u.y*1.3)+.18*sin(u.x*5.3-u.y*4.+1.);return .5+.5*sin(w*5.2);}
vec3 matiere(vec2 p){float f=plis(p),g=(plis(p+vec2(2.,-3.))-f)*22.;return mix(NUIT*.8,vec3(.130,.155,.270),clamp(f*.75+g*.35+.12,0.,1.))+(h1(floor(p*dpr))-.5)*.012;}
vec3 nomSur(vec2 p,vec3 f,float front){float d=dNom(p),px=1./e,k=1.-smoothstep(5.5-px,5.5+px*.6,d);return mix(f,ENCRE,k*smoothstep(-10.,34.,p.x-front));}
// Verre
vec3 verre(vec2 p){
 float L=ecran.x,x0=mix(-L*.5-80.,0.,1.-pow(1.-clamp((q-.14)/.62,0.,1.),2.6)),front=mix(-L*.5-70.,L*.5+60.,smoothstep(.16,.74,q));vec2 s=p-vec2(x0,0.);
 vec3 f=nomSur(p,matiere(p),front);float R=9.6,d=dSig(s);
 float om=dSig(s-vec2(5.,11.));f*=1.-.5*(1.-smoothstep(0.,26.,om));f+=(1.-smoothstep(0.,10.,dSig(s-vec2(8.,17.))))*.05;
 float px=1./dpr;float al=1.-smoothstep(R-px*.8,R+px*.5,d);if(al<=0.)return f;
 vec2 g=vec2(dSig(s+vec2(1.2,0.))-dSig(s-vec2(1.2,0.)),dSig(s+vec2(0.,1.2))-dSig(s-vec2(0.,1.2)));float r=clamp(d/R,0.,1.);g=length(g)>.001?normalize(g):vec2(0.);
 float z=sqrt(max(0.,1.-r*r));vec3 n=normalize(vec3(g*r,z+.12));vec2 dev=-n.xy*(10.+16.*r*r);vec3 c=nomSur(p+dev,matiere(p+dev*2.4),front+dev.x);
 c=mix(c,vec3(1.),.10);float bord=pow(r,5.);vec3 l1=normalize(vec3(-.55,-.75,.55)),l2=normalize(vec3(.6,.8,.35));
 c+=pow(max(0.,dot(n,l1)),22.)*1.1+pow(max(0.,dot(n,l2)),12.)*.45;c=mix(c,vec3(.80,.86,1.),bord*.5*(.55+.45*dot(n.xy,vec2(.6,.8))));
 c=mix(c,ENCRE*(.90+.10*z)-.10*pow(r,4.),smoothstep(-14.,14.,mix(-60.,60.,pas(.74,.97))-s.x));return mix(f,c,al);}
// Silence
float intact(vec2 p,float X){return smoothstep(50.,110.,p.x-X);}
float plein(vec2 p){return smoothstep(-14.,14.,mix(-60.,60.,pas(.76,.98))-p.x);}
float relief(vec2 p,float X,float S){float a=(1.-smoothstep(3.,8.5,dNom(p)))*smoothstep(-20.,30.,p.x-X)*(1.-intact(p,X)),b=(1.-smoothstep(4.5,10.,dSig(p)))*smoothstep(-30.,30.,S-p.x)*(1.-plein(p));return max(a,b);}
float onde(vec2 o,float X,float S){float env=exp(-pow((o.x-X)/74.,2.))*exp(-pow(o.y/(ecran.y*.27),2.));return env*66.*pow(bruit(vec2(o.x*.075-t*9.,o.y*.35)),1.6)*(.6+.4*sin(o.x*.05+o.y*.021+t))+relief(o,X,S)*2.8+.9*sin(o.x*.022+o.y*.05-t*2.);}
vec3 silence(vec2 p){
 float L=ecran.x,X=mix(-L*.5-150.,L*.5+170.,smoothstep(.10,.66,q)),S=mix(-75.,85.,pas(.44,.78)),E=4.;vec3 f=NUIT*(1.15-.5*length(p/ecran));
 float bas=ceil(p.y/E);
 for(int j=int((66.*exp(-pow((p.x-X)/74.,2.))+4.)/E)+2;j>=0;j--){float y=(bas+float(j)-1.)*E,h=onde(vec2(p.x,y),X,S),c=y-h;if(p.y<c-14.)continue;
  float r=relief(vec2(p.x,y),X,S),pente=(onde(vec2(p.x+.5,y),X,S)-h)*2.,l=mix(.5,1.3,r),k=1.-smoothstep(l-.5,l+.5,abs(p.y-c)/sqrt(1.+pente*pente));
  if(k>.02){f=mix(f,ENCRE,k*mix(.10+.12*smoothstep(ecran.y*.5,0.,abs(y)),1.,max(r,smoothstep(3.,26.,h))));break;}
  if(p.y>c)break;}
 return mix(f,ENCRE,max((1.-smoothstep(7.5,8.1,dSig(p)))*plein(p),(1.-smoothstep(5.,6.,dNom(p)))*intact(p,X)));}
void main(){vec2 p=vec2(gl_FragCoord.x,ecran.y*dpr-gl_FragCoord.y)/dpr-ecran*vec2(.5,.46);vec3 c=mode==0?silence(p):verre(p);sortie=vec4(c,1.);}`;

// Un seul dessinateur pour toutes les ouvertures à l'écran.
let moteur;
function prepare() {
  const toile = document.createElement("canvas"), gl = toile.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true }); if (!gl) return null;
  const pr = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(x)); gl.attachShader(pr, x); }
  gl.linkProgram(pr); gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(pr, 0, "a"); gl.vertexAttribPointer(gl.getAttribLocation(pr, "a"), 2, gl.FLOAT, false, 0, 0);
  const U = (n) => gl.getUniformLocation(pr, n), u = Object.fromEntries(["ecran", "q", "t", "e", "dpr", "mode"].map((n) => [n, U(n)]));
  [["nom", carte(NOM, 444, 112)], ["sig", carte([[TRACE, 0], ["M23.5 78h.01", 0]], 100, 100)]].forEach(([n, c], i) => {
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, c.L, c.H, 0, gl.RED, gl.FLOAT, c.m);
    for (const [k, v] of [["MIN_FILTER", "LINEAR"], ["MAG_FILTER", "LINEAR"], ["WRAP_S", "CLAMP_TO_EDGE"], ["WRAP_T", "CLAMP_TO_EDGE"]]) gl.texParameteri(gl.TEXTURE_2D, gl["TEXTURE_" + k], gl[v]); gl.uniform1i(U(n), i);
  });
  return (cv, mode, q, t) => {
    const l = cv.offsetWidth, h = cv.offsetHeight, d = Math.min(2, devicePixelRatio || 1), W = Math.round(l * d), H = Math.round(h * d); if (!W || !H) return; if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } if (toile.width !== W || toile.height !== H) { toile.width = W; toile.height = H; }
    gl.viewport(0, 0, W, H); gl.uniform2f(u.ecran, l, h); gl.uniform1f(u.q, q); gl.uniform1f(u.t, t); gl.uniform1f(u.e, Math.min(l * .72, 340) / 444); gl.uniform1f(u.dpr, d); gl.uniform1i(u.mode, mode); gl.drawArrays(gl.TRIANGLES, 0, 3); cv.getContext("2d").drawImage(toile, 0, 0);
  };
}
// [nom, description, durée en millisecondes], de gauche à droite, du nom (0) au logo (1).
const OUVERTURES = [
  ["Silence", "Un bruit traverse l'écran et emporte le nom. Puis tout se calme, et il reste le S.", 2000],
  ["Verre", "Le S en verre glisse sur le nom, le déforme comme une loupe, puis s'illumine.", 1900],
];
// Celle de l'app, en attendant le choix.
const OUVRE = 0;

// Pose l'ouverture dans o. joue : faux pour le nom seul ; lent : ralenti. Rend la durée en millisecondes.
function ouverture(o, mode, { lent = 1, joue = true } = {}) {
  let cv = o.querySelector("canvas.marque"); if (!cv) { cv = document.createElement("canvas"); cv.className = "marque"; cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Shhgone"); o.prepend(cv); }
  const ms = OUVERTURES[mode][2], essai = o.dataset.essai = Math.random(), calme = matchMedia("(prefers-reduced-motion:reduce)").matches; o.classList.remove("prete");
  moteur ??= prepare(); const image = o.image = (q) => moteur?.(cv, mode, q, q * ms / 1000);
  if (!joue || calme) { image(joue ? 1 : 0); o.classList.add("prete"); return 0; } image(0);
  const t0 = performance.now() + 260, im = (t) => { if (o.dataset.essai != essai || !o.isConnected) return; const q = Math.min(1, Math.max(0, (t - t0) / ms / lent)); image(q); if (q > .4) o.classList.add("prete"); if (q < 1) requestAnimationFrame(im); }; requestAnimationFrame(im); return ms * lent + 260;
}
// Déverrouillé : l'ouverture se retire de gauche à droite et découvre l'app.
function leve(o, fin) {
  o.dataset.essai = 0; const calme = matchMedia("(prefers-reduced-motion:reduce)").matches; o.classList.add("part");
  o.animate([{ maskPosition: "100% 0" }, { maskPosition: "0% 0" }], { duration: calme ? 0 : 480, easing: "cubic-bezier(.4,0,.3,1)", fill: "forwards" }).onfinish = () => fin ? fin() : o.remove();
}
return { OUVERTURES, OUVRE, ouverture, leve };
})();
