// Un seul nuage de points : chaque dessin est une liste {x, y, r, c, cote}, et le nuage passe de l'un à l'autre.
const calme = matchMedia("(prefers-reduced-motion:reduce)").matches;
const BLEU = [29, 88, 198], GRIS = [122, 134, 158], CLAIR = [127, 178, 255], BLANC = [255, 255, 255], ENCRE = [14, 21, 37], ORANGE = [255, 138, 76], ROUGE = [207, 47, 75];
class Nuage {
  constructor(cv) {
    this.cv = cv; this.n = 0; this.duree = 1100; this.coupe = -1; this.alpha = 1; this.jet = 180; this.vie = 1; const gl = this.gl = cv.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true }); if (!gl) return;
    const vs = `precision highp float;attribute vec4 a,b,q;attribute vec3 ca,cb;attribute float s;uniform vec2 ecran;uniform float g,t,dpr,coupe,alpha,jet,vie;varying vec4 v;
void main(){float m=clamp(g*1.6-q.x*.6,0.,1.);m=m*m*(3.-2.*m);float arc=sin(m*3.1416)*jet;vec2 p=mix(a.xy,b.xy,m)+(q.yz-.5)*2.*arc;p.y+=sin(t*1.5+p.x*.011)*2.2*vie;float r=mix(a.z,b.z,m)*(1.+.1*vie*sin(t*2.+q.w*6.28));
if(s>.5&&coupe>=0.&&((s<1.5&&p.x>coupe)||(s>1.5&&p.x<coupe)))r=0.;v=vec4(mix(ca,cb,m),smoothstep(.1,.6,r)*alpha);gl_PointSize=(r*2.+1.)*dpr;gl_Position=r<.1?vec4(9.,9.,0.,1.):vec4(p.x/ecran.x*2.-1.,1.-p.y/ecran.y*2.,0.,1.);}`;
    const fs = `precision mediump float;varying vec4 v;void main(){float a=(1.-smoothstep(.84,1.,length(gl_PointCoord-.5)*2.))*v.a;if(a<.02)discard;gl_FragColor=vec4(v.rgb*a,a);}`;
    const p = gl.createProgram(); [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([k, src]) => { const o = gl.createShader(k); gl.shaderSource(o, src); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); });
    gl.linkProgram(p); gl.useProgram(p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this.U = Object.fromEntries("ecran g t dpr coupe alpha jet vie".split(" ").map((n) => [n, gl.getUniformLocation(p, n)]));
    this.tampon = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.tampon); let o = 0; [["a", 4], ["b", 4], ["q", 4], ["ca", 3], ["cb", 3], ["s", 1]].forEach(([n, k]) => { const l = gl.getAttribLocation(p, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, 76, o); o += k * 4; });
  }
  taille() { const w = this.cv.clientWidth, h = this.cv.clientHeight, d = this.dpr = Math.min(2, devicePixelRatio); this.cv.width = w * d; this.cv.height = h * d; this.gl?.viewport(0, 0, w * d, h * d); this.w = w; this.h = h; }
  // Où en est chaque point, pour repartir de là si on change d'avis en route.
  ici(ms) { const g = this.avance(ms), d = this.d; return Array.from({ length: this.n }, (_, i) => { const o = i * 19; let m = Math.max(0, Math.min(1, g * 1.6 - d[o + 8] * .6)); m = m * m * (3 - 2 * m); const arc = Math.sin(m * Math.PI) * this.jet, f = (k) => d[o + k] + (d[o + 4 + k] - d[o + k]) * m; return { x: f(0) + (d[o + 9] - .5) * 2 * arc, y: f(1) + (d[o + 10] - .5) * 2 * arc, r: f(2), c: [0, 1, 2].map((k) => (d[o + 12 + k] + (d[o + 15 + k] - d[o + 12 + k]) * m) * 255) }; }); }
  avance(ms) { return calme ? 1 : Math.min(1, (ms - this.quand) / this.duree); }
  va(vers, de) {
    const ms = performance.now(), a = de || (this.d ? this.ici(ms) : vers); if (!vers.length) vers = a.map((p) => ({ ...p, x: p.x + (Math.random() - .3) * 260, y: p.y - 80 - Math.random() * 320, r: 0 }));
    const n = Math.max(a.length, vers.length), d = new Float32Array(n * 19), pos = (l, i) => { const j = Math.floor(i * l.length / n); return [l[j], i && Math.floor((i - 1) * l.length / n) === j]; };
    for (let i = 0; i < n; i++) { const [p, dp] = pos(a, i), [z, dz] = pos(vers, i); d.set([p.x, p.y, dp ? 0 : p.r, 0, z.x, z.y, dz ? 0 : z.r, 0, Math.random(), Math.random(), Math.random(), Math.random(), ...p.c.map((v) => v / 255), ...z.c.map((v) => v / 255), z.cote || 0], i * 19); }
    this.d = d; this.n = n; this.quand = ms; const gl = this.gl; if (gl) { gl.bindBuffer(gl.ARRAY_BUFFER, this.tampon); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); }
  }
  dessine(ms) { const gl = this.gl, U = this.U; if (!gl || !this.n) return; gl.uniform2f(U.ecran, this.w, this.h); gl.uniform1f(U.g, this.avance(ms)); gl.uniform1f(U.t, calme ? 0 : ms / 1000); gl.uniform1f(U.dpr, this.dpr); gl.uniform1f(U.coupe, this.coupe); gl.uniform1f(U.alpha, this.alpha); gl.uniform1f(U.jet, this.jet); gl.uniform1f(U.vie, this.vie); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); if (this.alpha > .01) gl.drawArrays(gl.POINTS, 0, this.n); }
}
// Un dessin sur une toile de w × h devient des points ; `cote` 1 : à gauche de la ligne, 2 : à droite.
function trame(w, h, pas, fais, cote = 0) {
  const o = document.createElement("canvas"); o.width = w; o.height = h; const g = o.getContext("2d", { willReadFrequently: true }), te = []; fais(g, (t) => { te.push(t); return `rgb(${te.length * 20},0,0)`; }); const d = g.getImageData(0, 0, w, h).data, p = [];
  for (let x = pas / 2; x < w; x += pas) for (let y = pas / 2; y < h; y += pas) { const i = ((y | 0) * w + (x | 0)) * 4; if (d[i + 3] > 130) p.push({ x, y, r: pas * .42, c: te[Math.max(0, Math.round(d[i] / 20) - 1)] || BLEU, cote }); } return p;
}
const troue = (g, f) => { g.globalCompositeOperation = "destination-out"; f(); g.globalCompositeOperation = "source-over"; };
const mots = (g, t, x, y, corps, max, poids = 700) => { do g.font = `${poids} ${corps}px Onest`; while (g.measureText(t).width > max && (corps -= 2) > 14); g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(t, x, y + corps * .04); };
const rond = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
