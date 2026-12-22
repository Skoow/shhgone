// L'ouverture. La voix est un ruban : il entre, s'enroule en S (« shh »), sa fin s'effile (« gone »).
// À l'ouverture il se déroule et balaie l'écran, l'app est derrière. L'app se charge pendant ce temps.
const DUREE_S = 720, SORTIE = 560;
const rubanS = (k, t, { voix = 0, x = 0, y = 0, a = 1, gros = 1 } = {}) => { const { ANG, NU, LONG, enroule } = Soie;
  const p = enroule((i) => { const u = i / NU, q = doux(u * .45, u * .45 + .55, k); return ANG[i] * q + (1 - q) * (.5 * Math.sin(u * 9 + t * 5) * (.35 + voix)); }, [0, 0]);
  let mx = 0, my = 0; for (const s of p) { mx += s[0]; my += s[1]; } mx /= p.length; my /= p.length; const dx = k * .06, etire = 1 + (1 - k) * (a - 1);
  return { pal: NACRE, ligne: (u) => { const s = p[Math.round(u * NU)]; return [(s[0] - mx) * etire + x + dx, s[1] - my + y, .18 * Math.sin(u * 6.28 + t * .8)]; },
    larg: (u) => gros * ((.03 + .19 * doux(0, .3, u)) * (1 - .35 * doux(.62, .8, u)) + .16 * doux(.78, 1, u)), tors: (u) => .75 * Math.sin(u * 7.6 + .3 + .55 * Math.sin(t * .7)) + (1 - k) * 1.2 * Math.sin(u * 5 + t * 3), galbe: .28, effile: .34, fils: 20 }; };
const signeS = (taille, pal) => memo(`S${taille}${pal}`, () => { const z = toileNeuve(taille, taille); if (window.Soie) Soie.peins(z, [{ ...rubanS(1, 2), pal: pal || NACRE }], { ech: taille * .37 }); return z.toDataURL(); });
function signature(cv, rideau, fini) {
  const d = 2, l = cv.offsetWidth, h = cv.offsetHeight, calme = matchMedia("(prefers-reduced-motion:reduce)").matches;
  cv.width = l * d; cv.height = h * d;
  const e = Math.min(l * .3, h * .17), haut = -h * .43 / e + h / 2 / e; let deb = performance.now(), part = 0, vivant = true, scan = 0;
  const im = (t) => {
    if (!vivant || !cv.isConnected) return; requestAnimationFrame(im);
    const k = calme ? 1 : Math.min(1, (t - deb) / DUREE_S), q = 1 - (1 - k) ** 3; let r;
    if (part) {
      const z = Math.min(1, (t - part) / SORTIE), a = doux(0, .42, z), b = z < .34 ? 0 : ((z - .34) / .66) ** 1.7, bord = h * (1 - b * 1.25), pente = l * .3;
      const y = (h / 2 - (h * .43 * (1 - a) + bord * a)) / e;
      r = rubanS(1 - a, t / 1000 + a, { y, a: 1.45, gros: 1 + a * 1.9, voix: .1 }); const g = r.ligne; r.ligne = (u) => { const p = g(u); return [p[0], p[1] + a * p[0] * .16, p[2]]; };
      rideau.style.clipPath = b ? `polygon(0 0,100% 0,100% ${bord + 16 - pente / 2}px,0 ${bord + 16 + pente / 2}px)` : "";
      if (z === 1) { vivant = false; return fini(); }
    } else r = rubanS(q, calme ? 2 : 2 + (t - deb) / 1000 * (scan ? 2.4 : 1), { x: (1 - q) * -1.6, y: haut * 1, a: 1.2, voix: (1 - q) * .8 });
    Soie.peins(cv, [r], { ech: e * d });
  };
  if (window.Soie) requestAnimationFrame(im);
  return { scan() { scan = 1; }, part() { if (calme || !window.Soie) { vivant = false; fini(); } else part = performance.now(); }, rejoue() { if (!part) deb = performance.now(); }, fin() { vivant = false; } };
}
