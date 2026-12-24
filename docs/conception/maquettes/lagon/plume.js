// Le nom s'écrit d'un seul geste. Le point du S est la plume : il trace tout le mot, puis revient se poser à sa place.
// À l'ouverture de l'app (haut), le mot reste un instant, puis ses lettres s'en vont en points et le S, seul, vient au milieu : c'est le logo.
// Environ 2 s ; un toucher saute à la fin ; mouvement réduit : le logo seul, tout de suite.
const ecritNom = (() => {
  const NS = "http://www.w3.org/2000/svg", el = (n, a, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p?.append(e); return e; };
  const borne = (x) => Math.min(1, Math.max(0, x)), doux = (x) => (1 - Math.cos(Math.PI * x)) / 2, mele = (a, b, t) => a + (b - a) * t;
  const FIN = [23.5, 78], TIENT = 260, PART = 420, GRAIN = 260, vite = (x) => 1 - (1 - x) ** 4;
  // hote : où dessiner. haut : hauteur en pixels où le nom s'écrit, à la taille du cadre ; sinon en grand, au milieu.
  return (hote, { haut = 0, y = .39 } = {}) => new Promise((fini) => {
    $(".plume", hote)?.remove(); const L = hote.offsetWidth, k = Math.min(L, 460) / 390, calme = fige(), ECRIT = haut ? 850 : 1050, RETOUR = haut ? 320 : 420;
    const s = el("svg", { class: "plume" + (haut ? "" : " blanc"), role: "img", "aria-label": "Shhgone" }, hote), g = el("g", {}, s), S = el("g", {}, g), M = el("g", {}, g);
    const traits = [[TRACE, 0, S]]; LETTRES.forEach((d, i) => d.split(/(?=M)/).forEach((m) => traits.push([m, 100 + 57 * i, M])));
    let avant = [77, 22], total = 0; const pas = [];
    for (const [d, x, ou] of traits) {
      const p = el("path", { d, transform: `translate(${x})`, visibility: "hidden" }, ou), l = p.getTotalLength(), en = (t) => { const q = p.getPointAtLength(t * l); return [q.x + x, q.y]; }, a = en(0), saut = Math.hypot(a[0] - avant[0], a[1] - avant[1]) * .5;
      p.style.strokeDasharray = `${l} ${l + 40}`; pas.push({ p, l, en, de: avant, a, t0: total, t1: total += saut, t2: total += l }); avant = en(1);
    }
    const bout = avant, pointG = el("circle", { class: "encre", cx: 215.5, cy: 95.5, r: 5.6, visibility: "hidden" }, M), halo = el("circle", { class: "halo", r: 15 }, g), plume = el("circle", { class: "pointe", r: 6.5 }, g);
    const met = (x, y) => { for (const c of [halo, plume]) c.setAttribute("transform", `translate(${x} ${y})`); };
    const T = haut ? .47 : .72 * k; g.setAttribute("transform", `translate(${-220 * T} ${(haut || hote.offsetHeight * y) - 51.5 * T}) scale(${T})`);
    const trace = (t) => { const u = doux(t) * total; for (const x of pas) { if (u < x.t0) break; x.p.setAttribute("visibility", u > x.t1 ? "visible" : "hidden"); const v = borne((u - x.t1) / x.l); x.p.style.strokeDashoffset = x.l * (1 - v); met(...(u < x.t1 ? [0, 1].map((i) => mele(x.de[i], x.a[i], (u - x.t0) / (x.t1 - x.t0 || 1))) : x.en(v))); if (x === pas[6] && v === 1) pointG.setAttribute("visibility", "visible"); } };
    const pose = () => { met(...FIN); plume.setAttribute("r", 5.6); halo.remove(); S.append(plume); }, fin = () => { pose(); fini(s); };
    // Le S glisse au milieu du mot et prend l'épaisseur du logo.
    const milieu = (w) => S.setAttribute("transform", `translate(${50 + 170 * w} ${50 + 1.5 * w}) scale(${1 + .43 * w}) translate(-50 -50)`), logo = () => { hote.classList.add("seul"); M.remove(); milieu(1); fin(); };
    // Chaque lettre devient une file de points, qui partent de gauche à droite, vers le haut, en rapetissant.
    let grains;
    const seme = () => { hote.classList.add("seul"); grains = []; const G = el("g", { class: "grains" }, g), un = (x, y) => { const i = grains.length, h = Math.sin(i * 12.9898) * 43758.5453, a = h - Math.floor(h); grains.push({ c: el("circle", { class: "encre", cx: x, cy: y, r: 4.2 }, G), dx: 10 + 22 * a, dy: -(12 + 30 * ((a * 7) % 1)), t: (x - 100) / 320 * (PART - GRAIN) * .6 }); };
      for (const x of pas.slice(1)) for (let d = 0; d <= x.l; d += 8.5) un(...x.en(d / x.l)); un(215.5, 95.5); M.remove(); };
    const part = (q) => { if (!grains) seme(); milieu(vite(borne(q * 1.4 - .4))); for (const n of grains) { const v = borne((q * PART - n.t) / GRAIN); n.c.setAttribute("transform", `translate(${n.dx * v * v} ${n.dy * v * v})`); n.c.setAttribute("r", 4.2 * (1 - v)); n.c.setAttribute("opacity", 1 - v); } };
    if (calme) { trace(1); pointG.setAttribute("visibility", "visible"); return haut ? logo() : fin(); }
    let saute; if (haut) hote.addEventListener("pointerdown", () => { saute = true; if (s.isConnected) { trace(1); logo(); $(".grains", s)?.remove(); } }, { once: true });
    trace(0); let t0; requestAnimationFrame(function im(t) {
      if (!s.isConnected || saute) return; t0 ??= t + 120; const e = t - t0; if (e < ECRIT) trace(borne(e / ECRIT));
      else {
        const r = doux(borne((e - ECRIT - 90) / RETOUR)); if (e - ECRIT < 60) trace(1);
        if (r === 1) { if (!haut) return fin(); const q = borne((e - ECRIT - 90 - RETOUR - TIENT) / PART); if (S.contains(plume)) { if (q > 0) part(q); } else pose(); if (q === 1) { $(".grains", s).remove(); return fini(s); } return requestAnimationFrame(im); }
        met(mele(bout[0], FIN[0], r), mele(bout[1], FIN[1], r) + 15 * Math.sin(Math.PI * r)); halo.style.opacity = .18 * (1 - borne(r * 1.6 - .6)); plume.setAttribute("r", mele(6.5, 5.6, r));
      }
      requestAnimationFrame(im);
    });
  });
})();
