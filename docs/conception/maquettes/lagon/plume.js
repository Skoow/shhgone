// Le nom s'écrit d'un seul geste. Le point du S est la plume : il trace tout le mot, puis revient se poser à sa place.
const ecritNom = (() => {
  const NS = "http://www.w3.org/2000/svg", el = (n, a, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p?.append(e); return e; };
  const borne = (x) => Math.min(1, Math.max(0, x)), doux = (x) => (1 - Math.cos(Math.PI * x)) / 2, mele = (a, b, t) => a + (b - a) * t;
  const ECRIT = 1050, RETOUR = 420, FIN = [23.5, 78];
  // hote : où dessiner. haut : hauteur en pixels où le nom s'écrit, à la taille du cadre ; sinon en grand, au milieu.
  return (hote, { haut = 0, y = .39 } = {}) => new Promise((fini) => {
    $(".plume", hote)?.remove(); const L = hote.offsetWidth, k = Math.min(L, 460) / 390, calme = matchMedia("(prefers-reduced-motion:reduce)").matches;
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
    const fin = () => { met(...FIN); plume.setAttribute("r", 5.6); halo.remove(); fini(s); };
    if (calme) { trace(1); pointG.setAttribute("visibility", "visible"); return fin(); }
    trace(0); let t0; requestAnimationFrame(function im(t) {
      if (!s.isConnected) return; t0 ??= t + 120; const e = t - t0; if (e < ECRIT) trace(borne(e / ECRIT));
      else {
        const r = doux(borne((e - ECRIT - 90) / RETOUR)); if (e - ECRIT < 60) trace(1); if (r === 1) return fin();
        met(mele(bout[0], FIN[0], r), mele(bout[1], FIN[1], r) + 15 * Math.sin(Math.PI * r)); halo.style.opacity = .18 * (1 - borne(r * 1.6 - .6)); plume.setAttribute("r", mele(6.5, 5.6, r));
      }
      requestAnimationFrame(im);
    });
  });
})();
