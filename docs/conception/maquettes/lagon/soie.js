// La soie : un ruban en 3D dessiné par l'appareil, sans bibliothèque. Tout le reste de l'app reprend ce ruban.
window.Soie = (() => {
  const NU = 240, NV = 16, PAS = 11;
  const toile = document.createElement("canvas"), gl = toile.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  const VS = `attribute vec3 p,n,t;attribute vec2 a;uniform vec2 e;varying vec3 N,T;varying vec2 A;void main(){N=n;T=t;A=a;float k=1./(1.-p.z*.22);gl_Position=vec4(p.xy*e*k,-p.z*.3,1.);}`;
  const FS = `precision highp float;varying vec3 N,T;varying vec2 A;uniform vec3 c[4];uniform vec4 q;uniform float o;
float h(float x){return fract(sin(x*127.1)*43758.5453);}
vec3 pal(float x){x=clamp(x,0.,1.)*3.;return x<1.?mix(c[0],c[1],smoothstep(0.,1.,x)):x<2.?mix(c[1],c[2],smoothstep(0.,1.,x-1.)):mix(c[2],c[3],smoothstep(0.,1.,x-2.));}
void main(){
 float u=A.x,v=A.y,fils=q.y,id=floor((v*.5+.5)*fils),f=fract((v*.5+.5)*fils)-.5;
 float fin=smoothstep(1.-q.x,1.,u),bout=1.-q.x*.62*h(id+3.),al=1.;
 if(q.x>0.){float larg=mix(.6,.2,smoothstep(0.,.5,fin));al=mix(1.,1.-smoothstep(larg-.14,larg+.02,abs(f)),smoothstep(0.,.22,fin));al*=1.-smoothstep(bout-.16,bout,u);}
 vec3 n=normalize(N);float dos=step(n.z,0.);n=dos>.5?-n:n;
 n=normalize(n+vec3(0.,0.,0.)+.05*sin((v*.5+.5)*fils*6.2832)*cross(n,normalize(T)));
 vec3 L=normalize(vec3(-.45,.75,.62)),H=normalize(L+vec3(0.,0.,1.));
 float d=.5+.5*dot(n,L),th=dot(normalize(T),H),an=pow(max(0.,1.-th*th),18.),sp=pow(max(0.,dot(n,H)),26.),r=pow(1.-n.z,2.2);
 vec3 k=pal(u*.9+n.x*.24+v*.07+q.z);
 k*=mix(o,1.02,d*d*(3.-2.*d));k=mix(k,k*vec3(.72,.7,.98),dos*.55*(1.-o));
 k+=(an*.05+sp*.34)*mix(vec3(1.),c[3],.35);k=mix(k,c[2]*1.15+.12,r*.42*(1.-o*.6));
 k=mix(k*(1.+k*.12)/(1.+k*.32),k,smoothstep(.6,.9,o));float g=al*q.w;if(g<.01)discard;gl_FragColor=vec4(k*g,g);}`;
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(x)); return x; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  const uni = (n) => gl.getUniformLocation(pr, n), U = { e: uni("e"), c: uni("c"), q: uni("q"), o: uni("o") };
  const som = new Float32Array((NU + 1) * (NV + 1) * PAS), idx = new Uint16Array(NU * NV * 6);
  for (let i = 0, k = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + NV + 1; idx.set([a, b, a + 1, a + 1, b, b + 1], k); k += 6; }
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, som.byteLength, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  [["p", 3, 0], ["n", 3, 3], ["a", 2, 6], ["t", 3, 8]].forEach(([n, k, o]) => { const l = gl.getAttribLocation(pr, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, PAS * 4, o * 4); });
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); 0;
  // r : { ligne(u) -> [x, y, z], larg(u), tors(u), galbe, effile, fils, teinte, voile, pal }
  const maille = (r) => {
    const C = []; for (let i = 0; i <= NU; i++) C.push(r.ligne(i / NU));
    for (let i = 0, o = 0; i <= NU; i++) {
      const u = i / NU, a = C[Math.max(0, i - 1)], b = C[Math.min(NU, i + 1)]; let tx = b[0] - a[0], ty = b[1] - a[1], tz = (b[2] || 0) - (a[2] || 0); const m = Math.hypot(tx, ty, tz) || 1; tx /= m; ty /= m; tz /= m;
      const l2 = Math.hypot(tx, ty) || 1, nx = -ty / l2, ny = tx / l2, th = r.tors(u), ct = Math.cos(th), st = Math.sin(th), bx = ty * 0 - tz * ny, by = tz * nx - tx * 0, bz = tx * ny - ty * nx;
      const wx = ct * nx + st * bx, wy = ct * ny + st * by, wz = st * bz, Nx = ty * wz - tz * wy, Ny = tz * wx - tx * wz, Nz = tx * wy - ty * wx, h = r.larg(u), g = r.galbe ?? .35;
      for (let j = 0; j <= NV; j++) { const v = j / NV * 2 - 1, c = g * (v * v - .33) * h, x = Nx - wx * 2 * g * v, y = Ny - wy * 2 * g * v, z = Nz - wz * 2 * g * v, q = Math.hypot(x, y, z);
        som.set([C[i][0] + wx * v * h + Nx * c, C[i][1] + wy * v * h + Ny * c, (C[i][2] || 0) + wz * v * h + Nz * c, x / q, y / q, z / q, u, v, tx, ty, tz], o); o += PAS; }
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, som);
  };
  const rvb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  // Dessine des rubans dans un canvas 2D ; l'unité vaut `ech` pixels, l'origine est en (ox, oy).
  const peins = (cv, rubans, { ech, ox = cv.width / 2, oy = cv.height / 2, garde } = {}) => {
    const w = cv.width, h = cv.height; if (!w || !h) return; if (toile.width < w || toile.height < h) { toile.width = Math.max(w, toile.width); toile.height = Math.max(h, toile.height); }
    gl.viewport(ox - w, toile.height - oy - h, 2 * w, 2 * h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (const r of rubans) { maille(r); gl.uniform2f(U.e, ech / w, ech / h); gl.uniform3fv(U.c, r.pal.flatMap(rvb)); gl.uniform4f(U.q, r.effile || 0, r.fils || 26, r.teinte || 0, r.voile ?? 1); gl.uniform1f(U.o, r.ombre ?? .34); gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0); if (r.voile) gl.clear(gl.DEPTH_BUFFER_BIT); }
    const c = cv.getContext("2d"); if (!garde) c.clearRect(0, 0, w, h); c.drawImage(toile, 0, 0, w, h, 0, 0, w, h);
  };
  // Le S : une courbe décrite par sa direction, pour s'enrouler comme un vrai ruban.
  const PTS = [[.7, .5], [.56, .82], [.2, 1.0], [-.24, .97], [-.55, .72], [-.52, .38], [-.2, .12], [.22, -.08], [.56, -.34], [.6, -.7], [.3, -.98], [-.16, -1.02], [-.6, -.84], [-.98, -.5]];
  const cat = (p, t) => { const n = p.length - 1, i = Math.min(n - 1, Math.floor(t * n)), f = t * n - i, g = (k) => p[Math.max(0, Math.min(n, k))], [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)]; return [0, 1].map((k) => .5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3)); };
  const fin = Array.from({ length: 1201 }, (_, i) => cat(PTS, i / 1200)), cum = [0]; for (let i = 1; i <= 1200; i++) cum.push(cum[i - 1] + Math.hypot(fin[i][0] - fin[i - 1][0], fin[i][1] - fin[i - 1][1]));
  const LONG = cum[1200], ANG = []; { let k = 0, av = null; for (let i = 0; i <= NU; i++) { const s = i / NU * LONG; while (k < 1199 && cum[k + 1] < s) k++; let a = Math.atan2(fin[k + 1][1] - fin[k][1], fin[k + 1][0] - fin[k][0]); if (av !== null) { while (a - av > Math.PI) a -= 2 * Math.PI; while (a - av < -Math.PI) a += 2 * Math.PI; } ANG.push(a); av = a; } for (let k = 0; k < 60; k++) { const c = [...ANG]; for (let i = 1; i < NU; i++) ANG[i] = (c[i - 1] + 2 * c[i] + c[i + 1]) / 4; } }
  const enroule = (angle, depart) => { const p = [[...depart, 0]]; for (let i = 0; i < NU; i++) { const a = angle(i); p.push([p[i][0] + Math.cos(a) * LONG / NU, p[i][1] + Math.sin(a) * LONG / NU, 0]); } return p; };
  return { peins, ANG, LONG, NU, enroule, PTS };
})();
