// Le logo « S » : un trait, dont la fin se détache. Le même tracé sert à l'ouverture, au QR code et dans l'app.
const TRACE = "M77 22H37.500a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47";
const LOGO = `<svg class="logo" viewBox="0 0 100 100" aria-hidden="true"><path pathLength="1" d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500"/></svg>`;
const logoImage = (trait, point) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="none" stroke="${trait}" stroke-width="15" stroke-linecap="round" d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500" fill="${point}"/></svg>`);

const { ouverture, leve, ouverturePrete } = (() => {
const BORD = 90;
// Distance signée au bord d'un dessin (négative dedans), pour des contours nets à toute taille. Transformée exacte de Felzenszwalb.
function carte(l, h, peins) {
  const E = 2, L = (l + 2 * BORD) * E, H = (h + 2 * BORD) * E, z = document.createElement("canvas"); z.width = L; z.height = H;
  const c = z.getContext("2d", { willReadFrequently: true }); c.scale(E, E); c.translate(BORD, BORD); peins(c); const px = c.getImageData(0, 0, L, H).data, N = Math.max(L, H), f = new Float64Array(N), d = new Float64Array(N), v = new Int32Array(N), b = new Float64Array(N + 1);
  const ligne = (g, o, pas, n) => {
    for (let i = 0; i < n; i++) f[i] = g[o + i * pas]; v[0] = 0; b[0] = -1e20; b[1] = 1e20;
    for (let i = 1, k = 0; i < n; i++) { let s; do s = (f[i] + i * i - f[v[k]] - v[k] * v[k]) / (2 * (i - v[k])); while (s <= b[k] && --k >= 0); v[++k] = i; b[k] = s; b[k + 1] = 1e20; }
    for (let i = 0, k = 0; i < n; i++) { while (b[k + 1] < i) k++; d[i] = (i - v[k]) ** 2 + f[v[k]]; } for (let i = 0; i < n; i++) g[o + i * pas] = d[i];
  };
  const champ = (val) => { const g = Float64Array.from({ length: L * H }, (_, i) => val(px[i * 4 + 3] / 255)); for (let x = 0; x < L; x++) ligne(g, x, L, H); for (let y = 0; y < H; y++) ligne(g, y * L, 1, L); return g; };
  const dehors = champ((a) => a === 1 ? 0 : a === 0 ? 1e9 : Math.max(0, .5 - a) ** 2), dedans = champ((a) => a === 1 ? 1e9 : a === 0 ? 0 : Math.max(0, a - .5) ** 2);
  return { l, h, L, H, m: Float32Array.from(dehors, (v, i) => (Math.sqrt(v) - Math.sqrt(dedans[i])) / E) };
}
function mot() { const c = document.createElement("canvas").getContext("2d"), police = c.font = "600 200px Titre", m = c.measureText("Shhgone"), g = m.actualBoundingBoxLeft, l = Math.ceil(g + m.actualBoundingBoxRight); return carte(l, 230, (c) => { c.font = police; c.fillText("Shhgone", g, 165); }); }
const signe = () => carte(100, 100, (c) => { c.lineWidth = 15; c.lineCap = "round"; c.stroke(new Path2D(TRACE)); c.beginPath(); c.arc(23.5, 78, 7.5, 0, 7); c.fill(); });

// L'air : un champ de tourbillons qui se répète. Rien ne s'y crée ni ne s'y perd (rotationnel d'un relief), d'où de vraies volutes.
function air() {
  const N = 256, h = new Float32Array(N * N), v = new Float32Array(N * N * 2); let g = 7; const alea = () => (g = g * 16807 % 2147483647) / 2147483647;
  for (const [n, f] of [[4, 1], [8, .32], [16, .09]]) { const a = Float32Array.from({ length: n * n }, alea), P = N / n, d = (x) => x * x * x * (x * (x * 6 - 15) + 10);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = x / P | 0, j = y / P | 0, u = d(x / P - i), w = d(y / P - j), A = (i, j) => a[(j % n) * n + i % n]; h[y * N + x] += f * ((A(i, j) * (1 - u) + A(i + 1, j) * u) * (1 - w) + (A(i, j + 1) * (1 - u) + A(i + 1, j + 1) * u) * w); } }
  const H = (x, y) => h[(y & 255) * N + (x & 255)]; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { v[(y * N + x) * 2] = (H(x, y + 1) - H(x, y - 1)) * 22; v[(y * N + x) * 2 + 1] = (H(x - 1, y) - H(x + 1, y)) * 22; }
  return v;
}

// Le papier peint : les éléments de l'app (cadenas, clé, bouclier, œil barré, empreinte…) serrés sans se toucher, le même dessin partout.
const ELEMENTS = "lock-simple key shield-check eye-slash fingerprint password hourglass-medium chat-circle-dots paper-plane-right timer files trash qr-code phone microphone link seal-check scan bell-slash device-mobile user-focus video-camera clock-countdown users-three".split(" ");
function motif() {
  const L = 420, H = 630, E = 3, z = document.createElement("canvas"); z.width = L * E; z.height = H * E; const c = z.getContext("2d"); c.scale(E, E); let g = 11; const alea = () => (g = g * 16807 % 2147483647) / 2147483647, poses = [];
  const place = (r, essais) => { for (let i = 0; i < essais; i++) { const x = alea() * L, y = alea() * H; if (poses.every((o) => { const dx = Math.abs(o.x - x), dy = Math.abs(o.y - y); return Math.hypot(Math.min(dx, L - dx), Math.min(dy, H - dy)) > o.r + r; })) return poses[poses.push({ x, y, r }) - 1]; } };
  const trace = (o, peins) => { for (const dx of [-L, 0, L]) for (const dy of [-H, 0, H]) { const x = o.x + dx, y = o.y + dy; if (x < -40 || y < -40 || x > L + 40 || y > H + 40) continue; c.save(); c.translate(x, y); c.rotate(o.a); peins(); c.restore(); } };
  for (const [r, n] of [[27, 26], [21, 44], [16.5, 80]]) for (let i = 0; i < n; i++) { const o = place(r, 400); if (!o) break; o.a = (alea() - .5) * .75;
    const k = poses.length % (ELEMENTS.length + 1), d = r * 1.62; if (k === ELEMENTS.length) trace(o, () => { c.scale(d / 112, d / 112); c.translate(-50, -50); c.lineWidth = 9; c.lineCap = "round"; c.stroke(new Path2D(TRACE)); c.beginPath(); c.arc(23.5, 78, 6, 0, 7); c.fill(); });
    else { const x = [...ICONES[ELEMENTS[k]].matchAll(/ d="([^"]+)"/g)].map((m) => new Path2D(m[1])); trace(o, () => { c.scale(d / 256, d / 256); c.translate(-128, -128); x.forEach((x) => c.fill(x)); }); } }
  for (let i = 0; i < 170; i++) { const o = place(5, 60); if (!o) break; o.a = alea() * 3; const k = i % 3; trace(o, () => { c.lineWidth = 1.3; c.lineCap = "round"; c.beginPath(); if (k === 0) { c.arc(0, 0, 1.3, 0, 7); c.fill(); } else if (k === 1) { c.arc(0, 0, 2.3, 0, 7); c.stroke(); } else { c.moveTo(-2.4, 0); c.lineTo(2.4, 0); c.moveTo(0, -2.4); c.lineTo(0, 2.4); c.stroke(); } }); }
  return z;
}

const VS = `#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;
// p : le point en pixels depuis le centre du logo, y vers le bas. q : l'instant, de 0 (le nom) à 1 (le logo).
// Pour chaque point, on remonte le courant jusqu'au nom (ou on le descend jusqu'au S) : l'encre qui s'y trouvait est là.
const FS = `#version 300 es
precision highp float;uniform sampler2D nom,sig,vent,motif;uniform vec2 ecran;uniform float q,dpr,nuit;out vec4 sortie;
float lire(sampler2D x,vec2 p,float e){vec2 z=vec2(textureSize(x,0))*.5,u=p/e/z+.5;return any(greaterThan(abs(u-.5),vec2(.499)))?400.:texture(x,u).r*e;}
float h1(vec2 x){x=fract(x*vec2(.1031,.1030));x+=dot(x,x.yx+33.33);return fract((x.x+x.y)*x.x*7.31);}
float bruit(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y);}
float nuage(vec2 x){return .52*bruit(x)+.27*bruit(x*2.1+7.)+.14*bruit(x*4.3+3.)+.07*bruit(x*8.7);}
vec2 souffle(vec2 p,float s,float c){return vec2(330.+90.*c,-70.-50.*c)+texture(vent,p/430.+vec2(-s*.35,s*.2+c*.05)).xy*(760.+60.*c)+texture(vent,p/210.+vec2(-s*.7,c*.06+.4)).xy*(210.+50.*c);}
float encre(float d,float a,vec2 o){float f=texture(vent,o/80.).x,w=.5/dpr+min(a*60.,15.);return (1.-smoothstep(-w,w,d-min(a*22.,6.)+f*min(a*40.,4.)))*exp(-a*3.2)*(1.+f*min(1.,a*6.)*.7);}
// L'encre au point p, et le halo des formes encore entières.
vec2 fumee(vec2 p){float D=0.,H=0.;if(p.y<-300.||p.y>150.)return vec2(0.);
 for(int c=0;c<4;c++){float k=(float(c)-1.5)*.75;const float N=12.;
  if(q<.92){float ds=max(q-.10,0.)/N,a=0.,s=q-ds*.5;vec2 o=p;if(mix(-190.,240.,(q-.10)/.44)>p.x)for(float i=0.;i<N;i++){float g=smoothstep(0.,1.,(mix(-190.,240.,(s-.10)/.44)-o.x)/115.);o-=souffle(o,s,k)*g*ds;a+=g*ds;s-=ds;}
   float d=lire(nom,o,276./(float(textureSize(nom,0).x)*.5-${2 * BORD}.)),r=1.-smoothstep(.58,.92,q);D+=encre(d,a,o)*r;H+=exp(-max(d,0.)/12.-a*9.)*(1.-smoothstep(12.,31.,d))*r;}
  if(q>.42){float ds=max(.97-q,0.)/N,a=0.,s=q+ds*.5;vec2 o=p;for(float i=0.;i<N;i++){float g=1.-smoothstep(0.,1.,(s-.64-o.x*.0011)/.25);o+=souffle(o,s+3.,k)*g*ds;a+=g*ds;s+=ds;}
   float d=lire(sig,o,1.25),r=smoothstep(.42,.64,q);D+=encre(d,a*1.25,o)*r;H+=exp(-max(d,0.)/12.-a*9.)*(1.-smoothstep(12.,31.,d))*r;}}
 return vec2(clamp(D/4.,0.,1.),min(H/4.,1.));}
void main(){vec2 p=(vec2(gl_FragCoord.x,ecran.y*dpr-gl_FragCoord.y)/dpr-ecran*vec2(.5,.46))/(min(ecran.x,460.)/390.);
 // Le fond : trois lueurs qui glissent lentement.
 vec2 g=p/420.;float a=smoothstep(1.25,0.,length(g-vec2(-.55+q*.22,-.80))),b=smoothstep(1.15,0.,length(g-vec2(.62-q*.10,.15+q*.12))),d=smoothstep(1.2,0.,length(g-vec2(-.30+q*.18,1.05)));
 vec3 c=mix(vec3(.868,.886,.928),vec3(.044,.054,.104),nuit);c=mix(c,mix(vec3(.965,.972,.990),vec3(.110,.128,.214),nuit),a);c=mix(c,mix(vec3(.945,.950,.978),vec3(.092,.098,.182),nuit),b);c=mix(c,mix(vec3(.800,.828,.896),vec3(.078,.104,.176),nuit),d);
 // Le papier peint : le souffle le courbe et l'éclaire en passant, de gauche à droite.
 float v=p.x+p.y*.28-mix(-420.,520.,clamp((q-.04)/.80,0.,1.)),onde=exp(-v*v/(v>0.?3200.:26000.));vec2 w=texture(vent,p/430.+vec2(-q*.3,.1)).xy*9.*onde+vec2(5.*onde,0.);
 float m=texture(motif,(p-w)/vec2(420.,630.)+vec2(.5,.36)).a,calme=1.-.86*exp(-pow(length(p/vec2(205.,78.)),4.));
 vec2 D=fumee(p);float vif=mix(.105,.115,nuit)+onde*mix(.30,.42,nuit);c=mix(c,mix(vec3(.130,.165,.300),vec3(.780,.830,.960),nuit),m*vif*calme);c+=onde*mix(.018,.030,nuit);
 vec3 corps=mix(mix(vec3(.052,.066,.140),vec3(.190,.225,.345),smoothstep(-26.,34.,p.y)),mix(vec3(1.),vec3(.700,.750,.875),smoothstep(-26.,34.,p.y)),nuit);
 corps+=exp(-pow((p.x+p.y*.5-mix(-230.,330.,q/.24))/26.,2.))*step(q,.3)*mix(.55,.25,nuit);
 c+=mix(vec3(.05),vec3(.07,.085,.13),nuit)*D.y*(1.-.45*D.x);c=mix(c,corps,D.x);
 sortie=vec4(c+(h1(gl_FragCoord.xy)-.5)*.010,1.);}`;

// Un seul dessinateur pour tous les écrans, prêt quand la police l'est.
let moteur;
const ouverturePrete = document.fonts.load("600 200px Titre", "Shhgone").then(() => { moteur = prepare(); }).catch((e) => console.error(e));
function prepare() {
  const toile = document.createElement("canvas"), gl = toile.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true }); if (!gl) return null;
  const pr = gl.createProgram(); for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(x)); gl.attachShader(pr, x); } gl.linkProgram(pr); gl.useProgram(pr);
  const U = (n) => gl.getUniformLocation(pr, n), u = Object.fromEntries(["ecran", "q", "dpr", "nuit"].map((n) => [n, U(n)]));
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const a = gl.getAttribLocation(pr, "a"); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  [["nom", mot(), "R", "CLAMP_TO_EDGE"], ["sig", signe(), "R", "CLAMP_TO_EDGE"], ["vent", { L: 256, H: 256, m: air() }, "RG", "REPEAT"]].forEach(([n, c, f, bord], i) => {
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl[f + "16F"], c.L, c.H, 0, f === "R" ? gl.RED : gl.RG, gl.FLOAT, c.m);
    for (const [k, v] of [["MIN_FILTER", "LINEAR"], ["MAG_FILTER", "LINEAR"], ["WRAP_S", bord], ["WRAP_T", bord]]) gl.texParameteri(gl.TEXTURE_2D, gl["TEXTURE_" + k], gl[v]); gl.uniform1i(U(n), i);
  });
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, motif()); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.uniform1i(U("motif"), 3);
  return (cv, nuit, q) => {
    const l = cv.offsetWidth, h = cv.offsetHeight, d = Math.min(2, devicePixelRatio || 1), W = Math.round(l * d), H = Math.round(h * d); if (!W || !H) return; if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } if (toile.width !== W || toile.height !== H) { toile.width = W; toile.height = H; }
    gl.viewport(0, 0, W, H); gl.uniform2f(u.ecran, l, h); gl.uniform1f(u.q, q); gl.uniform1f(u.dpr, d); gl.uniform1f(u.nuit, nuit); gl.drawArrays(gl.TRIANGLES, 0, 3);
    cv.getContext("2d").drawImage(toile, 0, 0);
  };
}
const DUREE = 2900;
// Pose l'ouverture dans o. nuit : fumée claire sur fond bleu nuit ; joue : faux pour le logo seul ; lent : ralenti. Rend la durée en millisecondes.
function ouverture(o, { nuit = false, lent = 1, joue = true } = {}) {
  let cv = o.querySelector("canvas.marque"); if (!cv) { cv = document.createElement("canvas"); cv.className = "marque"; cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Shhgone"); o.prepend(cv); }
  const essai = o.dataset.essai = Math.random(), calme = !joue || matchMedia("(prefers-reduced-motion:reduce)").matches; o.classList.remove("prete"); o.classList.toggle("clair", !nuit);
  const image = o.image = (q) => moteur?.(cv, nuit ? 1 : 0, q), actuel = () => o.dataset.essai == essai && o.isConnected;
  ouverturePrete.then(() => {
    if (!actuel()) return; image(calme ? 1 : 0); if (calme) return o.classList.add("prete");
    const t0 = performance.now() + 300, im = (t) => { if (!actuel()) return; const q = Math.min(1, Math.max(0, (t - t0) / DUREE / lent)); image(q); if (q > .6) o.classList.add("prete"); if (q < 1) requestAnimationFrame(im); }; requestAnimationFrame(im);
  }); return calme ? 0 : DUREE * lent + 300;
}
// Déverrouillé : l'ouverture se retire de gauche à droite et découvre l'app.
function leve(o, fin) {
  o.dataset.essai = 0; const calme = matchMedia("(prefers-reduced-motion:reduce)").matches; o.classList.add("part");
  o.animate([{ maskPosition: "100% 0" }, { maskPosition: "0% 0" }], { duration: calme ? 0 : 480, easing: "cubic-bezier(.4,0,.3,1)", fill: "forwards" }).onfinish = () => fin ? fin() : o.remove();
}
return { ouverture, leve, ouverturePrete };
})();
