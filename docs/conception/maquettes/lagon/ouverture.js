// Écran d'ouverture : la signature de Shhgone, la même pour tous les thèmes. Le nom de l'app apparaît, ses lettres se
// défont en points et forment le grand S du logo ; à l'ouverture les points s'écartent pour laisser voir l'app.
const TRACES = [...LOGO.matchAll(/<path (stroke-linecap="round" )?d="([^"]+)"(?: fill-opacity="([^"]+)")?\/>/g)].map((m, i) => ({ p: new Path2D(m[2]), trait: i < 2, rond: !!m[1], o: m[3] ? +m[3] : 1, s: i === 0 || !!m[3] }));
const bruit = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const NOM = 1500, doux3 = (k) => (k < .5 ? 4 * k * k * k : 1 - (2 - 2 * k) ** 3 / 2);
function signature(cv, ancre) {
  const l = cv.offsetWidth, h = cv.offsetHeight, d = Math.min(3, devicePixelRatio || 1), c = cv.getContext("2d"), pts = [], essai = document.createElement("canvas").getContext("2d");
  cv.width = l * d; cv.height = h * d;
  const e = Math.min(l / 34, h / 80), ox = l / 2 - 11.6 * e, oy = h * .43 + 14 * e, pas = .82;
  const en = Math.min(1.45, (l - 70) / 194.556), nx = l / 2 - 97.3 * en, ny = h * .43 + 11 * en;
  const dedans = (t, x, y, gros) => { essai.lineWidth = gros; essai.lineCap = t.rond ? "round" : "butt"; return t.trait ? essai.isPointInStroke(t.p, x, y) : essai.isPointInPath(t.p, x, y) || (gros > 5 && essai.isPointInStroke(t.p, x, y)); };
  const lettres = []; for (let y = -34; y < 12; y += 1.35) for (let x = -1; x < 195; x += 1.35) if (TRACES.some((t) => dedans(t, x, y, 5))) lettres.push([nx + x * en, ny + y * en, x]);
  for (let y = -38; y < 14; y += pas) for (let x = -5; x < 30; x += pas) {
    const i = pts.length, q = Math.max(0, Math.min(1, (y + 25) / 27)), bas = TRACES.find((t) => t.s && !t.trait && dedans(t, x, y, 6.2));
    if (!dedans(TRACES[0], x, y, 6.2) && !(bas && bruit(i + x * 3.1 + y) < .25 + bas.o)) continue;
    pts.push({ x: ox + x * e, y: oy + y * e, r: pas * e * (.47 - .16 * q * bruit(i + 5)), a: bruit(i * 3 + 9) < .05 + q * .16, q, g: bruit(i + 2), f: bruit(i * 7 + 1) });
  }
  // Chaque point du S part d'un point du nom, de gauche à droite : le S garde sa place à gauche, les autres lettres le rejoignent.
  lettres.sort((a, b) => a[2] - b[2]); const ordre = [...pts].sort((a, b) => a.x - b.x + (a.g - b.g) * 60);
  ordre.forEach((p, i) => { const s = lettres[Math.floor(i * lettres.length / ordre.length)]; p.sx = s[0]; p.sy = s[1]; p.k = s[2] / 195; });
  const calme = matchMedia("(prefers-reduced-motion:reduce)").matches;
  let etat = "repos", t0 = 0, vivant = true, deb = calme ? -1e6 : performance.now();
  const [ax, ay] = ancre;
  const nom = (o) => { c.save(); c.globalAlpha = o; c.translate(nx, ny); c.scale(en, en); c.strokeStyle = c.fillStyle = "#EAF7F6"; c.lineWidth = 5; for (const t of TRACES) { c.lineCap = t.rond ? "round" : "butt"; c.globalAlpha = o * t.o; t.trait ? c.stroke(t.p) : c.fill(t.p); } c.restore(); };
  const dessine = (t) => {
    if (!vivant || !cv.isConnected) return;
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, l, h);
    const ms = t - deb, s = (ms - NOM) / 1000, z = (t - t0) / 1000, reste = 1 - Math.min(1, Math.max(0, (ms - 700) / 260));
    if (reste > 0) nom(Math.min(1, ms / 260) * reste);
    if (ms > 700) for (const p of pts) {
      const m = calme ? 1 : doux3(Math.min(1, Math.max(0, (ms - 760 - (1 - p.k) * 260 - p.g * 160) / 820))), arc = Math.sin(m * Math.PI) * (p.f - .5) * 170;
      let x = p.sx + (p.x - p.sx) * m, y = p.sy + (p.y - p.sy) * m + arc, r = Math.max(.9, .62 * en) * (1 - m) + p.r * m, o = 1 - reste;
      if (etat === "repos" && !calme && s > .7 && p.g < .1 + p.q * .55) { // ce qui est lu s'en va
        const v = ((s - .7) * .16 + p.f * .35) % 1, w = Math.max(0, (v - .35) / .65), rev = Math.min(1, s < 6.9 ? 1 : v / .08); x += w * w * (70 + 90 * p.g); y += w * (26 + 70 * p.f) * p.q; r *= (1 - w * .8) * rev; o = 1 - w;
      }
      if (etat === "scan") { const onde = Math.exp(-(((p.y / h) - ((z * .95) % 1.15)) ** 2) * 260); r *= 1 + onde * .65; }
      if (etat === "ouvert") { const u = Math.min(1, Math.max(0, z - p.g * .12) / .5), n = u * u; x += (p.x - ax) * n * 1.6 + (p.f - .5) * 240 * n; y += (p.y - ay) * n * 1.1; o = 1 - n; r *= 1 + n; }
      c.globalAlpha = o; c.fillStyle = p.a ? "#F4A259" : "#EAF7F6"; c.beginPath(); c.arc(x, y, Math.max(0, r), 0, 7); c.fill();
    }
    requestAnimationFrame(dessine);
  };
  requestAnimationFrame(dessine);
  return { passe(x) { etat = x; t0 = performance.now(); deb = Math.min(deb, t0 - 2400); }, rejoue() { if (etat === "repos" && !calme) deb = performance.now(); }, fin() { vivant = false; } };
}
