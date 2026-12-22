// Le logo « S » : un trait, dont la fin se détache. Le même tracé sert à l'ouverture, au QR code et dans l'app.
const TRACE = "M77 22H37.500a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47";
const LOGO = `<svg class="logo" viewBox="0 0 100 100" aria-hidden="true"><path pathLength="1" d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500"/></svg>`;
const logoImage = (trait, point) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="none" stroke="${trait}" stroke-width="15" stroke-linecap="round" d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500" fill="${point}"/></svg>`);

const { OUVERTURES, OUVRE, ouverture, range } = (() => {
const b01 = (v) => Math.min(1, Math.max(0, v)), pas = (q, a, b) => { const k = b01((q - a) / (b - a)); return k * k * (3 - 2 * k); }, vers = (a, b, k) => a + (b - a) * k, alea = (i) => { const v = Math.sin(i * 91.7 + 3.1) * 43758.5453; return v - Math.floor(v); };
const GRAND = 1.08, ARGENT = "#C6D0EC";
// Le nom, dessiné sur mesure : chaque lettre a le trait rond du logo. [tracé, place, largeur]
const LETTRES = [["M0 17V78M0 58a20 20 0 0 1 40 0V78", 78], ["M0 17V78M0 58a20 20 0 0 1 40 0V78", 144], ["M40 58a20 20 0 1 0-40 0a20 20 0 1 0 40 0M40 38V83a18 18 0 0 1-18 18H9", 208], ["M40 58a20 20 0 1 0-40 0a20 20 0 1 0 40 0", 272], ["M0 38V78M0 58a20 20 0 0 1 40 0V78", 338], ["M0 58H40a20 20 0 1 0-6.500 14.800", 402]].map(([d, x]) => ({ p: new Path2D(d), x, m: x + 20 }));
const S = new Path2D(TRACE), NOM = { l: 444, y: 56 };
// Les signes chiffrés, dans le même trait rond.
const SIGNES = ["M-1 0H1M0-1V1", "M-.8-.8L.8 .8M.8-.8L-.8 .8", "M.9 0a.9 .9 0 1 0-1.800 0a.9 .9 0 1 0 1.800 0", "M0-.9L.95 .75H-.95Z", "M-.8-.8H.8V.8H-.8Z", "M-.9-.45H.9M-.9 .45H.9", "M-.6 .9L.6-.9", "M-.9 .4a.9 .9 0 0 1 1.800 0", "M-.6-.8L.5 0L-.6 .8", "M-.9 0H-.88M0 0H.02M.9 0H.92"].map((d) => new Path2D(d));
const signe = (c, n, x, y, r, e, tour = 0) => { c.save(); c.translate(x, y); c.rotate(tour); c.scale(r, r); c.lineWidth = e / r; c.stroke(SIGNES[Math.floor(n) % SIGNES.length]); c.restore(); };

// Le décor : une nuit, deux rubans de soie, des signes à peine visibles. Peint une fois par taille d'écran.
const nuits = {};
function nuitDe(l, h) {
  return nuits[l + "x" + h] ??= (() => {
    const z = (x = 1) => { const t = document.createElement("canvas"); t.width = l * x; t.height = h * x; return t; }, fond = z(), soie = z(1.5), c = fond.getContext("2d"), g = c.createLinearGradient(0, 0, l * .3, h); [[0, "#1D2766"], [.45, "#101A47"], [1, "#070B22"]].forEach(([o, k]) => g.addColorStop(o, k)); c.fillStyle = g; c.fillRect(0, 0, l, h);
    for (const [x, y, r, k] of [[.86, .16, .75, "#5A6A9A40"], [.1, .86, .8, "#46578A38"]]) { const s = c.createRadialGradient(l * x, h * y, 0, l * x, h * y, l * r); s.addColorStop(0, k); s.addColorStop(1, k.slice(0, 7) + "00"); c.fillStyle = s; c.fillRect(0, 0, l, h); }
    const H = h / l; if (window.Soie) Soie.peins(soie, [{ ligne: (u) => [-1.5 + 3 * u, -H * .62 + H * .75 * u + .3 * Math.sin(u * 5.2), .2 * Math.sin(u * 6)], larg: (u) => .3 + .16 * Math.sin(u * 3.1), tors: (u) => 1.2 * Math.sin(u * 5 + .6), galbe: .32, fils: 38, ombre: .24, pal: ["#2A3768", "#8C9CCB", "#EDF2FF", "#6A7CB2"] }, { ligne: (u) => [-1.5 + 3 * u, H * .1 + H * .62 * u - .26 * Math.sin(u * 4.6 + 1), -.3], larg: () => .26, tors: (u) => 1.1 * Math.sin(u * 4.4 + 2), galbe: .3, fils: 34, ombre: .26, pal: ["#5D6C9C", "#2B3764", "#A9B5D8", "#3C4977"] }], { ech: l * 1.5 / 2 });
    const signes = []; for (let y = 16, r = 0; y < h; y += 27, r++) for (let x = r % 2 ? 24 : 10; x < l; x += 28) { const n = signes.length; signes.push([x + 5 * alea(n), y + 5 * alea(n + 400), n]); } return { fond, soie, signes, lampe: z() };
  })();
}
// La lumière : là où elle passe, la soie et les signes s'éclairent. lampes : [x, y, rayon, force].
function decor(c, l, h, t, lampes, voile = 1) {
  const n = nuitDe(l, h), dx = Math.sin(t * .9) * 7, dy = t * 9; c.globalAlpha = voile; c.drawImage(n.fond, 0, 0); c.globalAlpha = .3 * voile; c.drawImage(n.soie, -14 + dx, -14 - dy, l + 28, h + 60);
  const L = n.lampe, x = L.getContext("2d"); x.globalCompositeOperation = "source-over"; x.clearRect(0, 0, l, h); x.globalAlpha = 1; for (const [X, Y, R, f] of lampes) { if (f <= 0) continue; const g = x.createRadialGradient(X, Y, 0, X, Y, R); g.addColorStop(0, `rgba(255,255,255,${f})`); g.addColorStop(.45, `rgba(255,255,255,${f * .5})`); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(X - R, Y - R, 2 * R, 2 * R); }
  x.globalCompositeOperation = "source-in"; x.drawImage(n.soie, -14 + dx, -14 - dy, l + 28, h + 60); c.globalAlpha = .95 * voile; c.drawImage(L, 0, 0);
  c.lineCap = c.lineJoin = "round"; c.strokeStyle = "#B9C8FF"; for (const [a, b, i] of n.signes) { let f = 0; for (const [X, Y, R, F] of lampes) f = Math.max(f, F * (1 - Math.hypot(a - X, b - Y) / R)); const v = alea(i + 90); c.globalAlpha = voile * (.05 + .05 * v + .5 * Math.max(0, f) * (.35 + .65 * v)); signe(c, alea(i) * 10 + (f > .05 ? Math.floor(t * 7 + v * 9) : 0), a, b, 3.4, 1.15); } c.globalAlpha = 1;
}
// Un trait lumineux : un halo doux, puis le trait.
function trait(c, p, e, a, teinte = "#fff") { if (a <= 0) return; c.lineCap = c.lineJoin = "round"; c.strokeStyle = "#AEBBE6"; for (const [d, o] of [[17, .05], [9, .08]]) { c.globalAlpha = a * o; c.lineWidth = e + d; c.stroke(p); } c.globalAlpha = a; c.strokeStyle = teinte; c.lineWidth = e; c.stroke(p); c.globalAlpha = 1; }
const point = (c, x, y, r, a = 1, teinte = ARGENT) => { if (r <= 0 || a <= 0) return; c.fillStyle = teinte; c.globalAlpha = a * .16; c.beginPath(); c.arc(x, y, r * 2.3, 0, 7); c.fill(); c.globalAlpha = a; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.globalAlpha = 1; };
// Le S, du nom (k = 0) au logo (k = 1), en pixels. m : les mesures de l'écran.
const mesure = (l, h) => { const e = Math.min(l * .68, 320) / NOM.l; return { l, h, e, cx: l / 2, cy: h * .46, X: (x) => l / 2 + (x - NOM.l / 2) * e, Y: (y) => h * .46 + (y - NOM.y) * e }; };
function leS(c, m, k, a = 1) { const s = vers(m.e, GRAND, k), e = vers(11, 15, k); c.save(); c.translate(vers(m.X(26.5), m.cx, k), vers(m.Y(50), m.cy, k)); c.scale(s, s); c.translate(-50, -50); trait(c, S, e, a, encre(c, 20, 80)); c.restore(); }
const encre = (c, a, b) => { const g = c.createLinearGradient(0, a, 0, b); g.addColorStop(0, "#FFFFFF"); g.addColorStop(1, "#C9D3EC"); return g; };
const lettre = (c, m, i, a) => { const o = LETTRES[i]; c.save(); c.translate(m.X(o.x), m.Y(0)); c.scale(m.e, m.e); trait(c, o.p, 11, a, encre(c, 20, 100)); c.restore(); };
const code = (c, m, i, q, a, r = 17, x = m.X(LETTRES[i].m), y = m.Y(58), tour = 0) => { if (a <= 0) return; c.strokeStyle = ARGENT; c.lineCap = c.lineJoin = "round"; for (const [d, o] of [[6, .12], [0, 1]]) { c.globalAlpha = a * o; signe(c, alea(i * 7) * 10 + Math.floor(q * 17 + i * .6), x, y, r * m.e, 9 * m.e + d, tour); } c.globalAlpha = 1; };
// Le point du logo entre par la gauche et roule jusqu'à sa place.
const POINT = (m, k = 1) => [vers(-24, m.cx - 26.5 * GRAND, 1 - (1 - k) ** 3), m.cy + 28 * GRAND], halo = (c, x, y, k) => { if (k <= 0 || k >= 1) return; c.strokeStyle = ARGENT; c.globalAlpha = .5 * (1 - k); c.lineWidth = 1.6; c.beginPath(); c.arc(x, y, 8 + 74 * k ** .6, 0, 7); c.stroke(); c.globalAlpha = 1; };
// Le faisceau d'un projecteur, depuis le haut de l'écran, avec sa poussière.
function faisceau(c, m, X, R, f, t) {
  if (f <= 0) return; const sx = m.l * .5 + (m.l * .5 - X) * .5, sy = -40, Y = m.cy, g = c.createLinearGradient(sx, sy, X, Y + R); g.addColorStop(0, `rgba(190,205,255,${.3 * f})`); g.addColorStop(.75, `rgba(150,170,255,${.12 * f})`); g.addColorStop(1, "rgba(150,170,255,0)"); c.fillStyle = g;
  for (const w of [1, .78, .55]) { c.globalAlpha = .5; c.beginPath(); c.moveTo(sx - 5 * w, sy); c.lineTo(X - R * w, Y); c.ellipse(X, Y, R * w, R * .62 * w, 0, Math.PI, 0, true); c.lineTo(sx + 5 * w, sy); c.fill(); }
  c.fillStyle = "#fff"; for (let i = 0; i < 46; i++) { const k = (alea(i) + t * .05 * (1 + alea(i + 9))) % 1, w = (alea(i + 50) - .5) * 1.7 * R * k; c.globalAlpha = f * .6 * alea(i + 70) * Math.sin(Math.PI * k); c.beginPath(); c.arc(vers(sx, X, k) + w + Math.sin(t * 2 + i) * 3, vers(sy, Y, k), .5 + 1.1 * alea(i + 30), 0, 7); c.fill(); } c.globalAlpha = 1;
}
const nomEntier = (c, m, a = 1) => { leS(c, m, 0, a); LETTRES.forEach((_, i) => lettre(c, m, i, a)); };

// Trois ouvertures, toutes de gauche à droite. Chacune dessine l'instant q, de 0 (le nom) à 1 (le logo) ; t : le temps en secondes.
const arrive = (c, m, q, a, b) => { const k = b01((q - a) / (b - a)); if (k > 0) point(c, ...POINT(m, k), 7.5 * GRAND); halo(c, ...POINT(m), (q - b) / (1 - b)); return k; };
const OUVERTURES = [
  ["Projecteur chiffré", "Des signes dans la nuit. La lumière passe et révèle le nom, puis le S traverse et vient se poser.", 2300, (c, q, m, t) => {
    const X = vers(-90, m.l + 110, b01(q / .46)), f = pas(q, 0, .06) * (1 - pas(q, .4, .48)), W = vers(m.X(-20), m.l + 90, b01((q - .5) / .3)), g = pas(q, .5, .8), [px] = POINT(m, b01((q - .74) / .18));
    decor(c, m.l, m.h, t, [[X, m.cy, 180, f], [m.cx, m.cy, 260, .5 * pas(q, .3, .5)], [px, m.cy + 30, 90, .4 * pas(q, .74, .8) * (1 - pas(q, .9, 1))]]); faisceau(c, m, X, 62, f, t);
    const lu = (x) => b01((X - m.X(x) + 14) / 26); LETTRES.forEach((o, i) => { const a = lu(o.m), x = m.X(o.m), d = b01((W - x + 26) / 26), v = b01((W - x) / 60); lettre(c, m, i, a * (1 - d)); code(c, m, i, q, Math.max((1 - a) * (.32 + .5 * f * (Math.abs(X - x) < 80)), a * d * (1 - v)), 17 * (1 - .4 * v), x + 26 * v); }); leS(c, m, g, .22 + .78 * lu(26)); arrive(c, m, q, .74, .92); }],
  ["Chiffré", "Les lettres se changent en signes, l'une après l'autre. Le S avance et les emporte.", 1900, (c, q, m, t) => {
    const W = vers(-60, m.l + 120, b01((q - .04) / .44)), g = pas(q, .44, .78), V = vers(m.X(0), m.l + 130, b01((q - .44) / .34)); decor(c, m.l, m.h, t, [[W, m.cy, 170, .75 * pas(q, .04, .1) * (1 - pas(q, .4, .48))], [m.cx, m.cy, 260, .5 * pas(q, .4, .7)]]);
    LETTRES.forEach((o, i) => { const x = m.X(o.m), a = b01((W - x + 14) / 28), v = b01((V - x) / 110); lettre(c, m, i, 1 - a); for (let j = 3; j >= 0; j--) { const u = Math.max(0, v - j * .06); if (!j || v) code(c, m, i, q, a * (1 - v) * (j ? .16 : 1), 17 * (1 - .4 * u), x + 90 * u * u, m.Y(58), u * 3); } }); leS(c, m, g); arrive(c, m, q, .7, .9); }],
  ["Projecteur", "Un faisceau traverse le nom et réveille la soie. Derrière lui, il ne reste que le S.", 2000, (c, q, m, t) => {
    const n = 1 - .88 * pas(q, 0, .1), X = vers(-90, m.l + 130, b01((q - .06) / .5)), f = pas(q, .05, .12) * (1 - pas(q, .52, .6)), g = pas(q, .5, .8), R = 60; decor(c, m.l, m.h, t, [[X, m.cy, 200, f], [m.cx, m.cy, 260, .55 * pas(q, .5, .8)]]); faisceau(c, m, X, R, f, t);
    LETTRES.forEach((o, i) => { const d = X - m.X(o.m); lettre(c, m, i, Math.max(n * (d < 0), f * b01(1.6 - Math.abs(d) / (R * .7)))); }); leS(c, m, g, Math.max(n, b01((X - m.X(26) + 30) / 40))); arrive(c, m, q, .72, .92); }],
];
// Celle de l'app, en attendant le choix.
const OUVRE = 0;
const taille = (cv) => { const l = cv.offsetWidth, h = cv.offsetHeight, c = cv.getContext("2d"); if (cv.width !== l * 2 || cv.height !== h * 2) { cv.width = l * 2; cv.height = h * 2; } c.setTransform(2, 0, 0, 2, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, l, h); return [c, l, h]; };
const repos = (c, m, t, k) => { decor(c, m.l, m.h, t, [[m.cx, m.cy, 260, .45]], k); };

// Pose l'ouverture dans o. mode : une des trois, ou rien pour le nom seul. lent : ralenti. Rend la durée en millisecondes.
function ouverture(o, mode, lent = 1) {
  let cv = o.querySelector("canvas.marque"); if (!cv) { cv = document.createElement("canvas"); cv.className = "marque"; cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Shhgone"); o.prepend(cv); }
  const a = mode == null ? null : OUVERTURES[mode], essai = o.dataset.essai = Math.random(), calme = matchMedia("(prefers-reduced-motion:reduce)").matches; o.classList.remove("prete");
  const image = (q) => { const [c, l, h] = taille(cv), m = mesure(l, h); if (!a) { repos(c, m, 0); return nomEntier(c, m); } a[3](c, q, m, q * a[2] / 1000); }; o.image = image;
  if (!a || calme) { image(1); o.classList.add("prete"); return 0; } image(0);
  const t0 = performance.now() + 120, im = (t) => { if (o.dataset.essai != essai || !o.isConnected) return; const q = b01((t - t0) / a[2] / lent); image(q); if (q > .4) o.classList.add("prete"); if (q < 1) requestAnimationFrame(im); }; requestAnimationFrame(im); return a[2] * lent + 120;
}
// Déverrouillé : la nuit se referme en rond autour du logo, et ce rond va prendre sa place dans l'app. cible : { x, y, r }, le rond du logo en pixels de o.
function range(o, cible, fin) {
  o.dataset.essai = 0; const cv = o.querySelector("canvas.marque"), t0 = performance.now(), calme = matchMedia("(prefers-reduced-motion:reduce)").matches; o.classList.add("part");
  const im = (t) => { const q = calme ? 1 : b01((t - t0) / 680), k = pas(q, .18, 1), [c, l, h] = taille(cv), m = mesure(l, h), x = vers(m.cx, cible.x, k), y = vers(m.cy, cible.y, k), R = vers(Math.hypot(l, h) * .6, cible.r, 1 - (1 - q) ** 3), s = Math.min(vers(GRAND, cible.r * .0128, k), R * .0128);
    c.save(); c.beginPath(); c.arc(x, y, R, 0, 7); c.clip(); repos(c, m, 2 + q, 1); c.restore(); c.save(); c.globalAlpha = .5 * k; c.strokeStyle = "#fff"; c.lineWidth = 1; c.beginPath(); c.arc(x, y, R - .5, 0, 7); c.stroke(); c.restore();
    c.save(); c.translate(x, y); c.scale(s, s); c.translate(-50, -50); c.lineCap = "round"; c.lineWidth = 15; c.strokeStyle = "#fff"; c.stroke(S); c.fillStyle = ARGENT; c.beginPath(); c.arc(23.5, 78, 7.5, 0, 7); c.fill(); c.restore(); if (q < 1) requestAnimationFrame(im); else fin?.(); }; requestAnimationFrame(im);
}
return { OUVERTURES, OUVRE, ouverture, range };
})();
