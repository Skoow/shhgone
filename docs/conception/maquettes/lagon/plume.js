// Le nom s'écrit d'un seul geste. Le point du S est la plume : il trace tout le mot, revient sur ses pas en l'effaçant,
// et le S reste. Le point s'ouvre alors et devient l'icône de l'app. Un seul dessin du début à la fin, aucun fondu entre deux images.
const ecritNom = (() => {
  const NS = "http://www.w3.org/2000/svg", el = (n, a, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p?.append(e); return e; };
  const borne = (x) => Math.min(1, Math.max(0, x)), doux = (x) => (1 - Math.cos(Math.PI * x)) / 2, pose = (x) => 1 - (1 - x) ** 3.4, mele = (a, b, t) => a + (b - a) * t;
  const ECRIT = 1050, RETOUR = 420, ENVOL = 620, OUVRE = 620, FIN = [23.5, 78];
  let serie = 0;
  // hote : où dessiner. haut : hauteur en pixels où le mot s'écrit petit, puis ne laisse que le S ; sinon il s'écrit en grand, au milieu, et reste.
  return (hote, { haut = 0, y = .39 } = {}) => new Promise((fini) => {
    $(".plume", hote)?.remove(); const L = hote.offsetWidth, k = Math.min(L, 460) / 390, id = "pl" + ++serie, calme = matchMedia("(prefers-reduced-motion:reduce)").matches;
    const s = el("svg", { class: "plume" + (haut ? "" : " blanc"), role: "img", "aria-label": "Shhgone" }, hote), g = el("g", {}, s), S = el("g", {}, g), M = el("g", {}, g), masque = el("mask", { id, maskUnits: "userSpaceOnUse", x: -40, y: -40, width: 560, height: 200 }, s);
    el("linearGradient", { id: id + "d" }, s).innerHTML = `<stop stop-color="#fff"/><stop offset="1" stop-color="#000"/>`;
    const plein = el("rect", { y: -40, x: -40, height: 200, fill: "#fff" }, masque), bord = el("rect", { y: -40, height: 200, width: 70, fill: `url(#${id}d)` }, masque);
    const traits = [[TRACE, 0, S]]; LETTRES.forEach((d, i) => d.split(/(?=M)/).forEach((m) => traits.push([m, 100 + 57 * i, M])));
    let avant = [77, 22], total = 0; const pas = [];
    for (const [d, x, ou] of traits) {
      const p = el("path", { d, transform: `translate(${x})`, visibility: "hidden" }, ou), l = p.getTotalLength(), en = (t) => { const q = p.getPointAtLength(t * l); return [q.x + x, q.y]; }, a = en(0), saut = Math.hypot(a[0] - avant[0], a[1] - avant[1]) * .5;
      p.style.strokeDasharray = `${l} ${l + 40}`; pas.push({ p, l, en, de: avant, a, t0: total, t1: total += saut, t2: total += l }); avant = en(1);
    }
    const bout = avant, pointG = el("circle", { class: "encre", cx: 215.5, cy: 95.5, r: 5.6, visibility: "hidden" }, M), halo = el("circle", { class: "halo", r: 15 }, g), plume = el("circle", { class: "pointe", r: 6.5 }, g);
    // L'icône : une tuile bleue et le S en blanc, découpés par un rond qui part du point.
    let rond; if (haut) {
      const c = el("clipPath", { id: id + "c" }, s); rond = el("circle", { cx: FIN[0], cy: FIN[1], r: 0 }, c);
      el("linearGradient", { id: id + "b", x2: .5, y2: 1 }, s).innerHTML = `<stop stop-color="#5B97FF"/><stop offset="1" stop-color="#1440BE"/>`;
      el("g", { class: "icone", "clip-path": `url(#${id}c)` }, g).innerHTML = `<path class="tuile" fill="url(#${id}b)" d="M50-46C122-46 146-22 146 50S122 146 50 146-46 122-46 50-22-46 50-46Z"/><path d="${TRACE}"/><circle class="encre" cx="23.5" cy="78" r="7.5"/>`;
    }
    const met = (x, y) => { for (const c of [halo, plume]) c.setAttribute("transform", `translate(${x} ${y})`); };
    const T = haut ? .47 : .72 * k, A = { s: T, x: -220 * T, y: (haut || hote.offsetHeight * y) - 51.5 * T }, B = haut && { s: .41, x: -50 * .41, y: haut - 50 * .41 };
    const place = (v) => { const e = B ? mele(A.s, B.s, v) : A.s; g.setAttribute("transform", `translate(${B ? mele(A.x, B.x, v) : A.x} ${B ? mele(A.y, B.y, v) : A.y}) scale(${e})`); S.style.strokeWidth = B ? mele(10.5, 15, v) : 10.5; plume.setAttribute("r", mele(6.5, B ? 7.5 : 5.6, v)); };
    const encadre = (c) => rond.setAttribute("r", 170 * c);
    const trace = (t) => { const u = doux(t) * total; for (const x of pas) { if (u < x.t0) break; x.p.setAttribute("visibility", u > x.t1 ? "visible" : "hidden"); const v = borne((u - x.t1) / x.l); x.p.style.strokeDashoffset = x.l * (1 - v); met(...(u < x.t1 ? [0, 1].map((i) => mele(x.de[i], x.a[i], (u - x.t0) / (x.t1 - x.t0 || 1))) : x.en(v))); if (x === pas[6] && v === 1) pointG.setAttribute("visibility", "visible"); } };
    const fin = () => { place(1); if (B) encadre(1); met(...FIN); halo.remove(); if (B) M.remove(); fini(s); };
    place(0); if (B) encadre(0); if (calme) { trace(1); pointG.setAttribute("visibility", "visible"); return fin(); }
    if (B) M.setAttribute("mask", `url(#${id})`);
    const gomme = (x) => { plein.setAttribute("width", Math.max(0, x - 30)); bord.setAttribute("x", x - 70); }; gomme(560); trace(0);
    let t0; requestAnimationFrame(function im(t) {
      if (!s.isConnected) return; t0 ??= t + 120; const e = t - t0;
      if (e < ECRIT) trace(borne(e / ECRIT));
      else {
        const r = doux(borne((e - ECRIT - 90) / RETOUR)), v = pose(borne((e - ECRIT - 90 - RETOUR * .35) / ENVOL)); if (e - ECRIT < 60) trace(1);
        met(mele(bout[0], FIN[0], r), mele(bout[1], FIN[1], r) + 15 * Math.sin(Math.PI * r)); halo.style.opacity = .18 * (1 - borne(r * 1.6 - .6));
        if (B) { gomme(mele(560, 40, borne(r * 1.04))); place(v); } else place(r);
        const c = B ? doux(borne((e - ECRIT - 90 - RETOUR) / OUVRE)) : 1; if (B) encadre(c); if (r === 1 && c === 1) return fin();
      }
      requestAnimationFrame(im);
    });
  });
})();
