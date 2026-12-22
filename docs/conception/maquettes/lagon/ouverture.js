// Le logo « S » : un trait, dont la fin se détache. Le même tracé sert à l'ouverture, au QR code et dans l'app.
const TRACE = "M77 22H37.500a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47";
const LOGO = `<svg class="logo" viewBox="0 0 100 100" aria-hidden="true"><path pathLength="1" d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500"/></svg>`;
const logoImage = (trait, point) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="none" stroke="${trait}" stroke-width="15" stroke-linecap="round" d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500" fill="${point}"/></svg>`);

// Dix ouvertures : le nom devient le logo. Chacune dessine l'instant q (de 0 : le nom, à 1 : le logo), l'origine au centre de l'écran.
const b01 = (v) => Math.min(1, Math.max(0, v)), pas = (q, a, b) => { const k = b01((q - a) / (b - a)); return k * k * (3 - 2 * k); }, vers = (a, b, k) => a + (b - a) * k, alea = (i) => { const v = Math.sin(i * 91.7 + 3.1) * 43758.5453; return v - Math.floor(v); };
const saut = (k) => k <= 0 ? 0 : 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;
const PETIT = .464, GRAND = 1.08, LONG = 168.2, BLEU = "#8FB0FF", PX = -28.6, PY = 30.2, CORPS = "700 46px Marque";
function logo(c, x, y, s, { trait = 1, point = 1, teinte = "#fff", bleu = BLEU } = {}) {
  c.save(); c.translate(x, y); c.scale(s, s); c.translate(-50, -50); c.lineWidth = 15; c.lineCap = c.lineJoin = "round"; c.strokeStyle = teinte; if (trait > 0) { if (trait < 1) c.setLineDash([LONG * trait, 400]); c.stroke(new Path2D(TRACE)); }
  if (point > 0) { c.fillStyle = bleu; c.beginPath(); c.arc(23.5, 78, 7.5 * point, 0, 7); c.fill(); } c.restore();
}
// Le nom : le S du logo en petit, puis les lettres, chacune à sa place.
function mesure(c) { c.font = CORPS; const m = "hhgone", l = [...m].map((t, i) => ({ t, x: c.measureText(m.slice(0, i)).width - .9 * i, w: c.measureText(t).width })), T = 35 + l[5].x + l[5].w; l.forEach((e) => (e.x += 35 - T / 2)); return { l, T, s: 16 - T / 2 }; }
const lettre = (c, e, { x = 0, y = 0, a = 1, s = 1, r = 0, t = e.t, teinte = "#fff" } = {}) => { if (a <= 0) return; c.save(); c.globalAlpha *= a; c.translate(e.x + e.w / 2 + x, y); c.rotate(r); c.scale(s, s); c.font = CORPS; c.textAlign = "center"; c.fillStyle = teinte; c.fillText(t, 0, 16.5); c.restore(); };
const grandit = (c, N, k, point) => logo(c, vers(N.s, 0, k), 0, vers(PETIT, GRAND, k), { point });
const nomEntier = (c, N) => { logo(c, N.s, 0, PETIT, { point: 0 }); N.l.forEach((e) => lettre(c, e)); };
let grains;
function constellation(N) {
  const lis = (f) => { const z = document.createElement("canvas"), c = z.getContext("2d"), p = []; z.width = 240; z.height = 130; c.translate(120, 65); f(c); const d = c.getImageData(0, 0, 240, 130).data; for (let y = 0; y < 130; y += 2) for (let x = 0; x < 240; x += 2) { const i = (y * 240 + x) * 4; if (d[i + 3] > 130) p.push([x - 119, y - 64, d[i] < 200]); } return p.sort((a, b) => a[0] - b[0] || a[1] - b[1]); };
  const A = lis((c) => nomEntier(c, N)), B = lis((c) => logo(c, 0, 0, GRAND)), n = Math.max(A.length, B.length); return Array.from({ length: n }, (_, i) => [A[Math.floor(i / n * A.length)], B[Math.floor(i / n * B.length)]]);
}

const OUVERTURES = [
  ["Constellation", "Le nom devient des points, qui se rangent en logo.", 1150, (c, q, N) => {
    grains ??= constellation(N); const net = 1 - pas(q, 0, .1), fin = pas(q, .88, 1); if (net) { c.globalAlpha = net; nomEntier(c, N); } if (fin) { c.globalAlpha = fin; logo(c, 0, 0, GRAND); } c.globalAlpha = Math.min(1 - net, 1 - fin * .999);
    grains.forEach(([a, b], i) => { const g = alea(i), k = pas(q, .08 + g * .16, .7 + g * .18), e = Math.sin(k * Math.PI), t = g * 6.28; c.fillStyle = b[2] && k > .5 ? BLEU : "#fff"; const r = 2 - .7 * e; c.fillRect(vers(a[0], b[0], k) + Math.cos(t) * 26 * e, vers(a[1], b[1], k) + Math.sin(t) * 26 * e, r, r); }); }],
  ["Un seul trait", "Le trait du temps efface le nom, puis dessine le logo.", 1250, (c, q, N) => {
    const u = pas(q, 0, .16), k = pas(q, .16, .42), f = pas(q, .42, .54), y = vers(26, -30.2, k), x1 = 29, L = (N.T + 10) * u; if (k < 1) { c.save(); c.beginPath(); c.rect(-400, -60, 800, y + 60); c.clip(); nomEntier(c, N); c.restore(); }
    if (f < 1) { const g = vers(-N.T / 2 - 5, x1, f), d = vers(-N.T / 2 - 5 + L, x1, f), e = vers(4, 16.2, f); c.strokeStyle = "#fff"; c.lineCap = "round"; c.lineWidth = e; c.beginPath(); c.moveTo(g, y); c.lineTo(d + .01, y); c.stroke(); } else logo(c, 0, 0, GRAND, { trait: Math.max(.001, pas(q, .52, .86)), point: saut(b01((q - .82) / .18)) }); }],
  ["Plongée", "On entre dans le nom, jusqu'au S.", 850, (c, q, N) => {
    const k = pas(q, 0, .8), z = vers(1, GRAND / PETIT, k), x = vers(N.s, 0, k); N.l.forEach((e) => { c.save(); c.translate(x, 0); c.scale(z, z); c.translate(-N.s, 0); lettre(c, e, { a: 1 - k * 1.25, x: 26 * k * k }); c.restore(); }); grandit(c, N, k, saut(b01((q - .7) / .3))); }],
  ["Chiffré", "Les lettres se brouillent, comme un message chiffré. Il reste le S.", 1200, (c, q, N) => {
    const S = "7#x&4%k@9+z?3"; N.l.forEach((e, i) => { const d = .06 + i * .03, f = .34 + (5 - i) * .06; if (q > f + .1) return; const b = q > d; lettre(c, e, { t: b ? S[Math.floor(alea(i * 31 + Math.floor(q * 26)) * S.length)] : e.t, teinte: b ? BLEU : "#fff", a: 1 - pas(q, f, f + .1) }); }); grandit(c, N, pas(q, .5, .86), saut(b01((q - .8) / .2))); }],
  ["Volets", "Le nom se coupe en deux et glisse ; le logo se referme à sa place.", 950, (c, q, N) => {
    const a = pas(q, 0, .55) ** 1.4, b = 1 - pas(q, .3, .86), p = saut(b01((q - .8) / .2)); for (const d of [-1, 1]) { c.save(); c.beginPath(); c.rect(-600, d < 0 ? -300 : 0, 1200, 300); c.clip(); c.save(); c.translate(d * 260 * a, 0); c.globalAlpha = 1 - a; nomEntier(c, N); c.restore(); c.translate(-d * 200 * b, 0); c.globalAlpha = 1 - b; logo(c, 0, 0, GRAND, { point: p }); c.restore(); } }],
  ["Orbite", "Les lettres tournent autour du S et deviennent son point.", 1250, (c, q, N) => {
    const g = pas(q, .05, .6); N.l.forEach((e, i) => { const k = pas(q, .04 + i * .03, .66 + i * .03), x0 = e.x + e.w / 2, t = k * 6.6, R = vers(Math.abs(x0 - N.s), 0, k ** 1.6) + 62 * Math.sin(k * Math.PI), X = vers(N.s, PX, k) + Math.cos(t) * R, Y = PY * k + Math.sin(t) * R * .72; if (k < 1) lettre(c, e, { x: X - x0, y: Y, s: 1 - .8 * k, a: k > .85 ? (1 - k) / .15 : 1, teinte: k > .5 ? BLEU : "#fff" }); }); grandit(c, N, g, pas(q, .5, .84) * (1 + .5 * Math.sin(b01((q - .7) / .3) * Math.PI))); }],
  ["Chute", "Les lettres tombent ; la dernière rebondit et devient le point.", 1200, (c, q, N) => {
    N.l.slice(0, 5).forEach((e, i) => { const k = b01((q - .04 - alea(i + 2) * .16) / .5); lettre(c, e, { y: -26 * Math.sin(Math.min(1, k * 3) * Math.PI) * (k < .34) + 330 * k * k, r: (alea(i + 8) - .5) * 2.6 * k, a: 1 - pas(k, .6, 1) }); });
    const e = N.l[5], x0 = e.x + e.w / 2, k = b01((q - .1) / .72), X = vers(x0, PX, k), h = k < .5 ? 90 * (k / .5) ** 2 : vers(90, PY, (k - .5) / .5) - 88 * Math.sin((k - .5) / .5 * Math.PI) * .9, m = pas(k, .3, .5); if (m < 1) lettre(c, e, { x: X - x0, y: h, s: 1 - .6 * m, a: 1 - m, r: 2 * k }); grandit(c, N, pas(q, .12, .62), 0); if (m) { c.fillStyle = BLEU; c.beginPath(); c.arc(X, h, 8.1 * m, 0, 7); c.fill(); } }],
  ["Chut", "Le nom est soufflé, comme un « chut » qui s'éteint.", 1050, (c, q, N) => {
    N.l.forEach((e, i) => { const k = pas(q, .02 + (5 - i) * .035, .5 + (5 - i) * .035); for (let j = 0; j < 3; j++) lettre(c, e, { x: (30 + 26 * i) * k * (1 + j * .16), y: -Math.sin(k * 3 + i) * 8 * k, s: 1 + .35 * k, a: (1 - k) * (j ? .22 * k * 2 : 1) }); }); grandit(c, N, pas(q, .3, .82), saut(b01((q - .76) / .24))); }],
  ["Projecteur", "Une lumière parcourt le nom dans la nuit et s'arrête sur le S.", 1300, (c, q, N) => {
    const o = 1 - .86 * pas(q, 0, .14), k = pas(q, .1, .58), X = vers(N.T / 2 + 10, N.s, k), z = pas(q, .58, .88), r = 30, f = 1 - pas(q, .46, .62); c.save(); c.globalAlpha = o * f; N.l.forEach((e) => lettre(c, e)); c.restore(); if (z <= 0) { c.save(); c.globalAlpha = o; logo(c, N.s, 0, PETIT, { point: 0 }); c.restore(); }
    const cx = vers(X, 0, z), g = c.createRadialGradient(cx, 0, 0, cx, 0, r * 2.4 + 40 * z), i = pas(q, .06, .16) * (1 - pas(q, .9, 1)); g.addColorStop(0, `rgba(143,176,255,${.34 * i})`); g.addColorStop(1, "rgba(143,176,255,0)"); c.fillStyle = g; c.fillRect(-300, -160, 600, 320);
    if (z <= 0) { c.save(); c.beginPath(); c.arc(X, 0, r, 0, 7); c.clip(); c.globalAlpha = pas(q, .06, .16); nomEntier(c, N); c.restore(); } else grandit(c, N, z, saut(b01((q - .8) / .2))); }],
  ["Dominos", "Les lettres se renversent l'une sur l'autre et relèvent le S.", 1150, (c, q, N) => {
    N.l.forEach((e, i) => { const k = b01((q - (5 - i) * .06) / .24) ** 2, f = pas(q, .34 + (5 - i) * .03, .56 + (5 - i) * .03); c.save(); c.translate(e.x, 16.5); c.rotate(-1.42 * k); c.translate(-e.x, -16.5); lettre(c, e, { a: 1 - f }); c.restore(); }); const k = pas(q, .38, .8); c.save(); c.rotate(-.2 * Math.sin(b01((q - .32) / .44) * Math.PI)); grandit(c, N, k, saut(b01((q - .78) / .22))); c.restore(); }],
];

// Celle de l'app, en attendant le choix.
const OUVRE = 1;
// Pose l'ouverture dans o. mode : une des dix, ou rien pour le nom seul. Rend la durée en millisecondes.
function ouverture(o, mode) {
  let cv = o.querySelector("canvas.marque"); if (!cv) { cv = document.createElement("canvas"); cv.className = "marque"; cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Shhgone"); o.prepend(cv); }
  const c = cv.getContext("2d"), a = mode == null ? null : OUVERTURES[mode], ms = a ? a[2] + 260 : 0, essai = o.dataset.essai = Math.random(); o.classList.remove("prete");
  const image = (q) => { const l = cv.offsetWidth, h = cv.offsetHeight; if (cv.width !== l * 2 || cv.height !== h * 2) { cv.width = l * 2; cv.height = h * 2; } c.setTransform(2, 0, 0, 2, l, h); c.clearRect(-l, -h, l * 2, h * 2); c.save(); const N = mesure(c); q <= 0 ? nomEntier(c, N) : q >= 1 ? logo(c, 0, 0, GRAND) : a[3](c, q, N); c.restore(); };
  o.image = image; const calme = matchMedia("(prefers-reduced-motion:reduce)").matches;
  document.fonts.load(CORPS).then(() => { if (!a || calme) { image(a ? 1 : 0); return o.classList.add("prete"); } const t0 = performance.now() + 260; const im = (t) => { if (o.dataset.essai != essai || !o.isConnected) return; const q = (t - t0) / a[2]; image(q); if (q > .5) o.classList.add("prete"); if (q < 1) requestAnimationFrame(im); }; requestAnimationFrame(im); }); return calme ? 0 : ms;
}
// Déverrouillé : la nuit s'efface et le logo va se poser à sa place dans l'app. cible : { x, y, l } en pixels de o ; teintes : trait et point à l'arrivée.
function range(o, cible, teintes, fin) {
  o.dataset.essai = 0; const cv = o.querySelector("canvas.marque"), c = cv.getContext("2d"), L = o.offsetWidth, H = o.offsetHeight, t0 = performance.now(), calme = matchMedia("(prefers-reduced-motion:reduce)").matches; o.classList.add("part");
  const im = (t) => { const q = calme ? 1 : b01((t - t0) / 560), k = pas(q, 0, 1); c.setTransform(2, 0, 0, 2, 0, 0); c.clearRect(0, 0, L, H); const e = `color-mix(in srgb,${teintes[0]} ${pas(q, .3, .8) * 100}%,#fff)`; logo(c, vers(L / 2, cible.x, k), vers(H / 2, cible.y, k) - 26 * Math.sin(k * Math.PI), vers(GRAND, cible.l / 100, k), { teinte: e, bleu: teintes[1] }); if (q < 1) requestAnimationFrame(im); else fin?.(); }; requestAnimationFrame(im);
}
