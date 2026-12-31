const apps = [];
// L'ouverture de l'app, à choisir : un même début (le signe se trace, monte, la photo, le nom et Face ID arrivent), trois fins. Tout se joue sur la vraie app.
{
const borne = (x) => Math.min(1, Math.max(0, x)), mele = (a, b, t) => a + (b - a) * t;
// Trois courbes : pose (part vite, arrive doucement), doux (lent aux deux bouts), cede (lent, vif, lent : pour les grandes surfaces).
const file = (x) => 1 - (1 - x) ** 4, doux = (x) => (1 - Math.cos(Math.PI * x)) / 2, cede = (x) => x < .5 ? 8 * x ** 4 : 1 - 8 * (1 - x) ** 4, droit = (x) => x;
const P = (t, t0, d, e = file) => e(borne((t - t0) / d));
// Pose un élément : opacité, décalage, grandeur.
const pos = (e, o, y = 0, g = 1, x = 0) => { e.style.opacity = o; e.style.visibility = o > 0 ? "visible" : "hidden"; e.style.transform = `translate(${x}px,${y}px) scale(${g})`; };
const pt3 = (a, b, c) => [0, 1 / 3, 2 / 3].map((k) => [mele(a[0], b[0], k), mele(a[1], b[1], k)]).concat([0, 1 / 3, 2 / 3, 1].map((k) => [mele(b[0], c[0], k), mele(b[1], c[1], k)])).flat();
const chemin = (p) => `M${p[0]} ${p[1]}C${p.slice(2, 8).join(" ")}C${p.slice(8).join(" ")}`;

const NS = "http://www.w3.org/2000/svg", svg = (n, a = {}, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p?.append(e); return e; };
// Le mot « Shhgone », écrit d'un seul geste par le point (repris de lagon/plume.js, ramené à une fonction du temps).
// etat(u, r, q) : u, le mot s'écrit ; r, le point revient sous le S ; q, les lettres partent en points et le S reste seul, au milieu.
function Mot(hote) {
  const s = svg("svg", { class: "mot", "aria-hidden": "true" }, hote), g = svg("g", {}, s), S = svg("g", {}, g), M = svg("g", {}, g), G = svg("g", {}, g);
  const traits = [[TRACE, 0, S]]; LETTRES.forEach((d, i) => d.split(/(?=M)/).forEach((m) => traits.push([m, 100 + 57 * i, M])));
  let avant = [77, 22], total = 0; const pas = [];
  for (const [d, x, ou] of traits) {
    const p = svg("path", { d, transform: `translate(${x})` }, ou), l = p.getTotalLength(), en = (t) => { const q = p.getPointAtLength(t * l); return [q.x + x, q.y]; }, a = en(0), saut = Math.hypot(a[0] - avant[0], a[1] - avant[1]) * .5;
    p.style.strokeDasharray = `${l} ${l + 40}`; pas.push({ p, l, en, de: avant, a, t0: total, t1: total += saut, t2: total += l }); avant = en(1);
  }
  const bout = avant, FIN = [23.5, 78], pointG = svg("circle", { class: "encre", cx: 215.5, cy: 95.5, r: 5.6 }, M), grains = [];
  const grain = (x, y) => { const i = grains.length, h = Math.sin(i * 12.9898) * 43758.5453, a = h - Math.floor(h); grains.push({ c: svg("circle", { class: "encre", cx: x, cy: y, r: 4.2 }, G), dx: 10 + 22 * a, dy: -(12 + 30 * ((a * 7) % 1)), t: (x - 100) / 320 * 96 }); };
  for (const x of pas.slice(1)) for (let d = 0; d <= x.l; d += 8.5) grain(...x.en(d / x.l)); grain(215.5, 95.5);
  const plume = svg("circle", { class: "pointe", r: 6.5 }, g);
  return {
    // (cx, cy) : milieu du mot à l'écran ; T : échelle. Le S seul fait 143 × T de côté.
    place(cx, cy, T) { g.setAttribute("transform", `translate(${cx - 220 * T} ${cy - 51.5 * T}) scale(${T})`); },
    etat(u, r = 0, q = 0, o = 1) {
      s.style.opacity = o; s.style.visibility = o > 0 ? "visible" : "hidden";
      const d = doux(u) * total; let pos = [77, 22];
      for (const x of pas) {
        const v = borne((d - x.t1) / x.l); x.p.style.visibility = d > x.t1 ? "visible" : "hidden"; x.p.style.strokeDashoffset = x.l * (1 - v);
        if (d >= x.t0) pos = d < x.t1 ? [0, 1].map((i) => mele(x.de[i], x.a[i], (d - x.t0) / (x.t1 - x.t0 || 1))) : x.en(v);
      }
      pointG.style.visibility = d >= pas[6].t2 ? "visible" : "hidden";
      if (r > 0) { const e = doux(r); pos = [mele(bout[0], FIN[0], e), mele(bout[1], FIN[1], e) + 15 * Math.sin(Math.PI * e)]; }
      const w = q > 0 ? file(borne(q * 1.4 - .4)) : 0, k = 1 + .43 * w;
      S.setAttribute("transform", `translate(${50 + 170 * w} ${50 + 1.5 * w}) scale(${k}) translate(-50 -50)`);
      if (q > 0) pos = [50 + 170 * w + (FIN[0] - 50) * k, 50 + 1.5 * w + (FIN[1] - 50) * k];
      plume.setAttribute("transform", `translate(${pos})`); plume.setAttribute("r", mele(6.5, 5.6, r) * k); plume.style.opacity = 1;
      M.style.display = q > 0 ? "none" : ""; G.style.display = q > 0 && q < 1 ? "" : "none";
      if (q > 0 && q < 1) for (const n of grains) { const v = borne((q * 420 - n.t) / 260); n.c.setAttribute("transform", `translate(${n.dx * v * v} ${n.dy * v * v})`); n.c.setAttribute("r", 4.2 * (1 - v)); n.c.setAttribute("opacity", 1 - v); }
    },
  };
}

// Face ID : un seul dessin au trait, sans un mot, qui ne quitte jamais le visage et son cadre. Rien de plein, aucun dégradé.
// Il regarde : la tête tourne un peu, les yeux clignent, une vague passe dans une trame de points très fins (ce que fait vraiment le capteur).
// Reconnu : les yeux se plissent, les quatre coins glissent et se rejoignent en un cercle bleu, le sourire devient la coche.
// Échec (ko) : la tête fait non, la bouche se baisse, le trait rougit. Puis (re) les coins s'enroulent en une flèche « recommencer » autour du visage, qui se détend.
const SOURIRE = [21, 33.4, 22.6, 35.700, 25.1, 36.900, 28, 36.900, 30.900, 36.900, 33.4, 35.700, 35, 33.4], COCHE = pt3([18.6, 28.8], [25.3, 35.4], [38, 21.6]), MOUE = [22.5, 36.6, 23.900, 35.2, 25.8, 34.5, 28, 34.5, 30.2, 34.5, 32.1, 35.2, 33.5, 36.6];
const TRAME = []; for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (Math.abs(x) ** 3 + Math.abs(y) ** 3 < 100) TRAME.push([28 + x * 4.6, 28 + y * 4.6]);
// Un point du cadre : a en degrés depuis le haut ; e, l'arrondi (0,5 : carré doux ; 1 : cercle) ; r, le demi-côté.
const bord = (a, e, r) => { const t = a * Math.PI / 180, f = (v) => Math.sign(v) * Math.abs(v) ** e * r; return `${(28 + f(Math.sin(t))).toFixed(2)} ${(28 - f(Math.cos(t))).toFixed(2)}`; };
function Face(hote) {
  hote.insertAdjacentHTML("beforeend", `<svg class="face" viewBox="-6 -6 68 68" aria-hidden="true"><circle class="fr" cx="28" cy="28" r="26"/><g class="ft">${TRAME.map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".62"/>`).join("")}</g><path class="fc"/><path class="fx"/><g class="fv"><path class="fo"/><path class="fn" d="M28.400 23.400V29.300H26.700"/><path class="fb"/></g></svg>`);
  const s = hote.lastElementChild, q = (c) => $(c, s), fr = q(".fr"), ft = q(".ft"), pts = [...ft.children], fc = q(".fc"), fx = q(".fx"), fo = q(".fo"), fn = q(".fn"), fb = q(".fb");
  return ({ o = 1, t = 0, vie = 0, ok = 0, ko = 0, x = 0, re = 0 } = {}) => {
    const c = 0, eo = P(ok, .3, .6, cede), joint = P(ok, .08, .62, cede), ek = P(ko, 0, .7, cede), er = P(re, 0, .9, cede), libre = 1 - Math.max(P(ok, 0, .3, droit), P(ko, 0, .3, droit)), souffle = Math.sin(t / 460) * vie;
    pos(s, o * (1 - P(c, 0, .5, droit)), mele(8 * (1 - o), -70, c), mele(.92 + .08 * o, .8, c) * (1 + .035 * Math.sin(Math.PI * P(ok, .45, .55, droit))), x * .12);
    const teinte = (v) => `color-mix(in oklch,var(--txt),${v > 0 ? "var(--pt)" : "var(--err)"} ${100 * Math.abs(v)}%)`;
    // Le cadre : quatre coins, puis un cercle, ou une flèche qui s'enroule (de 40° à 335°, avec un demi-tour d'élan).
    const e = mele(mele(.52, 1, joint), 1, er), r = mele(mele(23.500 + .45 * souffle + 1.300 * Math.sin(Math.PI * P(ko, 0, .9, droit)) * (1 - er), 24.500, joint), 24.500, er), elan = -170 * (1 - er) * (er > 0 ? 1 : 0); let d = "";
    for (let i = 0; i < 4; i++) { const m = 45 + 90 * i, h = mele(20, 45.400, joint), a0 = mele(m - h, 40 + 73.75 * i + elan * er, er), a1 = mele(m + h, 40 + 73.75 * (i + 1) + .5 + elan * er, er); for (let k = 0; k <= 16; k++) d += `${k ? "L" : "M"}${bord(mele(a0, a1, k / 16), e, r)}`; }
    fc.setAttribute("d", d); fc.style.stroke = teinte(ok > 0 ? joint : -ek);
    const bout = P(re, .7, .3), [bx, by] = bord(335.500, 1, 24.500).split(" ").map(Number); fx.setAttribute("d", `M${bx - 6.6 * bout} ${by - 1.900 * bout}L${bx} ${by}L${bx - 2.200 * bout} ${by + 6.500 * bout}`); fx.style.opacity = bout * (1 - joint); fx.style.stroke = teinte(-ek);
    // La tête : les traits proches (le nez) bougent plus que les autres, comme un visage qui tourne.
    const lacet = 1.500 * Math.sin(t / 520) * vie * libre + x * .42, cl = 1 - Math.max(...[430, 1290].map((m) => Math.exp(-(((t - m) / 60) ** 2)))) * vie * libre, h = 1.750 * Math.max(.03, cl) * (1 - .25 * ek * (1 - er)), plisse = P(ok, 0, .28, cede), yo = 23.200, disp = 1 - P(ok, .3, .3, droit), taille = 1 - .14 * er * (1 - eo);
    q(".fv").setAttribute("transform", `translate(28 28) scale(${taille}) translate(-28 -28)`); q(".fv").style.stroke = teinte(ok > 0 ? eo : -ek * (1 - er));
    fo.setAttribute("d", [21.800, 34.200].map((ex) => plisse > 0 ? `M${ex - 1.900 * plisse} ${yo + mele(h, .8, plisse)}Q${ex} ${yo - mele(h, 1.900, plisse)} ${ex + 1.900 * plisse} ${yo + mele(h, .8, plisse)}` : `M${ex + lacet} ${yo - h}V${yo + h}`).join("")); fo.style.opacity = disp;
    fn.setAttribute("transform", `translate(${lacet * 1.700} 0)`); fn.style.opacity = disp;
    fb.setAttribute("d", chemin(SOURIRE.map((v, i) => v + (COCHE[i] - v) * eo + (MOUE[i] - v) * ek * (1 - er) * (1 - eo) + (i % 2 ? 0 : lacet * .8 * (1 - eo)))));
    // La trame : la vague descend et remonte ; à la réussite, une onde part du centre.
    const y = 28 - 25 * Math.cos(t / 330), w = P(ok, .02, .6, droit), vivant = Math.max(vie * libre, w > 0 && w < 1 ? 1 : 0); ft.style.display = vivant > .01 ? "" : "none";
    if (vivant > .01) pts.forEach((p, i) => { const [px, py] = TRAME[i], v = vie * libre * (.1 + .75 * Math.exp(-(((py - y) / 5.500) ** 2))), z = w > 0 ? .8 * Math.exp(-(((Math.hypot(px - 28, py - 28) - 30 * w) / 4.500) ** 2)) * (1 - w) : 0, m = Math.max(v, z); p.style.opacity = m; p.setAttribute("r", .5 + .42 * m); });
    const on = P(ok, .5, .5, droit); fr.style.opacity = .4 * Math.sin(Math.PI * on) * (1 - on); fr.style.transform = `scale(${1 + .26 * file(on)})`;
  };
}


const FINS = [["range", "Ta photo va se ranger", "Photo"], ["cercle", "Le cercle s'ouvre", "Cercle"], ["semis", "Les points s'écartent", "Points"]], MOMENTS = [["verrou", "Avec verrou"], ["sans", "Sans verrou"], ["premier", "Première fois"]];
const T = .7, joue = (e, k, d, o) => e.animate(k, { duration: d, fill: "both", easing: VITE, ...o });
const boite = (x, e) => { const r = x.el.getBoundingClientRect(), b = e.getBoundingClientRect(), k = x.el.offsetWidth / r.width; return { x: (b.left - r.left) * k, y: (b.top - r.top) * k, l: b.width * k, h: b.height * k }; };
const signe = (e) => { e.insertAdjacentHTML("beforeend", `<div class="vol"><i></i><svg viewBox="0 0 100 100"><path pathLength="1" d="${TRACE}"/><circle cx="23.5" cy="78" r="5.6"/></svg></div>`); return e.lastElementChild; };
const trace = (v) => { joue($("path", v), [{ strokeDasharray: "0 2" }, { strokeDasharray: "1 2" }], 460, { easing: "cubic-bezier(.45,0,.2,1)" }); joue($("circle", v), [{ opacity: 0, transform: "translateY(-14px)" }, { opacity: 1, transform: "none" }], 260, { delay: 380 }); };
// Le signe monte : le rond bleu naît derrière lui, puis le nom sort de sous le rond.
const monte = (x, e, v, t0) => {
  const m = $(".marque", e), i = $("i", m), b = boite(x, i), a = boite(x, e), t = { delay: t0, easing: "cubic-bezier(.6,0,.15,1)" }; [...m.childNodes].filter((n) => n.nodeType === 3).forEach((n) => { const s = document.createElement("span"); s.textContent = n.data; n.replaceWith(s); });
  joue(v, [{ transform: "none" }, { transform: `translate(${b.x + b.l / 2 - a.l / 2}px,${b.y + b.h / 2 - a.y - e.offsetHeight / 2}px) scale(${b.l * .58 / 100})` }], 620, t);
  joue($("i", v), [{ opacity: 0, transform: "scale(.2)" }, { opacity: 0, transform: "scale(.4)", offset: .35 }, { opacity: 1, transform: "none" }], 620, t); joue($("path", v), [{ stroke: getComputedStyle(e).color, strokeWidth: 10.5 }, { stroke: "#fff", strokeWidth: 15 }], 620, t); joue($("circle", v), [{ fill: getComputedStyle(e).getPropertyValue("--li") }, { fill: "#fff" }], 620, t);
  joue(i, [{ opacity: 0 }, { opacity: 1 }], 1, { delay: t0 + 620 }); joue(v, [{ opacity: 1 }, { opacity: 0 }], 1, { delay: t0 + 640 }); joue($("span", m), [{ opacity: 0, transform: "translateX(-14px)" }, { opacity: 1, transform: "none" }], 420, { delay: t0 + 520 });
};
// La fin. (cx, cy) : d'où elle part.
const FIN = {
  // La photo rejoint l'onglet où elle vit ; l'app est déjà là, dessous.
  range(x, e, seule) {
    const but = !seule && $(".onglets [data-va=reglages] .av", x.el); e.classList.add("part"); joue($(".ecran:not(.entree)", x.el), [{ transform: "scale(.985)", opacity: .4 }, { transform: "none", opacity: 1 }], 520, { fill: "none" }); if (!but) { joue($(".vol", e), [{ opacity: 1 }, { opacity: 0, transform: "scale(.9)" }], 260); return 420; }
    const c = $(".centre", e), p = boite(x, $(".cm", c)), b = boite(x, but), de = c.style.transform; but.style.opacity = 0;
    joue(c, [{ transform: de }, { transform: `translate(${b.x + b.l / 2 - p.x - p.l / 2}px,${b.y + b.h / 2 - p.y - p.h / 2}px) ${de} scale(${b.l / p.l})` }], 640, { easing: "cubic-bezier(.5,0,.1,1)" }); joue($(".cm", c), [{ boxShadow: "0 0 0 5px var(--sf),0 24px 44px -18px #14182b8c" }, { boxShadow: "0 0 0 0 #0000,0 0 0 0 #0000" }], 500);
    setTimeout(() => { but.style.opacity = ""; joue(but, [{ scale: 1 }, { scale: 1.14 }, { scale: 1 }], 340, { easing: "ease-out", fill: "none" }); }, 630); return 640;
  },
  // Le rond de la coche grandit et devient la fenêtre sur l'app.
  cercle(x, e, seule) {
    const b = boite(x, seule ? $(".vol circle", e) : $(".ouvrir", e)), cx = b.x + b.l / 2, cy = b.y + b.h / 2, R = Math.hypot(Math.max(cx, x.el.offsetWidth - cx), Math.max(cy, x.el.offsetHeight - cy)) + 30; e.style.setProperty("--x", cx + "px"); e.style.setProperty("--y", cy + "px"); e.insertAdjacentHTML("beforeend", `<div class="bordf"></div>`);
    e.animate([{ "--r": "0px" }, { "--r": R + "px" }], { duration: 760, fill: "both", easing: "cubic-bezier(.55,0,.2,1)" }); joue($(".ecran:not(.entree)", x.el), [{ transform: "scale(1.04)" }, { transform: "none" }], 760, { fill: "none" }); return 770;
  },
  // Les points du décor traversent l'écran depuis la photo ; chacun s'ouvre sur l'app.
  semis(x, e, seule) {
    const p = boite(x, seule ? $(".vol", e) : $(".cm", e)), l = x.el.offsetWidth, h = x.el.offsetHeight, D = Math.min(2, devicePixelRatio || 1), P = 15, cx = p.x + p.l / 2, cy = p.y + p.h / 2, st = getComputedStyle(e), fo = st.getPropertyValue("--fo"), li = st.getPropertyValue("--li"), cv = document.createElement("canvas"), c = cv.getContext("2d"), t0 = performance.now(), D1 = 820; cv.className = "trous"; cv.width = l * D; cv.height = h * D; c.scale(D, D); e.prepend(cv);
    const cases = []; for (let y = P / 2; y < h + P; y += P) for (let a = P / 2; a < l + P; a += P) cases.push([a, y, Math.hypot(a - cx, y - cy)]); const loin = Math.max(...cases.map((k) => k[2]));
    const im = (t) => {
      if (!e.isConnected) return; const q = (t - t0) / D1, front = (q < .5 ? 2 * q * q : 1 - 2 * (1 - q) ** 2) * (loin + 240) - 20; c.globalCompositeOperation = "source-over"; c.clearRect(0, 0, l, h); c.fillStyle = fo; c.fillRect(0, 0, l, h);
      c.fillStyle = li; c.beginPath(); for (const [a, y, d] of cases) { const v = (front - d) / 60; if (v > -1 && v < .4) { const r = 4 * Math.sin(Math.PI * (v + 1) / 1.4); c.moveTo(a + r, y); c.arc(a, y, Math.max(0, r), 0, 7); } } c.fill();
      c.globalCompositeOperation = "destination-out"; c.beginPath(); for (const [a, y, d] of cases) { const v = (front - d) / 150; if (v > .1) { const r = Math.min(1, (v - .1) / .9) ** .8 * P * .74; c.moveTo(a + r, y); c.arc(a, y, r, 0, 7); } } c.fill(); if (q < 1) requestAnimationFrame(im);
    }; im(t0); return D1;
  },
};
const finit = (x, e, seule) => { x.el.append(e); x.net = true; x.va("discussions"); x.net = false; $$(".nappe", x.el).forEach((n) => (n.style.animation = "none")); e.classList.add("fin", x.fin); if (x.fin !== "cercle") for (const k of x.fin === "range" ? [$(".fondc", e)] : e.children) joue(k, [{ opacity: 0 }], x.fin === "range" ? 300 : 180); const d = FIN[x.fin](x, e, seule); setTimeout(() => e.remove(), d + 20); };
const lance = (x, moment) => {
  const n = x.tour = (x.tour || 0) + 1, apres = (f, ms) => setTimeout(() => x.tour === n && f(), ms); $$(".entree", x.el).forEach((e) => e.remove()); x.ferme?.(); if (fige()) return x.va(moment === "premier" ? "bienvenue" : "discussions");
  x.net = true; x.va(moment === "premier" ? "bienvenue" : "ouverture"); x.net = false; const e = $(".entree", x.el), fond = $(".fondc", e), cache = (q, d, t) => joue(q, [{ opacity: 0 }, { opacity: 1 }], t, { delay: d, easing: "ease" }); $(".ecran", x.el).classList.remove("arrive");
  if (moment === "sans") { e.classList.add("seule"); trace(signe(e)); return apres(() => finit(x, e, true), 800); }
  if (moment === "premier") {
    const mot = Mot(e), pan = $(".panc", e), h = $(".hautc", e), W = e.offsetWidth, H = e.offsetHeight, debut = performance.now(); mot.place(W / 2, H / 2, T); for (const q of [fond, pan, $(".marque i", e)]) q.style.opacity = 0; $(".marque", e).style.color = "#0000";
    const im = () => { if (x.tour !== n) return; const t = performance.now() - debut; if (t < 2290) { mot.etat(P(t, 80, 1050, droit), P(t, 1190, 400, droit), P(t, 1850, 420, droit), 1); return requestAnimationFrame(im); }
      $(".mot", e).remove(); $(".marque", e).style.color = ""; $(".marque i", e).style.opacity = ""; monte(x, e, signe(e), 0); fond.style.opacity = ""; const neuf = pan.cloneNode(true); neuf.style.opacity = ""; neuf.style.animation = "none"; pan.replaceWith(neuf); cache(fond, 380, 600); [...neuf.children].forEach((k, i) => joue(k, [{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }], 560, { delay: 520 + 90 * i })); }; return requestAnimationFrame(im);
  }
  const v = signe(e), b = $(".ouvrir", e), h1 = $(".panc h1", e); trace(v); monte(x, e, v, 640); $(".panc", e).style.animation = "none"; cache(fond, 900, 700);
  joue($(".centre", e), [{ opacity: 0 }, { opacity: 1 }], 260, { delay: 900 }); joue($(".cm", e), [{ scale: .55 }, { scale: 1 }], 720, { delay: 900, easing: "cubic-bezier(.2,1.35,.4,1)" });
  h1.innerHTML = [...h1.textContent].map((c) => `<span class="l">${c}</span>`).join(""); h1.setAttribute("aria-label", nomMoi); $$(".l", h1).forEach((c, i) => joue(c, [{ opacity: 0, transform: "translateY(.6em) scale(.8)", filter: "blur(6px)" }, { opacity: 1, transform: "none", filter: "blur(0)" }], 520, { delay: 1060 + 45 * i })); joue(h1.nextElementSibling, [{ opacity: 0, letterSpacing: ".12em" }, { opacity: 1, letterSpacing: "0" }], 520, { delay: 1300 });
  b.classList.add("vivant"); b.innerHTML = ""; const face = Face(b); face({ o: 0 }); joue(b, [{ opacity: 0, scale: .8 }, { opacity: 1, scale: 1 }], 460, { delay: 1380 });
  let vu = 0; const t0 = performance.now() + 1420, im = (t) => { if (x.tour !== n || !e.isConnected) return; requestAnimationFrame(im); if (vu) face({ t: vu - t0, vie: 1 - P(t, vu, 300, droit), ok: P(t, vu, 900, droit) }); else face({ o: P(t, t0, 420), t: Math.max(0, t - t0), vie: P(t, t0 + 200, 420) }); }; requestAnimationFrame(im);
  const reussi = () => { if (vu || x.tour !== n) return; vu = performance.now(); e.classList.add("connu"); $(".tour", e).style.setProperty("--n", 100); setTimeout(() => (e.vu = performance.now()), 250); apres(() => finit(x, e), 960); };
  x.reussi = reussi; e.addEventListener("click", reussi); apres(reussi, 3500);
};
ACT.ouvrir = (x) => x.reussi?.();
let moment = "verrou", vue = 0; const V = $(".v-app");
FINS.forEach(([k, t]) => { V.insertAdjacentHTML("beforeend", `<div class="poste"><div class="tel"></div><p>${t}</p></div>`); const x = new App(V.lastElementChild.firstElementChild, "discussions"); x.fin = k; apps.push(x); });
const pose = () => {
  $(".fins").innerHTML = FINS.map(([, t, c], i) => `<button data-i="${i}" aria-pressed="${i === vue}" aria-label="${t}">${c}</button>`).join(""); $(".moments").innerHTML = MOMENTS.map(([k, t]) => `<button data-m="${k}" aria-pressed="${k === moment}">${t}</button>`).join(""); $$(".poste").forEach((p, i) => p.classList.toggle("vu", i === vue));
  apps.forEach((x) => x.el.offsetWidth && lance(x, moment));
};
const nuit = (v) => { racine.classList.toggle("nuit", v); $(".regie .nuit").innerHTML = ic(v ? "sun" : "moon"); $(".regie .nuit").setAttribute("aria-label", v ? "Passer en clair" : "Passer en nuit"); apps.forEach((x) => x.teinte(true)); }; window.nuit = nuit;
$(".regie").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if (b.matches(".nuit")) nuit(!nuitOn()); else if (b.dataset.i) vue = +b.dataset.i; else moment = b.dataset.m; pose(); };
nuit(matchMedia("(prefers-color-scheme:dark)").matches); document.fonts.ready.then(pose);
}
