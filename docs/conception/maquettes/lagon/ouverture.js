// Écran d'ouverture : la signature de Shhgone, la même pour tous les thèmes. Le S du logo est fait de points
// qui s'en vont ; à l'ouverture ils se rassemblent, puis s'écartent pour laisser voir l'app.
const TRACE_S = new Path2D(LOGO.match(/<path stroke-linecap="round" d="([^"]+)"/)[1]);
const TRACE_P = [...LOGO.matchAll(/<path d="([^"]+)" fill-opacity="([^"]+)"/g)].map((m) => [new Path2D(m[1]), +m[2]]);
const bruit = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
function signature(cv, ancre) {
  const l = cv.offsetWidth, h = cv.offsetHeight, d = Math.min(3, devicePixelRatio || 1), c = cv.getContext("2d"), pts = [];
  cv.width = l * d; cv.height = h * d;
  const e = Math.min(l / 34, h / 80), ox = l / 2 - 11.6 * e, oy = h * .45 + 14 * e, pas = e * .82, essai = document.createElement("canvas").getContext("2d");
  essai.lineWidth = 6.2; essai.lineCap = "round";
  for (let y = -38; y < 14; y += pas / e) for (let x = -5; x < 30; x += pas / e) {
    const i = pts.length, q = Math.max(0, Math.min(1, (y + 25) / 27));
    const bas = TRACE_P.find(([p]) => essai.isPointInPath(p, x, y) || essai.isPointInStroke(p, x, y));
    if (!essai.isPointInStroke(TRACE_S, x, y) && !(bas && bruit(i + x * 3.1 + y) < .25 + bas[1])) continue;
    pts.push({ x: ox + x * e, y: oy + y * e, r: pas * (.47 - .16 * q * bruit(i + 5)), a: bruit(i * 3 + 9) < .05 + q * .16, q, g: bruit(i + 2), f: bruit(i * 7 + 1) });
  }
  let etat = "repos", t0 = 0, vivant = true; const calme = matchMedia("(prefers-reduced-motion:reduce)").matches, deb = performance.now();
  const [ax, ay] = ancre;
  const dessine = (t) => {
    if (!vivant || !cv.isConnected) return;
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, l, h);
    const s = (t - deb) / 1000, z = (t - t0) / 1000;
    for (const p of pts) {
      let x = p.x, y = p.y, r = p.r, o = 1;
      const arrive = calme ? 1 : Math.min(1, Math.max(0, (s - p.g * .5 - p.q * .35) / .55)), k = 1 - (1 - arrive) ** 3;
      x += (1 - k) * (60 + p.f * 120); y += (1 - k) * (80 * p.g - 20); r *= k;
      if (etat === "repos" && !calme && p.g < .1 + p.q * .55) { // ce qui est lu s'en va
        const v = ((s * .16 + p.f) % 1), m = Math.max(0, (v - .35) / .65); x += m * m * (70 + 90 * p.g); y += m * (26 + 70 * p.f) * p.q; r *= 1 - m * .8; o = 1 - m;
      }
      if (etat === "scan") { const onde = Math.exp(-(((p.y / h) - ((z * .95) % 1.15)) ** 2) * 260); r *= 1 + onde * .65; }
      if (etat === "ouvert") { const m = Math.min(1, Math.max(0, z - p.g * .12) / .5), n = m * m; x += (p.x - ax) * n * 1.6 + (p.f - .5) * 240 * n; y += (p.y - ay) * n * 1.1; o = 1 - n; r *= 1 + n; }
      c.globalAlpha = o; c.fillStyle = p.a ? "#F4A259" : "#EAF7F6"; c.beginPath(); c.arc(x, y, Math.max(0, r), 0, 7); c.fill();
    }
    requestAnimationFrame(dessine);
  };
  requestAnimationFrame(dessine);
  return { passe(e) { etat = e; t0 = performance.now(); }, fin() { vivant = false; } };
}
