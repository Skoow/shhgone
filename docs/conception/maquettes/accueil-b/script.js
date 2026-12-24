// Page d'accueil, direction B « l'objet ». Sans bibliothèque.
// Une seule mécanique : le défilement donne g (0 = haut de page, 1 = début du chapitre 1, 7 = fin du chapitre 6).
// g règle la pose du téléphone (rotation, ouverture des couches) et --p1…--p6, l'avancement de chaque chapitre,
// sur lequel les animations CSS sont calées. Sans script : chapitres lus à la suite, téléphone figé.
(() => {
  document.documentElement.classList.add("js");
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const recit = $(".recit"), scene = $(".scene"), cadre = $(".cadre"), tel = $(".tel"), lampe = $(".lampe"), sol = $(".sol");
  const textes = $$(".txt"), rail = $$(".rail a"), suites = $$("[data-suit]");
  const calme = matchMedia("(prefers-reduced-motion: reduce)"), etroit = matchMedia("(max-width: 820px)");
  const couches = [".serveur", ".ui", ".flotte", ".vitre"].map((c) => $(c)), ECART = [9, 18, 18, 27], etiqs = $$(".etiq"), face = $(".face"), reflet = $(".reflet");
  const N = 6, DEBUT = .1, FIN = .7;
  // Vue et élément levé de chaque chapitre : --p n'est posé que sur eux, pour ne recalculer que leur style.
  const plans = Array.from({ length: N }, (_, i) => $$(`.vue[data-v="${i + 1}"],.leve[data-v="${i + 1}"]`));

  // Décor fabriqué ici : tranche du téléphone, texte chiffré des boîtes, poussière, mots des titres.
  for (let i = 2; i >= 0; i--) { const t = document.createElement("div"); t.className = "tranche"; t.style.setProperty("--i", i + 1); tel.prepend(t); }
  let graine = 42;
  const alea = () => (graine = (graine * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  for (const b of $$(".boites i")) { let s = ""; for (let i = 0; i < 26; i++) s += (alea() * 65536 | 0).toString(16).padStart(4, "0") + " "; b.textContent = s; }
  for (const p of $$(".poussiere")) for (let i = 0; i < 14; i++) {
    const g = document.createElement("i"); g.className = "a";
    g.style.cssText = `--k:k-grain;--de:${(+p.dataset.de + alea() * .04).toFixed(3)};--du:.07;--l:${(alea() * 92).toFixed(0)}%;--h:${(alea() * 86).toFixed(0)}%;--x:${(alea() * 8 - 2).toFixed(1)}em;--y:${(-alea() * 6 - 1).toFixed(1)}em;--r:${(alea() * 240 - 120).toFixed(0)}deg`;
    p.append(g);
  }
  for (const h of $$(".txt h1,.txt h2")) {
    const mots = h.textContent.trim().split(" ");
    h.textContent = "";
    mots.forEach((m, i) => { const o = document.createElement("span"), d = document.createElement("span"); o.className = "mot"; o.style.setProperty("--i", i); d.textContent = m; o.append(d); h.append(o, " "); });
  }

  // Poses : [g, rotation Y, X, Z (degrés), ouverture des couches (0 à 1), place d'accueil (1) ou de chapitre (0)].
  // Chaque chapitre : tenue, ouverture (.70 à .90) pour montrer ce que voit le serveur, puis passage au suivant.
  const POSES = [
    [0, -28, 8, 4, 0, 1], [.2, -32, 8, 3, 0, .8], [.5, -52, 9, 0, 1, 0], [.8, -46, 8, 0, 1, 0], [.92, -22, 6, 1, 0, 0],
    [1.1, -16, 5, 1.5, 0, 0], [1.7, -9, 4, 1, 0, 0], [1.76, -46, 8, 0, 1, 0], [1.84, -42, 8, 0, 1, 0], [1.9, -18, 5, 1, 0, 0],
    [2.1, 374, 5, -1.5, 0, 0], [2.7, 367, 4, -1, 0, 0], [2.76, 314, 8, 0, 1, 0], [2.84, 318, 8, 0, 1, 0], [2.9, 346, 5, -1, 0, 0],
    [3.1, -14, 5, 1.5, 0, 0], [3.7, -7, 4, 1, 0, 0], [3.76, -46, 8, 0, 1, 0], [3.84, -42, 8, 0, 1, 0], [3.9, -12, 10, 0, 0, 0],
    [4.1, 0, 56, -16, 0, 0], [4.7, 0, 54, -9, 0, 0], [4.76, -34, 50, -6, 1, 0], [4.84, -30, 50, -5, 1, 0], [4.9, 0, 52, -8, 0, 0],
    [5.1, 13, 364, -1.5, 0, 0], [5.7, 7, 364, -1, 0, 0], [5.76, -46, 368, 0, 1, 0], [5.84, -42, 368, 0, 1, 0], [5.9, -10, 365, 0, 0, 0],
    [6.1, -13, 365, 1.5, 0, 0], [6.7, -7, 364, 1, 0, 0], [6.76, -46, 368, 0, 1, 0], [6.84, -42, 368, 0, 1, 0], [6.9, -16, 365, 1, 0, 0],
    [7.1, -200, 366, -4, 0, 0],
  ];
  const doux = (t) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  const pose = (g) => {
    let i = 1;
    while (i < POSES.length - 1 && POSES[i][0] < g) i++;
    const a = POSES[i - 1], b = POSES[i], t = doux(Math.min(1, Math.max(0, (g - a[0]) / (b[0] - a[0]))));
    return a.map((v, k) => v + (b[k] - v) * t);
  };

  let H = 1, W = 1, haut = 0, L0 = 1, L = 1, u = 16;
  let cible = 0, g = 0, mx = 0, my = 0, px = 0, py = 0, entree = calme.matches ? 0 : 1, avant = 0, attente = 0;
  let vue = 1, texte = "0", ouvert = false, debutEntree = 0;

  const mesure = () => {
    H = scene.offsetHeight; W = scene.clientWidth; haut = recit.offsetTop; L0 = H * 1.5; L = H * 1.9;
    u = parseFloat(getComputedStyle(cadre).fontSize);
    for (const s of suites) { const r = s.getBoundingClientRect(); s.h0 = r.top + scrollY; s.h1 = r.height; }
    lit();
  };
  const lit = () => {
    const y = scrollY - haut;
    cible = y < L0 ? Math.max(0, y / L0) : Math.min(N + 1, 1 + (y - L0) / L);
    const vh = innerHeight;
    for (const s of suites) {
      const p = (scrollY + vh - s.h0) / (vh + s.h1);
      if (calme.matches) s.style.removeProperty("--ps"); else if (p > -.1 && p < 1.1) s.style.setProperty("--ps", Math.min(1, Math.max(0, p)).toFixed(4));
    }
    demande();
  };
  const demande = () => { if (!attente) attente = requestAnimationFrame(image); };

  const image = (t) => {
    attente = 0;
    const dt = Math.min(64, t - avant || 16); avant = t;
    if (calme.matches) { g = cible; px = py = entree = 0; }
    else {
      g += (cible - g) * (1 - Math.exp(-dt / 110)); if (Math.abs(cible - g) < .0004) g = cible;
      px += (mx - px) * (1 - Math.exp(-dt / 260)); py += (my - py) * (1 - Math.exp(-dt / 260));
      if (entree > 0) { debutEntree ||= t; entree = Math.max(0, 1 - (t - debutEntree) / 1500); }
    }
    rend();
    if (g !== cible || Math.abs(mx - px) + Math.abs(my - py) > .002 || entree > 0) demande();
  };

  const vars = {};
  const pose1 = (el, n, v) => { if (vars[n] !== v) { vars[n] = v; v === "" ? el.style.removeProperty(n) : el.style.setProperty(n, v); } };
  const rend = () => {
    const k = Math.min(N, Math.floor(g));
    // Mouvement réduit : une image fixe par chapitre, sans rotation ni ouverture en cours de route.
    const gp = !calme.matches ? g : g < .28 ? 0 : g < 1 ? .66 : k + .4;
    let [, ry, rx, rz, ex, h] = pose(gp);
    const e = entree ** 3;
    ry += px * 7 - e * 46; rx += -py * 5 + e * 10;
    const mob = etroit.matches, rad = Math.PI / 180;
    const s = (1 + h * (mob ? .2 : .1)) * (1 - ex * (mob ? .3 : .2));
    // Ouvert, l'ensemble des couches reste centré.
    const x = W * ((mob ? .5 : .68) + h * (mob ? 0 : .02)) - Math.sin(ry * rad) * ex * 12 * u * s;
    const y = H * ((mob ? .36 : .53) + h * (mob ? .58 : .01)) + Math.sin(rx * rad) * Math.cos(ry * rad) * ex * 12 * u * s + e * H * .1;
    cadre.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${s.toFixed(4)})`;
    cadre.style.opacity = (1 - e).toFixed(3);
    tel.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) rotateZ(${rz.toFixed(2)}deg)`;
    const lum = .5 - Math.sin(ry * rad) * .5 + px * .2 + ex * .15;
    // Rien n'est réécrit sans changement, et chaque variable est posée au plus près de ce qui s'en sert.
    const exs = ex.toFixed(3), lu = lum.toFixed(2);
    if (exs !== vars.ex) {
      vars.ex = exs;
      couches.forEach((c, i) => { c.style.transform = `translateZ(${(ex * ECART[i] + .02 + i * .05).toFixed(3)}em)`; });
      couches[0].style.opacity = Math.min(1, ex * 6).toFixed(3);
      for (const q of etiqs) q.style.opacity = Math.min(1, Math.max(0, ex * 3 - 1.6)).toFixed(3);
      couches[3].style.setProperty("--ex", exs);
    }
    if (lu !== vars.lum) { vars.lum = lu; face.style.setProperty("--lum", lu); reflet.style.setProperty("--lum", lu); }
    if (Math.abs(g - 4.5) < .7) { const l = plans[3][1]; pose1(l, "--rx", rx.toFixed(1)); pose1(l, "--ry", ry.toFixed(1)); pose1(l, "--rz", rz.toFixed(1)); }
    lampe.style.transform = `translate3d(${(x - px * 40 - Math.sin(ry * rad) * 60).toFixed(1)}px,${(y - py * 30).toFixed(1)}px,0)`;
    lampe.style.opacity = (.7 + ex * .3).toFixed(3);
    sol.style.opacity = (Math.max(0, Math.cos(rx * rad)) ** 2 * (1 - ex * .6)).toFixed(3);
    sol.style.transform = `scaleX(${(.45 + .55 * Math.abs(Math.cos(ry * rad))).toFixed(3)})`;

    const v = Math.max(1, k), tx = g < .28 ? "0" : g < .985 ? "s" : String(k);
    if (v !== vue) { scene.dataset.v = vue = v; }
    if (tx !== texte) {
      texte = tx;
      for (const el of textes) el.classList.toggle("actif", el.dataset.t === tx);
      rail.forEach((a, i) => i + 1 === +tx ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current"));
      scene.classList.toggle("intro", !(+tx > 0));
    }
    if ((ex > .5) !== ouvert) scene.classList.toggle("devoile", ouvert = ex > .5);
    for (let c = Math.max(1, k - 1); c <= Math.min(N, k + 1); c++) {
      const p = calme.matches ? "" : Math.min(1, Math.max(0, (g - c - DEBUT) / (FIN - DEBUT))).toFixed(4);
      if (p !== vars["p" + c]) { vars["p" + c] = p; for (const el of plans[c - 1]) p === "" ? el.style.removeProperty("--p" + c) : el.style.setProperty("--p" + c, p); }
    }
  };

  scene.classList.add("intro");
  // Les navigateurs envoient « scroll » au plus une fois par image.
  addEventListener("scroll", lit, { passive: true });
  addEventListener("resize", mesure);
  addEventListener("load", mesure);
  calme.addEventListener("change", lit);
  if (matchMedia("(hover: hover) and (pointer: fine)").matches) addEventListener("pointermove", (e) => {
    mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1; demande();
  }, { passive: true });
  mesure();
})();
