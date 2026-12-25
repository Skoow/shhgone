/* Shhgone, le quartier. WebGL2 écrit à la main, sans bibliothèque.
   1. Formes   2. Le quartier   3. Rendu   4. Bulles   5. La visite   6. L'app dans la page */
"use strict";

/* ---------- 1. Formes ---------- */
const TAU = Math.PI * 2, { sin, cos, min, max, abs, floor, ceil, hypot, PI } = Math;
const borne = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const melange = (a, b, t) => a + (b - a) * t;
const doux = (a, b, x) => { const t = borne((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hasard = (g) => () => { g |= 0; g = g + 0x6D2B79F5 | 0; let t = Math.imul(g ^ g >>> 15, 1 | g); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// Matières lues par le nuanceur.
const MAT = { mat: 0, vitre: 1, eau: 2, lampe: 3, ecran: 4, feuille: 5, herbe: 6, piece: 7, diodes: 8, chiffre: 9, table: 10, brillant: 11 };
const T = {
  blanc: 0xf6f8fd, papier: 0xe8eef9, brume: 0xd3def2, ciel: 0xb4ccf4, azur: 0x7ea8ef, bleu: 0x1c4fc0, marine: 0x1b3470, terre: 0xd98d6c, rose: 0xe9bfb2, sarcelle: 0x3b9a90,
  sable: 0xeee0c9, miel: 0xf2c57c, bois: 0xcfa577, boisf: 0xa87b52, feuille: 0x7fb895, feuillec: 0xa3cfae, feuillef: 0x549a80, herbe: 0xb5d8b4, route: 0xb9c6dd, trottoir: 0xe3e9f5,
  acier: 0x9fb0cc, encre: 0x243456, peau: 0xe9b796, peau2: 0xb67a55, peau3: 0x7d5238, brique: 0xc9785a, eau: 0x86b9ee, lampe: 0xffe2b0, corail: 0xe8826b
};

// Un tas de triangles : 24 octets par sommet (position, normale, couleur + matière, quatre valeurs libres).
class Tas {
  constructor(n = 4096) { this.n = 0; this.k = 0; this.alloue(n); this.idx = new Uint32Array(n * 2); this.pile = []; this.ox = this.oy = this.oz = 0; this.c = 1; this.s = 0; this.e = 1; this.partie = 0; this.x = [0, 0, 0, 0]; this.m = MAT.mat; }
  alloue(n) { const b = new ArrayBuffer(n * 24), vieux = this.u8; this.cap = n; this.f = new Float32Array(b); this.i8 = new Int8Array(b); this.u8 = new Uint8Array(b); if (vieux) this.u8.set(vieux); }
  // Place un objet : tout ce que dessine `f` est tourné puis posé en x, y, z.
  en(x, y, z, yaw, f, e = 1) {
    this.pile.push([this.ox, this.oy, this.oz, this.c, this.s, this.e]);
    const nx = this.ox + (x * this.c + z * this.s) * this.e, nz = this.oz + (z * this.c - x * this.s) * this.e, c = cos(yaw), s = sin(yaw), C = this.c * c - this.s * s, S = this.s * c + this.c * s;
    this.oy += y * this.e; this.ox = nx; this.oz = nz; this.c = C; this.s = S; this.e *= e; f(this);
    [this.ox, this.oy, this.oz, this.c, this.s, this.e] = this.pile.pop(); return this;
  }
  p(x, y, z, nx, ny, nz, col, a, b, c, d) {
    if (this.n >= this.cap) this.alloue(this.cap * 2);
    const i = this.n * 6, j = this.n * 24, e = this.e;
    this.f[i] = this.ox + (x * this.c + z * this.s) * e; this.f[i + 1] = this.oy + y * e; this.f[i + 2] = this.oz + (z * this.c - x * this.s) * e;
    this.i8[j + 12] = (nx * this.c + nz * this.s) * 127; this.i8[j + 13] = ny * 127; this.i8[j + 14] = (nz * this.c - nx * this.s) * 127; this.i8[j + 15] = this.partie;
    this.u8[j + 16] = col >> 16; this.u8[j + 17] = col >> 8 & 255; this.u8[j + 18] = col & 255; this.u8[j + 19] = this.m;
    const X = this.x; this.u8[j + 20] = a ?? X[0]; this.u8[j + 21] = b ?? X[1]; this.u8[j + 22] = c ?? X[2]; this.u8[j + 23] = d ?? X[3];
    return this.n++;
  }
  t(a, b, c) { if (this.k + 3 > this.idx.length) { const v = this.idx; this.idx = new Uint32Array(v.length * 2); this.idx.set(v); } this.idx[this.k++] = a; this.idx[this.k++] = b; this.idx[this.k++] = c; }
  // Quatre points et une normale ; uv pour les matières qui dessinent (vitres, blocs chiffrés).
  q(A, B, C, D, n, col, uv) {
    const a = uv ? this.p(...A, ...n, col, undefined, 0, 0) : this.p(...A, ...n, col), b = uv ? this.p(...B, ...n, col, undefined, 255, 0) : this.p(...B, ...n, col),
      c = uv ? this.p(...C, ...n, col, undefined, 255, 255) : this.p(...C, ...n, col), d = uv ? this.p(...D, ...n, col, undefined, 0, 255) : this.p(...D, ...n, col);
    this.t(a, b, c); this.t(a, c, d);
  }
  // Pavé. Faces : X +x, Z +z, H haut, x -x, z -z, B bas.
  b(x0, y0, z0, x1, y1, z1, col, faces = "XZHxz", uv) {
    for (const f of faces) switch (f) {
      case "X": this.q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], col, uv); break;
      case "Z": this.q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col, uv); break;
      case "H": this.q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], col, uv); break;
      case "x": this.q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col, uv); break;
      case "z": this.q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], col, uv); break;
      case "B": this.q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], col, uv);
    }
    return this;
  }
  // Pavé posé au sol, donné par son centre et ses tailles.
  c0(x, y, z, l, h, p, col, faces) { return this.b(x - l / 2, y, z - p / 2, x + l / 2, y + h, z + p / 2, col, faces); }
  // Pavé aux arêtes adoucies : la lumière accroche les bords.
  bb(x0, y0, z0, x1, y1, z1, col, r = .06) {
    const n = Math.SQRT1_2, a = x0 + r, b = x1 - r, c = z0 + r, d = z1 - r, h = y1 - r;
    this.q([x1, y0, d], [x1, y0, c], [x1, h, c], [x1, h, d], [1, 0, 0], col); this.q([a, y0, z1], [b, y0, z1], [b, h, z1], [a, h, z1], [0, 0, 1], col);
    this.q([x0, y0, c], [x0, y0, d], [x0, h, d], [x0, h, c], [-1, 0, 0], col); this.q([b, y0, z0], [a, y0, z0], [a, h, z0], [b, h, z0], [0, 0, -1], col); this.q([a, y1, d], [b, y1, d], [b, y1, c], [a, y1, c], [0, 1, 0], col);
    this.q([x1, h, d], [x1, h, c], [b, y1, c], [b, y1, d], [n, n, 0], col); this.q([a, h, z1], [b, h, z1], [b, y1, d], [a, y1, d], [0, n, n], col);
    this.q([x0, h, c], [x0, h, d], [a, y1, d], [a, y1, c], [-n, n, 0], col); this.q([b, h, z0], [a, h, z0], [a, y1, c], [b, y1, c], [0, n, -n], col);
    this.q([b, y0, z1], [x1, y0, d], [x1, h, d], [b, h, z1], [n, 0, n], col); this.q([x0, y0, d], [a, y0, z1], [a, h, z1], [x0, h, d], [-n, 0, n], col);
    this.q([x1, y0, c], [b, y0, z0], [b, h, z0], [x1, h, c], [n, 0, -n], col); this.q([a, y0, z0], [x0, y0, c], [x0, h, c], [a, h, z0], [-n, 0, -n], col);
    const m = .577, coin = (A, B, C, N) => this.t(this.p(...A, ...N, col), this.p(...B, ...N, col), this.p(...C, ...N, col));
    coin([x1, h, d], [b, h, z1], [b, y1, d], [m, m, m]); coin([x0, h, d], [a, h, z1], [a, y1, d], [-m, m, m]); coin([x1, h, c], [b, h, z0], [b, y1, c], [m, m, -m]); coin([x0, h, c], [a, h, z0], [a, y1, c], [-m, m, -m]); return this;
  }
  // Corps de révolution : profil [rayon, hauteur].
  tour(x, y, z, pr, col, seg = 10, ez = 1) {
    for (let k = 0; k + 1 < pr.length; k++) {
      const [r0, h0] = pr[k], [r1, h1] = pr[k + 1], l = hypot(h1 - h0, r0 - r1) || 1, ny = (r0 - r1) / l, nr = (h1 - h0) / l, base = this.n;
      for (let i = 0; i <= seg; i++) { const a = i / seg * TAU, c = cos(a), s = sin(a); this.p(x + c * r0, y + h0, z + s * r0 * ez, c * nr, ny, s * nr, col); this.p(x + c * r1, y + h1, z + s * r1 * ez, c * nr, ny, s * nr, col); }
      for (let i = 0; i < seg; i++) { const j = base + i * 2; this.t(j, j + 1, j + 2); this.t(j + 1, j + 3, j + 2); }
    } return this;
  }
  cyl(x, y, z, r, h, col, seg = 10, r1 = r) { return this.tour(x, y, z, [[r, 0], [r1, h], [0, h]], col, seg); }
  boule(x, y, z, r, col, seg = 10, ey = 1, haut = 1) {
    const an = max(4, seg >> 1), base = this.n;
    for (let j = 0; j <= an; j++) for (let i = 0; i <= seg; i++) { const a = i / seg * TAU, b = -PI / 2 + j / an * PI * haut, X = cos(b) * cos(a), Y = sin(b), Z = cos(b) * sin(a); this.p(x + X * r, y + Y * r * ey, z + Z * r, X, Y, Z, col); }
    for (let j = 0; j < an; j++) for (let i = 0; i < seg; i++) { const a = base + j * (seg + 1) + i, b = a + seg + 1; this.t(a, b, a + 1); this.t(a + 1, b, b + 1); }
    return this;
  }
  // Tige entre deux points.
  tige(A, B, r, col, seg = 6, r1 = r) {
    const d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], l = hypot(...d) || 1, w = d.map(v => v / l), u0 = abs(w[1]) < .9 ? [0, 1, 0] : [1, 0, 0];
    let u = [w[1] * u0[2] - w[2] * u0[1], w[2] * u0[0] - w[0] * u0[2], w[0] * u0[1] - w[1] * u0[0]]; const lu = hypot(...u); u = u.map(v => v / lu);
    const v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]], base = this.n;
    for (let i = 0; i <= seg; i++) { const a = i / seg * TAU, c = cos(a), s = sin(a), n = [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s]; this.p(A[0] + n[0] * r, A[1] + n[1] * r, A[2] + n[2] * r, ...n, col); this.p(B[0] + n[0] * r1, B[1] + n[1] * r1, B[2] + n[2] * r1, ...n, col); }
    for (let i = 0; i < seg; i++) { const j = base + i * 2; this.t(j, j + 1, j + 2); this.t(j + 1, j + 3, j + 2); } return this;
  }
  // Dalle aux coins ronds.
  dalle(x0, z0, x1, z1, r, y0, y1, col, cote = col) {
    const P = [], s = 5; for (const [cx, cz, a0] of [[x1 - r, z1 - r, 0], [x0 + r, z1 - r, 1], [x0 + r, z0 + r, 2], [x1 - r, z0 + r, 3]]) for (let i = 0; i <= s; i++) { const a = (a0 + i / s) * PI / 2; P.push([cx + cos(a) * r, cz + sin(a) * r, cos(a), sin(a)]); }
    const c = this.p((x0 + x1) / 2, y1, (z0 + z1) / 2, 0, 1, 0, col), h = P.map(p => this.p(p[0], y1, p[1], 0, 1, 0, col)), n = P.length;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.t(c, h[j], h[i]); const a = P[i], b = P[j], A = this.p(a[0], y0, a[1], a[2], 0, a[3], cote), B = this.p(b[0], y0, b[1], b[2], 0, b[3], cote), C = this.p(b[0], y1, b[1], b[2], 0, b[3], cote), D = this.p(a[0], y1, a[1], a[2], 0, a[3], cote); this.t(A, B, C); this.t(A, C, D); }
    return this;
  }
  // Toit à deux pentes, faîtage selon x (ou z avec `tourne`).
  toit(x0, z0, x1, z1, y, h, col, mur, deb = .35, tourne = false) {
    if (tourne) return this.en(0, 0, 0, PI / 2, t => t.toit(-z1, x0, -z0, x1, y, h, col, mur, deb));
    const zm = (z0 + z1) / 2, L = hypot(h, zm - z0), ny = (zm - z0) / L, nz = h / L, e = .16, dy = deb * h / (zm - z0), a = x0 - deb * .6, b = x1 + deb * .6;
    this.q([a, y - dy + e, z1 + deb], [b, y - dy + e, z1 + deb], [b, y + h + e, zm], [a, y + h + e, zm], [0, ny, nz], col); this.q([b, y - dy + e, z0 - deb], [a, y - dy + e, z0 - deb], [a, y + h + e, zm], [b, y + h + e, zm], [0, ny, -nz], col);
    this.q([a, y - dy, z1 + deb], [b, y - dy, z1 + deb], [b, y - dy + e, z1 + deb], [a, y - dy + e, z1 + deb], [0, 0, 1], col);
    for (const [X, s] of [[b, 1], [a, -1]]) { this.q([X, y - dy, z1 + deb], [X, y + h, zm], [X, y + h + e, zm], [X, y - dy + e, z1 + deb], [s, 0, 0], col); this.q([X, y - dy, z0 - deb], [X, y + h, zm], [X, y + h + e, zm], [X, y - dy + e, z0 - deb], [s, 0, 0], col); }
    for (const [X, s] of [[x1, 1], [x0, -1]]) { const A = this.p(X, y, z1, s, 0, 0, mur), B = this.p(X, y, z0, s, 0, 0, mur), C = this.p(X, y + h, zm, s, 0, 0, mur); this.t(A, B, C); }
    return this;
  }
  avec(m, x, f) { const M = this.m, X = this.x; this.m = m; if (x) this.x = x; f(this); this.m = M; this.x = X; return this; }
}

/* Personnages de maquette : un manteau, une tête, des cheveux. Teinte 1 = manteau, 2 = cheveux, 3 = peau. */
function personne(pose, coupe) {
  const t = new Tas(700), bas = pose === "assis" ? .46 : 0, H = [.1, 0, 0, 1], Q = [0, 0, 0, 2], P = [0, 0, 0, 3];
  const J = pose === "assis" ? 0 : 1;
  t.partie = 0;
  t.avec(0, H, () => t.tour(0, -bas, 0, [[.0, .74], [.235, .78], [.225, 1], [.2, 1.14], [.235, 1.32], [.215, 1.42], [.085, 1.5], [.075, 1.56]], 0xffffff, 14, .74));
  t.avec(0, P, () => t.boule(0, 1.74 - bas, .01, .185, 0xffffff, 14, 1.1));
  t.avec(0, Q, () => {
    t.en(0, 1.775 - bas, -.03, 0, () => { t.boule(0, .02, -.01, .2, 0xffffff, 14, 1.02); if (coupe === "long") { t.tour(0, -.36, -.06, [[.13, 0], [.19, .12], [.2, .36]], 0xffffff, 12, .8); } if (coupe === "chignon") t.boule(0, .2, -.12, .095, 0xffffff, 8); });
  });
  // Le visage reste dégagé : un masque de peau devant les cheveux.
  t.avec(0, P, () => t.en(0, 1.71 - bas, .068, 0, () => t.boule(0, 0, 0, .15, 0xffffff, 12, 1.08)));
  if (pose === "assis") {
    for (const s of [-1, 1]) { t.avec(0, [0, 0, 0, 0], () => { t.tige([s * .1, .4, .02], [s * .11, .42, .42], .095, T.marine, 8, .08); t.tige([s * .11, .42, .42], [s * .11, .06, .46], .078, T.marine, 8, .06); t.bb(s * .11 - .055, 0, .4, s * .11 + .055, .09, .62, T.blanc, .03); }); }
  } else for (const s of [-1, 1]) { t.partie = s < 0 ? 1 : 2; t.avec(0, [0, 0, 0, 0], () => { t.tige([s * .1, .82, 0], [s * .1, .08, 0], .1, T.marine, 8, .066); t.bb(s * .1 - .06, 0, -.09, s * .1 + .06, .1, .17, T.blanc, .03); }); t.partie = 0; }
  const tel = pose !== "marche";
  for (const s of [-1, 1]) {
    const e = [s * .245, 1.36 - bas, 0];
    if (tel && s > 0) { const c = [.31, 1.1 - bas, .1], m = [.13, 1.24 - bas, .36]; t.avec(0, H, () => { t.boule(...e, .078, 0xffffff, 8); t.tige(e, c, .068, 0xffffff, 8, .058); t.boule(...c, .06, 0xffffff, 8); t.tige(c, m, .058, 0xffffff, 8, .045); }); t.avec(0, P, () => t.boule(...m, .05, 0xffffff, 8)); t.avec(0, [0, 0, 0, 0], () => t.en(.1, 1.24 - bas, .4, 0, () => { t.bb(-.055, -.06, -.012, .055, .16, .02, T.encre, .012); t.avec(MAT.ecran, null, () => t.b(-.047, -.05, -.016, .047, .15, -.013, 0xcfe3ff, "z")); })); }
    else { t.partie = pose === "marche" ? (s < 0 ? 5 : 6) : 0; const c = pose === "assis" ? [s * .27, 1.1 - bas, .12] : [s * .29, 1.08, .0], m = pose === "assis" ? [s * .14, .98 - bas, .34] : [s * .28, .84, .05]; t.avec(0, H, () => { t.boule(...e, .078, 0xffffff, 8); t.tige(e, c, .068, 0xffffff, 8, .058); t.boule(...c, .058, 0xffffff, 8); t.tige(c, m, .058, 0xffffff, 8, .045); }); t.avec(0, P, () => t.boule(...m, .05, 0xffffff, 8)); t.partie = 0; }
  }
  return t;
}
function arbre(k) {
  const t = new Tas(600), r = hasard(k * 77 + 3), F = [0, 0, 0, 1];
  t.partie = 0;
  if (k === 2) { t.tige([0, 0, 0], [0, 1, 0], .09, T.boisf, 6); t.partie = 8; t.avec(MAT.feuille, F, () => { t.tour(0, .7, 0, [[.0, 0], [.62, .35], [.66, 1], [.5, 2.4], [.24, 3.6], [0, 4.2]], 0xffffff, 10); }); return t; }
  t.tige([0, 0, 0], [0, 2.1, 0], .12, T.boisf, 7, .075); t.tige([0, 1.3, 0], [.5, 2.2, .2], .06, T.boisf, 5, .03); t.tige([0, 1.5, 0], [-.4, 2.3, -.25], .055, T.boisf, 5, .03);
  t.partie = 8; t.avec(MAT.feuille, F, () => {
    if (k === 0) { t.boule(0, 3.05, 0, 1.25, 0xffffff, 12, .95); t.boule(.62, 2.6, .5, .78, 0xf2f2f2, 10); t.boule(-.7, 2.7, .25, .72, 0xf6f6f6, 10); t.boule(.1, 2.65, -.75, .76, 0xeeeeee, 9); }
    else for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + r(); t.boule(cos(a) * .72, 2.45 + r() * .9, sin(a) * .72, .62 + r() * .3, i % 2 ? 0xffffff : 0xefefef, 9); }
    if (k === 1) t.boule(0, 3.35, 0, .85, 0xffffff, 10);
  }); return t;
}
function buisson() { const t = new Tas(200); t.partie = 0; t.avec(MAT.feuille, [0, 0, 0, 1], () => { t.boule(0, .32, 0, .5, 0xffffff, 8, .85); t.boule(.38, .24, .12, .34, 0xf0f0f0, 7); t.boule(-.34, .22, -.1, .32, 0xf4f4f4, 7); }); return t; }
function voiture(k) {
  const t = new Tas(400), P = [0, 0, 0, 1], l = k ? 1.05 : .92, L = k ? 4.2 : 2.1, h = k ? 2.75 : .86;
  t.avec(MAT.brillant, P, () => t.bb(-l, .32, -L, l, h, L, 0xffffff, .16));
  if (k) { t.avec(MAT.vitre, [90, 0, 0, 0], () => { for (let i = -3; i < 4; i++) for (const s of "Xx") t.b(-l - .012, 1.35, i * 1.12 - .47, l + .012, 2.3, i * 1.12 + .47, T.ciel, s, 1); t.b(-l + .15, 1.2, -L, l - .15, 2.35, L + .012, T.ciel, "Z", 1); }); t.b(-l + .3, h, -2.4, l - .3, h + .22, 2.4, T.papier); }
  else { t.bb(-.78, .84, -1.35, .78, 1.42, .85, T.encre, .22); t.avec(MAT.brillant, P, () => t.bb(-.7, 1.36, -1.1, .7, 1.47, .5, 0xffffff, .05)); }
  for (const z of [-L * .62, L * .62]) for (const s of [-1, 1]) t.tige([s * (l - .12), .34, z], [s * (l + .05), .34, z], .34, T.encre, 12), t.en(s * (l + .055), .34, z, 0, () => t.tige([0, 0, 0], [s * .01, 0, 0], .17, T.brume, 8, .05));
  t.avec(MAT.lampe, null, () => { for (const s of [-1, 1]) t.b(s * l * .66 - .16, .56, L - .03, s * l * .66 + .16, .72, L + .02, T.lampe, "ZH"); });
  t.avec(MAT.lampe, null, () => { for (const s of [-1, 1]) t.b(s * l * .7 - .14, .58, -L - .02, s * l * .7 + .14, .7, -L + .03, T.corail, "zH"); });
  return t;
}
function rame() {
  const t = new Tas(600); t.avec(MAT.brillant, null, () => { t.bb(-1.15, .3, -4.1, 1.15, 2.9, 4.1, T.blanc, .28); t.b(-1.165, .62, -3.9, 1.165, .98, 3.9, T.bleu, "Xx"); });
  t.avec(MAT.vitre, [70, 0, 0, 0], () => { for (let i = -3; i < 4; i++) for (const s of "Xx") t.b(-1.17, 1.3, i * 1.12 - .46, 1.17, 2.3, i * 1.12 + .46, T.ciel, s, 1); t.b(-.85, 1.3, -4.12, .85, 2.35, 4.12, T.ciel, "Zz", 1); });
  t.b(-.6, 2.9, -2.6, .6, 3.1, 2.6, T.brume); t.b(-.8, 0, -3.2, .8, .4, 3.2, T.encre, "XxZz"); return t;
}
function bateau(k) {
  const t = new Tas(700), coque = (L, l, h, c) => { const S = 9, P = []; for (let i = 0; i <= S; i++) { const u = i / S, w = l * (u < .55 ? .82 + .18 * sin(u / .55 * PI / 2) : cos((u - .55) / .45 * PI / 2) ** .8); P.push([-L + u * 2 * L, w]); }
    for (let i = 0; i < S; i++) { const [a, w] = P[i], [b, v] = P[i + 1]; for (const s of [-1, 1]) { t.q([s * w * .72, -.3, a], [s * v * .72, -.3, b], [s * v, h, b], [s * w, h, a], [s * .95, -.2, .15], c); } t.q([-w, h - .06, a], [w, h - .06, a], [v, h - .06, b], [-v, h - .06, b], [0, 1, 0], T.bois); } t.q([-P[0][1] * .72, -.3, -L], [P[0][1] * .72, -.3, -L], [P[0][1], h, -L], [-P[0][1], h, -L], [0, 0, -1], c); };
  if (k === 0) { t.avec(MAT.brillant, [0, 0, 0, 1], () => coque(2.6, .95, .62, 0xffffff)); t.tige([0, .5, .3], [0, 6.2, .3], .05, T.bois, 6, .03); t.tige([0, 1.15, .3], [0, 1.15, -2.1], .035, T.bois, 5);
    const v = (pts, n, c) => { const i = pts.map(p => t.p(...p, ...n, c)); t.t(...i); }; v([[.02, 1.25, .2], [.32, 1.25, -2], [.02, 6, .25]], [.98, .1, .1], T.blanc); v([[.02, 1, .42], [.3, .8, 2.35], [.02, 5.3, .38]], [.96, .1, .2], T.papier); t.bb(-.45, .55, -.9, .45, .95, .1, T.blanc, .08); }
  else { t.avec(MAT.brillant, null, () => coque(7, 2.3, 1.2, T.bleu)); t.bb(-1.8, 1.1, -5.4, 1.8, 2.9, 3.2, T.blanc, .12); t.bb(-1.4, 2.9, -3.6, 1.4, 4.2, 1.6, T.blanc, .12); t.avec(MAT.vitre, [60, 0, 0, 0], () => { for (let i = 0; i < 7; i++) for (const s of "Xx") t.b(-1.815, 1.6, -5 + i * 1.12, 1.815, 2.4, -4.2 + i * 1.12, T.ciel, s, 1); for (let i = 0; i < 4; i++) for (const s of "Xx") t.b(-1.415, 3.2, -3.3 + i * 1.12, 1.415, 3.85, -2.5 + i * 1.12, T.ciel, s, 1); t.b(-1.2, 3.2, 0, 1.2, 3.85, 1.615, T.ciel, "Z", 1); }); t.cyl(0, 4.2, -2.2, .5, 1.3, T.corail, 12); t.cyl(0, 5.1, -2.2, .52, .3, T.blanc, 12); }
  return t;
}
function mouette() { const t = new Tas(30); t.partie = 0; t.tige([0, 0, -.35], [0, 0, .35], .08, T.blanc, 5, .04); for (const s of [-1, 1]) { t.partie = s < 0 ? 11 : 12; t.q([0, 0, -.16], [0, 0, .2], [s * .95, .02, .02], [s * .95, .02, -.1], [0, 1, 0], T.blanc); } return t; }
function lampadaire() { const t = new Tas(120); t.cyl(0, 0, 0, .11, .3, T.acier, 7, .08); t.tige([0, .2, 0], [0, 3.7, 0], .05, T.acier, 6, .035); t.tige([0, 3.7, 0], [0, 3.85, .75], .035, T.acier, 5); t.bb(-.12, 3.8, .45, .12, 3.92, 1, T.acier, .03); t.avec(MAT.lampe, null, () => t.b(-.1, 3.77, .5, .1, 3.8, .96, T.lampe, "XZxzB")); return t; }
function banc() { const t = new Tas(60); for (let i = 0; i < 3; i++) t.b(-.8, .42, -.24 + i * .17, .8, .47, -.1 + i * .17, T.bois); t.b(-.8, .6, -.3, .8, .72, -.26, T.bois); t.b(-.8, .8, -.32, .8, .92, -.28, T.bois); for (const s of [-.6, .6]) t.b(s - .03, 0, -.28, s + .03, .9, -.22, T.acier), t.b(s - .03, 0, .16, s + .03, .42, .22, T.acier); return t; }
function parasol() { const t = new Tas(200); t.tige([0, 0, 0], [0, 2.3, 0], .035, T.boisf, 6); t.avec(0, [0, 0, 0, 1], () => t.tour(0, 2, 0, [[1.25, -.12], [1.25, 0], [.05, .5]], 0xffffff, 8)); t.cyl(0, .7, 0, .42, .05, T.blanc, 12); t.cyl(0, 0, 0, .22, .06, T.acier, 8); for (let i = 0; i < 3; i++) t.en(0, 0, 0, i * 2.1 + .4, () => { t.bb(-.2, .4, .62, .2, .47, 1.02, T.bois, .02); t.b(-.2, .47, .98, .2, .85, 1.02, T.bois); t.b(-.18, 0, .64, .18, .4, 1, T.boisf, "XxZz"); }); return t; }

/* ---------- 2. Le quartier ---------- */
// Une boucle rectangulaire aux coins ronds : rails, rues et trottoirs s'en servent.
function boucle(cx, cz, rx, rz, r) {
  const a = 2 * (rx - r), b = 2 * (rz - r), q = PI * r / 2, L = 2 * a + 2 * b + 4 * q;
  const f = (s) => {
    s = ((s % L) + L) % L; const seg = [a, q, b, q, a, q, b, q]; let i = 0; while (s > seg[i]) s -= seg[i++];
    const C = [[rx - r, rz - r], [rx - r, -rz + r], [-rx + r, -rz + r], [-rx + r, rz - r]];
    switch (i) { case 0: return [cx - rx + r + s, cz + rz, PI / 2]; case 2: return [cx + rx, cz + rz - r - s, PI]; case 4: return [cx + rx - r - s, cz - rz, -PI / 2]; case 6: return [cx - rx, cz - rz + r + s, 0]; }
    const k = (i - 1) / 2, t = s / r, [x, z] = C[k], d = PI / 2 - k * PI / 2 - t; return [cx + x + cos(d) * r, cz + z + sin(d) * r, PI / 2 + k * PI / 2 + t];
  }; f.L = L; return f;
}

function quartier() {
  const R = hasard(41), D = (a, b) => a + (b - a) * R(), choix = (l) => l[floor(R() * l.length)];
  const t = new Tas(260000), pieces = {}, fenetres = [], lampes = [], N = 512, ETENDUE = 200, relief = new Float32Array(N * N), lueur = new Float32Array(N * N);
  const poses = { arbre0: [], arbre1: [], arbre2: [], buisson: [], lampadaire: [], banc: [], parasol: [] };
  const plante = (nom, x, y, z, e = 1, teinte = T.feuille, yaw = R() * TAU, amp = 1) => poses[nom].push([x, y, z, e, yaw, R() * TAU, amp, 0, teinte, 0]);
  // Relief vu de dessus : il sert à assombrir le pied des murs et les rues étroites.
  const emprise = (x0, z0, x1, z1, h) => { const k = N / ETENDUE, f = (v) => floor((v + ETENDUE / 2) * k); for (let j = max(0, f(z0)); j <= min(N - 1, f(z1)); j++) for (let i = max(0, f(x0)); i <= min(N - 1, f(x1)); i++) relief[j * N + i] = max(relief[j * N + i], h); };
  const halo = (x, z, r, f = 1) => { const k = N / ETENDUE, cx = (x + ETENDUE / 2) * k, cz = (z + ETENDUE / 2) * k, q = r * k; for (let j = max(0, floor(cz - q)); j <= min(N - 1, cz + q); j++) for (let i = max(0, floor(cx - q)); i <= min(N - 1, cx + q); i++) { const d = 1 - hypot(i - cx, j - cz) / q; if (d > 0) lueur[j * N + i] = min(1, lueur[j * N + i] + d * d * (3 - 2 * d) * f); } };
  const reverbere = (x, z, yaw = 0) => { plante("lampadaire", x, .18, z, 1, 0, yaw, 0); halo(x + sin(yaw) * .75, z + cos(yaw) * .75, 5.4, .95); };

  // Un côté d'immeuble : u le long du mur, y en hauteur, d vers l'extérieur.
  const cote = (g, s, x0, z0, x1, z1) => s === "Z"
    ? { L: x1 - x0, b: (a, b, y0, y1, d0, d1, c, f = "FHV") => g.b(x0 + a, y0, z1 + d0, x0 + b, y1, z1 + d1, c, f.replace("F", "Z").replace("V", "X").replace("G", "x")), v: (a, b, y0, y1, d, c = T.ciel) => g.b(x0 + a, y0, z1 + d, x0 + b, y1, z1 + d, c, "Z", 1), pt: (u, y, d) => [x0 + u, y, z1 + d, 0, 1] }
    : { L: z1 - z0, b: (a, b, y0, y1, d0, d1, c, f = "FHV") => g.b(x1 + d0, y0, z1 - b, x1 + d1, y1, z1 - a, c, f.replace("F", "X").replace("V", "Z").replace("G", "z")), v: (a, b, y0, y1, d, c = T.ciel) => g.b(x1 + d, y0, z1 - b, x1 + d, y1, z1 - a, c, "X", 1), pt: (u, y, d) => [x1 + d, y, z1 - u, 1, 0] };
  const vitre = (g, c, a, b, y0, y1, d, note = true) => { g.avec(MAT.vitre, [floor(R() * 256), 0, 0, 0], () => c.v(a, b, y0, y1, d)); if (note) fenetres.push(c.pt((a + b) / 2, (y0 + y1) / 2, .3)); };
  const garde = (g, c, a, b, y, d, col) => { c.b(a, b, y + .95, y + 1.02, d - .06, d, col, "FHV"); for (let u = a; u <= b + .01; u += (b - a) / max(2, Math.round((b - a) / .3))) c.b(u - .018, u + .018, y, y + .95, d - .05, d - .01, col, "FV"); for (const e of [a, b]) c.b(e - .02, e + .02, y + .95, y + 1.02, 0, d, col, "HFVG"), c.b(e - .02, e + .02, y, y + .95, d * .5 - .02, d * .5 + .02, col, "FVG"); };

  function facade(g, c, o, y0, n, h, saute) {
    const S = o.style, B = max(1, Math.round(c.L / (S === "perce" ? 2.5 : S === "bandeau" ? 1.7 : 2.7))), w = c.L / B, mur = o.mur, cadre = o.cadre ?? T.blanc, acc = o.acc ?? T.bleu;
    for (let e = 0; e < n; e++) {
      const y = y0 + e * h;
      if (S !== "bandeau" && S !== "perce" && !saute) c.b(0, c.L, y - .18, y + .22, -.3, 0, mur);
      for (let i = 0; i < B; i++) {
        const a = i * w, b = a + w, G = saute ? saute(e, a + w / 2) : g; if (!G) continue; const k = G === g ? c : G.cote;
        if (S === "perce") {
          const m = a + w / 2, porte = o.balcons && R() < .34 && e > 0 && G === g, l = porte ? .72 : .56, y1 = y + (porte ? .12 : .85), y2 = y + 2.6;
          vitre(G.g ?? G, k, m - l, m + l, y1, y2, .015); for (const s of [-1, 1]) k.b(m + s * l - .055, m + s * l + .055, y1, y2, 0, .09, cadre, "FV"); k.b(m - .025, m + .025, y1, y2, 0, .06, cadre, "FV");
          k.b(m - l - .1, m + l + .1, y2, y2 + .13, 0, .15, cadre); k.b(m - l - .12, m + l + .12, y1 - .1, y1, 0, .2, cadre);
          if (porte) { k.b(m - 1.05, m + 1.05, y - .08, y + .1, 0, .95, cadre, "FHV"); garde(G.g ?? G, k, m - 1, m + 1, y + .1, .92, acc); if (R() < .5) k.b(m - .9, m - .1, y + .1, y + .42, .55, .85, T.feuillef, "FHV"); }
          else if (o.volets) for (const s of [-1, 1]) { const q = m + s * (l + .33); k.b(q - .25, q + .25, y1, y2, .01, .07, acc, "FHV"); }
          else if (R() < .22) k.b(m - l, m + l, y1, y1 + .26, .06, .3, choix([T.feuillef, T.feuille, T.corail]), "FHV");
        } else if (S === "bandeau") { vitre(G.g ?? G, k, a, b, y + .95, y + h - .35, -.24, i % 2 === 0); k.b(b - .04, b + .04, y + .95, y + h - .35, -.24, -.1, cadre, "FVG"); }
        else {
          vitre(G.g ?? G, k, a + .16, b - .16, y + .22, y + h - .18, -.27); k.b(a + w * .5 - .03, a + w * .5 + .03, y + .22, y + h - .18, -.27, -.16, cadre, "FVG"); k.b(a + .16, b - .16, y + 1, y + 1.06, -.27, -.18, cadre, "FH");
          k.b(a - .16, a + .16, y - .1, y + h - .1, -.3, 0, mur, "FVG"); if (i === B - 1) k.b(b - .16, b, y - .1, y + h - .1, -.3, 0, mur, "FVG");
          if (saute) k.b(a, b, y - .18, y + .22, -.3, 0, mur, "FHV");
          if (S === "loggia" && (i + e) % 2 === 0 && e > 0 && G === g) { k.b(a + .05, b - .05, y - .1, y + .1, 0, 1.15, cadre, "FHV"); garde(G.g ?? G, k, a + .1, b - .1, y + .1, 1.12, acc); if (R() < .6) plante("buisson", ...pointMonde(k, a + .7, y + .1, .6), .55, choix([T.feuille, T.feuillef, T.feuillec])); }
        }
      }
      if (S === "bandeau") { c.b(0, c.L, y - .3, y + .95, -.3, 0, mur, saute ? "FHV" : "FHV"); }
    }
    if (S === "trame" || S === "loggia" || S === "bandeau") (saute ? saute(n, 0).cote ?? c : c).b(0, c.L, y0 + n * h - .35, y0 + n * h + .02, -.3, 0, mur);
  }
  const pointMonde = (k, u, y, d) => { const p = k.pt(u, y, d); return [p[0], p[1], p[2]]; };
  const auvent = (c, a, b, y, col) => { const n = max(3, Math.round((b - a) / .55)), w = (b - a) / n; for (let i = 0; i < n; i++) { const k = i % 2 ? T.blanc : col; const A = c.pt(a + i * w, y, .02), B = c.pt(a + i * w + w, y, .02), C = c.pt(a + i * w + w, y - .55, 1.35), E = c.pt(a + i * w, y - .55, 1.35), nx = A[3], nz = A[4]; t.q(E.slice(0, 3), C.slice(0, 3), B.slice(0, 3), A.slice(0, 3), [nx * .4, .9, nz * .4], k); c.b(a + i * w, a + i * w + w, y - .78, y - .55, 1.33, 1.35, k, "FV"); } };

  function toiture(x0, z0, x1, z1, y, o, t0 = t) {
    const t = t0;
    const w = x1 - x0, d = z1 - z0, b = .22, h = .5, m = o.couronne ?? o.mur;
    t.b(x0, y, z0, x1, y + .04, z1, o.sol ?? T.papier, "H"); t.b(x0, y, z1 - b, x1, y + h, z1, m, "HZz"); t.b(x0, y, z0, x1, y + h, z0 + b, m, "HZz"); t.b(x1 - b, y, z0, x1, y + h, z1, m, "HXx"); t.b(x0, y, z0, x0 + b, y + h, z1, m, "HXx");
    if (o.toit === "jardin") { t.b(x0 + .8, y, z0 + .8, x1 - 2.6, y + .28, z1 - .8, T.herbe, "HXZ"); for (let i = 0; i < w * d / 9; i++) plante(R() < .4 ? "arbre1" : "buisson", D(x0 + 1.4, x1 - 3.2), y + .25, D(z0 + 1.4, z1 - 1.4), D(.5, .9), choix([T.feuille, T.feuillec, T.feuillef])); poses.banc.push([x1 - 1.6, y + .04, (z0 + z1) / 2, 1, -PI / 2, 0, 0, 0, 0, 0]); }
    else if (o.toit === "solaire") for (let i = 0; i < floor((w - 2) / 2.3); i++) for (let j = 0; j < floor((d - 2) / 1.9); j++) { const X = x0 + 1.6 + i * 2.3, Z = z0 + 1.8 + j * 1.9; t.avec(MAT.brillant, null, () => t.q([X - .95, y + .3, Z + .6], [X + .95, y + .3, Z + .6], [X + .95, y + .95, Z - .5], [X - .95, y + .95, Z - .5], [0, .86, .5], T.marine)); t.b(X - .95, y, Z - .52, X + .95, y + .9, Z - .46, T.acier, "XZxz"); }
    else if (o.toit !== "terrasse") {
      const X = x0 + w * D(.25, .4), Z = z0 + d * D(.25, .4); t.c0(X, y, Z, min(3.2, w * .4), 2.1, min(2.8, d * .4), o.mur); t.c0(X, y + 2.1, Z, min(3.5, w * .44), .14, min(3.1, d * .44), T.blanc);
      for (let i = 0; i < 1 + w * d / 60; i++) { const a = x1 - D(1.2, w * .45), c = z1 - D(1.2, d * .45); t.bb(a - .6, y + .12, c - .45, a + .6, y + .95, c + .45, T.brume, .05); t.cyl(a, y + .95, c, .34, .08, T.acier, 10); }
      if (o.toit === "citerne") { const a = x1 - 2.4, c = z0 + 2.4; for (const [i, j] of [[-.8, -.8], [.8, -.8], [.8, .8], [-.8, .8]]) t.tige([a + i, y, c + j], [a + i, y + 1.7, c + j], .07, T.boisf, 5); t.cyl(a, y + 1.7, c, 1.2, 2, T.bois, 14); t.tour(a, y + 3.7, c, [[1.32, 0], [0, .9]], T.terre, 14); }
      if (o.toit === "antenne") { const a = x0 + 1.5, c = z1 - 1.5; t.tige([a, y, c], [a, y + 4.6, c], .05, T.acier, 5, .02); for (let i = 0; i < 4; i++) t.tige([a - .5 + i * .08, y + 2.4 + i * .55, c], [a + .5 - i * .08, y + 2.4 + i * .55, c], .02, T.acier, 4); }
    }
  }

  function immeuble(o) {
    const { x, z, w, d, n } = o, h = 3.2, rdc = o.rdc ?? 3.8, x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, Y = .18, y1 = Y + rdc, top = y1 + n * h, ri = o.style === "perce" ? 0 : .3, V = o.trou;
    o.mur ??= T.blanc; emprise(x0, z0, x1, z1, top);
    t.b(x0, Y, z0, x1, y1, z1, o.socle ?? T.brume, "XZxz");
    const corps = (a, b, c, e, y, q, g = t) => g.b(a, y, b, c - (c === x1 ? ri : 0), q, e - (e === z1 ? ri : 0), o.style === "perce" ? o.mur : T.acier, "XZxzH");
    if (!V) corps(x0, z0, x1, z1, y1, top); else { const yk = y1 + V.e * h; corps(x0, z0, x1, z1, y1, yk); if (V.e + 1 < n) corps(x0, z0, x1, z1, yk + h, top, V.haut); if (V.g) { corps(x0 + V.w, z0, x1, z1, yk, yk + h); corps(x0, z0, x0 + V.w, z1 - V.d, yk, yk + h); } else { corps(x0, z0, x1 - V.w, z1, yk, yk + h); corps(x1 - V.w, z0, x1, z1 - V.d, yk, yk + h); } }
    if (V) { const y = y1 + V.e * h + h, c = 0xd9e6fc, L = (a, b, c1, d1) => { t.b(a, y, b, c1, y + .012, d1, c, "H"); for (let k = ceil(a + b); k < c1 + d1; k += .9) { const p = max(a, k - d1), q2 = min(c1, k - b); if (q2 - p > .1) t.q([p, y + .02, k - p], [p + .05, y + .02, k - p], [q2 + .05, y + .02, k - q2], [q2, y + .02, k - q2], [0, 1, 0], T.ciel); } }; // la tranche, hachurée comme sur un plan
      if (V.g) { L(x0 + V.w, z0, x1 - ri, z1 - ri); L(x0, z0, x0 + V.w, z1 - V.d); } else { L(x0, z0, x1 - V.w, z1 - ri); L(x1 - V.w, z0, x1 - ri, z1 - V.d); } }
    const cs = { Z: cote(t, "Z", x0, z0, x1, z1), X: cote(t, "X", x0, z0, x1, z1) };
    for (const s of ["Z", "X"]) { let saute = null; if (V) { const g = V.panneau, cg = cote(g, s, x0, z0, x1, z1), gg = { g, cote: cg }; cg.b; const hh = { g: V.haut, cote: cote(V.haut, s, x0, z0, x1, z1) }; saute = (e, u) => e > V.e ? hh : e === V.e && (s === "Z" ? (V.g ? u < V.w : u > w - V.w) : !V.g && u < V.d) ? gg : t;
      if (s === "Z") cg.b(V.g ? 0 : w - V.w, V.g ? V.w : w, y1 + V.e * h, y1 + V.e * h + h, -ri - .08, -ri, o.style === "perce" ? o.mur : T.acier, "FHVG"); else if (!V.g) cg.b(0, V.d, y1 + V.e * h, y1 + V.e * h + h, -ri - .08, -ri, o.style === "perce" ? o.mur : T.acier, "FHVG"); }
      facade(t, cs[s], o, y1, n, h, saute); }
    // Rez-de-chaussée : vitrines ou halls.
    for (const s of ["Z", "X"]) { const c = cs[s], B = max(1, Math.round(c.L / 3.4)), W = c.L / B; for (let i = 0; i < B; i++) { const a = i * W; vitre(t, c, a + .35, a + W - .35, Y + .35, y1 - .85, .02, false); c.b(a + .22, a + .35, Y, y1 - .72, 0, .12, T.blanc, "FV"); c.b(a + W - .35, a + W - .22, Y, y1 - .72, 0, .12, T.blanc, "FV"); if (i % 2) c.b(a + W * .5 - .04, a + W * .5 + .04, Y, y1 - .85, 0, .08, T.blanc, "FV"); else c.b(a + .35, a + W - .35, Y, Y + .5, 0, .1, o.acc ?? T.bleu, "FHV"); if (o.boutique) { if ((i + (s === "X")) % 2 === 0) auvent(c, a + .15, a + W - .15, y1 - .5, o.boutique); else c.b(a + .3, a + W - .3, y1 - .72, y1 - .28, 0, .16, o.acc ?? T.bleu); const p = c.pt(a + W / 2, 0, 1.2); halo(p[0], p[2], 3.4, .55); } } c.b(0, c.L, y1 - .2, y1 + .06, 0, .14, o.mur); }
    toiture(x0, z0, x1, z1, top, o, V?.haut); return { x0, x1, z0, z1, y1, h, top };
  }

  function maison(o) {
    const { x, z, w, d, n } = o, h = 2.9, Y = .18, x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, top = Y + n * h; emprise(x0, z0, x1, z1, top + 1.5);
    t.b(x0, Y, z0, x1, top, z1, o.mur, "XZxz"); t.b(x0 - .06, Y, z0 - .06, x1 + .06, Y + .45, z1 + .06, T.brume, "XZxzH"); t.toit(x0, z0, x1, z1, top, o.pente ?? 2.3, o.tuile, o.mur, .4, o.tourne);
    for (const s of ["Z", "X"]) { const c = cote(t, s, x0, z0, x1, z1); facade(t, c, { style: "perce", mur: o.mur, acc: o.acc, volets: o.volets }, Y, n, h, o.porte && s === "Z" ? (e, u) => e === 0 && u < 3 ? null : t : null); }
    const cx = x0 + w * .25; t.b(cx - .35, top, z - .9, cx + .35, top + (o.pente ?? 2.3) + 1, z - .3, T.brique); t.b(cx - .42, top + (o.pente ?? 2.3) + 1, z - .97, cx + .42, top + (o.pente ?? 2.3) + 1.14, z - .23, T.blanc);
    return { x0, x1, z0, z1, top };
  }
  const viv = () => choix([T.feuille, T.feuillec, T.feuillef, T.feuille]);

  /* Le socle : contreplaqué, papier, et un bloc de résine pour l'eau. */
  t.dalle(-86, -86, 86, 56.6, 3, -.9, 0, T.route, T.blanc); t.dalle(-86.6, -86.6, 86.6, 88.6, 3.4, -2.1, -.9, T.sable, T.sable); t.dalle(-87.2, -87.2, 87.2, 89.2, 3.8, -2.5, -2.1, T.boisf, T.boisf); t.dalle(-87.8, -87.8, 87.8, 89.8, 4, -3.8, -2.5, T.sable, T.sable);
  t.avec(MAT.table, null, () => t.b(-900, -3.82, -900, 900, -3.82, 900, T.blanc, "H"));
  t.avec(MAT.eau, null, () => { t.b(-86, -.42, 56.4, 86, -.42, 88, T.eau, "H"); t.b(-86, -.9, 56.4, 86, -.42, 88, T.azur, "XZx"); });
  t.b(-86, -.9, 55.4, 86, .3, 56.6, T.papier, "ZHXx"); // le quai
  for (let i = 0; i < 28; i++) { const x = -83 + i * 6.2; t.cyl(x, .3, 56, .16, .42, T.bleu, 8, .2); }
  // Pontons
  for (const [x, l] of [[-30, 11], [26, 13], [62, 9]]) { for (let i = 0; i < l * 2; i++) t.b(x - 1.1, .05, 56.6 + i * .5, x + 1.1, .16, 57.02 + i * .5, i % 3 ? T.bois : T.sable, "HXZ"); for (let i = 0; i <= l; i += 2.6) for (const s of [-1, 1]) t.cyl(x + s * 1.15, -.9, 57 + i, .13, 1.8, T.boisf, 7); halo(x, 58, 5, .7); }

  // Rues, trottoirs, marquages
  const X = [-70, -42, -14, 14, 42, 70], Z = [-70, -42, -14, 14, 42];
  for (const x of X) for (const z of Z) { t.dalle(x - 10.4, z - 10.4, x + 10.4, z + 10.4, 1.5, 0, .18, T.trottoir, T.brume); }
  for (const z of [-56, -28, 0, 28]) for (let x = -84; x < 84; x += 3) if (abs(((x + 1 + 84 + 14) % 28) - 14) < 8.4) t.b(x, .012, z - .07, x + 1.5, .014, z + .07, T.blanc, "H");
  for (const x of [-56, -28, 0, 28, 56]) for (let z = -84; z < 52; z += 3) if (abs(((z + 1 + 84 + 14) % 28) - 14) < 8.4) t.b(x - .07, .012, z, x + .07, .014, z + 1.5, T.blanc, "H");
  for (const x of [-56, -28, 0, 28, 56]) for (const z of [-56, -28, 0, 28]) for (const s of [-1, 1]) for (let i = -3; i < 3; i++) { t.b(x + i * .95 + .25, .013, z + s * 5.6 - .8, x + i * .95 + .78, .016, z + s * 5.6 + .8, T.blanc, "H"); t.b(x + s * 5.6 - .8, .013, z + i * .95 + .25, x + s * 5.6 + .8, .016, z + i * .95 + .78, T.blanc, "H"); }
  for (const x of X) for (const z of Z) { for (const s of [-5, 5]) { reverbere(x + s, z + 9.7, 0); if (x !== 70 || z !== -14) reverbere(x + 9.7, z + s, PI / 2); } if (R() < .8 && !(z === 42 && x > 20 && x < 80) && !(x === 70 && abs(z) === 14)) for (let i = -8; i <= 8; i += 4) if (abs(i) !== 4) plante(choix(["arbre0", "arbre1"]), x + i, .18, z + 9.5, D(.62, .82), viv()); }

  /* Le métro aérien : un viaduc en boucle, au-dessus des rues. */
  const rail = boucle(0, 0, 56, 28, 9.5), yr = 5.4, pas = 2.4; let prec = null;
  for (let s = 0; s <= rail.L + .1; s += pas) {
    const [x, z, a] = rail(s), nx = cos(a), nz = -sin(a), P = (o, y) => [x + nx * o, y, z + nz * o], cur = [P(-2, yr), P(2, yr), P(-2, yr - .75), P(2, yr - .75), P(-2, yr + .45), P(2, yr + .45), P(-1.8, yr + .45), P(1.8, yr + .45), P(-1.8, yr), P(1.8, yr), P(-.75, yr + .1), P(-.63, yr + .1), P(.63, yr + .1), P(.75, yr + .1)];
    if (prec) { const n = [nx, 0, nz], m = [-nx, 0, -nz], H = [0, 1, 0], q = (i, j, no, c) => t.q(prec[i], cur[i], cur[j], prec[j], no, c); q(0, 1, H, T.brume); q(2, 4, m, T.blanc); q(3, 5, n, T.blanc); q(4, 6, H, T.papier); q(5, 7, H, T.papier); q(6, 8, n, T.papier); q(7, 9, m, T.papier); q(10, 11, H, T.acier); q(12, 13, H, T.acier); q(2, 3, [0, -1, 0], T.brume); }
    prec = cur; t.en(x, yr, z, a, () => { for (const k of [-.7, .1, .9]) t.b(-1.15, .02, k, 1.15, .08, k + .28, T.boisf, "HXZ"); });
    if (Math.round(s / pas) % 4 === 0) { t.en(x, 0, z, a, () => { t.tour(0, .02, 0, [[.95, 0], [.62, .5], [.5, 3.2], [1.5, yr - .75]], T.blanc, 12, .7); }); emprise(x - .5, z - .5, x + .5, z + .5, 5); }
  }
  // La station, devant la place
  for (const s of [-1, 1]) { t.bb(6, yr, 28 + s * 3.4 - 1.3, 25, yr + 1.05, 28 + s * 3.4 + 1.3, T.blanc, .06); t.b(6.2, yr + 1.05, 28 + s * 2.2 - .1, 24.8, yr + 1.07, 28 + s * 2.2 + .1, T.miel, "H"); for (let x = 8; x < 25; x += 5) { t.cyl(x, 0, 28 + s * 3.4, .32, yr, T.blanc, 10); t.tige([x, yr + 1, 28 + s * 3.9], [x, yr + 4.3, 28 + s * 3.9], .08, T.bleu, 6); t.tige([x, yr + 4, 28 + s * 3.9], [x, yr + 4.35, 28 + s * 2.4], .06, T.bleu, 5); } t.bb(7, yr + 4.3, 28 + s * 3.4 - 1.5, 24.4, yr + 4.46, 28 + s * 3.4 + 1.5, T.bleu, .05); for (let x = 10; x < 24; x += 5) poses.banc.push([x + .5, yr + 1.05, 28 + s * 4.1, .85, s > 0 ? PI : 0, 0, 0, 0, 0, 0]); }
  t.en(26, 0, 32.2, 0, () => { for (let i = 0; i < 16; i++) t.b(-.2 + i * .42, 0, -.8, .24 + i * .42, (yr + 1.05) * (1 - i / 16), .8, T.papier, "HXZ"); });

  /* Îlots ordinaires */
  const murs = [T.blanc, T.papier, T.blanc, T.sable, T.rose, 0xd9e5fb, T.blanc], accs = [T.bleu, T.azur, T.sarcelle, T.terre, T.marine], stl = ["perce", "trame", "loggia", "bandeau", "perce", "loggia", "perce"], tts = ["", "jardin", "solaire", "citerne", "antenne", ""];
  const quelconque = (x, z, w, d, n, extra) => immeuble({ x, z, w, d, n, style: choix(stl), mur: choix(murs), acc: choix(accs), toit: choix(tts), balcons: true, volets: R() < .5, boutique: R() < .5 ? choix([T.bleu, T.terre, T.sarcelle, T.miel]) : 0, ...extra });
  const cour = (x, z, r) => { t.b(x - r, .18, z - r, x + r, .24, z + r, T.herbe, "HXZ"); for (let i = 0; i < 4; i++) plante(choix(["arbre0", "arbre1", "arbre2"]), x + D(-r, r) * .7, .22, z + D(-r, r) * .7, D(.7, 1), viv()); };
  const ilotA = (x, z, a, b) => { quelconque(x - 5.1, z - 5.1, 9, 9, a + floor(D(0, 3))); quelconque(x + 5, z - 5.1, 8.6, 9, b + floor(D(0, 2))); quelconque(x - 5.1, z + 4.8, 9, 8, max(2, a - 1 + floor(D(-1, 2)))); if (R() < .5) quelconque(x + 5, z + 4.8, 8.6, 8, max(2, b - 2)); else cour(x + 4.9, z + 4.6, 3.9); };
  const ilotB = (x, z, a) => { quelconque(x - 4.6, z, 9, 18, a); cour(x + 4.6, z + 4, 4); quelconque(x + 5, z - 5.4, 8.4, 7.6, max(2, a - 2)); };
  const ilotT = (x, z, a) => { quelconque(x - 3.5, z - 3.5, 11, 11, a, { style: choix(["trame", "bandeau"]), toit: "antenne" }); cour(x + 6.6, z + 1, 2.8); cour(x - 1, z + 6.4, 2.6); };
  ilotT(-70, -70, 11); ilotA(-42, -70, 8, 7); ilotT(-14, -70, 13); ilotA(14, -70, 7, 9); ilotT(42, -70, 9); ilotA(70, -70, 6, 5);
  ilotA(-70, -42, 6, 7); ilotT(-42, -42, 10); ilotA(-14, -42, 6, 5); ilotB(14, -42, 7);
  ilotB(-70, -14, 6); ilotA(-42, -14, 6, 4); ilotB(-14, -14, 6); ilotA(14, -14, 5, 4); ilotA(-42, 14, 5, 4);

  /* Les gens : [x, y, z, échelle, yaw, phase, amplitude, groupe de lumière, manteau, cheveux, peau, modèle] */
  const gens = [], tenues = [T.bleu, T.terre, T.sarcelle, T.miel, T.azur, T.blanc, T.corail, T.marine, T.rose], coiffes = [0x2a2430, 0x4b3427, 0x7a5234, 0xc79a5b, 0x1d2233, 0xa9a7ad], peaux = [T.peau, T.peau2, T.peau3, 0xf2cbb0];
  const G = (x, y, z, yaw, o = {}) => { gens.push([x, y, z, o.e ?? 1, yaw, R() * TAU, 0, o.g ?? 0, o.t ?? choix(tenues), o.c ?? choix(coiffes), o.p ?? choix(peaux), o.m ?? choix(["debout", "deboutl"]), o.cle]); };

  /* Chez Lina : un salon ouvert au troisième étage, au bord de l'eau. */
  pieces.lina = new Tas(3000); pieces.linaH = new Tas(6000);
  { const b = immeuble({ x: -42, z: 43, w: 17, d: 15, n: 5, style: "perce", mur: T.blanc, acc: T.bleu, balcons: true, volets: false, toit: "solaire", boutique: T.terre, trou: { e: 2, w: 9.8, d: 7.6, panneau: pieces.lina, haut: pieces.linaH } });
    const x1 = b.x1, z1 = b.z1, y = b.y1 + 2 * b.h, W = 9.8, P = 7.6, g = 1; piece(x1 - W, y, z1 - P, x1, b.h, z1, 0xf1dfcf, 0xe6c9b3, T.bois, g);
    t.avec(MAT.piece, [0, 0, g, 0], () => t.en(x1 - W, y + .06, z1 - P, 0, () => {
      t.dalle(2.2, 2, 8, 6.4, .4, 0, .03, 0xf7f0e8); t.dalle(2.5, 2.3, 7.7, 6.1, .35, .03, .045, T.ciel); // tapis
      // canapé
      t.bb(2.6, .12, .5, 7, .5, 1.95, T.bleu, .1); t.bb(2.6, .4, .32, 7, 1.12, .75, T.bleu, .14); for (const s of [2.3, 6.85]) t.bb(s, .12, .4, s + .42, .78, 1.95, 0x1a47ae, .1); t.bb(2.8, .48, .75, 4.75, .66, 1.9, 0x2c60d2, .07); t.bb(4.82, .48, .75, 6.8, .66, 1.9, 0x2c60d2, .07); t.en(3.1, .66, 1, .2, () => t.bb(-.3, 0, -.1, .35, .55, .12, T.miel, .07)); t.en(6.4, .66, 1, -.25, () => t.bb(-.3, 0, -.1, .3, .5, .12, T.rose, .07));
      // table basse, livres, tasse
      t.cyl(5, .34, 3.4, .92, .08, T.blanc, 22); t.tour(5, 0, 3.4, [[.42, 0], [.12, .08], [.1, .34]], T.boisf, 12); t.bb(4.6, .42, 3, 5.1, .48, 3.35, T.terre, .01); t.bb(4.65, .48, 3.03, 5.06, .53, 3.32, T.blanc, .01); t.cyl(5.5, .42, 3.6, .08, .13, T.blanc, 10);
      // bureau et lampe
      t.bb(.25, .8, 3.2, 1.35, .88, 5.6, T.bois, .02); for (const [a, c] of [[.35, 3.3], [1.25, 3.3], [.35, 5.5], [1.25, 5.5]]) t.tige([a, 0, c], [a, .8, c], .04, T.boisf, 5); t.bb(.45, .88, 4, 1.1, .93, 4.9, T.acier, .01); t.en(.42, .93, 4.45, 0, () => t.bb(-.03, 0, -.46, .02, .62, .46, T.encre, .01)); t.tour(.7, .88, 3.55, [[.14, 0], [.02, .04], [.02, .5]], T.acier, 10);
      // bibliothèque
      t.bb(.12, 0, .3, .6, 2.55, 2.4, T.blanc, .02); for (let k = 0; k < 4; k++) { t.b(.6, .15 + k * .6, .4, .605, .62 + k * .6, 2.3, 0xc6b3a4, "X"); let q = .46; while (q < 2.15) { const l = D(.06, .13), hh = D(.28, .43); if (R() < .85) t.b(.3, .15 + k * .6, q, .62, .15 + k * .6 + hh, q + l - .012, choix([T.bleu, T.terre, T.blanc, T.sarcelle, T.miel, T.marine, T.azur, T.rose]), "XHZz"); q += l; } }
      // plante, cadres, lampadaire
      t.tour(8.9, 0, 1, [[.24, 0], [.34, .5], [.3, .5]], T.blanc, 14); for (let k = 0; k < 11; k++) { const a = k * 2.4, r = .28 + k % 3 * .16; t.tige([8.9, .45, 1], [8.9 + cos(a) * r, 1.05 + k * .1, 1 + sin(a) * r], .02, T.feuillef, 4); t.en(8.9 + cos(a) * r, 1.08 + k * .1, 1 + sin(a) * r, -a, () => t.boule(.1, 0, 0, .2, k % 2 ? T.feuille : T.feuillef, 7, .42)); }
      for (const [a, c, l, hh, k] of [[3.2, 1.5, .9, 1.15, T.ciel], [4.4, 1.75, 1.25, .85, T.terre], [6, 1.55, .8, 1.05, T.sarcelle]]) { t.b(a, c, .02, a + l, c + hh, .07, T.blanc, "ZHX"); t.b(a + .09, c + .09, .07, a + l - .09, c + hh - .09, .075, k, "Z"); t.b(a + .09, c + .09, .075, a + l - .09, c + hh * .45, .08, T.marine, "Z"); }
      t.cyl(7.75, 0, .85, .22, .05, T.encre, 14); t.tige([7.75, 0, .85], [7.75, 1.95, .85], .025, T.encre, 6);
      // chat
      t.en(6.1, .06, 4.9, .7, () => { t.boule(0, .16, 0, .24, T.encre, 10, .72); t.boule(.02, .2, .26, .13, T.encre, 9); for (const s of [-1, 1]) t.tour(s * .07, .29, .27, [[.045, 0], [0, .1]], T.encre, 5); for (let k = 0; k < 6; k++) t.boule(-.1 - .05 * k, .07, -.2 + .03 * k, .04, T.encre, 5); });
    }));
    t.avec(MAT.lampe, null, () => { t.tour(x1 - W + 7.75, y + 2, z1 - P + .85, [[.3, 0], [.2, .36]], T.lampe, 16); t.tour(x1 - W + .7, y + 1.4, z1 - P + 3.55, [[.19, 0], [.1, .2]], T.lampe, 12); });
    lampes[g] = [x1 - W + 6.6, y + 2.3, z1 - P + 1.8]; G(x1 - W + 5, y + .32, z1 - P + 1.35, .12, { g, m: "assisl", t: T.corail, c: 0x3a2320, p: T.peau, cle: "lina" }); pieces.lina.centre = [x1 - W / 2, y + 1.3, z1 - P / 2];
    immeuble({ x: -48, z: 35.4, w: 5, d: 5, n: 3, style: "perce", mur: T.rose, acc: T.terre }); for (const [a, c] of [[-34.2, 34.6], [-40, 34.2]]) plante("arbre0", a, .18, c, 1, viv());
  }
  // Une pièce ouverte vers nous : sol, deux murs, plafond dessiné par l'étage du dessus.
  function piece(x0, y, z0, x1, h, z1, mur, mur2, sol, g) {
    const sombre = (c, k) => ((c >> 16) * k << 16) | ((c >> 8 & 255) * k << 8) | (c & 255) * k; // coins plus sombres
    const mu = (A, B, C, E, n, c) => { const ids = [[A, .74], [B, .74], [C, .82], [E, .82]].map(([p, k]) => t.p(...p, ...n, sombre(c, k))), m = t.p((A[0] + C[0]) / 2, (A[1] + C[1]) / 2, (A[2] + C[2]) / 2, ...n, c); for (let i = 0; i < 4; i++) t.t(ids[i], ids[(i + 1) % 4], m); };
    y += .03; h -= .03; x0 += .03; z0 += .03; t.avec(MAT.piece, [0, 0, g, 0], () => {
      mu([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], sol); for (let i = x0 + .55; i < x1; i += .55) t.b(i, y, z0, i + .018, y + .004, z1, sombre(sol, .8), "H");
      mu([x0, y, z0], [x1, y, z0], [x1, y + h, z0], [x0, y + h, z0], [0, 0, 1], mur); mu([x0, y, z1], [x0, y, z0], [x0, y + h, z0], [x0, y + h, z1], [1, 0, 0], mur2);
      t.b(x0, y, z0, x1, y + .12, z0 + .04, T.blanc, "ZH"); t.b(x0, y, z0, x0 + .04, y + .12, z1, T.blanc, "XH");
    });
    if (g < 5) { t.b(x0 - .25, y + h, z0 - .25, x1, y + h + .05, z0, T.bleu, "HZX"); t.b(x0 - .25, y + h, z0 - .25, x0, y + h + .05, z1, T.bleu, "HXZ"); }
    t.b(x0, y - .08, z1, x1, y + .06, z1 + .1, T.blanc, "ZHX"); t.b(x1, y - .08, z0, x1 + .1, y + .06, z1 + .1, T.blanc, "XHZ");
  }

  /* La table de famille : une terrasse sur le toit. */
  { const b = immeuble({ x: -14, z: 42.4, w: 18, d: 15, n: 2, style: "loggia", mur: T.sable, acc: T.sarcelle, cadre: T.blanc, socle: 0xe2d2ba, boutique: T.sarcelle, toit: "terrasse", couronne: T.sable, sol: T.bois }), y = b.top + .04;
    t.b(b.x0 + .2, y, b.z0 + .2, b.x1 - .2, y + .05, b.z1 - .2, T.bois, "H"); for (let x = b.x0 + .5; x < b.x1 - .3; x += .42) t.b(x, y + .05, b.z0 + .2, x + .03, y + .056, b.z1 - .2, T.boisf, "H");
    pieces.table = { centre: [-12.6, y + .6, 43.6] }; const cx = -12.6, cz = 43.6, Y = y + .05;
    t.dalle(cx - 4.4, cz - 2.9, cx + 4.4, cz + 2.9, .6, Y, Y + .025, T.blanc); t.dalle(cx - 4.15, cz - 2.65, cx + 4.15, cz + 2.65, .5, Y + .025, Y + .035, 0xbdd2f5);
    t.bb(cx - 3, Y + .72, cz - .85, cx + 3, Y + .8, cz + .85, T.boisf, .03); t.b(cx - 2.55, Y + .8, cz - .87, cx + 2.55, Y + .812, cz + .87, T.blanc, "HXZ"); t.b(cx - 2.55, Y + .52, cz + .87, cx + 2.55, Y + .81, cz + .875, T.blanc, "Z"); t.b(cx - .3, Y + .812, cz - .87, cx + .3, Y + .818, cz + .88, T.bleu, "H");
    for (const [a, c] of [[-2.8, -.7], [2.8, -.7], [-2.8, .7], [2.8, .7]]) t.bb(cx + a - .06, Y, cz + c - .06, cx + a + .06, Y + .72, cz + c + .06, T.boisf, .02);
    const chaise = (x, z, a, col) => t.en(x, Y, z, a, () => { t.bb(-.24, .4, -.24, .24, .46, .24, col, .03); t.bb(-.24, .46, -.26, .24, .98, -.2, col, .03); for (const i of [-.2, .2]) for (const j of [-.2, .2]) t.tige([i, 0, j], [i, .4, j], .025, T.boisf, 5); });
    const F = [[-1.9, -1.5, 0, T.sarcelle, "assis", 0x9b9aa2, T.peau], [0, -1.5, 0, T.corail, "assisl", 0x3a2320, T.peau], [1.9, -1.5, 0, T.bleu, "assis", 0x2a2430, T.peau2], [-3.75, 0, PI / 2, T.miel, "assisl", 0x7a5234, 0xf2cbb0], [1.2, 1.55, PI, T.azur, "assis", 0x4b3427, T.peau]];
    F.forEach(([a, c, r, tt, m, ch, p], i) => { chaise(cx + a, cz + c, r, i % 2 ? T.blanc : T.ciel); G(cx + a, Y + .06, cz + c, r, { t: tt, m, c: ch, p, cle: "f" + i }); }); chaise(cx - 1.2, cz + 1.75, PI + .3, T.blanc); chaise(cx + 3.7, cz + .1, -PI / 2, T.ciel);
    for (const [a, c] of [[-1.9, -.55], [0, -.55], [1.9, -.55], [-2.55, 0], [1.2, .55], [-1.2, .55]]) { t.cyl(cx + a, Y + .815, cz + c, .2, .02, T.blanc, 16); t.cyl(cx + a, Y + .835, cz + c, .13, .015, choix([T.corail, T.feuille, T.miel]), 12); t.cyl(cx + a + .32, Y + .815, cz + c + .02, .045, .14, T.ciel, 8); }
    t.cyl(cx + .85, Y + .815, cz, .3, .06, T.terre, 18); t.boule(cx + .85, Y + .87, cz, .24, T.feuille, 10, .45); t.cyl(cx - 1, Y + .815, cz + .02, .36, .05, T.blanc, 20); t.tour(cx - 1, Y + .865, cz + .02, [[.31, 0], [.3, .13], [0, .15]], T.miel, 18); for (let i = 0; i < 6; i++) t.boule(cx - 1 + cos(i * 1.05) * .2, Y + 1.03, cz + .02 + sin(i * 1.05) * .2, .045, T.corail, 7); t.cyl(cx + .1, Y + .815, cz + .1, .055, .3, T.sarcelle, 8, .03); t.cyl(cx - .05, Y + .82, cz - .18, .05, .2, T.bleu, 8);
    // pergola et guirlande
    for (const [a, c] of [[-5, -3.6], [5, -3.6], [-5, 3.4], [5, 3.4]]) t.bb(cx + a - .09, Y, cz + c - .09, cx + a + .09, Y + 3.3, cz + c + .09, T.blanc, .03); t.bb(cx - 5.4, Y + 3.3, cz - 3.7, cx + 5.4, Y + 3.5, cz - 3.5, T.blanc, .03); t.bb(cx - 5.4, Y + 3.3, cz + 3.3, cx + 5.4, Y + 3.5, cz + 3.5, T.blanc, .03); for (const a of [-5, 5]) t.bb(cx + a - .08, Y + 3.3, cz - 3.7, cx + a + .08, Y + 3.48, cz + 3.5, T.blanc, .03);
    for (let k = 0; k < 3; k++) { const za = cz - 3.6 + k * 3.5; let pr = null; for (let i = 0; i <= 14; i++) { const u = i / 14, p = [cx - 5 + 10 * u, Y + 3.25 - sin(u * PI) * .55, za]; if (pr) t.tige(pr, p, .012, T.encre, 3); pr = p; if (i % 2) t.avec(MAT.lampe, null, () => t.boule(p[0], p[1] - .08, p[2], .075, T.lampe, 7)); } }
    for (const [a, c, e] of [[-7.7, -4.6, .75], [-7.5, 4.4, .7], [2, -5.2, .62], [6.9, -4.9, .7]]) { t.bb(cx + a + .6, Y, cz + c - .4, cx + a + 1.5, Y + .55, cz + c + .5, T.blanc, .05); plante("arbre1", cx + a + 1.05, Y + .5, cz + c + .05, e, viv()); } for (let i = 0; i < 9; i++) plante("buisson", b.x0 + 1 + i * 1.9, Y + .15, b.z1 - .75, .62, viv()); t.b(b.x0 + .3, Y, b.z1 - 1.15, b.x1 - .3, Y + .38, b.z1 - .35, T.blanc, "HZXz");
    t.en(cx - 6, Y, cz + .2, .4, () => { t.cyl(0, .75, 0, .42, .3, T.encre, 14, .5); t.boule(0, 1.02, 0, .47, T.bleu, 14, .7); for (let i = 0; i < 3; i++) t.tige([cos(i * 2.1) * .2, .75, sin(i * 2.1) * .2], [cos(i * 2.1) * .4, 0, sin(i * 2.1) * .4], .03, T.acier, 5); });
    for (const [a, c] of [[-20, 34.4], [-8, 34.2], [-14, 34]]) plante("arbre0", a, .18, c, D(.8, 1), viv());
  }

  /* L'appel : deux immeubles, une rue, deux fenêtres qui se répondent. */
  for (const k of ["appelA", "appelB", "appelAH", "appelBH"]) pieces[k] = new Tas(4000);
  { const A = immeuble({ x: -12.4, z: 15, w: 16, d: 17, n: 5, style: "trame", mur: T.blanc, acc: T.bleu, toit: "solaire", boutique: T.miel, trou: { e: 2, w: 8, d: 8.1, panneau: pieces.appelA, haut: pieces.appelAH } }), B = immeuble({ x: 12.4, z: 15, w: 16, d: 17, n: 6, style: "loggia", mur: T.rose, acc: T.terre, cadre: T.blanc, toit: "citerne", boutique: T.bleu, trou: { e: 2, w: 8, d: 8.1, g: true, panneau: pieces.appelB, haut: pieces.appelBH } });
    const y = A.y1 + 2 * A.h;
    piece(A.x1 - 8, y, A.z1 - 8.1, A.x1, A.h, A.z1, 0xcfe0fb, 0xbdd3f8, T.bois, 2); piece(B.x0, y, B.z1 - 8.1, B.x0 + 8, B.h, B.z1, 0xf6ddcf, 0xf0cdbb, 0xdcc19b, 3);
    t.avec(MAT.piece, [0, 0, 2, 0], () => t.en(A.x1 - 8, y + .06, A.z1 - 8.1, 0, () => { t.dalle(1.6, 2.4, 6.6, 7, .4, 0, .04, T.blanc); t.bb(.7, .1, .4, 4.6, .55, 2.2, T.blanc, .08); t.bb(.7, .3, .3, .95, 1.2, 2.3, T.boisf, .04); t.bb(1.1, .55, .5, 4.6, .72, 2.1, T.bleu, .06); t.bb(1.05, .6, .55, 1.75, .84, 1.95, T.papier, .08); t.bb(5.1, 0, .3, 6.3, .6, 1, T.bois, .03); t.boule(5.7, .78, .65, .18, T.terre, 10); t.b(3, 1.3, .02, 4.6, 2.45, .07, T.blanc, "ZHX"); t.b(3.1, 1.4, .07, 4.5, 2.35, .08, T.miel, "Z"); t.b(3.1, 1.4, .08, 4.5, 1.85, .085, T.sarcelle, "Z"); t.b(.02, 1.25, 3.4, .07, 2.4, 5.6, T.blanc, "XHZ"); t.b(.07, 1.35, 3.5, .08, 2.3, 5.5, T.azur, "X"); t.bb(.3, 0, 3.2, .85, .7, 6, T.bois, .03); for (let i = 0; i < 9; i++) t.b(.35, .7, 3.5 + i * .13, .7, 1.05 + (i % 3) * .05, 3.6 + i * .13, [T.bleu, T.blanc, T.terre][i % 3], "XHZ"); t.cyl(6.9, 0, 1.2, .22, .05, T.encre, 12); t.tige([6.9, 0, 1.2], [6.9, 1.9, 1.2], .025, T.encre, 6); }));
    t.avec(MAT.piece, [0, 0, 3, 0], () => t.en(B.x0, y + .06, B.z1 - 8.1, 0, () => { t.dalle(1, 2.6, 6.8, 7.2, .4, 0, .04, 0xe9f0fd); t.bb(3, .12, .45, 7.2, .5, 1.9, T.terre, .1); t.bb(3, .4, .3, 7.2, 1.08, .7, T.terre, .12); t.bb(3.2, .48, .7, 5.05, .64, 1.85, 0xe5a081, .06); t.bb(5.1, .48, .7, 7, .64, 1.85, 0xe5a081, .06); t.cyl(5.2, .36, 3.6, .8, .07, T.blanc, 20); t.tour(5.2, 0, 3.6, [[.35, 0], [.09, .06], [.08, .36]], T.encre, 10); t.bb(4.9, .43, 3.4, 5.3, .48, 3.75, T.bleu, .01); t.b(3.6, 1.4, .02, 5, 2.5, .07, T.blanc, "ZHX"); t.b(3.7, 1.5, .07, 4.9, 2.4, .08, T.corail, "Z"); t.b(5.4, 1.55, .02, 6.5, 2.35, .07, T.blanc, "ZHX"); t.b(5.5, 1.65, .07, 6.4, 2.25, .08, T.marine, "Z"); t.tour(1, 0, 1, [[.24, 0], [.34, .55], [.3, .55]], T.blanc, 14); for (let k = 0; k < 10; k++) { const a = k * 2.4, r = .25 + k % 3 * .17; t.en(1 + cos(a) * r, 1 + k * .11, 1 + sin(a) * r, -a, () => t.boule(.1, 0, 0, .22, k % 2 ? T.feuille : T.feuillef, 7, .4)); } }));
    t.avec(MAT.lampe, null, () => { t.tour(A.x1 - 8 + 6.9, y + 1.95, A.z1 - 8.1 + 1.2, [[.3, 0], [.18, .36]], T.lampe, 14); t.tour(B.x0 + 2.4, y + 1.95, B.z1 - 8.1 + .8, [[.3, 0], [.18, .36]], T.lampe, 16); }); t.cyl(B.x0 + 2.4, y + .06, B.z1 - 7.3, .22, .05, T.encre, 12); t.tige([B.x0 + 2.4, y + .06, B.z1 - 7.3], [B.x0 + 2.4, y + 1.95, B.z1 - 7.3], .025, T.encre, 6);
    lampes[2] = [A.x1 - 3, y + 2.5, A.z1 - 5]; lampes[3] = [B.x0 + 4, y + 2.4, B.z1 - 4.6]; G(A.x1 - 1.5, y + .06, A.z1 - 3.1, .95, { g: 2, m: "debout", t: T.sarcelle, c: 0x2a2430, p: T.peau2, cle: "hugo", e: 1.12 }); G(B.x0 + 1.5, y + .06, B.z1 - 3.1, -.75, { g: 3, m: "deboutl", t: T.corail, c: 0x3a2320, p: T.peau, cle: "lina2", e: 1.12 });
    pieces.appel = { a: [A.x1 - 1.5, y + 1.7, A.z1 - 3], b: [B.x0 + 1.5, y + 1.7, B.z1 - 3], centre: [0, y + 1.3, A.z1 - 3] };
  }

  /* La place, le café, la fontaine */
  { const x = 14, z = 42; t.dalle(x - 9.6, z - 9.6, x + 9.6, z + 9.6, 1.2, .18, .22, T.papier); for (let i = -4; i <= 4; i++) { t.b(x + i * 2.1 - .03, .22, z - 9.4, x + i * 2.1 + .03, .224, z + 9.4, T.brume, "H"); t.b(x - 9.4, .22, z + i * 2.1 - .03, x + 9.4, .224, z + i * 2.1 + .03, T.brume, "H"); }
    t.tour(x + 1.5, .22, z + 1, [[2.9, 0], [2.9, .55], [2.55, .55], [2.55, .34]], T.blanc, 28); t.avec(MAT.eau, null, () => t.cyl(x + 1.5, .22, z + 1, 2.6, .36, T.eau, 28)); t.tour(x + 1.5, .22, z + 1, [[.5, 0], [.28, .4], [.22, 1.2], [1.1, 1.65], [1.1, 1.75], [0, 1.72]], T.blanc, 20); t.tour(x + 1.5, 1.8, z + 1, [[.16, 0], [.12, .5], [.5, .8], [0, .86]], T.blanc, 14); emprise(x - 1.3, z - 1.8, x + 4.3, z + 3.8, .8);
    immeuble({ x: 7.6, z: 36.4, w: 6.4, d: 7, n: 1, style: "perce", mur: T.blanc, acc: T.bleu, boutique: T.bleu, toit: "", rdc: 3.6 }); for (const [a, c, k] of [[7, 42.6, T.bleu], [10.4, 44.6, T.blanc], [6.4, 46.6, T.corail], [13.2, 37.4, T.blanc], [16.4, 36, T.bleu]]) { poses.parasol.push([a, .22, c, 1, R() * 6, 0, 0, 0, k, 0]); if (R() < .95) G(a + .1, .25, c - .85, 0, { m: choix(["assis", "assisl"]) }); }
    for (const [a, c] of [[21.6, 34.6], [21.8, 39], [21.6, 44], [21.6, 49.4], [17, 50], [6, 50.2]]) { plante("arbre0", a, .2, c, .95, viv()); t.dalle(a - .8, c - .8, a + .8, c + .8, .2, .2, .27, T.bois); } for (const [a, c, r] of [[19.4, 47, -2.4], [11.4, 49, PI], [19.2, 40.6, -PI / 2]]) poses.banc.push([a, .22, c, 1, r, 0, 0, 0, 0, 0]);
    // kiosque à fleurs
    t.en(17.8, .22, 46.8, .4, () => { t.cyl(0, 0, 0, 1, 2.1, T.bleu, 8); t.tour(0, 2.1, 0, [[1.45, 0], [1.35, .12], [.3, .9], [0, 1.2]], T.blanc, 8); for (let i = 0; i < 7; i++) t.boule(-1.2 + i * .4, .35, 1.25, .22, [T.corail, T.miel, T.rose][i % 3], 7); }); halo(17.8, 46.8, 5, .8); halo(8, 44, 7, .8);
  }

  /* La porte : une rangée de maisons, un perron, quelqu'un qui attend. */
  pieces.porte = new Tas(400);
  { const cs = [[T.rose, T.terre, T.bleu], [T.blanc, T.marine, T.bleu], [0xd9e5fb, T.terre, T.sarcelle]]; cs.forEach(([m, u, a], i) => maison({ x: 35.4 + i * 6.7, z: 41, w: 6.5, d: 9, n: i === 1 ? 3 : 2 + i % 2, mur: m, tuile: u, acc: a, volets: true, porte: i === 1, pente: 2 }));
    const x0 = 42.1 - 3.25, z = 45.5, px = x0 + 1.55, y = 1.1;
    // sas : un renfoncement éclairé
    t.avec(MAT.piece, [0, 0, 4, 0], () => { t.b(px - .72, y, z + .01, px + .72, y + 2.5, z + .02, 0xf7dcb4, "Z"); t.b(px - .3, y, z + .02, px + .5, y + 2.2, z + .03, 0xe9bf8d, "Z"); t.b(px - .72, y, z, px + .72, y + .02, z + .3, T.bois, "H"); });
    for (const s of [-1, 1]) t.b(px + s * .85 - .12, y, z, px + s * .85 + .12, y + 2.62, z + .36, T.blanc, "ZXxH"); t.b(px - 1.1, y + 2.5, z, px + 1.1, y + 2.75, z + .5, T.blanc, "ZXxHB"); t.toit(px - 1.15, z - .3, px + 1.15, z + .75, y + 2.75, .5, T.marine, T.blanc, .1);
    const g = pieces.porte; g.en(0, 0, 0, 0, () => { g.bb(0, 0, -.05, 1.44, 2.46, .05, T.bleu, .02); for (const [a, b] of [[.18, 1.05], [1.35, 2.25]]) g.bb(.18, a, .04, 1.26, b, .075, 0x2a60d6, .015); g.boule(1.26, 1.18, .12, .07, T.miel, 9); g.b(.5, 1.6, .076, .94, 1.68, .09, T.miel, "ZHX"); }); g.pivot = [px - .72, y, z + .3];
    for (let i = 0; i < 5; i++) t.bb(px - 1.3 - i * .02, .18, z + .3, px + 1.3 + i * .02, y - i * .2, z + 1.35 + i * .36, T.papier, .03); for (const s of [-1, 1]) { t.tige([px + s * 1.28, y, z + 1.2], [px + s * 1.28, y + .95, z + 1.2], .03, T.marine, 5); t.tige([px + s * 1.33, .2, z + 2.8], [px + s * 1.33, 1.15, z + 2.8], .03, T.marine, 5); t.tige([px + s * 1.28, y + .95, z + 1.2], [px + s * 1.33, 1.15, z + 2.8], .035, T.marine, 6); }
    t.avec(MAT.lampe, null, () => { t.boule(px + 1.35, y + 2.1, z + .32, .14, T.lampe, 10); }); t.b(px + 1.3, y + 1.9, z, px + 1.4, y + 1.95, z + .3, T.marine); halo(px, z + 2, 5.5, 1); t.bb(px - 1.55, y + 1.05, z + .02, px - 1.2, y + 1.5, z + .16, T.marine, .03);
    for (const [a, e] of [[-2.05, .8], [2.05, .9]]) { t.tour(px + a, .18, z + 1, [[.26, 0], [.36, .6], [.32, .6]], T.terre, 14); plante("buisson", px + a, .7, z + 1, e, T.feuillef); }
    // vélo
    t.en(px + 3.7, .18, z + .75, .12, () => { const roue = (x) => { let p = null; for (let i = 0; i <= 18; i++) { const a = i / 18 * TAU, q = [x + cos(a) * .36, .38 + sin(a) * .36, 0]; if (p) t.tige(p, q, .022, T.encre, 4); p = q; } for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; t.tige([x, .38, 0], [x + cos(a) * .35, .38 + sin(a) * .35, 0], .006, T.acier, 3); } }; roue(-.55); roue(.55); const c = T.corail; t.tige([-.55, .38, 0], [-.18, .88, 0], .025, c, 5); t.tige([-.55, .38, 0], [-.02, .36, 0], .025, c, 5); t.tige([-.02, .36, 0], [-.18, .95, 0], .028, c, 5); t.tige([-.02, .36, 0], [.42, .85, 0], .028, c, 5); t.tige([-.18, .85, 0], [.42, .88, 0], .028, c, 5); t.tige([.55, .38, 0], [.4, 1.02, 0], .025, c, 5); t.tige([.4, 1.02, -.24], [.4, 1.02, .24], .02, T.encre, 5); t.bb(-.32, .95, -.07, -.06, 1.01, .07, T.encre, .02); });
    pieces.seuil = { centre: [px, y + 1.2, z + 1.4], tete: [px, y + 1.72 * 1.12, z + 1.05] }; lampes[4] = [px + .3, y + 2, z + 1.1]; G(px, y, z + 1.05, 2.9, { m: "deboutl", t: T.corail, c: 0x3a2320, p: T.peau, e: 1.12, cle: "visite" });
    for (const [a, c] of [[33.4, 50.6], [50.6, 50.6], [52, 34.5], [33, 34]]) plante("arbre0", a, .18, c, .9, viv()); for (let i = 0; i < 7; i++) if (abs(33 + i * 3 - px) > 2.4) { t.b(32 + i * 3, .18, 47, 34.6 + i * 3, .85, 47.4, T.feuillef, "HXZ"); }
    t.b(33, .18, 32.4, 51, .24, 36, T.herbe, "H"); }

  /* Quatre balcons : deux restent allumés, deux s'éteignent. */
  pieces.stores = [];
  { const x0 = 61.6, x1 = 78.4, z1 = 23, z0 = 9, y0 = .18, H = 3.6, base = 4.6, n = 2; emprise(x0, z0, x1, z1, 15); t.b(x0, y0, z0, x1, base, z1, T.brume, "XZxz"); const cz = cote(t, "Z", x0, z0, x1, z1), cx = cote(t, "X", x0, z0, x1, z1);
    t.b(x0, base, z0, x1, base + 4 * H - 2 * H, z1 - 4, T.blanc, "XZxz"); t.b(x0, base + 2 * H, z0, x1, base + 2 * H + 4, z1, T.blanc, "XZxzH"); facade(t, cz, { style: "perce", mur: T.blanc, acc: T.bleu }, base + 2 * H + .5, 1, 3.2); facade(t, cx, { style: "perce", mur: T.blanc, acc: T.bleu, balcons: true }, base, 3, 3.4);
    for (let i = 0; i < 4; i++) { const a = 1 + i * 3.8; vitre(t, cz, a, a + 3, y0 + .5, 3.6, .02, false); cz.b(a - .1, a, y0, 3.7, 0, .12, T.blanc, "FV"); cz.b(a + 3, a + 3.1, y0, 3.7, 0, .12, T.blanc, "FV"); auvent(cz, a - .1, a + 3.1, 4.25, i % 2 ? T.sarcelle : T.bleu); halo(x0 + a + 1.5, z1 + 1.5, 3.4, .6); }
    t.b(x1 - .3, base, z1 - 4, x1, base + 2 * H, z1, T.blanc, "XZx"); t.b(x0, base, z1 - 4, x0 + .3, base + 2 * H, z1, T.blanc, "XZx"); toiture(x0, z0, x1, z1, base + 2 * H + 4, { mur: T.blanc, toit: "jardin" });
    pieces.balcons = []; const fonds = [[0x9ad0cb, 0x6fb7b1], [0xf0b7c4, 0xe39db0], [0xdcd79a, 0xc9c27d], [0xa9c2f3, 0x89a9ea]], hab = [T.sarcelle, 0xc94f8d, 0x8a8a1e, T.bleu];
    for (let k = 0; k < 4; k++) { const c = k % 2, r = k < 2 ? 1 : 0, a = x0 + .3 + c * 8.1, b = a + 8.1, y = base + r * H, g = 5 + k; piece(a, y, z1 - 4, b, H, z1, ...fonds[k], T.bois, g); t.b(b - .15, y, z1 - 4, b + .15, y + H, z1, T.blanc, "XZx");
      t.b(a - .3, y - .22, z1 - .3, b + .1, y + .08, z1 + 1.5, T.blanc, "ZXHxB"); const cc = { ...cz }; garde(t, cz, a - x0 - .2, b - x0 - .05, y + .08, 1.45, T.bleu); t.b(a, y + H - .3, z1 - .25, b, y + H, z1 + .02, T.blanc, "ZXB");
      t.avec(MAT.piece, [0, 0, g, 0], () => t.en(a, y + .06, z1 - 4, 0, () => { t.bb(.5, 0, .25, 2.7, .75, 1, T.blanc, .04); t.boule(1, .95, .6, .2, fonds[k][1], 10); t.bb(1.5, .75, .4, 2.3, 1.3, .5, T.encre, .02); t.b(5.4, .1, .02, 7, 2.75, .08, T.blanc, "ZHX"); t.b(5.55, .1, .08, 6.85, 2.6, .09, hab[k], "Z"); t.b(3.2, 1.35, .02, 4.6, 2.4, .07, T.blanc, "ZHX"); t.b(3.3, 1.45, .07, 4.5, 2.3, .08, hab[k], "Z"); t.cyl(2.2, .5, 3.4, .5, .05, T.blanc, 16); t.tige([2.2, 0, 3.4], [2.2, .5, 3.4], .04, T.acier, 6); t.cyl(2.3, .55, 3.35, .06, .12, hab[k], 8); t.bb(1, .38, 3, 1.45, .45, 3.5, T.bois, .02); t.bb(.95, .45, 3, 1.02, .95, 3.5, T.bois, .02); }));
      t.avec(MAT.lampe, null, () => t.boule(a + 4, y + 2.75, z1 - 2, .26, T.lampe, 12)); t.tige([a + 4, y + 2.9, z1 - 2], [a + 4, y + H, z1 - 2], .015, T.encre, 4); lampes[g] = [a + 4, y + 2.6, z1 - 1.6]; plante("buisson", a + .5, y + .12, z1 + .9, .7, viv()); plante("buisson", a + 7.2, y + .12, z1 + .95, .85, viv());
      G(a + 4.6, y + .08, z1 + .35, .35, { g, m: "debout", t: hab[k], c: 0x2a2430, p: T.peau2, e: 1.16, cle: "id" + k }); pieces.balcons.push({ centre: [a + 4, y + 2, z1 + .6], etiquette: [a + 4, y + H - .1, z1 + 1.3] });
      if (k > 1) { const s = new Tas(200); for (let i = 0; i < 12; i++) s.bb(0, i * .275, -.05, 7.75, i * .275 + .255, .05, T.brume, .02); s.pos = [a + .18, y + .1, z1 - .1]; s.k0 = k; pieces.stores.push(s); } }
    for (const a of [62, 66, 74, 78]) plante("arbre2", a, .18, 5.6, .8, T.feuillef); }

  /* Le serveur, en coupe. */
  pieces.toitS = new Tas(1200); pieces.mursS = new Tas(800);
  { const x0 = 60.2, x1 = 79.8, z0 = -23, z1 = -5, y = .24, h = 5.4, g = 9, c = T.bleu; t.b(x0 - .5, .18, z0 - .5, x1 + .5, y, z1 + .5, T.blanc, "HXZ");
    const mu = (A, B, C, E, n, col) => { t.avec(MAT.piece, [0, 0, g, 0], () => t.q(A, B, C, E, n, col)); }; mu([x0, y + .01, z1], [x1, y + .01, z1], [x1, y + .01, z0], [x0, y + .01, z0], [0, 1, 0], 0xdce6f8); mu([x0, y, z0], [x1, y, z0], [x1, y + h, z0], [x0, y + h, z0], [0, 0, 1], T.papier); mu([x0, y, z1], [x0, y, z0], [x0, y + h, z0], [x0, y + h, z1], [1, 0, 0], T.brume);
    t.b(x0 - .5, y, z0 - .5, x1 + .5, y + h, z0, T.blanc, "zxX"); t.b(x0 - .5, y, z0 - .5, x0, y + h, z1 + .5, T.blanc, "xZ"); t.b(x0 - .5, y + h, z0 - .5, x1 + .5, y + h + .03, z0, c, "HX"); t.b(x0 - .5, y + h, z0, x0, y + h + .03, z1 + .5, c, "HZ"); t.b(x0 - .5, y, z1 + .5, x0, y + h, z1 + .51, c, "Z"); t.b(x1 + .5, y, z0 - .5, x1 + .51, y + h, z0, c, "X"); // la coupe, en bleu d'architecte
    t.b(x0, y, z1, x1 + .5, y + .5, z1 + .5, T.blanc, "ZXz"); t.b(x0, y + .5, z1, x1 + .5, y + .52, z1 + .5, c, "HZX"); t.b(x1, y, z0, x1 + .5, y + .5, z1, T.blanc, "Xx"); t.b(x1, y + .5, z0, x1 + .5, y + .52, z1, c, "HX"); emprise(x0 - .5, z0 - .5, x1, z0, h); emprise(x0 - .5, z0, x0, z1, h);
    for (let i = 1; i < 12; i++) t.b(x0 + i * 1.65, y + .012, z0, x0 + i * 1.65 + .025, y + .016, z1, T.brume, "H"); for (let i = 1; i < 11; i++) t.b(x0, y + .012, z0 + i * 1.65, x1, y + .016, z0 + i * 1.65 + .025, T.brume, "H");
    // baies
    const baie = (x, z) => { t.avec(MAT.piece, [0, 0, g, 0], () => { t.bb(x - .55, y, z - .75, x + .55, y + 3.1, z + .75, T.encre, .04); t.b(x - .5, y + 3.1, z - .7, x + .5, y + 3.14, z + .7, T.marine, "H"); }); for (let k = 0; k < 9; k++) { t.avec(MAT.piece, [0, 0, g, 0], () => t.b(x - .46, y + .22 + k * .31, z + .75, x + .46, y + .47 + k * .31, z + .78, 0x30466f, "ZHX")); t.avec(MAT.diodes, [floor(R() * 255), 0, 0, 0], () => t.b(x - .4, y + .27 + k * .31, z + .785, x + .4, y + .42 + k * .31, z + .785, T.ciel, "Z", 1)); } t.avec(MAT.diodes, [floor(R() * 255), 0, 0, 0], () => t.b(x + .555, y + .3, z - .6, x + .555, y + 2.9, z - .5, T.ciel, "X", 1)); };
    for (let i = 0; i < 12; i++) { baie(x0 + 2 + i * 1.3, z0 + 1.6); baie(x0 + 2 + i * 1.3, z0 + 5.4); } for (let i = 0; i < 5; i++) baie(x0 + 2 + i * 1.3, z0 + 9.4);
    // chemin de câbles
    for (const z of [z0 + 1.6, z0 + 5.4]) { t.b(x0 + 1, y + 3.7, z - .3, x0 + 17.4, y + 3.75, z + .3, T.acier, "HXZ"); for (let i = 0; i < 8; i++) t.tige([x0 + 1.2 + i * 2.1, y + 3.7, z], [x0 + 1.2 + i * 2.1, y + 3.14, z], .05, [T.bleu, T.azur, T.miel][i % 3], 5); for (let i = 0; i < 4; i++) t.tige([x0 + 1, y + 3.8, z - .2 + i * .13], [x0 + 17.4, y + 3.8, z - .2 + i * .13], .035, [T.bleu, T.azur, T.miel, T.blanc][i], 5); }
    // tapis : entrée côté rue, sortie de l'autre côté
    pieces.tapis = { y: y + 1.28, pts: [[x1 - 2.6, z1 + 5.5], [x1 - 2.6, z1 - 3.2], [x0 + 3, z1 - 3.2], [x0 + 3, z1 - 6.4], [x1 - 2.6, z1 - 6.4], [x1 + 4.4, z1 - 6.4]] };
    const TP = pieces.tapis.pts; for (let i = 0; i + 1 < TP.length; i++) { const [a, b] = TP[i], [c2, d2] = TP[i + 1], xx = min(a, c2) - .62, XX = max(a, c2) + .62, zz = min(b, d2) - .62, ZZ = max(b, d2) + .62; t.bb(xx, y + .95, zz, XX, y + 1.22, ZZ, T.acier, .05); t.b(xx + .1, y + 1.22, zz + .1, XX - .1, y + 1.235, ZZ - .1, T.encre, "H"); const L = max(XX - xx, ZZ - zz), hz = XX - xx > ZZ - zz; for (let s = .8; s < L; s += 2.2) for (const e of [.12, 1.1]) { const px = hz ? xx + s : xx + e, pz = hz ? zz + e : zz + s; t.b(px - .05, .18, pz - .05, px + .05, y + .95, pz + .05, T.acier, "XZ"); } }
    // portique
    t.avec(MAT.brillant, null, () => { const [a, b] = [x0 + 9.4, z1 - 3.2]; for (const s of [-1, 1]) t.bb(a - .45, y, b + s * 1.05 - .18, a + .45, y + 3, b + s * 1.05 + .18, T.blanc, .05); t.bb(a - .45, y + 2.7, b - 1.23, a + .45, y + 3.25, b + 1.23, T.blanc, .06); t.b(a - .46, y + 2.86, b - .9, a + .46, y + 3.06, b + 1.235, T.bleu, "XZ"); });
    lampes[g] = [x0 + 11, y + 6.5, z0 + 9]; pieces.serveur = { centre: [x0 + 10.4, y + 1.5, z0 + 10.6], entree: [x1 - 2.6, y + 1.3, z1 + 5.5], sortie: [x1 + 4.4, y + 1.3, z1 - 6.4] };
    const q = pieces.toitS; q.b(x0 - .7, y + h, z0 - .7, x1 + .7, y + h + .5, z1 + .7, T.blanc, "XZxzH"); for (let i = 0; i < 6; i++) { q.bb(x0 + 1.5 + i * 3, y + h + .5, z0 + 2, x0 + 3.7 + i * 3, y + h + 1.5, z0 + 5, T.brume, .06); q.cyl(x0 + 2.6 + i * 3, y + h + 1.5, z0 + 3.5, .8, .12, T.acier, 16); } for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) q.avec(MAT.brillant, null, () => q.q([x0 + 1.4 + i * 4.4, y + h + .7, z1 - 1.4 - j * 3.6], [x0 + 5.2 + i * 4.4, y + h + .7, z1 - 1.4 - j * 3.6], [x0 + 5.2 + i * 4.4, y + h + 1.5, z1 - 4 - j * 3.6], [x0 + 1.4 + i * 4.4, y + h + 1.5, z1 - 4 - j * 3.6], [0, .93, .3], T.marine));
    const m = pieces.mursS; m.b(x0 - .5, y, z1 + .02, x1 + .5, y + h, z1 + .5, T.blanc, "XZxzH"); m.b(x1 + .02, y, z0 - .5, x1 + .5, y + h, z1 + .5, T.blanc, "XZxzH"); for (let i = 0; i < 9; i++) { m.b(x0 + .8 + i * 2.1, y + .8, z1 + .5, x0 + 1 + i * 2.1, y + h - .6, z1 + .75, T.bleu, "XZH"); m.b(x1 + .5, y + .8, z0 + .8 + i * 2, x1 + .75, y + h - .6, z0 + 1 + i * 2, T.bleu, "XZH"); }
  }
  // Le terrain de sport
  { t.b(33, .18, -23, 51, .24, -5, T.herbe, "HXZ"); t.b(34, .24, -22, 50, .25, -6, 0x9ec7f0, "H"); const l = (a, b, c, d) => t.b(a, .25, b, c, .255, d, T.blanc, "H"); l(34.6, -21.4, 49.4, -21.25); l(34.6, -6.75, 49.4, -6.6); l(34.6, -21.4, 34.75, -6.6); l(49.25, -21.4, 49.4, -6.6); l(34.6, -14.07, 49.4, -13.93); for (const z of [-21, -7]) { t.tige([42, .2, z], [42, 3, z], .07, T.acier, 6); t.bb(41.2, 2.6, z - .05, 42.8, 3.6, z + .05, T.blanc, .02); }
    for (let i = 0; i < 6; i++) G(D(36, 48), .25, D(-20, -8), R() * 6, { m: "debout" }); }
  ilotB(42, -42, 5);
  ilotA(70, -42, 3, 4);
  // Derrière les maisons : une école et sa cour
  { immeuble({ x: 38.4, z: 9, w: 12, d: 9, n: 1, style: "bandeau", mur: T.sable, acc: T.terre, toit: "solaire", rdc: 3.4 }); t.b(33, .18, 15, 51.4, .22, 23.4, 0xf3dcc6, "H"); for (let i = 0; i < 9; i++) G(D(34, 50), .22, D(16, 22.6), R() * 6, { e: D(.62, .75), m: "marche" }); t.en(47.6, .2, 9, 0, () => { t.b(-3, 0, -4.4, 3, .05, 4.6, T.herbe, "H"); t.bb(-1.4, 0, -1.5, .4, 1.7, .3, T.miel, .05); for (let i = 0; i < 7; i++) t.b(-1.2, 1.7 - i * .26, .3 + i * .42, .2, 1.76 - i * .26, .72 + i * .42, T.corail, "HXZ"); t.toit(-1.6, -1.7, .6, .5, 2.7, .7, T.bleu, T.blanc, .1); }); plante("arbre0", 50, .2, 6, 1, viv()); }

  /* Le parc, à gauche, jusqu'à l'eau */
  for (const z of [14, 42]) { t.dalle(-80, z - 10, -60, z + 10, 2, .18, .3, T.herbe, T.feuillec); }
  { const e = [-70, 41]; t.tour(e[0], .3, e[1], [[5.4, 0], [5.1, .12], [4.8, .06]], T.sable, 30, .72); t.avec(MAT.eau, null, () => t.tour(e[0], .3, e[1], [[4.9, 0], [4.9, .08], [0, .08]], T.eau, 30, .72)); for (let i = 0; i < 40; i++) { const a = i / 40 * TAU; const X2 = -70 + cos(a) * 8.2, Z2 = 41 + sin(a) * 6.9; t.cyl(X2, .29, Z2, .95, .03, T.sable, 9); const X3 = -70 + cos(a) * 7.6, Z3 = 14 + sin(a) * 7.6; t.cyl(X3, .29, Z3, .95, .03, T.sable, 9); }
    t.en(-70, .3, 14, 0, () => { t.cyl(0, 0, 0, 2.5, .4, T.blanc, 8); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; t.tige([cos(a) * 2.2, .4, sin(a) * 2.2], [cos(a) * 2.2, 3, sin(a) * 2.2], .07, T.blanc, 6); } t.tour(0, 3, 0, [[2.8, 0], [2.7, .16], [.8, 1.2], [.3, 1.6], [0, 2.2]], T.bleu, 8); }); emprise(-72.5, 11.5, -67.5, 16.5, 3); halo(-70, 14, 8, .9);
    for (let i = 0; i < 66; i++) { const X2 = D(-79, -61), k = R() < .5, Z2 = k ? D(5, 23) : D(33, 51), dx = X2 + 70, dz = k ? Z2 - 14 : (Z2 - 41) * 1.18, r = hypot(dx, dz); if (abs(r - 7.8) < 1.5 || (r < 6 && !k) || r < 3.6) continue; plante(choix(["arbre0", "arbre0", "arbre1", "arbre2", "buisson"]), X2, .28, Z2, D(.8, 1.3), viv()); }
    for (const [a, c, r] of [[-63.6, 41, -PI / 2], [-70, 47.2, PI], [-76.4, 41, PI / 2], [-70, 20.4, 0], [-63.4, 14, PI / 2]]) { poses.banc.push([a, .3, c, 1, r, 0, 0, 0, 0, 0]); if (R() < .7) G(a, .32, c, r, { m: choix(["assis", "assisl"]) }); } }

  /* Le petit port, à droite : le phare et ses maisons */
  { const x = 78.6, z = 50; t.dalle(x - 4, z - 3.2, x + 4.4, z + 3.4, 2.4, .18, .9, T.papier, T.brume); t.tour(x, .9, z, [[1.9, 0], [1.55, 4]], T.blanc, 20); t.tour(x, 4.9, z, [[1.55, 0], [1.3, 3]], T.bleu, 20); t.tour(x, 7.9, z, [[1.3, 0], [1.1, 2.6]], T.blanc, 20); t.tour(x, 10.5, z, [[1.1, 0], [1.75, .1], [1.75, .3], [0, .3]], T.marine, 20); t.avec(MAT.lampe, null, () => t.cyl(x, 10.8, z, .75, 1.4, T.lampe, 14)); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; t.tige([x + cos(a) * .95, 10.8, z + sin(a) * .95], [x + cos(a) * .95, 12.2, z + sin(a) * .95], .04, T.marine, 4); } t.tour(x, 12.2, z, [[1.2, 0], [.3, .9], [0, 1.3]], T.bleu, 16); emprise(x - 1.8, z - 1.8, x + 1.8, z + 1.8, 9); halo(x, z, 9, .7); t.b(x - .5, .9, z + 1.5, x + .5, 2.9, z + 1.95, T.bleu, "ZXxH");
    [[62.8, T.blanc, T.terre], [68.6, T.rose, T.marine], [74.2, 0xd9e5fb, T.terre]].forEach(([a, m, u], i) => maison({ x: a, z: 38, w: 5.2, d: 7.4, n: 2, mur: m, tuile: u, acc: [T.bleu, T.terre, T.sarcelle][i], volets: true, tourne: i % 2 === 0, pente: 2 }));
    for (const [a, c] of [[61.4, 47.6], [66, 49.6], [70.6, 47.4], [79, 34.4]]) plante("arbre0", a, .18, c, .9, viv()); for (let i = 0; i < 3; i++) { t.bb(63 + i * 1.7, .18, 50.4, 64.3 + i * 1.7, 1.1, 51.6, [T.miel, T.bleu, T.corail][i], .05); } poses.banc.push([72, .18, 51, 1, 0, 0, 0, 0, 0, 0]); G(72.3, .2, 51, 0, { m: "assisl" }); G(68, .2, 52, .4, { m: "debout" }); }

  // Gens du quai, de la station, des trottoirs
  for (let i = 0; i < 16; i++) G(D(-80, 80), .3, D(53.4, 55), D(-1, 1), { m: choix(["debout", "deboutl", "marche"]) });
  for (let i = 0; i < 9; i++) { const s = R() < .5 ? -1 : 1; G(D(8, 23), 6.45, 28 + s * D(3, 4), s > 0 ? PI : 0); }
  G(16.4, .24, 39.6, .5, { m: "debout", t: T.sarcelle, c: 0x2a2430, p: T.peau3, e: 1.05, cle: "gare" });
  for (let i = 0; i < 10; i++) G(D(6, 21), .24, D(39, 50), R() * 6);
  const promeneurs = []; for (const x of X) for (const z of Z) for (let i = 0; i < (x === 70 && z === -14 ? 0 : 3); i++) { const sens = R() < .5 ? 1 : -1; promeneurs.push({ f: boucle(x, z, 9.9 + D(-.4, .35), 9.9 + D(-.4, .35), 1.6), s: R() * 80, v: D(1, 1.5) * sens, y: .18, i: gens.length }); G(0, .18, 0, 0, { m: choix(["marche", "marchel"]) }); gens[gens.length - 1][6] = .62; }

  // Flou du relief : le contact au sol, puis l'ombre des rues
  const flou = (src, r) => { let a = src, b = new Float32Array(N * N); for (let p = 0; p < 2; p++) { for (const [pas1, pas2] of [[1, N], [N, 1]]) { for (let l = 0; l < N; l++) { let s = 0; for (let i = -r; i <= r; i++) s += a[l * pas2 + borne(i, 0, N - 1) * pas1]; for (let i = 0; i < N; i++) { b[l * pas2 + i * pas1] = s / (2 * r + 1); s += a[l * pas2 + min(N - 1, i + r + 1) * pas1] - a[l * pas2 + max(0, i - r) * pas1]; } } const v = a === src ? new Float32Array(N * N) : a; a = b; b = v; } } return a; };
  const pres = flou(relief.map(v => min(v, 5)), 3), loin = flou(relief.map(v => min(v, 22)), 13), carte = new Uint8Array(N * N * 4); for (let i = 0; i < N * N; i++) { carte[i * 4] = pres[i] / 5 * 255; carte[i * 4 + 1] = loin[i] / 22 * 255; carte[i * 4 + 2] = lueur[i] * 255; }
  return { t, pieces, fenetres, lampes, poses, gens, promeneurs, rail, yr, carte, N, ETENDUE };
}

/* ---------- 3. Rendu ---------- */
const VS_COMMUN = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP; layout(location=1) in vec4 aN; layout(location=2) in vec4 aC; layout(location=3) in vec4 aX;
layout(location=4) in vec4 iP; layout(location=5) in vec4 iR; layout(location=6) in vec4 iA; layout(location=7) in vec4 iB; layout(location=8) in vec4 iC;
uniform mat4 uM; uniform float uT;
void tourne(inout vec3 p, inout vec3 n, vec3 o, float a){ float c=cos(a), s=sin(a); p-=o; p=vec3(p.x, p.y*c-p.z*s, p.y*s+p.z*c)+o; n=vec3(n.x, n.y*c-n.z*s, n.y*s+n.z*c); }
vec3 pose(out vec3 n){
  vec3 p=aP; n=aN.xyz; int k=int(aN.w*127.+.5); float m=sin(uT*5.6+iR.y)*iR.z;
  if(k==1) tourne(p,n,vec3(0.,.82,0.),m); else if(k==2) tourne(p,n,vec3(0.,.82,0.),-m);
  else if(k==5) tourne(p,n,vec3(0.,1.36,0.),-m*.8); else if(k==6) tourne(p,n,vec3(0.,1.36,0.),m*.8);
  else if(k==8){ float v=max(p.y-1.,0.)*iR.z; p.x+=sin(uT*.9+iR.y)*.028*v; p.z+=cos(uT*.7+iR.y*1.7)*.022*v; }
  else if(k==11||k==12) p.y+=abs(p.x)*sin(uT*6.+iR.y)*.55;
  else if(k==13){ p.y*=iR.y; p.x*=iR.z; }
  if(iR.z>.3&&k<8) p.y+=abs(cos(uT*5.6+iR.y))*.035;
  float c=cos(iR.x), s=sin(iR.x); p*=iP.w; p=vec3(p.x*c+p.z*s,p.y,p.z*c-p.x*s)+iP.xyz; n=vec3(n.x*c+n.z*s,n.y,n.z*c-n.x*s);
  n=mat3(uM)*n; return (uM*vec4(p,1.)).xyz;
}`;
const VS_VILLE = VS_COMMUN + `
uniform mat4 uVP; out vec3 vP; out vec3 vN; out vec3 vC; out vec4 vX; flat out int vM; flat out float vG;
void main(){ vec3 n; vP=pose(n); vN=n; vM=int(aC.a*255.+.5); vX=aX; int k=int(aX.w*255.+.5);
  vC=aC.rgb*(iP.w>0.&&k==1?iA.rgb:k==2?iB.rgb:k==3?iC.rgb:vec3(1.)); vG=iR.w>.5?iR.w:(vM==7?floor(aX.z*255.+.5):0.); gl_Position=uVP*vec4(vP,1.); }`;
const VS_OMBRE = VS_COMMUN + `
uniform mat4 uVP; void main(){ vec3 n; gl_Position=uVP*vec4(pose(n),1.); }`;
const FS_OMBRE = `#version 300 es
precision mediump float; void main(){}`;
const FS_VILLE = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vP; in vec3 vN; in vec3 vC; in vec4 vX; flat in int vM; flat in float vG; out vec4 o;
uniform vec3 uOeil, uL, uSoleil, uCiel, uSol, uFond, uFoyer; uniform float uT, uNuit, uTempsJ, uVeille; uniform vec2 uBrume, uNet; uniform mat4 uVO; uniform float uTexel;
uniform vec4 uLampes[12]; uniform sampler2DShadow uOmbre; uniform sampler2D uCarte;
vec3 lin(vec3 c){ return c*(c*(c*.305306011+.682171111)+.012522878); }
vec3 ecr(vec3 c){ return max(1.055*pow(c,vec3(.41666))-.055,0.); }
float h1(float n){ return fract(sin(n*127.1)*43758.5453); } float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float br(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
float ombre(vec3 n){
  vec4 q=uVO*vec4(vP+n*.07*(1.+uTexel*160.),1.); vec3 p=q.xyz*.5+.5; if(any(lessThan(p,vec3(0.)))||any(greaterThan(p,vec3(1.)))) return 1.;
  p.z-=.0006; float s=0.; const vec2 d[8]=vec2[](vec2(-.33,-.94),vec2(.72,-.62),vec2(-.95,-.1),vec2(.1,-.18),vec2(.93,.25),vec2(-.55,.62),vec2(.32,.72),vec2(-.12,.98));
  for(int i=0;i<8;i++) s+=texture(uOmbre,vec3(p.xy+d[i]*uTexel*1.7,p.z)); return s*.125; }
void main(){
  vec3 N=normalize(vN), V=normalize(uOeil-vP), a=lin(vC); if(dot(N,V)<0.&&vM!=5) N=-N; float net=clamp((distance(vP,uFoyer)-uNet.x)/uNet.y,0.,1.); float av=dot(vP-uFoyer,normalize(uOeil-uFoyer)); net=clamp((abs(av)-uNet.x)/uNet.y,0.,1.);
  float loin=smoothstep(uBrume.x,uBrume.y,length((vP-uFoyer).xz));
  if(vM==10){ vec2 q=abs(vP.xz-vec2(0.,1.))-vec2(85.,86.); float d=length(max(q,0.))+min(max(q.x,q.y),0.)-3.; float s=.30*exp(-max(d,0.)*.055)+.16*exp(-max(d,0.)*.4); vec2 dec=vP.xz+uL.xz*6.; vec2 q2=abs(dec-vec2(0.,1.))-vec2(85.,86.); float d2=length(max(q2,0.))+min(max(q2.x,q2.y),0.)-3.; s+=.13*(1.-smoothstep(-1.,5.,d2))*clamp(uSoleil.r,0.,1.); o=vec4(mix(uFond,uFond*vec3(.52,.6,.76),clamp(s,0.,1.)),1.); o.a=net; return; }
  float ndl=max(dot(N,uL),0.), sh=ndl>0.?ombre(N):0.; sh*=mix(.8,1.,smoothstep(.36,.62,br(vP.xz*.021+vec2(uT*.012,uT*.007))));
  vec2 uv=(vP.xz+N.xz*.9)/200.+.5; vec4 k=texture(uCarte,uv);
  float ac=clamp((k.r*5.-vP.y)/3.6,0.,1.), al=clamp((k.g*22.-vP.y*.8)/15.,0.,1.); float ao=(1.-.42*ac*(1.-.35*N.y))*(1.-.5*al); if(vG>.5) ao=.86;
  vec3 amb=mix(uSol,uCiel,N.y*.5+.5)*ao; vec3 c; float spec=0.;
  if(vM==6) a*=.92+.16*br(vP.xz*2.);
  if(vM==5){ float w=dot(N,uL)*.5+.5; c=a*(uSoleil*sh*w*1.05+amb*(.78+.3*N.y)); c+=a*uSoleil*.1*pow(max(dot(-V,uL),0.),3.); }
  else c=a*(uSoleil*ndl*sh+amb);
  // réverbères et vitrines : des ronds de lumière au sol
  c+=a*vec3(1.,.6,.27)*uNuit*k.b*exp(-max(vP.y-.2,0.)*.42)*(.55+.45*N.y)*.72*(vG>.5?0.:1.);
  if(vG>.5){ vec4 L=uLampes[int(vG+.5)]; vec3 d=L.xyz-vP; float r=length(d); float f=L.w*(.25+.75*max(dot(N,d/r),0.))/(1.+r*r*.075); c=c*mix(.92,.66,uNuit)+a*(vG>8.5?vec3(.62,.82,1.15):vec3(1.,.74,.46))*f; }
  if(vM==1){ float r=floor(vX.x*255.+.5)/255., u=vX.y, v=vX.z; vec3 R=reflect(-V,N); float fr=.10+.6*pow(1.-max(dot(N,V),0.),3.);
    vec3 ciel=mix(uCiel*1.0,uCiel*1.5+uSoleil*.12,clamp(R.y*1.4+.25,0.,1.)); float raie=smoothstep(.46,.5,fract((vP.x-vP.z)*.055+vP.y*.09+r))*.14;
    float cu=step(.55,h1(r*7.7)); float ri=max(1.-smoothstep(.16,.2,u),smoothstep(.8,.84,u))*cu; float st=step(.76,h1(r*3.1))*smoothstep(.52,.54,v);
    vec3 dedans=mix(vec3(.05,.085,.17),vec3(.1,.16,.3),v)*mix(1.,.25,uNuit); dedans=mix(dedans,vec3(.62,.68,.8)*(uCiel*.5+.08),max(ri*.8,st*.85)*(1.-uNuit*.7));
    c=dedans+ciel*fr+ciel*raie*(1.-uNuit*.75)+uSoleil*sh*.02;
    float per=h1(r*9.3+floor(uT*.09+r*5.)*.37), al2=step(per,uVeille); float gl=h1(r*5.1); vec3 lum=gl<.62?vec3(1.,.68,.36):gl<.88?vec3(1.,.83,.6):vec3(.62,.78,1.);
    float at=al2*smoothstep(.12,.55,uNuit); vec2 q=vec2(u,v); float px=.5+.2*sin(uT*.13+r*40.)*step(.5,h1(r*2.3)); float si=step(.7,h1(r*11.9)); float sil=max(1.-smoothstep(.075,.1,length((q-vec2(px,.56))*vec2(1.,1.3))),(1.-smoothstep(.15,.18,abs(u-px)*(1.+max(v-.3,0.)*1.4)))*(1.-step(.43,v)))*si;
    vec3 int2=lum*(.62+.5*v-.35*abs(u-.5)); int2*=1.-.45*ri; int2=mix(int2,int2*.75+vec3(.05),st); int2*=1.-.72*sil; c=mix(c,int2*1.12,at); }
  else if(vM==2){ float w=vP.y; vec2 p=vP.xz; float e=br(p*.55+vec2(uT*.22,uT*.1))+.5*br(p*1.4-vec2(uT*.3,0.)); vec3 n=normalize(vec3((br(p*.9+uT*.25)-.5)*.22,1.,(br(p*.9+9.-uT*.2)-.5)*.22)); vec3 R=reflect(-V,n); float fr=.08+.6*pow(1.-max(dot(n,V),0.),4.);
    vec3 b=a*(uSoleil*max(uL.y,0.)*sh*.62+uCiel*.75)*(.86+.12*e); b=mix(b,uCiel*1.35,fr); b+=uSoleil*smoothstep(.95,1.02,e*.78)*.07*sh; b+=uSoleil*pow(max(dot(R,uL),0.),70.)*.5; float bord=smoothstep(4.,0.,p.y-56.6)*step(56.4,p.y); b=mix(b,b*1.18+.02,bord); b+=vec3(1.,.66,.34)*uNuit*k.b*.5; c=N.y>.5?b:a*(uSoleil*ndl*.4+uCiel*.6); }
  else if(vM==3){ c=mix(c*1.05,lin(vC)*1.15+.12,uNuit); }
  else if(vM==4){ c=mix(c,a*1.25,.85); }
  else if(vM==8){ vec2 g=vec2(vX.y*16.,vX.z*3.); if(abs(N.x)>.5) g=vec2(vX.y*2.,vX.z*26.); vec2 id=floor(g), f=fract(g)-.5; float r=h2(id+floor(vX.x*255.+.5)*3.7); float on=step(.35,fract(r*7.+uT*(.25+r*.9))); float d=smoothstep(.36,.24,max(abs(f.x),abs(f.y))); vec3 l=r<.72?vec3(.25,.58,1.):r<.92?vec3(.75,.9,1.):vec3(1.,.7,.3); c=vec3(.012,.02,.045)+l*d*mix(.12,1.15,on)*step(.12,r); }
  else if(vM==9){ vec2 g=vec2(vX.y,vX.z)*vec2(9.,8.); vec2 id=floor(g), f=fract(g); float r=h2(id+floor(vG)*3.1+17.); float tr=step(.22,f.x)*step(f.x,.8)*step(.2,f.y)*step(f.y,.82); float gly=mix(step(.5,fract(f.x*2.+r)),step(.45,fract(f.y*2.4+r*3.)),step(.5,r)); vec3 b=vec3(.012,.05,.2)+uSoleil*ndl*sh*vec3(.02,.06,.16)+amb*vec3(.03,.07,.18); c=b+vec3(.32,.58,1.)*tr*gly*(.5+.35*r); float e=max(abs(vX.y-.5),abs(vX.z-.5)); c+=vec3(.2,.42,.95)*smoothstep(.455,.49,e)*.8; }
  else if(vM==11){ vec3 H=normalize(uL+V); spec=pow(max(dot(N,H),0.),46.)*.35*sh; float fr=.04+.3*pow(1.-max(dot(N,V),0.),4.); c+=uSoleil*spec+uCiel*fr*.6; }
  c=c/(1.+max(c-.72,0.)*.55); c=ecr(clamp(c,0.,1.)); c=mix(c,uFond,loin); o=vec4(c,net);
}`;
const VS_PLEIN = `#version 300 es
out vec2 u; void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); u=p*.5+.5; gl_Position=vec4(p,0.,1.); }`;
const FS_FLOU = `#version 300 es
precision highp float; in vec2 u; out vec4 o; uniform sampler2D uS; uniform vec2 uD;
void main(){ vec4 s=vec4(0.); float w=0.; for(int i=-6;i<=6;i++){ float g=exp(-float(i*i)*.075); vec4 c=texture(uS,u+uD*float(i)); float k=g*(.06+c.a); s+=vec4(c.rgb*k,c.a*g); w+=k; o.a+=g; } o=vec4(s.rgb/w,s.a/o.a); }`;
const FS_FIN = `#version 300 es
precision highp float; in vec2 u; out vec4 o; uniform sampler2D uS,uB; uniform vec3 uFond; uniform vec3 uVoile; uniform float uNuit, uVoileF;
void main(){ vec4 a=texture(uS,u), b=texture(uB,u); float k=smoothstep(.12,.85,max(a.a,b.a*.9)); vec3 c=mix(a.rgb,b.rgb,k); c+=max(b.rgb-.55,0.)*uNuit*.16;
  float g=dot(c,vec3(.3,.59,.11)); c=mix(vec3(g),c,1.06);
  // Le voile : le décor s'efface derrière le texte (bord gauche, bord droit, bas), et un peu derrière l'en-tête.
  float y=1.-u.y, v=smoothstep(uVoile.x-.13,uVoile.x+.01,u.x)*(1.-smoothstep(uVoile.y-.01,uVoile.y+.13,u.x))*(1.-smoothstep(uVoile.z,uVoile.z+.17,y)); v=max(v,.55*(1.-smoothstep(.02,.13,y)));
  c=mix(c,uFond,v*uVoileF); c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.; o=vec4(c,1.); }`;
const VS_BULLE = `#version 300 es
precision highp float; layout(location=0) in vec2 aP; layout(location=4) in vec4 iP; layout(location=5) in vec4 iS; layout(location=6) in vec4 iU; layout(location=7) in vec4 iE;
uniform mat4 uVP; uniform vec3 uDr, uHa; out vec2 vU; out vec2 vL; flat out vec4 vE; flat out vec2 vT; flat out float vF;
void main(){ vec3 p=iP.xyz+uDr*(aP.x-.5)*iS.x*iP.w+uHa*(aP.y-iS.w)*iS.y*iP.w; vL=vec2(aP.x,1.-aP.y)*iU.zw; vU=(iU.xy+vL)/vec2(2048.,1024.); vE=iE; vT=iU.zw; vF=iS.z; gl_Position=uVP*vec4(p,1.); }`;
const FS_BULLE = `#version 300 es
precision highp float; in vec2 vU; in vec2 vL; flat in vec4 vE; flat in vec2 vT; flat in float vF; out vec4 o; uniform sampler2D uS; uniform float uOmb;
void main(){ vec4 c=texture(uS,vU); float x=vL.x/vT.x; float e=vE.y; bool seche=vE.z<1.; // étiquette de formulaire : pas de contour d'heure, elle s'effrite par carreaux
  if(seche){ vec2 k=floor(vL/15.); if(fract(sin(dot(k,vec2(12.9898,78.233)))*43758.5453)*.8+.2*(1.-vL.y/vT.y)<e) discard; e=0.; }
  if(x<e||c.a*vF<.4&&uOmb>.5) discard; if(uOmb>.5){ o=vec4(1.); return; }
  // le contour de l'heure, qui se vide
  vec2 t=vec2(vE.z,40.)*.5, p=vL-(vT-vec2(26.,24.)-t); vec2 q=abs(p)-t+20.; float d=length(max(q,0.))+min(max(q.x,q.y),0.)-20.; float a=fract(atan(p.x,-p.y*2.)/6.2831853+1.); float r=seche?0.:1.-smoothstep(1.2,2.6,abs(d)); vec3 enc=vE.w>.5?vec3(1.):vec3(.32,.4,.56); vec3 fin=mix(vec3(.84,.14,.18),enc,smoothstep(.0,.45,1.-vE.x)); c.rgb=mix(c.rgb,enc,r*.22*c.a); c.rgb=mix(c.rgb,fin,r*step(a,1.-vE.x)*c.a);
  float f=vF*(1.-smoothstep(0.,1.,e)*.8); o=vec4(c.rgb,c.a)*f; }`;

const M4 = {
  mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; },
  id: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  pose(x, y, z, yaw = 0) { const c = cos(yaw), s = sin(yaw); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1]); },
  vue(d, h, f, e) { const p = (v) => -(v[0] * e[0] + v[1] * e[1] + v[2] * e[2]); return new Float32Array([d[0], h[0], f[0], 0, d[1], h[1], f[1], 0, d[2], h[2], f[2], 0, p(d), p(h), p(f), 1]); },
  persp(fy, asp, n, f, sx, sy) { const t = 1 / Math.tan(fy / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, -sx, -sy, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); },
  ortho(r, n, f) { return new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, 2 / (n - f), 0, 0, 0, (f + n) / (n - f), 1]); }
};
const croix = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unite = (a) => { const l = hypot(...a) || 1; return a.map(v => v / l); };
const hex = (c) => [(c >> 16) / 255, (c >> 8 & 255) / 255, (c & 255) / 255], linHex = (c) => hex(c).map(v => v ** 2.2);

/* La lumière suit l'heure : soleil, ciel, reflet du sol, fond de page, éclairage de la ville. */
const HEURES = [
  [7.5, [1.62, 1.3, .98], [.37, .47, .7], [.33, .34, .38], 0xe6eefc, 0, 0],
  [10, [1.72, 1.5, 1.24], [.36, .47, .69], [.33, .36, .41], 0xe4edfd, 0, 0],
  [13, [1.62, 1.48, 1.3], [.4, .51, .72], [.36, .39, .43], 0xe5eefe, 0, 0],
  [16, [1.75, 1.42, 1.02], [.37, .46, .67], [.37, .36, .39], 0xe8edf9, 0, 0],
  [18.2, [1.8, 1.12, .6], [.36, .44, .62], [.38, .34, .33], 0xf6eadf, .1, .1],
  [19.6, [.8, .42, .2], [.2, .3, .5], [.17, .19, .26], 0x43609f, .55, .45],
  [20.4, [.1, .1, .12], [.085, .15, .32], [.055, .075, .14], 0x1a3166, .95, .62],
  [21.5, [.09, .15, .3], [.055, .1, .23], [.03, .05, .105], 0x0e1d44, 1, .6],
  [24, [.085, .14, .3], [.042, .075, .185], [.022, .036, .085], 0x091431, 1, .34]
];
function lumiere(h) {
  let i = 0; while (i < HEURES.length - 2 && h > HEURES[i + 1][0]) i++; const A = HEURES[i], B = HEURES[i + 1], t = borne((h - A[0]) / (B[0] - A[0])), m = (a, b) => a.map((v, k) => melange(v, b[k], t));
  const az = melange(18, 158, borne((h - 7) / 12.6)) * PI / 180, el = max(9, 58 * sin(borne((h - 5.4) / 15.2) * PI)) * PI / 180, jour = [cos(az) * cos(el), sin(el), sin(az) * cos(el)], lune = unite([.35, .8, .55]), q = doux(20.2, 20.9, h);
  return { soleil: m(A[1], B[1]).map(v => v * (1 - .9 * (1 - abs(q * 2 - 1)))), ciel: m(A[2], B[2]), sol: m(A[3], B[3]), fond: m(hex(A[4]), hex(B[4])), nuit: melange(A[5], B[5], t), veille: melange(A[6], B[6], t), dir: q > .5 ? lune : jour };
}

function creeMonde(toile) {
  const gl = toile.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" }); if (!gl) return null;
  const Q = quartier(), mobile = matchMedia("(pointer:coarse)").matches;
  const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name.replace("[0]", ""); u[n] = gl.getUniformLocation(p, n); } return { p, u }; };
  const P = { ville: prog(VS_VILLE, FS_VILLE), ombre: prog(VS_OMBRE, FS_OMBRE), flou: prog(VS_PLEIN, FS_FLOU), fin: prog(VS_PLEIN, FS_FIN), bulle: prog(VS_BULLE, FS_BULLE) };

  // Un maillage : sommets, triangles, et s'il est répété, ses exemplaires (positions, poses, teintes).
  const maille = (t, nb = 0) => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, t.u8.subarray(0, t.n * 24), gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 24, 12); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 24, 16); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 24, 20); for (let i = 0; i < 4; i++) gl.enableVertexAttribArray(i);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, t.idx.subarray(0, t.k), gl.STATIC_DRAW); const m = { vao, k: t.k, nb, M: M4.id() };
    if (nb) { m.d = new ArrayBuffer(nb * 44); m.f = new Float32Array(m.d); m.c = new Uint8Array(m.d); m.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, m.buf); gl.bufferData(gl.ARRAY_BUFFER, m.d, gl.DYNAMIC_DRAW); for (const [i, n, ty, no, de] of [[4, 4, gl.FLOAT, false, 0], [5, 4, gl.FLOAT, false, 16], [6, 4, gl.UNSIGNED_BYTE, true, 32], [7, 4, gl.UNSIGNED_BYTE, true, 36], [8, 4, gl.UNSIGNED_BYTE, true, 40]]) { gl.vertexAttribPointer(i, n, ty, no, 44, de); gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); }
      m.met = (i, x, y, z, e, yaw, ph, am, g) => { const j = i * 11; m.f[j] = x; m.f[j + 1] = y; m.f[j + 2] = z; m.f[j + 3] = e; m.f[j + 4] = yaw; m.f[j + 5] = ph; m.f[j + 6] = am; m.f[j + 7] = g; }; m.teint = (i, ...cs) => cs.forEach((c, k) => { const j = i * 44 + 32 + k * 4; m.c[j] = c >> 16; m.c[j + 1] = c >> 8 & 255; m.c[j + 2] = c & 255; }); m.envoie = () => { gl.bindBuffer(gl.ARRAY_BUFFER, m.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.d); }; }
    gl.bindVertexArray(null); return m;
  };
  const V = { ville: maille(Q.t) }, tout = [V.ville], reperes = {};
  for (const n of ["lina", "linaH", "appelA", "appelB", "appelAH", "appelBH", "porte", "toitS", "mursS"]) tout.push(V[n] = maille(Q.pieces[n]));
  V.stores = Q.pieces.stores.map(s => { const m = maille(s); m.pos = s.pos; tout.push(m); return m; });
  const statiques = { arbre0: arbre(0), arbre1: arbre(1), arbre2: arbre(2), buisson: buisson(), lampadaire: lampadaire(), banc: banc(), parasol: parasol() };
  for (const k in statiques) { const l = Q.poses[k], m = maille(statiques[k], l.length); l.forEach((p, i) => { m.met(i, ...p.slice(0, 8)); m.teint(i, p[8], p[9]); }); m.envoie(); tout.push(m); }
  const modeles = { debout: ["debout", ""], deboutl: ["debout", "long"], marche: ["marche", ""], marchel: ["marche", "chignon"], assis: ["assis", ""], assisl: ["assis", "long"] }, foule = {}, places = [];
  for (const k in modeles) { const l = Q.gens.filter(g => g[11] === k); if (!l.length) continue; const m = foule[k] = maille(personne(...modeles[k]), l.length); tout.push(m); l.forEach((g, i) => { m.met(i, ...g.slice(0, 8)); m.teint(i, g[8], g[9], g[10]); places[Q.gens.indexOf(g)] = [m, i]; if (g[12]) reperes[g[12]] = [m, i, g]; }); m.envoie(); }

  // Ce qui bouge : voitures, métro, bateaux, mouettes, blocs chiffrés, points de trajet.
  const autos = []; { const B = [[boucle(0, 0, 30, 30, 4), 8, 1], [boucle(0, 0, 26, 26, 4), 7, -1], [boucle(0, -14, 58, 44, 4), 12, 1], [boucle(0, -14, 54, 40, 4), 11, -1]], c = [T.blanc, T.bleu, T.corail, T.miel, T.papier, T.sarcelle, T.azur, T.blanc]; for (const [f, n, s] of B) for (let i = 0; i < n; i++) autos.push({ f, s: f.L * i / n + (i * 37 % 9), v: 5 * s, bus: i % 6 === 3, c: i % 6 === 3 ? T.bleu : c[i * 5 % 8] }); }
  const lv = autos.filter(a => !a.bus), lb = autos.filter(a => a.bus); V.voiture = maille(voiture(0), lv.length); V.bus = maille(voiture(1), lb.length); lv.forEach((a, i) => V.voiture.teint(i, a.c)); lb.forEach((a, i) => V.bus.teint(i, a.c)); V.rame = maille(rame(), 8); V.voile = maille(bateau(0), 9); V.ferry = maille(bateau(1), 1); V.mouette = maille(mouette(), 9);
  for (let i = 0; i < 9; i++) V.voile.teint(i, [T.blanc, T.bleu, T.corail, T.blanc, T.sarcelle][i % 5]);
  const cube = new Tas(200); cube.avec(MAT.chiffre, null, () => cube.b(-.5, -.5, -.5, .5, .5, .5, 0xffffff, "XZHxzB", 1)); const NB = 90; V.bloc = maille(cube, NB); const point = new Tas(80); point.avec(MAT.ecran, [0, 0, 0, 1], () => point.boule(0, 0, 0, .5, 0xffffff, 8)); const NP = 260; V.point = maille(point, NP);
  const barre = new Tas(80); barre.partie = 13; barre.avec(MAT.ecran, [0, 0, 0, 1], () => barre.bb(-.5, -.5, -.5, .5, .5, .5, 0xffffff, .12)); V.barre = maille(barre, 60);
  tout.push(V.voiture, V.bus, V.rame, V.voile, V.ferry, V.mouette, V.bloc, V.barre); const sansOmbre = [V.point];
  // Le téléphone de la page porte une vraie ombre sur la ville.
  const dalle = new Tas(100); dalle.bb(-.5, -.5, -.02, .5, .5, .02, T.blanc, .01); V.tel = maille(dalle);

  const tex = (f) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); f(); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  const carte = tex(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, Q.N, Q.N, 0, gl.RGBA, gl.UNSIGNED_BYTE, Q.carte));
  const SO = mobile ? 1536 : 2048, texO = tex(() => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SO, SO)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); const fbO = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbO); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texO, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  const bulles = creeBulles(gl, tex);

  let W = 0, H = 0, cible = null;
  const taille = (w, h) => {
    if (w === W && h === H) return; W = toile.width = w; H = toile.height = h; if (cible) { cible.t.forEach(t => gl.deleteTexture(t)); cible.r.forEach(r => gl.deleteRenderbuffer(r)); cible.f.forEach(f => gl.deleteFramebuffer(f)); }
    const n = min(4, gl.getParameter(gl.MAX_SAMPLES)), rc = gl.createRenderbuffer(), rd = gl.createRenderbuffer(), fm = gl.createFramebuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rc); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.RGBA8, w, h); gl.bindRenderbuffer(gl.RENDERBUFFER, rd); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fm); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rc); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rd);
    const t = [], f = [fm], q = max(1, Math.round(h / 360)), a = w / q | 0, b = h / q | 0; for (const [x, y] of [[w, h], [a, b], [a, b]]) { const k = tex(() => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, x, y)), o = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, o); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, k, 0); t.push(k); f.push(o); } cible = { t, r: [rc, rd], f, a, b };
  };
  const dessine = (l, u) => { for (const m of l) { if (m.cache) continue; gl.uniformMatrix4fv(u.uM, false, m.M); gl.bindVertexArray(m.vao); if (m.nb) gl.drawElementsInstanced(gl.TRIANGLES, m.k, gl.UNSIGNED_INT, 0, m.nb); else { gl.vertexAttrib4f(4, 0, 0, 0, 1); gl.vertexAttrib4f(5, 0, 0, 0, 0); gl.drawElements(gl.TRIANGLES, m.k, gl.UNSIGNED_INT, 0); } } };
  const lampes = new Float32Array(48);
  // Une façade s'ouvre comme une vitre de voiture : elle recule, puis descend dans l'étage du dessous.
  const leve = (m, k) => { m.M = M4.pose(0, 34 * doux(0, 1, k) ** 1.6, 0); m.cache = k > .985; };
  const vitreBaisse = (k) => { const r = -.62 * doux(0, .22, k); return M4.pose(r, -3.24 * doux(.16, 1, k), r); };

  // La caméra d'abord : la page en a besoin pour choisir les fenêtres et accrocher ses étiquettes.
  function vise(e) {
    const F = e.foyer, L = lumiere(e.heure), cy = cos(e.yaw), sy = sin(e.yaw), cp = cos(e.pente), sp = sin(e.pente), f = [sy * cp, sp, cy * cp], d = [cy, 0, -sy], h = croix(f, d), fy = .23, dist = e.haut / 2 / Math.tan(fy / 2), oeil = F.map((v, i) => v + f[i] * dist);
    const VP = M4.mul(M4.persp(fy, W / H, max(4, dist - 260), dist + 330, e.dx, e.dy), M4.vue(d, h, f, oeil)); monde.VP = VP; monde.oeil = oeil; monde.base = { d, h, f }; monde.lum = L; return e.vue = { L, d, h, f, oeil, VP };
  }

  /* Une image : `e` décrit la caméra, l'heure et l'état des lieux. */
  function image(e) {
    const T0 = e.temps, F = e.foyer, { L, d, h, f, oeil, VP } = e.vue ?? vise(e);
    // Mouvements
    lv.forEach((a, i) => { const [x, z, r] = a.f(a.s + T0 * a.v); V.voiture.met(i, x, .02, z, 1, a.v > 0 ? r : r + PI, 0, 0, 0); }); V.voiture.envoie(); lb.forEach((a, i) => { const [x, z, r] = a.f(a.s + T0 * a.v); V.bus.met(i, x, .02, z, 1, a.v > 0 ? r : r + PI, 0, 0, 0); }); V.bus.envoie();
    for (let i = 0; i < 8; i++) { const s = (i > 3 ? 160 + T0 * 9 : T0 * 9) + (i % 4) * 8.55, [x, z, r] = Q.rail(s); V.rame.met(i, x, Q.yr + .16, z, 1, r, 0, 0, 0); } V.rame.envoie();
    for (const p of Q.promeneurs) { const [x, z, r] = p.f(p.s + T0 * p.v), [m, i] = places[p.i], g = Q.gens[p.i]; m.met(i, x, p.y, z, 1, p.v > 0 ? r : r + PI, g[5], .62, 0); }
    for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + T0 * .012, m = i > 5; V.voile.met(i, m ? [-27.4, 23, 59.4][i - 6] : cos(a) * 64 - 6, -.42 + sin(T0 * .9 + i) * .05, m ? [63, 65, 61][i - 6] : 73 + sin(a) * 8.5, m ? .8 : 1.05, m ? .05 : -a, 0, 0, 0); } V.voile.envoie(); V.ferry.met(0, 78 - (T0 * 1.6 + 26) % 156, -.36 + sin(T0 * .6) * .06, 81, 1, -PI / 2, 0, 0, 0); V.ferry.envoie();
    for (let i = 0; i < 9; i++) { const a = T0 * (.16 + i * .012) + i * 2.3, r = 9 + i * 2.2; V.mouette.met(i, -34 + i * 11 + cos(a) * r, 13 + i % 4 * 2.4 + sin(a * 2) * 1, 64 + sin(a) * r * .5, 1.1, -a, i * 2, 0, 0); } V.mouette.envoie();
    const S = e.scene; V.appelA.M = V.appelB.M = vitreBaisse(S.appel); V.lina.M = vitreBaisse(S.lina); leve(V.linaH, S.lina); leve(V.appelAH, S.appel); leve(V.appelBH, S.appel);
    V.porte.M = M4.pose(...Q.pieces.porte.pivot, -1.75 * doux(0, 1, S.porte)); V.toitS.M = M4.pose(0, 60 * doux(0, 1, S.serveur) ** 2, 0); V.toitS.cache = S.serveur > .98; V.mursS.M = M4.pose(0, -5.6 * doux(.1, 1, S.serveur), 0); V.mursS.cache = S.serveur > .99;
    V.stores.forEach((s, i) => { const k = doux(0, 1, S.store[i]); s.M = M4.pose(s.pos[0], s.pos[1] + 3.28 * (1 - k), s.pos[2]); s.M[5] = k; s.cache = k < .01; const p = reperes["id" + (i + 2)]; p[0].met(p[1], p[2][0], p[2][1], p[2][2] - 1.2 * doux(0, .5, S.store[i]), p[2][3], p[2][4] + doux(0, .4, S.store[i]) * PI, 0, 0, p[2][7]); });
    { const v = reperes.visite, a = doux(.55, 1, S.porte); v[0].met(v[1], v[2][0], v[2][1], v[2][2], v[2][3], melange(.55, 2.6, S.regard ?? 0) + a * .0, 0, 0, 4); }
    for (const k in foule) foule[k].envoie();
    [1, 2, 3, 4, 5, 6, 7, 8, 9].forEach(i => { const p = Q.lampes[i]; if (!p) return; lampes.set(p, i * 4); const nu = .35 + 1.5 * L.nuit; lampes[i * 4 + 3] = i === 4 ? (.2 + nu) * S.porte * 1.2 : i > 6 && i < 9 ? nu * (1 - S.store[i - 7]) : i === 9 ? 2.6 * S.serveur : i === 1 ? .55 + nu * .6 : nu; }); lampes[7] = lampes[7];
    // Blocs, points, barres
    let nb = 0, np = 0, na = 0; for (const b of e.blocs) if (nb < NB) V.bloc.met(nb++, b[0], b[1], b[2], b[3], b[4] ?? 0, 0, 0, b[5] ?? 0); while (nb < NB) V.bloc.met(nb++, 0, -99, 0, 0, 0, 0, 0, 0); V.bloc.envoie();
    for (const b of e.points) if (np < NP) { V.point.teint(np, b[4]); V.point.met(np++, b[0], b[1], b[2], b[3], 0, 0, 0, 0); } while (np < NP) V.point.met(np++, 0, -99, 0, 0, 0, 0, 0, 0); V.point.envoie();
    V.barre.nb = max(1, min(60, e.barres.length)); V.barre.cache = !e.barres.length; for (const b of e.barres) if (na < 60) { V.barre.teint(na, b[4]); V.barre.met(na++, b[0], b[1], b[2], b[3], b[5] ?? 0, b[6] ?? 1, b[7] ?? 1, 0); } V.barre.envoie();
    bulles.pose(e.bulles, e.haut / e.px);

    // Ombre portée
    const l = L.dir, r = min(150, e.haut * .62 * max(1, W / H * .8) + 16), ld = unite(croix([0, 1, 0], l)), lh = croix(l, ld), pas = 2 * r / SO, C = [F[0], F[1] * .5, F[2]], pd = Math.round((C[0] * ld[0] + C[1] * ld[1] + C[2] * ld[2]) / pas) * pas, ph = Math.round((C[0] * lh[0] + C[1] * lh[1] + C[2] * lh[2]) / pas) * pas, pl = C[0] * l[0] + C[1] * l[1] + C[2] * l[2], ce = [0, 1, 2].map(i => ld[i] * pd + lh[i] * ph + l[i] * pl), VO = M4.mul(M4.ortho(r, -230, 230), M4.vue(ld, lh, l, ce));
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, fbO); gl.viewport(0, 0, SO, SO); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(P.ombre.p); gl.uniformMatrix4fv(P.ombre.u.uVP, false, VO); gl.uniform1f(P.ombre.u.uT, T0); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3); dessine(tout, P.ombre.u);
    if (e.telPx) { const [x, y, w, h2, lw, lh] = e.telPx, s = versSol(e, x + w / 2, y + h2, lw, lh, .2), l2 = w * s.ech, H2 = h2 * s.ech; e.tel = { p: s.p.map((v, i) => v + h[i] * H2 / 2), l: l2, h: H2 }; }
    if (e.tel) { V.tel.M = new Float32Array([d[0] * e.tel.l, 0, d[2] * e.tel.l, 0, h[0] * e.tel.h, h[1] * e.tel.h, h[2] * e.tel.h, 0, f[0], f[1], f[2], 0, ...e.tel.p, 1]); dessine([V.tel], P.ombre.u); }
    bulles.dessine(P.bulle, VO, d, h, 1); gl.disable(gl.POLYGON_OFFSET_FILL);

    // Ville
    const u = P.ville.u; gl.bindFramebuffer(gl.FRAMEBUFFER, cible.f[0]); gl.viewport(0, 0, W, H); gl.clearColor(...L.fond, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.useProgram(P.ville.p); gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniformMatrix4fv(u.uVO, false, VO); gl.uniform1f(u.uTexel, 1 / SO); gl.uniform1f(u.uT, T0);
    gl.uniform3fv(u.uOeil, oeil); gl.uniform3fv(u.uL, l); gl.uniform3fv(u.uSoleil, L.soleil); gl.uniform3fv(u.uCiel, L.ciel); gl.uniform3fv(u.uSol, L.sol); gl.uniform3fv(u.uFond, L.fond); gl.uniform3fv(u.uFoyer, F); gl.uniform1f(u.uNuit, L.nuit); gl.uniform1f(u.uVeille, L.veille * (e.veille ?? 1)); gl.uniform2f(u.uBrume, e.haut * 1.15 + 26, e.haut * 1.6 + 120); gl.uniform2f(u.uNet, e.haut * .3 + 3, e.haut * .75 + 12); gl.uniform4fv(u.uLampes, lampes);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texO); gl.uniform1i(u.uOmbre, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, carte); gl.uniform1i(u.uCarte, 1); gl.activeTexture(gl.TEXTURE0); dessine(tout, u); dessine(sansOmbre, u); if (e.devant) gl.disable(gl.DEPTH_TEST); bulles.dessine(P.bulle, VP, d, h, 0); gl.enable(gl.DEPTH_TEST);

    // Mise au point douce, voile du côté du texte
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(null); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, cible.f[0]); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, cible.f[1]); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    gl.useProgram(P.flou.p); gl.uniform1i(P.flou.u.uS, 0); gl.viewport(0, 0, cible.a, cible.b); const ra = .62; for (const [de, vers, x, y] of [[0, 2, ra / cible.a, 0], [1, 3, 0, ra / cible.b]]) { gl.bindFramebuffer(gl.FRAMEBUFFER, cible.f[vers]); gl.bindTexture(gl.TEXTURE_2D, cible.t[de]); gl.uniform2f(P.flou.u.uD, x, y); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    const v = P.fin.u; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(P.fin.p); gl.uniform1i(v.uS, 0); gl.uniform1i(v.uB, 1); gl.uniform3fv(v.uFond, L.fond); gl.uniform3fv(v.uVoile, e.voile); gl.uniform1f(v.uNuit, L.nuit); gl.uniform1f(v.uVoileF, e.voileF ?? .985); gl.bindTexture(gl.TEXTURE_2D, cible.t[0]); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, cible.t[2]); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0);
  }
  // Point du monde vers pixels de la page, et retour vers le sol.
  const versPage = (p, w, h) => { const m = monde.VP, q = (r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r], k = q(3); return [(q(0) / k * .5 + .5) * w, (.5 - q(1) / k * .5) * h, k]; };
  const versSol = (e, x, y, w, h, y0) => { const { d, h: H2, f } = monde.base, t = Math.tan(.115), X = (x / w * 2 - 1 - e.dx) * t * w / h, Y = (1 - y / h * 2 - e.dy) * t, r = [0, 1, 2].map(i => d[i] * X + H2[i] * Y - f[i]), k = (y0 - monde.oeil[1]) / r[1]; return { p: monde.oeil.map((v, i) => v + r[i] * k), ech: k * 2 * t / h }; };
  const monde = { gl, Q, vise, image, taille, versPage, versSol, reperes, sommets: tout.reduce((s, m) => s + m.k * max(1, m.nb), 0) / 3 }; return monde;
}

/* ---------- 4. Bulles ---------- */
// Les bulles de l'app, dessinées une fois dans une planche, puis posées dans la ville face à nous.
const PAROLES = [["On mange à 20 h ?", 1, "18:04"], ["J'arrive !", 0, "08:14"], ["Tu as les clés ?", 0, "08:12"], ["Bien rentrée", 0, "23:12"], ["Je suis au café", 1, "08:15"], ["Le train a 5 min de retard", 0, "08:11"], ["Bonne nuit", 1, "23:20"], ["À demain", 0, "23:21"], ["Merci pour hier", 1, "08:16"], ["Tu descends ?", 0, "08:13"], ["Le code : 4817", 0, "08:15"], ["C'est noté", 1, "08:16"], ["photo", 0, "16:12"], ["protégé", 0, "16:14"], ["Numéro de téléphone", 2, "06 ·· ·· ·· ··"], ["Adresse e-mail", 2, "······@······"], ["Carnet d'adresses", 2, "Tous tes contacts"]];
function creeBulles(gl, tex) {
  const c = document.createElement("canvas"); c.width = 2048; c.height = 1024; const x = c.getContext("2d"), places = [];
  // Deux bulles à part : la photo « Prise à l'instant » et le message protégé.
  const special = (t, h) => {
    const ph = t === "photo", w = ph ? 330 : 400, H = ph ? 330 : 138, X = ph ? 1040 : 1380, Y = 6, pt = (s, f, c, a, b) => { x.font = f + "px Texte, system-ui, sans-serif"; x.fillStyle = c; x.fillText(s, a, b); };
    x.font = "500 27px Texte, system-ui, sans-serif"; const hw = x.measureText(h).width + 36; x.save(); x.translate(X, Y); x.beginPath(); x.roundRect(1, 1, w - 2, H - 2, [46, 46, 46, 13]); x.fillStyle = ph ? "#fff" : "#d5e2fb"; x.fill();
    if (ph) { x.save(); x.beginPath(); x.roundRect(9, 9, w - 18, 206, [38, 38, 12, 12]); x.clip(); const g = x.createLinearGradient(0, 0, 0, 215); g.addColorStop(0, "#5c6796"); g.addColorStop(.55, "#e9a98a"); g.addColorStop(.62, "#c98f86"); g.addColorStop(1, "#4d5a86"); x.fillStyle = g; x.fillRect(0, 0, w, 220); x.fillStyle = "#5a5f88"; x.beginPath(); x.moveTo(0, 132); x.bezierCurveTo(60, 70, 110, 118, 160, 96); x.bezierCurveTo(215, 66, 260, 112, 330, 88); x.lineTo(330, 140); x.lineTo(0, 140); x.fill(); x.fillStyle = "#28345c"; x.beginPath(); x.moveTo(0, 150); x.bezierCurveTo(70, 118, 150, 138, 330, 122); x.lineTo(330, 156); x.lineTo(0, 158); x.fill(); x.restore(); pt("Prise à l'instant", "600 28", "#14804a", 26, 252); }
    else { x.strokeStyle = "#1c4fc0"; x.lineWidth = 5; x.beginPath(); x.roundRect(30, 38, 34, 28, 7); x.moveTo(37, 38); x.arc(47, 32, 10, PI, 0); x.lineTo(57, 38); x.stroke(); pt("Message protégé", "600 36", "#10214a", 84, 64); }
    pt(h, "500 27", "#52658a", w - 26 - hw + 18, H - 35); x.restore(); places.push({ x: X, y: Y, w, h: H, hw, moi: 0 });
  };
  // Ce que l'on demande d'habitude : une étiquette de formulaire, sans contour qui se vide.
  const demande = (t, v) => { const X = 1040, Y = 350 + (places.length - 14) * 160, w = 460, H = 146; x.save(); x.translate(X, Y); x.beginPath(); x.roundRect(1, 1, w - 2, H - 2, 34); x.fillStyle = "#16224a"; x.fill(); x.font = "500 30px Texte, system-ui, sans-serif"; x.fillStyle = "#b9c8e6"; x.fillText(t, 32, 54); x.font = "600 40px Texte, system-ui, sans-serif"; x.fillStyle = "#fff"; x.fillText(v, 32, 108); x.restore(); places.push({ x: X, y: Y, w, h: H, hw: 0, moi: 0 }); };
  const trace = () => {
    x.clearRect(0, 0, 2048, 1024); places.length = 0; let X = 6, Y = 6;
    PAROLES.forEach(([t, moi, h]) => {
      if (moi === 2) return demande(t, h);
      if (t === "photo" || t === "protégé") return special(t, h);
      x.font = "500 38px Texte, system-ui, sans-serif"; const tw = x.measureText(t).width; x.font = "500 27px Texte, system-ui, sans-serif"; const hw = x.measureText(h).width + (moi ? 78 : 36), w = Math.ceil(max(tw + 60, hw + 70)), H = 138; if (X + w > 1018) { X = 6; Y += H + 8; }
      x.save(); x.translate(X, Y); const R = 46, r = 13; x.beginPath(); x.roundRect(1, 1, w - 2, H - 2, moi ? [R, R, r, R] : [R, R, R, r]); if (moi) { const g = x.createLinearGradient(0, 0, w * .6, H); g.addColorStop(0, "#2367d6"); g.addColorStop(1, "#1b48b6"); x.fillStyle = g; } else x.fillStyle = "#fff"; x.fill();
      x.fillStyle = moi ? "#fff" : "#10214a"; x.font = "500 38px Texte, system-ui, sans-serif"; x.fillText(t, 30, 58); x.font = "500 27px Texte, system-ui, sans-serif"; x.fillStyle = moi ? "#ffffffe0" : "#52658a"; x.fillText(h, w - 26 - hw + 18, H - 24 - 11); if (moi) { x.strokeStyle = "#8fd0ff"; x.lineWidth = 4.2; x.lineCap = x.lineJoin = "round"; x.translate(w - 26 - 56, H - 24 - 31); x.scale(2.1, 2.1); x.lineWidth = 2; x.stroke(new Path2D("m1.2 6.4 3.4 3.4 6.6-7.4M9 9.500l.4.3L17 2.4")); } x.restore();
      places.push({ x: X, y: Y, w, h: H, hw, moi }); X += w + 8;
    });
  };
  trace(); const t = tex(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c)); const charge = () => { trace(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.generateMipmap(gl.TEXTURE_2D); }; charge(); document.fonts?.load("500 38px Texte").then(charge);
  const N = 30, d = new Float32Array(N * 16), vao = gl.createVertexArray(), b = gl.createBuffer(), q = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, q); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(4 + i); gl.vertexAttribPointer(4 + i, 4, gl.FLOAT, false, 64, i * 16); gl.vertexAttribDivisor(4 + i, 1); } gl.bindVertexArray(null); let n = 0;
  return {
    // Une bulle : position, échelle, numéro, vidé (0 à 1), effacé (0 à 1), opacité. `u` = unités du monde par pixel.
    pose(l, u) { n = 0; for (const e of l) { if (n >= N) break; const p = places[e.k % places.length]; d.set([...e.p, e.e, p.w * u * .4, p.h * u * .4, e.o, -.0, p.x, p.y, p.w, p.h, e.v, e.f, p.hw, p.moi], n++ * 16); } gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d); },
    dessine(P, VP, D, H, ombre) { if (!n) return; gl.useProgram(P.p); gl.uniformMatrix4fv(P.u.uVP, false, VP); gl.uniform3fv(P.u.uDr, D); gl.uniform3fv(P.u.uHa, H); gl.uniform1f(P.u.uOmb, ombre); gl.activeTexture(gl.TEXTURE0); if (ombre) gl.bindTexture(gl.TEXTURE_2D, t); else { gl.bindTexture(gl.TEXTURE_2D, t); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA); } gl.uniform1i(P.u.uS, 0); gl.bindVertexArray(vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); gl.disable(gl.BLEND); }
  };
}

/* ---------- 5. La visite ---------- */
const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
let calme = matchMedia("(prefers-reduced-motion:reduce)").matches; const racine = document.documentElement, etroit = matchMedia("(max-width:760px)");
const etat = { photo: -99, prot: -99, tout: 0, toutA: -99, bloc: -99 };

/* Un plan par lieu : où regarde la caméra, à quelle heure, et dans quel cadre.
   dx, dy = décalage du point regardé. */
const PLANS = {
  accueil: { h: 8.3, large: { foyer: [-8, 4, 24], yaw: .8, pente: .56, haut: 124, dx: .2, dy: -.3 }, haut: { foyer: [-6, 4, 30], yaw: .8, pente: .62, haut: 128, dx: .04, dy: -.3 } },
  gare: { h: 8.8, large: { foyer: [16.4, 3.4, 39.6], yaw: .5, pente: .3, haut: 14, dx: .64, dy: -.16 }, haut: { foyer: [16.4, 3.4, 39.6], yaw: .5, pente: .32, haut: 21, dx: 0, dy: .14 } },
  secu: { h: 9.6, large: { foyer: [70.6, 1, -12.6], yaw: 1, pente: .68, haut: 31, dx: -.05, dy: -.36 }, haut: { foyer: [70, 1, -11], yaw: 1, pente: .7, haut: 42, dx: 0, dy: .06 } },
  code: { h: 10.4, large: { foyer: [70.5, 1, -14], yaw: .72, pente: .5, haut: 24, dx: -.45, dy: -.1 }, haut: { foyer: [70, 1, -12], yaw: .72, pente: .56, haut: 34, dx: 0, dy: .1 } },
  ecrire: { h: 11.6, large: { foyer: [-38.6, 11.4, 46.6], yaw: .8, pente: .56, haut: 16.5, dx: -.62, dy: .02 }, haut: { foyer: [-38.6, 11.4, 46.6], yaw: .8, pente: .6, haut: 24, dx: .12, dy: -.2 } },
  famille: { h: 12.8, large: { foyer: [-12.6, 11.2, 43.6], yaw: .62, pente: .62, haut: 15, dx: -.07, dy: -.04 }, haut: { foyer: [-12.6, 11.2, 43.6], yaw: .62, pente: .66, haut: 23, dx: 0, dy: .16 } },
  appel: { h: 16.2, large: { foyer: [0, 12, 19], yaw: .2, pente: .42, haut: 27, dx: -.44, dy: -.46 }, haut: { foyer: [0, 12, 19], yaw: .2, pente: .46, haut: 46, dx: .02, dy: .1 } },
  porte: { h: 18.2, large: { foyer: [16, 6, 28], yaw: .52, pente: .5, haut: 74, dx: .22, dy: -.04 }, haut: { foyer: [14, 6, 8], yaw: .52, pente: .54, haut: 92, dx: .3, dy: -.2 } },
  ids: { h: 19.75, large: { foyer: [70, 8.6, 23], yaw: .26, pente: .3, haut: 19, dx: -.02, dy: -.12 }, haut: { foyer: [70, 8.6, 23], yaw: .24, pente: .32, haut: 34, dx: 0, dy: .16 } },
  etapes: { h: 21.9, large: { foyer: [73, 5, 47], yaw: .5, pente: .3, haut: 30, dx: .5, dy: -.2 }, haut: { foyer: [73, 5, 47], yaw: .55, pente: .34, haut: 40, dx: -.35, dy: -.2 } },
  nuit: { h: 23.3, large: { foyer: [2, 4, 14], yaw: .92, pente: .56, haut: 124, dx: .2, dy: -.24 }, haut: { foyer: [4, 4, 26], yaw: .9, pente: .62, haut: 150, dx: 0, dy: -.46 } }
};

// Un champ qui se brise : ses morceaux partent chacun de leur côté, au rythme du défilement.
function brise(el, f) {
  if (!el.parts) { const c = el.innerHTML; el.parts = []; el.textContent = ""; for (let j = 0; j < 3; j++) for (let i = 0; i < 9; i++) { const m = document.createElement("div"); m.className = "eclat"; m.innerHTML = c; m.style.clipPath = `inset(${j * 33.33}% ${100 - (i + 1) * 11.12}% ${100 - (j + 1) * 33.34}% ${i * 11.11}%)`; m.r = [(i * 7 + j * 5) % 11 / 11, (i * 3 + j * 8) % 7 / 7]; el.append(m); el.parts.push(m); } }
  for (const m of el.parts) { const d = borne((f - m.r[0] * .6) / .4); m.style.transform = d ? `translate3d(${((m.r[1] - .4) * 90 * d).toFixed(1)}px,${(d * d * 170 - d * 34).toFixed(1)}px,0) rotate(${((m.r[1] - .5) * 90 * d).toFixed(1)}deg)` : ""; m.style.opacity = 1 - d * d; }
  el.style.setProperty("--casse", f);
}

function visite(monde) {
  const Q = monde.Q, chapitres = $$(".ch").map(el => ({ el, plan: $(".plan", el), nom: el.dataset.ch, mots: $$(".mots,.registre", el), prises: $$(".prise", el) }));
  racine.classList.add("vive");
  // Un seul téléphone voyage : il prend tour à tour l'écran et la place prévus dans chaque section.
  const porteur = $("#porteur"), tel = document.createElement("div"), second = document.createElement("div"); tel.className = second.className = "tel"; tel.innerHTML = `<div class="cadre">${BARRE}</div><div class="reflet"></div>`; second.innerHTML = `<div class="cadre">${BARRE}</div><div class="reflet"></div>`; porteur.append(second, tel);
  const cadre = $(".cadre", tel), ecrans = {}; $$(".scr").forEach(s => { const n = s.dataset.nom; ecrans[n] = s; (n === "appareil" ? $(".cadre", second) : cadre).append(s); }); $$(".ancre").forEach(a => $("#ancres").append(a)); second.setAttribute("aria-hidden", "true");
  const ancres = {}; $$(".ancre").forEach(a => ancres[a.dataset.ancre] = { el: a, l: 0 }); const etats = [$(".etat", tel), $(".etat", second)], bloc = $(".final");

  let semis = null, W = 0, H = 0, bornes = [], echelle = 1, faq = [0, 0], fin = 0;
  // L'étendue réelle du texte, en parts d'écran : le décor s'efface juste ce qu'il faut derrière lui.
  const etendue = (c) => { const r = { g: 0, d: 0, b: 0 }, P = c.plan.getBoundingClientRect(), g = parseFloat(getComputedStyle(c.mots[0]).getPropertyValue("--g")) || 0; for (const n of $$("h1,h2,p,li,legend,#etapes span,#etapes b", c.mots[0])) { const z = document.createRange(); z.selectNodeContents(n); for (const q of z.getClientRects()) { r.g = max(r.g, (q.right - P.left - g + 14) / W); r.d = max(r.d, 1 - (q.left - P.left - g - 14) / W); r.b = max(r.b, (q.bottom - P.top + 8) / H); } } return r; };
  const voile = (c) => port() === "haut" ? [-1, 2, c.txt.b] : c.nom === "ecrire" || c.nom === "famille" ? [1 - c.txt.d, 2, c.txt.b] : c.nom === "secu" ? [1 - c.txt.d, 2, c.txt.b] : [-1, c.txt.g, c.txt.b];
  const port = () => etroit.matches || W < H * .9 ? "haut" : "large";
  const mesure = () => {
    semis = null; W = innerWidth; H = $(".plan").offsetHeight; const y0 = scrollY; echelle = min(devicePixelRatio || 1, etroit.matches ? 2 : 1.75);
    bornes = chapitres.map(c => { const t = c.el.getBoundingClientRect().top + y0; c.a = t; c.b = t + c.el.offsetHeight - H; c.pos = c.prises.map(p => { const z = parseFloat(getComputedStyle(p).getPropertyValue("--z")) || .8; return getComputedStyle(p).display === "none" ? (p.classList.contains("seconde") ? null : etroit.matches ? { x: W * .2, y: H + 60, z: .5 } : { x: W + 60, y: H * .15, z: .7 }) : { x: p.offsetLeft, y: p.offsetTop, z }; }); c.txt = etendue(c); c.bas = max(...$$("*", c.mots[0]).map(n => n.getBoundingClientRect().bottom)) - c.plan.getBoundingClientRect().top; return [c.a, c.b]; });
    for (const a of Object.values(ancres)) a.l = a.el.offsetWidth; const r = $(".faq").getBoundingClientRect(); faq = [r.top + y0, r.bottom + y0]; fin = $(".pieds").getBoundingClientRect().top + y0; taille();
  };
  const taille = () => { const px = min(1, Math.sqrt((etroit.matches ? 1.7e6 : 3.2e6) / (innerWidth * echelle * innerHeight * echelle))); monde.taille(Math.round(W * echelle * px), Math.round(toile.clientHeight * echelle * px)); };
  const toile = monde.gl.canvas; addEventListener("resize", mesure); document.fonts?.ready.then(mesure); mesure();

  // Au clavier : aller sur un élément d'un lieu y emmène la caméra.
  for (const c of chapitres) c.el.addEventListener("focusin", (e) => { if (e.target.matches(":focus-visible") && (scrollY < c.a - 4 || scrollY > c.b + 4)) scrollTo({ top: c.a + (c.b - c.a) * .35, behavior: "smooth" }); });

  // Où en est-on ? Un chapitre, ou le trajet entre deux.
  const situe = (y) => { let i = 0; while (i < bornes.length - 1 && y >= bornes[i + 1][0]) i++; const [, b] = bornes[i]; if (i === bornes.length - 1 || y <= b) return { i, t: 0, p: borne((y - bornes[i][0]) / max(1, b - bornes[i][0])) }; const n = bornes[i + 1][0]; return { i, t: borne((y - b) / (n - b)), p: 1 }; };
  const vise = { x: 0, y: 0, vx: 0, vy: 0 }; addEventListener("pointermove", e => { if (e.pointerType === "mouse") { vise.x = e.clientX / W * 2 - 1; vise.y = e.clientY / H * 2 - 1; } }, { passive: true });
  const scene = { lina: 0, appel: 0, porte: 0, serveur: 0, store: [0, 0] };
  const lisse = (a, b, t) => t * t * t * (t * (t * 6 - 15) + 10) * (b - a) + a;

  const RT = Q.pieces.tapis, seg = RT.pts.slice(1).map((p, i) => [RT.pts[i], p, hypot(p[0] - RT.pts[i][0], p[1] - RT.pts[i][1])]), LT = seg.reduce((s, x) => s + x[2], 0);
  const basses = Q.fenetres.filter(f => f[1] > 3.4 && f[1] < 34);
  const surTapis = (s) => { for (const [a, b, l] of seg) { if (s <= l) return [melange(a[0], b[0], s / l), RT.y + .42, melange(a[1], b[1], s / l)]; s -= l; } return [...RT.pts.at(-1)].flatMap((v, i) => i ? [RT.y + .42, v] : [v]); };
  const hautes = Q.fenetres.filter(f => f[1] > 7 && f[1] < 30 && f[0] + f[2] > -34 && f[2] > -30), hasFen = (g) => hautes[floor(abs(sin(g * 91.7 + 3.1) * 43758.5) % 1 * hautes.length)];
  // Les bulles de « Tout effacer » : des fenêtres visibles, écartées les unes des autres, hors du texte et du téléphone.
  const seme = () => {
    const large = port() === "large", K = PLANS.porte[large ? "large" : "haut"], c = chapitres.find(x => x.nom === "porte"), t = c.pos[0], ex = large ? 78 : 56, ey = large ? 34 : 27, l = [];
    monde.vise({ ...K, heure: 18, haut: K.haut * (large ? max(1, 1.5 / (W / H)) : max(1, .46 / (W / H))), dy: K.dy - (!large && H < 720 ? .13 : 0) });
    for (let i = 0; i < 2500 && l.length < (large ? 24 : 12); i++) { const w = basses[floor(abs(sin(i * 91.7 + 4.3) * 43758.5) % 1 * basses.length)], p = [w[0] + w[3] * .8, w[1] + .7, w[2] + w[4] * .8], q = monde.versPage(p, W, H), [a, b] = q; if (a < ex + 14 || a > W - ex - 14 || b < 96 + ey || b > H - ey - 8 || a > t.x - ex && a < t.x + 412 * t.z + ex && b > t.y - ey && b < t.y + 866 * t.z + ey || (large ? a < c.txt.g * W + ex && b < c.bas + ey + 20 : b < c.bas + ey + 44) || l.some(o => abs(o.a - a) < ex * 2.15 && abs(o.b - b) < ey * 2.3)) continue; l.push({ p, a, b, k: [0, 1, 2, 4, 5, 8, 9, 11, 12, 6][l.length % 10], v: .15 + .6 * (i * .37 % 1) }); }
    const m = [t.x + 206 * t.z, t.y + 650 * t.z]; return l.sort((x, y) => hypot(x.a - m[0], x.b - m[1]) - hypot(y.a - m[0], y.b - m[1]));
  };
  const cachees = new Map(), pris = [];
  // Deux fenêtres visibles, assez loin l'une de l'autre, hors du téléphone et du titre.
  const trajet = (i, c, zone, ecart) => { const k = i * 1000 + c; if (cachees.has(k)) return cachees.get(k); let r = null; for (let e = 0; e < 160 && !r; e++) { const a = hasFen(k * 1.37 + e * 7.1), b = hasFen(k * 2.11 + e * 5.3 + 9), p = monde.versPage(a, W, H), q = monde.versPage(b, W, H); if (zone(p) && zone(q) && !pris.some((o, j) => o && j !== i && o.some(z => [p, q].some(k2 => abs(z[0] - k2[0]) < ecart * 1.15 && abs(z[1] - k2[1]) < ecart * .5))) && hypot(p[0] - q[0], p[1] - q[1]) > min(W, H) * .22 && hypot(p[0] - q[0], p[1] - q[1]) < min(W, H) * .6) r = { a, b, p, q }; } if (cachees.size > 80) cachees.clear(); cachees.set(k, r); pris[i] = r && [r.p, r.q]; return r; };
  const arc = (a, b, u, f) => { const l = hypot(b[0] - a[0], b[2] - a[2]); return [melange(a[0], b[0], u), melange(a[1], b[1], u) + f * l * 4 * u * (1 - u), melange(a[2], b[2], u)]; };

  let avant = 0, lent = 0, nbi = 0, dernier = -1;
  function image(ms) {
    requestAnimationFrame(image); if (document.hidden) { avant = ms; return; }
    const y = scrollY, dt = min(.1, (ms - avant) / 1000 || .016); 
    const couvert = y > faq[0] + 60 && y + innerHeight < faq[1] - 60 || y > fin; porteur.style.visibility = couvert ? "hidden" : ""; if (couvert) { avant = ms; return; }
    // Résolution adaptée si la machine peine.
    if (++nbi > 20 && ms - avant < 200) { lent = lent * .95 + (ms - avant) * .05; if (lent > 24 && nbi > 90 && echelle > .8 && !navigator.webdriver) { echelle *= .82; nbi = 21; lent = 0; taille(); } } avant = ms;
    const T0 = ms / 1000, { i, t, p } = situe(y), A = chapitres[i], B = chapitres[min(i + 1, chapitres.length - 1)], u = lisse(0, 1, t), forme = port(), KA = PLANS[A.nom], KB = PLANS[B.nom], a = KA[forme], b = KB[forme], actif = t < .5 ? A.nom : B.nom, sous = (n) => A.nom === n ? 1 - u : B.nom === n ? u : 0;
    vise.vx += (vise.x - vise.vx) * min(1, dt * 4); vise.vy += (vise.y - vise.vy) * min(1, dt * 4);
    const m = (k) => melange(a[k], b[k], u), mv = (k) => a[k].map((v, j) => melange(v, b[k][j], u)), saut = hypot(a.foyer[0] - b.foyer[0], a.foyer[2] - b.foyer[2]), cloche = sin(u * PI) ** 2, heure = melange(KA.h, KB.h, u), format = forme === "large" ? max(1, 1.5 / (W / H)) : max(1, .46 / (W / H));
    const e = { temps: T0, heure, foyer: mv("foyer"), yaw: m("yaw") + vise.vx * .035 + sin(T0 * .16) * .008, pente: m("pente") - vise.vy * .02 + cloche * .1, haut: (Math.exp(melange(Math.log(a.haut), Math.log(b.haut), u)) + cloche * min(30, saut * .55) * (min(a.haut, b.haut) < 60 ? 1 : .3)) * format, dx: m("dx"), dy: m("dy"), px: H, voile: voile(A).map((v, j) => melange(v, voile(B)[j], u) - (j === 2 ? cloche * .5 : 0)), scene, blocs: [], points: [], barres: [], bulles: [], veille: 1 };
    if (forme === "haut" && H < 720) { e.dy -= .13; }
    monde.vise(e);
    // État des lieux
    const ouvre = (n) => A.nom === n ? 1 - doux(.12, .5, t) : B.nom === n ? doux(.42, .88, t) : 0;
    scene.lina = ouvre("ecrire"); scene.appel = ouvre("appel"); scene.serveur = A.nom === "secu" && B.nom === "code" ? 1 : max(ouvre("secu"), ouvre("code")); const jet = actif === "ids" ? (A.nom === "ids" ? p : 0) : A.nom === "ids" || i > chapitres.findIndex(c => c.nom === "ids") ? 1 : 0; scene.store = [doux(.3, .55, jet), doux(.6, .85, jet)];

    // Messages qui voyagent d'une fenêtre à l'autre
    const large = max(sous("accueil"), sous("nuit")), rt = tel.getBoundingClientRect();
    if (sous("accueil") > .5 || sous("nuit") > .5) e.devant = 1; // les bulles passent devant les toits
    if (large > .02 || cloche > .3) {
      const nuitee = A.nom === "nuit", n = forme === "large" ? 6 : 4, zone = (q) => forme === "haut" ? q[0] > W * .15 && q[0] < W * .85 && q[1] > rt.top - H * .06 && q[1] < H * .9 && !(q[0] > rt.left - 12 && q[0] < rt.right + 12 && q[1] > rt.top - 12) : q[0] > W * (forme === "large" ? .05 : .16) && q[0] < W * (forme === "large" ? .94 : .84) && q[1] > H * (forme === "large" ? .3 : .42) && q[1] < H * .93 && !(q[0] > rt.left - 90 && q[0] < rt.right + 70 && q[1] > rt.top - 40) && !(q[0] < W * .47 && q[1] < H * (forme === "large" ? .62 : .44));
      for (let s = 0; s < n; s++) { const D = 11, ph = (T0 + s * D / n) / D, c = floor(ph), f = ph - c, w = trajet(s, c + (nuitee ? 500 : 0), zone, forme === "large" ? 165 : 120); if (!w || (nuitee && s / n > 1.15 - p * 1.3)) continue;
        const av = lisse(0, 1, borne((f - .1) / .42)), P = arc(w.a, w.b, av, .32), pop = doux(0, .06, f) * (1 + .14 * sin(borne(f / .1) * PI)), eff = doux(.9, .985, f); P[1] += e.haut * .012; const k = nuitee ? [3, 6, 7, 4, 8, 6, 3][s] : [1, 0, 2, 4, 5, 8, 11][(s + c) % 7];
        e.bulles.push({ p: P, e: pop * (forme === "large" ? 1.18 : .86), k, v: doux(.5, .9, f), f: eff, o: large > .02 ? large : cloche * .8 }); for (let j = 1; j < 20; j++) { const uj = j / 20; if (uj < av && eff < .5) { const q = arc(w.a, w.b, uj, .32); e.points.push([...q, e.haut * .0036, nuitee ? 0x8fb4ff : T.bleu]); } } }
      if (nuitee) e.veille = 1 - .72 * doux(.1, .95, p);
    } if (A.nom === "nuit" && large) e.veille = 1 - .72 * doux(.1, .95, p);
    // La gare : le numéro, l'e-mail et le carnet d'adresses tombent en miettes, il reste un nom
    const vg = sous("gare"); if (vg > .25) { const g0 = monde.reperes.gare[2], ca = cos(e.yaw), sa = sin(e.yaw), q = A.nom === "gare" ? p * (t ? 1 : 1) : 0, app = doux(.3, .85, vg), L3 = forme === "large" ? [[-1.5, 4.2], [1.3, 5.6], [2.3, 2.9]] : [[-3.1, 3.2], [2.6, 4.4], [2.9, 2.2]];
      etat.miette = [0, 1, 2].map(j => doux(.04 + j * .24, .36 + j * .24, A.nom === "gare" ? p : 0)); L3.forEach(([h, v], j) => { const f = etat.miette[j], P = [g0[0] + ca * h, g0[1] + v + sin(T0 * 1.1 + j * 2) * .07, g0[2] - sa * h]; if (f < 1) e.bulles.push({ p: P, e: app * (forme === "large" ? 1.12 : .74), k: 14 + j, v: 0, f, o: 1 });
        if (f > 0 && f < 1) for (let m = 0; m < 26; m++) { const r1 = abs(sin(m * 12.9 + j * 7.7)) * 43758.5 % 1, r2 = abs(sin(m * 78.2 + j * 3.1)) * 24634.6 % 1, d = borne((f - r1 * .7) / .5); if (d <= 0 || d >= 1) continue; const x = (r1 - .5) * 3.4 + d * (r2 - .3) * 2.2, y2 = r2 * 1 + d * 1.1 - d * d * 4.2; e.points.push([P[0] + ca * x, P[1] + y2, P[2] - sa * x, .1 * (1 - d) + .03, m % 3 ? 0x16224a : T.bleu]); } }); }
    // Chez Lina : le message part de son téléphone vers le tien
    if (scene.lina > .6 && Q.pieces.lina) { const L = monde.reperes.lina[2], o = [L[0], L[1] + 1.6, L[2]], q = monde.versSol(e, rt.left + (forme === "large" ? 0 : rt.width / 2), rt.top + rt.height * .4, W, H, L[1] + 1), f = (T0 / 7) % 1, av = lisse(0, 1, borne((f - .18) / .4)), g = [q.p[0], q.p[1], q.p[2]]; for (let j = 1; j < 12; j++) if (j / 12 < av && f < .86) e.points.push([...arc(o, g, j / 12, .16), .07, T.bleu]); e.bulles.push({ p: arc(o, g, av * .94, .16).map((v, j) => j === 1 ? v + .35 : v), e: doux(0, .08, f) * .9, k: 10, v: doux(.2, .8, f), f: doux(.8, .9, f), o: 1 }); }
    // La photo, puis le message protégé, vont d'une fenêtre à l'autre
    if (scene.appel > .4) { const { a: P, b: R2 } = Q.pieces.appel, haut = (p) => [p[0], p[1] + 1.4, p[2]]; for (const [t0, k] of [[etat.photo, 12], [etat.prot, 13]]) { const f = (T0 - t0) / 2.1; if (f < 0 || f > 1.35) continue; const av = lisse(0, 1, borne(f)), o = haut(R2), g = haut(P); for (let j = 1; j < 22; j++) if (j / 22 < av) e.points.push([...arc(o, g, j / 22, .22), .11 * (1 - doux(1.1, 1.3, f)), k === 12 ? 0x2f9e66 : T.bleu]); e.bulles.push({ p: arc(o, g, av, .22), e: doux(0, .1, f) * (forme === "large" ? 1.05 : .8), k, v: .15 * f, f: doux(1.12, 1.33, f), o: 1 }); } }
    // « Tout effacer » : une bulle par fenêtre, et toutes s'éteignent, la plus proche d'abord
    const vt = sous("porte"); if (vt > .3) { e.devant = 1; semis ??= seme(); if (etat.toutA < 0) etat.toutA = T0; semis.forEach((b2, j) => { const pop = etat.tout === 2 ? 1 : doux(.35, .8, vt) * doux(j * .035, j * .035 + .3, T0 - etat.toutA), f = etat.tout === 2 ? doux(j * .07, j * .07 + .34, T0 - etat.toutA) : 0; if (f < 1 && pop > 0) e.bulles.push({ p: b2.p, e: pop * (forme === "large" ? 1 : .78), k: b2.k, v: b2.v, f, o: 1 }); }); if (etat.tout === 2) e.veille = 1; } else if (vt === 0) etat.toutA = -99;
    // Le serveur : des blocs tous pareils
    if (scene.serveur > .3) { const v = 1.7, pas = 2.45, n = floor(LT / pas), d = (T0 * v) % pas, tr = 7.5; for (let j = 0; j < n; j++) { const s = d + j * pas; e.blocs.push([...surTapis(s), .82 * doux(0, .5, s) * (1 - doux(LT - .6, LT, s)), 0, 1 + (floor(T0 * v / pas) - j & 15)]); }
      const lire = sous("secu") > .6, E0 = Q.pieces.serveur.entree, S0 = Q.pieces.serveur.sortie, sol = (x, y2, h) => monde.versSol(e, x, y2, W, H, h).p, maisons = forme === "large" ? [sol(rt.right + 86, rt.top + rt.height * .52, 5), sol(rt.right + 74, rt.top + rt.height * .8, 5)] : [sol(W * .2, min(rt.top - 34, H * .5), 5), sol(W * .8, min(rt.top - 70, H * .46), 5)], dehors = forme === "large" ? [sol(W * .565, H * .92, 2), sol(W * .46, H * .96, 2)] : [sol(W * .875, H * .75, 2), sol(W * .1, H * .82, 2)]; for (let j = 0; j < 2; j++) { const f = (T0 / tr + j * .5) % 1, g = (T0 / tr + j * .5 + .25) % 1, m0 = maisons[j], q = arc(m0, [E0[0], E0[1] + .4, E0[2]], lisse(0, 1, borne((f - .22) / .7)), .22); if (f < .3 && lire) e.bulles.push({ p: [m0[0], m0[1] + .6, m0[2]], e: doux(0, .05, f) * (1 - doux(.2, .28, f)), k: j ? 8 : 2, v: 0, f: 0, o: 1 }); e.blocs.push([...q, .82 * doux(.22, .3, f) * (1 - doux(.95, 1, f)), T0, 5 + j]); const w = arc([S0[0], S0[1] + .4, S0[2]], dehors[j], lisse(0, 1, borne(g / .72)), .22); e.blocs.push([...w, .82 * doux(0, .06, g) * (1 - doux(.7, .78, g)), T0, 9 + j]); if (g > .72 && lire) e.bulles.push({ p: [dehors[j][0], dehors[j][1] + .6, dehors[j][2]], e: doux(.74, .8, g), k: j ? 11 : 1, v: 0, f: doux(.93, .99, g), o: 1 }); }
      const f = (T0 - etat.bloc) / 2.2; if (f > 0 && f < 1) { const q = monde.versSol(e, rt.right, rt.top + rt.height * .5, W, H, 3).p; e.blocs.push([...arc(q, [E0[0], E0[1] + .4, E0[2]], lisse(0, 1, f), .3), 1.05 * doux(0, .12, f) * (1 - doux(.94, 1, f)), T0 * 2, 14]); } }

    // Le téléphone
    const PA = A.pos[0], PB = B.pos[0], glisse = i === chapitres.length - 2 ? 0 : 1, ut = glisse ? lisse(0, 1, borne((t - .08) / .84)) : t < .5 ? 0 : 1; let px = melange(PA.x, PB.x, ut), py = melange(PA.y, PB.y, ut), pz = melange(PA.z, PB.z, ut); if (!glisse) py += t < .5 ? min(0, A.b - y) : max(0, B.a - y); if (i === chapitres.length - 1 && y > A.b) py -= y - A.b;
    if (etroit.matches) py += (etat.q || 0) * sous("secu") * H;
    py += sin(ut * PI) * -14 * glisse; const pen = sin(ut * PI) * (PB.x - PA.x) / W * -34 * glisse; tel.style.transform = `translate3d(${px + 206 * pz - 206}px,${py + 433 * pz - 433}px,0) scale(${pz}) rotateY(${(pen + vise.vx * 2.4).toFixed(3)}deg) rotateX(${(-vise.vy * 1.6).toFixed(3)}deg)`; tel.style.setProperty("--ombre", 1);
    e.telPx = [px, py, 412 * pz, 866 * pz, W, H];
    const deux = chapitres.find(c => c.nom === "appel"), PS = deux.pos[1], kv = PS ? doux(.5, 1, sous("appel")) : 0; second.style.visibility = kv > .01 ? "" : "hidden"; if (kv > .01) { const x = melange(px + 40, PS.x, kv), y2 = melange(py + 60, PS.y, kv), z = PS.z * melange(.86, 1, kv); second.style.transform = `translate3d(${x + 206 * z - 206}px,${y2 + 433 * z - 433}px,0) scale(${z}) rotateY(${((1 - kv) * -20 + vise.vx * 2.4).toFixed(2)}deg)`; }
    // L'écran : le suivant pousse le précédent, comme dans l'app
    const ea = A.prises[0].dataset.ecran, eb = B.prises[0].dataset.ecran, ue = glisse ? lisse(0, 1, borne((t - .2) / .6)) : t < .5 ? 0 : 1; for (const n in ecrans) { if (n === "appareil") continue; const s = ecrans[n], est = n === ea || n === eb; s.style.visibility = est && !(n === ea && n !== eb && ue >= 1) && !(n === eb && n !== ea && ue <= 0) ? "" : "hidden"; s.inert = n !== (ue < .5 ? ea : eb); s.style.transform = ea === eb ? "" : n === ea ? `translate3d(${-ue * 30}%,0,0)` : `translate3d(${(1 - ue) * 100}%,0,0)`; s.style.zIndex = n === eb ? 2 : 1; s.style.filter = ea !== eb && n === ea && ue > 0 ? `brightness(${1 - ue * .25})` : ""; }
    if (etat.miette) { const g = ecrans.gare; $$("[data-champ]", g).forEach((x, j) => { if (x.f !== etat.miette[j]) { x.f = etat.miette[j]; brise(x, x.f); } }); g.classList.toggle("nu", etat.miette[2] > .8); }
    const ei = ecrans.ids, k1 = doux(.42, .56, jet), k2 = doux(.72, .86, jet); $(".j1", ei).style.setProperty("--sort", k1); $(".j2", ei).style.setProperty("--sort", k2); $(".j1", ei).style.setProperty("--fin", doux(0, .4, jet)); $(".j2", ei).style.setProperty("--fin", doux(.2, .7, jet)); $(".hauteids", ei).style.setProperty("--libre", k1);
    if (actif === "nuit") { const l = $$(".b", ecrans.nuit), n = A.nom === "nuit" ? borne((p - .08) / .8) * (l.length + .2) : 0; l.forEach((x, j) => { x.classList.toggle("part", n > j + .6); $("rect", x).style.setProperty("--vide", -min(1, max(.1, .55 - j * .08 + (n - j) * .75))); }); }
    if (A.nom === "secu" && etroit.matches) { const q = lisse(0, 1, doux(.42, .62, p)); if (q !== etat.q) { etat.q = q; A.el.style.setProperty("--q", q); A.mots[0].style.setProperty("--o", 1); } }
    // Heure, thème, barre d'état
    const mn = floor(heure * 60 / 1) % 1440, hh = `${String(mn / 60 | 0).padStart(2, "0")}:${String(mn % 60).padStart(2, "0")}`; if (hh !== dernier) { etats.forEach(x => x.firstChild.textContent = hh); dernier = hh; }
    const soir = heure > 19; if (racine.classList.contains("soir") !== soir) { racine.classList.toggle("soir", soir); $$(".nuitable").forEach(s => { s.classList.toggle("nuit", soir); s.classList.toggle("jour", !soir); }); } const fd = monde.lum ? `rgb(${monde.lum.fond.map(v => v * 255 | 0).join()})` : ""; if (fd !== etat.fd) { racine.style.setProperty("--fondp", fd); etat.fd = fd; }
    const sombre = ecrans[ue < .5 ? ea : eb]; etats[0].classList.toggle("clair", soir || sombre.classList.contains("sombre")); etats[1].classList.add("clair");
    // Textes : ils accompagnent la caméra
    for (const c of chapitres) { const d = c === A ? t : c === B ? 1 - t : 1, o = i === chapitres.length - 2 && glisse === 0 ? 1 : 1 - doux(.06, .3, d), s = c === A ? -1 : 1; if (c.o !== o) { c.o = o; c.plan.classList.toggle("loin", o <= .001 && (c === A ? t > 0 : true)); for (const x of c.mots) { x.style.setProperty("--o", o); x.style.setProperty("--g", (1 - o) * 60 * s); } } }

    monde.image(e); if (!etat.pret) { etat.pret = 1; $("#ville").classList.add("prete"); }
    // Étiquettes accrochées à la ville, jamais par-dessus le texte
    const actuel = t < .5 ? A : B;
    const place = (n, pt, o) => { const x = ancres[n]; if (!x) return; if (o < .01) { if (x.o) { x.el.style.opacity = 0; x.o = 0; } return; } const q = monde.versPage(pt, W, H); if (!(q[1] > actuel.bas + 66 || q[0] - x.l / 2 > actuel.txt.g * W || q[0] + x.l / 2 < W - actuel.txt.d * W)) o = 0; x.o = o || .001; x.el.style.opacity = o; x.el.style.transform = `translate3d(${(q[0] - x.l / 2).toFixed(1)}px,${(q[1] - (forme === "large" ? 62 : 48)).toFixed(1)}px,0) scale(${.9 + .1 * o})`; };
    const net = (n) => doux(.72, 1, sous(n)), R = monde.reperes, sur = (r, h) => [r[0], r[1] + h, r[2]]; for (let j = 0; j < 5; j++) place("f" + j, sur(R["f" + j][2], 1.5), net("famille")); place("gare", sur(R.gare[2], 2.1), net("gare")); place("hugo", sur(R.hugo[2], 2.2), net("appel")); place("lina2", sur(R.lina2[2], 2.2), net("appel")); if (semis) for (let j = 0; j < 3; j++) { const b2 = semis[[1, 4, 7][j]]; if (b2) place("p" + j, sur(b2.p, forme === "large" ? 4.9 : 6.4), net("porte")); } for (let j = 0; j < 4; j++) place("id" + j, Q.pieces.balcons[j].etiquette, net("ids") * (j < 2 ? 1 : 1 - scene.store[j - 2]));
    etat.lieu = actif; etat.pose = t < .12 || t > .9;
  }
  requestAnimationFrame(image);
}

/* ---------- 6. L'app dans la page ---------- */
const BARRE = '<div class="etat" aria-hidden="true"><span>08:18</span><svg viewBox="0 0 66 13"><path d="M0 9h3v4H0zM5 6h3v7H5zM10 3h3v10h-3zM15 0h3v13h-3zM24 4.4a10 10 0 0 1 14 0l-1.6 1.7a7.6 7.6 0 0 0-10.800 0zM27.300 7.700a5.300 5.300 0 0 1 7.400 0L31 11.600z"/><rect x="43" y=".5" width="20" height="12" rx="3.500" fill="none" stroke="currentColor" opacity=".5"/><rect x="45" y="2.500" width="14" height="8" rx="1.800"/></svg></div><div class="ile"></div>';
const dodo = (t) => new Promise(r => setTimeout(r, t)), ressort = "cubic-bezier(.22,1,.36,1)";
// Attend, mais seulement pendant que le lieu est à l'écran : rien ne tourne pour personne.
const attends = async (lieux, t) => { while (t > 0) { while (document.hidden || !lieux.includes(etat.lieu)) await dodo(200); const a = performance.now(); await dodo(min(t, 200)); t -= performance.now() - a; } };
const glisse = (fil, f) => { const a = new Map([...fil.children].map(c => [c, c.offsetTop])); f(); for (const [c, y] of a) if (c.isConnected && c.offsetTop !== y) c.animate([{ transform: `translateY(${y - c.offsetTop}px)` }, { transform: "none" }], { duration: 380, easing: ressort }); };
const pose = (fil, m) => { glisse(fil, () => { m.hidden = false; }); $(".peau", m).animate([{ transform: "translateY(20px) scale(.93)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 380, easing: ressort }); };
const efface = async (fil, m) => { m.classList.add("part"); await dodo(520); glisse(fil, () => { m.hidden = true; m.classList.remove("part"); }); };
const maintenant = () => $(".cadre .etat span")?.textContent ?? "08:18";

function conversation() {
  const s = $('[data-nom="conv"]'), fil = $(".fil", s), code = $('[data-m="code"]', s), rep = $('[data-m="rep"]', s), mince = $(".mince", code), sous = $(".qui small", s), barre = $(".barre", s), L = ["accueil", "ecrire"];
  const D = [5, 7, 9, 11], T2 = ["30 secondes", "une heure", "un jour", "sept jours"]; let duree = 0, tour = 0;
  $$(".choix input").forEach(i => i.onchange = () => { duree = +i.value; $(".choix [role=status]").textContent = `Effacé ${T2[duree]} après la lecture. Ici, on accélère.`; tour++; });
  if (calme) return; code.hidden = rep.hidden = true;
  (async () => { for (;;) {
    const moi = tour, tient = async (t) => { for (; t > 0 && moi === tour; t -= 200) await attends(L, 200); return moi === tour; };
    await tient(900); s.classList.add("ecrit"); sous.textContent = "écrit…"; await tient(1300); s.classList.remove("ecrit"); sous.textContent = "En ligne"; $("time", code).textContent = $("time", rep).textContent = maintenant();
    mince.classList.remove("court"); mince.style.setProperty("--d", D[duree] + "s"); pose(fil, code); mince.getBoundingClientRect(); mince.classList.add("court"); const fin = performance.now() + D[duree] * 1000;
    await tient(1100); const mot = "Parfait, merci !"; barre.classList.add("tape"); for (let i = 1; i <= mot.length && moi === tour; i++) { barre.textContent = mot.slice(0, i); await dodo(46); } await tient(200); barre.textContent = "Message"; barre.classList.remove("tape"); if (moi === tour) pose(fil, rep);
    while (performance.now() < fin && moi === tour) await dodo(80); await efface(fil, code); if (moi === tour) await tient(1500); if (!rep.hidden) await efface(fil, rep); await dodo(300);
  } })();
}
function famille() {
  $$("[data-sond]").forEach(s => { const base = [2, 1, 0], bs = $$("button", s); bs.forEach((b, i) => b.onclick = () => { bs.forEach((x, j) => { const n = base[j] + (i === j ? 1 : 0); x.classList.toggle("pris", i === j); x.setAttribute("aria-pressed", i === j); x.style.setProperty("--p", n / 4); $("i", x).textContent = n || ""; }); const m = $("[data-monvote]"); if (m) m.textContent = b.firstChild.textContent; dispatchEvent(new Event("resize")); }); });
  $$("[data-voc]").forEach(v => { const o = $(".onde", v), b = $("button", v); let la = 0; b.onclick = () => { if (la) { la = 0; return; } la = 1; const t0 = performance.now(), f = (t) => { const p = min(1, (t - t0) / 6000); o.style.setProperty("--av", la ? p : 0); if (la && p < 1) requestAnimationFrame(f); else { la = 0; o.style.setProperty("--av", 0); } }; requestAnimationFrame(f); };
    const lire = v.parentElement.querySelector(".lire"); let mot; lire.onclick = () => { const ouvert = lire.getAttribute("aria-expanded") !== "true"; lire.setAttribute("aria-expanded", ouvert); v.classList.toggle("texte", ouvert); if (ouvert) { mot = document.createElement("span"); mot.textContent = "J'apporte le pain, et on mange à une heure."; o.append(mot); } else mot.remove(); $("span", lire).textContent = ouvert ? "Fermer" : "Lire"; }; });
}
// L'appareil photo de Lina, la marque verte, puis le message protégé par un code.
function instant() {
  const s = $('[data-nom="inst"]'), fil = $(".fil", s), ph = $('[data-m="prise"]', s), pr = $("[data-prot]", s), app = $('[data-nom="appareil"]'), dit = $(".etat-photo"), champ = $("[data-code]", pr), cases = $$(".cases i", pr), reste = $("[data-reste]", pr), ouvre = $("[data-ouvre]", pr), mince = $(".mince", pr), L = ["appel"];
  let n = 0, main = 0, essais = 3; const ecrit = (v) => { champ.value = v; cases.forEach((c, i) => { c.textContent = v[i] ?? ""; c.classList.toggle("ici", i === v.length); }); };
  const etatP = (c) => { const f = () => { pr.classList.remove("code", "libre", "rouge"); if (c) pr.classList.add(c); ouvre.setAttribute("aria-expanded", !!c); }; if (calme) f(); else glisse(fil, f); };
  const demande = () => { etatP("code"); ecrit(""); reste.textContent = "Le code que Lina t'a dit"; };
  const juge = async () => { const k = n; if (champ.value === "4817") { await dodo(260); if (k !== n) return; etatP("libre"); mince.classList.remove("court"); mince.style.setProperty("--d", "9s"); mince.getBoundingClientRect(); mince.classList.add("court"); await dodo(9000); if (k === n) { await efface(fil, pr); suite(5000); } } else { essais--; pr.animate([0, -7, 6, -4, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: calme ? 0 : 320 }); await dodo(300); if (k !== n) return; ecrit(""); if (essais) reste.textContent = essais === 2 ? "Encore deux essais" : "Dernier essai"; else { etatP("rouge"); champ.blur(); suite(6000); } } };
  ouvre.onclick = () => { main = 1; demande(); champ.focus({ preventScroll: true }); }; champ.oninput = () => { main = 1; ecrit(champ.value.replace(/\D/g, "").slice(0, 4)); if (champ.value.length === 4) juge(); };
  const suite = async (t) => { const k = n; await attends(L, t); if (k === n) joue(); };
  const joue = async () => {
    const k = ++n, tient = async (t) => { await attends(L, t); return k === n; }; main = 0; essais = 3; ph.hidden = pr.hidden = true; etatP(""); mince.classList.remove("court"); dit.textContent = "déclenche"; app.classList.remove("clic"); app.getBoundingClientRect(); app.classList.add("clic"); $("time", ph).textContent = maintenant(); etat.photo = performance.now() / 1000 + .25; dispatchEvent(new Event("resize"));
    if (!await tient(2300)) return; pose(fil, ph); dit.textContent = "protège un message"; dispatchEvent(new Event("resize")); if (!await tient(900)) return; etat.prot = performance.now() / 1000; if (!await tient(2100)) return; dit.textContent = "attend"; dispatchEvent(new Event("resize")); pose(fil, pr); if (!await tient(2200) || main) return;
    demande(); if (!await tient(900) || main) return; for (let i = 1; i < 5; i++) { ecrit("4817".slice(0, i)); await dodo(260); if (k !== n || main) return; } juge();
  };
  $$("[data-prise]").forEach(b => b.onclick = () => { if (calme) return; joue(); });
  if (calme) { ecrit(""); etatP("code"); return; }
  ph.hidden = pr.hidden = true; let la = false; setInterval(() => { const ici = etat.lieu === "appel"; if (ici && !la && etat.pose) { la = true; joue(); } else if (!ici && la) { la = false; n++; ph.hidden = pr.hidden = false; etatP(""); } }, 200);
}
// « Tout effacer » : la question, puis tout s'éteint, dans le téléphone et dans la ville.
function toutEffacer() {
  const s = $('[data-nom="tout"]'), oui = $('[data-tout="oui"]', s), nbs = $$("[data-nb]"); let k = 0;
  const met = (n) => { etat.tout = n; etat.toutA = performance.now() / 1000; s.classList.toggle("demande", n === 1); s.classList.toggle("vide", n === 2); nbs.forEach((x, i) => setTimeout(() => { if (etat.tout === n) { x.textContent = n === 2 ? "plus rien" : x.dataset.nb; dispatchEvent(new Event("resize")); } }, n === 2 ? 150 + i * 250 : 0)); };
  const joue = async (auto) => { const m = ++k; met(0); if (!calme) await attends(["porte"], 1500); if (m !== k) return; s.classList.add("demande"); etat.tout = 1; if (!auto || calme) return; await attends(["porte"], 3600); if (m !== k || s.matches(":focus-within,:hover")) return; oui.classList.add("presse"); await dodo(260); oui.classList.remove("presse"); if (m === k) met(2); };
  oui.onclick = () => { k++; met(2); }; $('[data-tout="non"]', s).onclick = () => { k++; s.classList.remove("demande"); etat.tout = 0; }; $("[data-relance]").onclick = () => joue(false);
  if (calme) { s.classList.add("demande"); return; }
  let la = false; setInterval(() => { const ici = etat.lieu === "porte"; if (ici && !la && etat.pose) { la = true; joue(true); } else if (!ici && la) { la = false; k++; } }, 200);
}
// Ton message, chiffré pour de vrai dans la page : complété à 4 096 octets, puis AES-256-GCM.
function chiffrement() {
  const f = $("[data-envoi]"), fil = $(".fil", f.parentElement), code = $("#bloc"), dit = $("#blocp"); let cle;
  f.onsubmit = async (e) => { e.preventDefault(); const t = f.m.value.trim(); if (!t) { f.m.focus(); return; } f.m.value = "";
    const b = document.createElement("div"); b.className = "b moi"; b.innerHTML = `<div class="peau"><span></span><div class="pied"><span><time>${maintenant()}</time><svg class="co" viewBox="0 0 19 12" role="img" aria-label="Envoyé"><path d="m1.2 6.4 3.4 3.4 6.6-7.4M9 9.5l.4.3L17 2.4"/></svg></span></div></div>`; $("span", b).textContent = t; glisse(fil, () => { fil.append(b); while ($$(".b", fil).length > 8) $(".b", fil).remove(); }); $(".peau", b).animate([{ transform: "translateY(20px) scale(.93)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: calme ? 0 : 380, easing: ressort }); etat.bloc = performance.now() / 1000;
    if (!crypto.subtle) { dit.textContent = "Ce navigateur ne permet pas de chiffrer dans cette page."; return; }
    cle ??= await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt"]); const plein = new Uint8Array(4112), o = new TextEncoder().encode(t); plein.set(o); const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cle, plein)), tout = new Uint8Array(4140); tout.set(iv); tout.set(c, 12);
    code.textContent = [...tout.subarray(0, 150)].map(v => v.toString(16).padStart(2, "0")).join(""); dit.textContent = `${o.length} octet${o.length > 1 ? "s" : ""} écrit${o.length > 1 ? "s" : ""}, ${tout.length.toLocaleString("fr-FR")} octets envoyés. Chiffré ici, dans ta page.`; $(".recu").classList.add("arrive"); code.animate([{ opacity: .2 }, { opacity: 1 }], { duration: calme ? 0 : 500 }); };
}
function etapes() {
  const bs = $$("#etapes button"), s = $('[data-nom="etapes"]'), nom = $("[data-tape]", s), nom2 = $("[data-tape2]", s); let n = 0, av = 0, main = 0;
  const va = (k) => { n = k; av = 0; s.dataset.etape = k; bs.forEach((b, i) => { b.setAttribute("aria-pressed", i === k); b.style.setProperty("--av", 0); }); s.classList.remove("ajoute"); };
  bs.forEach((b, i) => b.onclick = () => { va(i); main = 1; }); if (calme) return;
  setInterval(() => { if (document.hidden || etat.lieu !== "etapes") return; av += .1 / 4.5; if (n === 0) { nom.textContent = "hugom".slice(0, floor(borne(av * 3 - .3) * 5.01)); $(".libre", s).style.opacity = av > .48 ? 1 : 0; } if (n === 1) { nom2.textContent = "lina.r".slice(0, floor(borne(av * 3 - .2) * 6.01)); $(".trouve", s).style.opacity = av > .42 ? 1 : 0; s.classList.toggle("ajoute", av > .68); } if (!main || av < 1) bs[n].style.setProperty("--av", min(1, av)); if (av >= 1 && !main) va((n + 1) % 3); }, 100);
}
// Les extraits de code : des onglets, au clavier aussi.
function code() {
  const o = $$(".onglets button"), va = (k, f) => { o.forEach((b, i) => { b.setAttribute("aria-selected", i === k); b.tabIndex = i === k ? 0 : -1; $("#ex" + i).hidden = i !== k; }); if (f) o[k].focus(); };
  o.forEach((b, i) => { b.onclick = () => va(i); b.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); va((i + d + 4) % 4, true); } }; });
}
function menu() {
  const t = $(".entete"), b = $(".ouvre"), met = (o) => { t.classList.toggle("ouvert", o); b.setAttribute("aria-expanded", o); b.setAttribute("aria-label", o ? "Fermer le menu" : "Ouvrir le menu"); };
  // Sur la feuille des questions et le pied, le texte défile sous l'en-tête : un fond le garde lisible.
  const voit = new Set(), oeil = new IntersectionObserver(l => { l.forEach(x => x.isIntersecting ? voit.add(x.target) : voit.delete(x.target)); t.classList.toggle("plein", voit.size > 0); }, { rootMargin: "-30px 0px -100% 0px" }); [$(".feuillefaq"), $("footer")].forEach(x => oeil.observe(x));
  b.onclick = () => met(!t.classList.contains("ouvert")); $$("a", t).forEach(a => a.addEventListener("click", () => met(false))); addEventListener("keydown", e => { if (e.key === "Escape" && t.classList.contains("ouvert")) { met(false); b.focus(); } });
}
// Version fixe : chaque section garde son téléphone et une vue du quartier.
function versionFixe() {
  racine.classList.add("fixe"); calme = true; const modele = {}; $$(".scr").forEach(s => modele[s.dataset.nom] = s);
  $$(".prise").forEach(p => { const t = $(".tel", p); if (!t.firstElementChild) { const c = modele[p.dataset.ecran].cloneNode(true); c.inert = true; c.removeAttribute("data-nom"); t.append(c); } const s = t.firstElementChild; if (!$(".etat", s)) s.insertAdjacentHTML("beforeend", BARRE); if (s.classList.contains("nuitable")) s.classList.add("nuit"); $(".etat", s).classList.toggle("clair", /nuit|sombre/.test(s.className)); $(".etat span", s).textContent = { accueil: "08:18", gare: "08:48", secu: "09:36", code: "10:24", ecrire: "11:36", famille: "12:48", appel: "16:12", porte: "18:12", ids: "19:45", etapes: "21:54", nuit: "23:24" }[p.closest(".ch").dataset.ch]; });
}
demarre();
function demarre() {
  let monde = null; if (!calme) try { monde = creeMonde($("#ville canvas")); } catch (e) { console.warn("Quartier en 3D indisponible :", e.message); }
  if (monde) { visite(monde); monde.gl.canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); $("#ville").classList.remove("prete"); }); monde.gl.canvas.addEventListener("webglcontextrestored", () => location.reload()); } else versionFixe();
  conversation(); famille(); instant(); toutEffacer(); chiffrement(); etapes(); code(); menu();
}
