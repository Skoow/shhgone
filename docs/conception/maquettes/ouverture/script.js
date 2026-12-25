"use strict";
// Ouverture de l'app : un écran de lancement (le logo au milieu), en thème clair et en thème foncé, et trois moments (sans verrou, avec verrou, premier lancement).
// Chaque séquence est une fonction du temps : dessine(t) pose tout l'écran pour l'instant t. Rien ne dépend de l'image d'avant,
// donc on peut sauter, rejouer ou figer n'importe où (window.poser sert aux captures).
const $ = (s, p = document) => p.querySelector(s), $$ = (s, p = document) => [...p.querySelectorAll(s)];
const NS = "http://www.w3.org/2000/svg";
const svg = (n, a = {}, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p?.append(e); return e; };
const borne = (x) => Math.min(1, Math.max(0, x)), mele = (a, b, t) => a + (b - a) * t;
// Trois courbes : pose (part vite, arrive doucement), doux (lent aux deux bouts), cede (lent, vif, lent : pour les grandes surfaces).
const pose = (x) => 1 - (1 - x) ** 4, doux = (x) => (1 - Math.cos(Math.PI * x)) / 2, cede = (x) => x < .5 ? 8 * x ** 4 : 1 - 8 * (1 - x) ** 4, droit = (x) => x;
const P = (t, t0, d, e = pose) => e(borne((t - t0) / d));
const calme = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
const vu = (e, o, y = 0) => { e.style.opacity = o; e.style.visibility = o > 0 ? "visible" : "hidden"; e.style.transform = y ? `translateY(${y}px)` : ""; };
const L = 390, H = 844;

// Le logo : le S et son point (tracés de lagon/ouverture.js).
const TRACE = "M77 22H37.500a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47";
const HAMPE = "M0 20V78M0 60a17 17 0 0 1 34 0V78", LETTRES = [HAMPE, HAMPE, "M34 60a17 17 0 1 1-34 0a17 17 0 1 1 34 0M34 43V84a16 13 0 0 1-16 13", "M34 60a17 17 0 1 1-34 0a17 17 0 1 1 34 0", "M0 43V78M0 60a17 17 0 0 1 34 0V78", "M1 60.500H34a17 17 0 1 0-5 12"];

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
      const w = q > 0 ? pose(borne(q * 1.4 - .4)) : 0, k = 1 + .43 * w;
      S.setAttribute("transform", `translate(${50 + 170 * w} ${50 + 1.5 * w}) scale(${k}) translate(-50 -50)`);
      if (q > 0) pos = [50 + 170 * w + (FIN[0] - 50) * k, 50 + 1.5 * w + (FIN[1] - 50) * k];
      plume.setAttribute("transform", `translate(${pos})`); plume.setAttribute("r", mele(6.5, 5.6, r) * k); plume.style.opacity = 1;
      M.style.display = q > 0 ? "none" : ""; G.style.display = q > 0 && q < 1 ? "" : "none";
      if (q > 0 && q < 1) for (const n of grains) { const v = borne((q * 420 - n.t) / 260); n.c.setAttribute("transform", `translate(${n.dx * v * v} ${n.dy * v * v})`); n.c.setAttribute("r", 4.2 * (1 - v)); n.c.setAttribute("opacity", 1 - v); }
    },
  };
}

// La photo de la barre d'onglets (liste d'arrivée, inchangée).
const PORTRAIT = `<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" fill="#EBD2A8"/><path d="M12 100c0-19 15-29 38-29s38 10 38 29z" fill="#22356F"/><rect x="42.500" y="55" width="15" height="21" rx="7" fill="#C98E68"/><ellipse cx="50" cy="45" rx="15.500" ry="17.500" fill="#E2A77F"/><path d="M33.500 46c-3-17 5-27 17-27 13 0 20 9 16 26-2-8-7-13-16-14-8 0-13 5-17 15z" fill="#2A1B14"/></svg>`;
const photo = () => `<span class="photo">${PORTRAIT}<b>H</b></span>`;

// Pose un élément : opacité, décalage, grandeur.
const pos = (e, o, y = 0, g = 1, x = 0) => { e.style.opacity = o; e.style.visibility = o > 0 ? "visible" : "hidden"; e.style.transform = `translate(${x}px,${y}px) scale(${g})`; };
const pt3 = (a, b, c) => [0, 1 / 3, 2 / 3].map((k) => [mele(a[0], b[0], k), mele(a[1], b[1], k)]).concat([0, 1 / 3, 2 / 3, 1].map((k) => [mele(b[0], c[0], k), mele(b[1], c[1], k)])).flat();
const chemin = (p) => `M${p[0]} ${p[1]}C${p.slice(2, 8).join(" ")}C${p.slice(8).join(" ")}`;

// Face ID : un seul logo, qui dit tout sans un mot. Un visage dans sa tuile, tenu par quatre coins.
// Il regarde : les yeux suivent et clignent, une lumière balaie la tuile, les coins tournent d'un cran. Reconnu : la tuile se remplit de bleu, les coins se rejoignent, le sourire devient la coche.
// Échec : la tuile rougit, le visage devient une croix et fait non, puis la croix devient la flèche « recommencer » (re).
const SOURIRE = [19.5, 34.5, 21.6, 37.4, 24.6, 38.8, 28, 38.8, 31.4, 38.8, 34.400, 37.4, 36.5, 34.5], COCHE = pt3([18.5, 28.8], [25, 35], [37.5, 21.8]), X1 = pt3([20.8, 20.8], [28, 28], [35.2, 35.2]), NEZ = pt3([28, 21.5], [28, 30], [25.8, 30]), X2 = pt3([35.2, 20.8], [28, 28], [20.8, 35.2]);
const tour = (t) => { const i = Math.min(3, Math.floor(t / 600)); return i + (i < 3 ? cede(borne((t - i * 600) / 460)) : 0); };
// Un carré aux coins continus (superellipse), de demi-côté r, depuis le milieu du haut.
const tuile = (r) => { let d = ""; for (let i = 0; i < 96; i++) { const a = i / 96 * 2 * Math.PI, f = (v) => Math.sign(v) * Math.abs(v) ** .47 * r; d += `${i ? "L" : "M"}${(28 + f(Math.sin(a))).toFixed(2)} ${(28 - f(Math.cos(a))).toFixed(2)}`; } return d + "Z"; };
const TUILE = tuile(19.6), CADRE = tuile(26); let nFace = 0;
function Face(hote, tel) {
  const n = ++nFace, deg = (id, x2, c) => `<linearGradient id="${id}${n}" x1="0" y1="0" x2="${x2}" y2="1">${c.map((v, i) => `<stop offset="${i / (c.length - 1)}" style="stop-color:var(--${v})"/>`).join("")}</linearGradient>`;
  hote.insertAdjacentHTML("beforeend", `<svg class="face" viewBox="0 0 56 56" aria-hidden="true"><defs>${deg("ft", .4, ["fa1", "fa2"])}${deg("fk", .8, ["fb1", "fb2"])}${deg("fe", .8, ["fc1", "fc2"])}<linearGradient id="fl${n}" x1="0" y1="0" x2="0" y2="1"><stop style="stop-color:var(--fb1);stop-opacity:0"/><stop offset="1" style="stop-color:var(--fb1);stop-opacity:.5"/></linearGradient><clipPath id="fp${n}"><path d="${TUILE}"/></clipPath></defs>
    <path class="fr" d="${CADRE}"/><g class="fg">${Array.from({ length: 12 }, (_, i) => `<path transform="rotate(${i * 30 + 15} 28 28)"/>`).join("")}</g>
    <path class="ftu" d="${TUILE}" fill="url(#ft${n})"/><g clip-path="url(#fp${n})"><g class="fs"><rect x="6" y="-13" width="44" height="13" fill="url(#fl${n})"/><path d="M6 0H50"/></g><circle class="fok" cx="28" cy="28" fill="url(#fk${n})"/><circle class="fko" cx="28" cy="28" fill="url(#fe${n})"/></g><path class="fre" d="${TUILE}"/>
    <path class="fc" d="${CADRE}" pathLength="100" stroke="url(#fk${n})"/><path class="fc" d="${CADRE}" pathLength="100" stroke="url(#fe${n})"/>
    <g class="fv"><path class="fo"/><path class="fn"/><path class="fb"/></g><path class="ff" d="M36.300 22.600A9.800 9.800 0 1 0 37.800 28M37 16.800v6h-6"/></svg>`);
  const s = hote.lastElementChild, q = (c) => $(c, s), fr = q(".fr"), eclats = $$(".fg path", s), fs = q(".fs"), fok = q(".fok"), fko = q(".fko"), [fc, fc2] = $$(".fc", s), fv = q(".fv"), fo = q(".fo"), fn = q(".fn"), fb = q(".fb"), ff = q(".ff");
  return ({ o = 1, t = 0, vie = 0, ok = 0, ko = 0, x = 0, re = 0 } = {}) => {
    const eo = cede(P(ok, .05, .7, droit)), ek = cede(P(ko, 0, .8, droit)), k = cede(P(ok, 0, .6, droit)), c = tel.c, plein = Math.max(P(ok, 0, .55), P(ko, 0, .6)), bond = Math.sin(Math.PI * P(ok, .3, .7, droit)), sort = cede(P(re, 0, .5, droit)), entre = P(re, .35, .65);
    pos(s, o * (1 - P(c, 0, .5, droit)), mele(8 * (1 - o), -70, c), mele(.9 + .1 * o, .8, c) * (1 + .1 * bond), x);
    // Les coins : 4 arcs, 7 % d'écart, qui se rejoignent quand c'est bon.
    const g = mele(8.5, 0, k); for (const f of [fc, fc2]) { f.style.strokeDasharray = `${25 - g} ${g}`; f.style.strokeDashoffset = -(g / 2) - 25 * tour(t) * vie; } fc2.style.opacity = P(ko, 0, .5, droit);
    // Le regard : il glisse à gauche, à droite, et cligne.
    const vx = 1.5 * Math.sin(t / 420) * vie * (1 - Math.max(eo, ek)), cl = 1 - Math.max(...[430, 1290].map((m) => Math.exp(-(((t - m) / 55) ** 2)))) * vie, h = 2.600 * Math.max(.06, cl);
    fv.setAttribute("transform", `translate(${vx} 0)`); fv.style.opacity = 1 - sort; fo.setAttribute("d", `M20.500 ${23.300 - h}V${23.300 + h}M35.500 ${23.300 - h}V${23.300 + h}`); fo.style.opacity = 1 - Math.max(P(ok, 0, .3, droit), P(ko, 0, .3, droit));
    fn.setAttribute("d", chemin(NEZ.map((v, i) => mele(v, X2[i], ek)))); fn.style.opacity = 1 - P(ok, 0, .3, droit);
    fb.setAttribute("d", chemin(SOURIRE.map((v, i) => v + (COCHE[i] - v) * eo + (X1[i] - v) * ek * (1 - eo))));
    fv.style.stroke = ff.style.stroke = `color-mix(in oklch,var(--txt),var(--fd) ${100 * P(plein, .2, .5, droit)}%)`;
    fok.setAttribute("r", 30 * P(ok, 0, .55)); fko.setAttribute("r", 30 * P(ko, 0, .6) * (1 - P(ok, .1, .3, droit)));
    ff.style.opacity = entre; ff.setAttribute("transform", `rotate(${-150 * (1 - entre)} 28 28) translate(28 28) scale(${.7 + .3 * entre}) translate(-28 -28)`);
    // La lumière descend puis remonte, sa traîne derrière elle.
    const p = (t % 1700) / 1700, bas = p < .5, y = mele(6, 50, doux(bas ? p * 2 : 2 - p * 2)); fs.setAttribute("transform", `translate(0 ${y}) scale(1 ${bas ? 1 : -1})`); fs.style.opacity = vie * (1 - P(plein, 0, .3, droit));
    const w = P(ok, .3, .7, droit); fr.style.opacity = .5 * Math.sin(Math.PI * w) * (1 - w); fr.style.transform = `scale(${1 + .42 * pose(w)})`;
    const e = pose(w); eclats.forEach((l, i) => { const d = i % 2 ? 1 : .75; l.setAttribute("d", `M28 ${-1 - 13 * e * d}v${-3.500 * Math.sin(Math.PI * w)}`); l.style.opacity = w > 0 && w < 1 ? 1 - w : 0; });
  };
}

// Le logo : le S (tracé de lagon) et son point. Deux façons de le dessiner :
// 1, le trait part du haut et descend, puis le point se pose ; 2, le S est là, éteint, et une lumière le traverse.
function Logo(hote, n, id) {
  hote.insertAdjacentHTML("beforeend", `<svg class="logo" viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="lg${id}" gradientUnits="userSpaceOnUse" x1="0" x2="34"><stop stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="lm${id}" maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140"><g><rect x="-300" y="-150" width="300" height="400" fill="#fff"/><rect y="-150" width="34" height="400" fill="url(#lg${id})"/></g></mask></defs><path class="base" d="${TRACE}"/><path d="${TRACE}"/><circle class="pt" cx="23.500" cy="78" r="5.600"/></svg>`);
  const s = hote.lastElementChild, [, base, trait, pt] = s.children, lum = $("mask g", s), l = trait.getTotalLength(); if (n === 2) trait.setAttribute("mask", `url(#lm${id})`);
  // k : le trait (0 à 1) ; p : le point (0 à 1) ; y, g : place et grandeur ; o : opacité.
  return (k, p, { y = 0, o = 1, g = 1, f = P(k, 0, .3, droit) } = {}) => {
    s.style.opacity = o; s.style.visibility = o > 0 ? "visible" : "hidden"; s.style.transform = `translateY(${y}px) scale(${g})`; base.style.visibility = n === 2 && k > 0 ? "visible" : "hidden"; trait.style.visibility = k > 0 ? "visible" : "hidden";
    if (n === 2) { base.style.opacity = .14 * P(k, 0, .25, droit); lum.setAttribute("transform", `rotate(-24 50 50) translate(${mele(-34, 132, k)})`); }
    else trait.style.strokeDasharray = `${l * k} ${l + 30}`;
    pt.style.opacity = P(p, 0, .6, droit); pt.style.transform = n === 1 ? `translateY(${-10 * (1 - p)}px)` : `scale(${.7 + .3 * p})`;
  };
}

// Premier lancement : cinq pages. Chacune a deux lignes, une précision et une petite scène, dessinée pour l'instant t (ms depuis l'arrivée de la page).
const CHIFFRE = "k9f2xQa7Zr4mEw8Tb3Vn6Ys1Hd5Lc0Gu";
const bulle = (e, ka, kd = 0) => { e.style.opacity = P(ka, 0, .6, droit) * (1 - kd); e.style.transform = `translateY(${10 * (1 - ka) - 5 * kd}px) scale(${1 - .04 * kd})`; e.style.filter = kd > 0 ? `blur(${7 * kd}px)` : ""; };
const PG = [
  ["Parle librement.", "Puis ça s'efface.", "Rien ne reste, ni chez toi ni chez l'autre.",
    `<p class="bu g"><span>On se voit ce soir ?</span></p><p class="bu d"><span>Oui, 20 h chez moi.</span></p><p class="bu g"><span>Parfait.</span></p>`,
    (sc, t) => { const u = t % 5300; [...sc.children].forEach((b, i) => bulle(b, P(u, 150 + 330 * i, 520), P(u, 2700 + 480 * i, 760, doux))); }, 2000],
  ["Sans numéro,", "sans e-mail.", "Juste un nom de compte.",
    `<p class="no"><span>Numéro de téléphone<i></i></span></p><p class="no"><span>E-mail<i></i></span></p><p class="oui"><small>Nom de compte</small><b></b><em></em></p>`,
    (sc, t) => { const [a, b, c] = sc.children; [a, b].forEach((r, i) => { const k = P(t, 650 + 420 * i, 420, cede); bulle(r, P(t, 100 + 140 * i, 480)); r.firstChild.lastChild.style.transform = `scaleX(${k})`; r.firstChild.style.opacity = 1 - .5 * k; }); bulle(c, P(t, 1450, 520)); const n = Math.round(6 * P(t, 2000, 960, droit)); c.children[1].textContent = "@hugom".slice(0, n); c.children[2].style.opacity = n < 6 || Math.floor(t / 520) % 2 ? 1 : .25; }, 1e5],
  ["Même nous,", "on ne peut rien lire.", "Chiffré sur ton téléphone, déchiffré sur le sien.",
    `<p class="bu d"><span>Rendez-vous à 20 h</span></p><i class="fil"></i><p class="srv"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.500" width="14" height="9.500" rx="3"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/></svg><small>Notre serveur</small><b>${"<u></u>".repeat(15)}</b></p><i class="fil"></i><p class="bu g"><span>Rendez-vous à 20 h</span></p>`,
    (sc, t) => { const [h, f1, m, f2, b] = sc.children, pas = Math.floor(t / 110); bulle(h, P(t, 100, 480)); f1.style.opacity = P(t, 500, 300, droit); bulle(m, P(t, 650, 480)); f2.style.opacity = P(t, 1250, 300, droit); bulle(b, P(t, 1400, 480)); [...m.lastChild.children].forEach((u, j) => { u.textContent = CHIFFRE[(j * 7 + 11 * Math.floor((pas + j * 3) / (2 + j % 3))) % CHIFFRE.length]; }); }, 2400],
  ["Plusieurs identités,", "une seule app.", "2 fixes et 2 jetables, chacune ses contacts.",
    `<i class="choisi"></i>${[["H", "Hugo", "fixe", "oklch(50% .16 262)"], ["M", "Martin", "fixe", "oklch(52% .12 165)"], ["L", "Lune", "7 jours", "oklch(56% .14 40)"], ["Z", "Zed", "1 jour", "oklch(52% .13 320)"]].map(([l, n, d, c], i) => `<p class="id"><span style="background:${c}">${l}<svg viewBox="0 0 64 64" aria-hidden="true"><rect ${i > 1 ? 'pathLength="1" ' : ""}x="2" y="2" width="60" height="60" rx="21"/></svg></span><b>${n}</b><small>${d}</small></p>`).join("")}`,
    (sc, t) => { const [ici, ...ids] = sc.children, u = Math.max(0, t - 1500), pas = Math.floor(u / 1300) % 4, k = t < 2800 ? 1 : P(u % 1300, 0, 420, cede), de = (pas + 3) % 4; ids.forEach((e, i) => { bulle(e, P(t, 100 + 130 * i, 520)); if (i > 1) e.firstChild.lastChild.firstChild.style.strokeDasharray = `${mele(1, i === 2 ? .68 : .16, P(t, 900, 900, cede))} 1`; }); ici.style.opacity = P(t, 700, 400, droit); ici.style.transform = `translateX(${70 * mele(de, pas, k)}px)`; }, 1400],
  ["Ton visage", "ouvre l'app.", "Face ID, ou le code de ton téléphone.",
    `<i class="carte"></i>`,
    (sc, t, face) => { const u = t % 4200; bulle(sc.firstChild, P(t, 100, 520)); face({ o: P(t, 250, 400), t: Math.min(u, 1800), vie: P(u, 0, 300, droit) * (1 - P(u, 3400, 300, droit)), ok: P(u, 1850, 480, droit) * (1 - P(u, 3500, 420, droit)) }); }, 2700],
];
const PAGES = `<div class="pages">${PG.map((p, i) => `<div class="pg"><div class="sc s${i + 1}" aria-hidden="true">${p[3]}</div><p class="l1"><span>${p[0]}</span></p><p class="l2"><span>${p[1]}</span></p><p class="petit"><span>${p[2]}</span></p></div>`).join("")}<div class="tr">${PG.map((p, i) => `<button data-p="${i}" aria-label="Page ${i + 1} sur ${PG.length}"><i></i></button>`).join("")}</div></div>`;
// Le portrait du compte : sobre, en tons du fond ; sans photo, l'initiale.
const PORTRAIT2 = `<svg viewBox="0 0 120 120" aria-hidden="true"><path d="M12 120c2-23 21-34 48-34s46 11 48 34z" fill="var(--pa1)"/><rect x="50.500" y="64" width="19" height="28" rx="9.500" fill="var(--pa3)"/><ellipse cx="60" cy="52" rx="19" ry="22" fill="var(--pa2)"/><path d="M40 53c-4-21 7-33 21-33 16 0 25 12 19 32-3-10-9-15-19-16-10 0-16 6-21 17z" fill="var(--pa1)"/></svg>`;
// La personne et Face ID : la photo en rond, le nom, le nom de compte, puis le logo Face ID. Le même bloc sur l'écran verrouillé et à la connexion.
// qui : « connu » (photo et nom), « inconnu » (silhouette), « cle » ou « reseau » (un signe). a : ms depuis l'arrivée ; tel.c : resserré vers le haut quand la feuille du code est ouverte.
function Accueil(hote, tel) {
  hote.insertAdjacentHTML("beforeend", `<div class="acc"><div class="moi"><svg class="sil" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="18.500" r="7.500"/><path d="M9.500 41c1.200-8 7-12 14.500-12s13.300 4 14.500 12"/></svg><svg class="sil scle" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="12" r="3.600"/><path d="M11.600 12H20M17 12v3.200M20 12v2.200"/></svg><svg class="sil sres" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.500 10a11 11 0 0 1 15 0M7.500 13.300a6.700 6.700 0 0 1 9 0M12 17v.01M5 4.500l14 15"/></svg><span>${PORTRAIT2}<b>H</b></span></div><p class="nom">Hugo</p><p class="pseudo">@hugom</p></div>`);
  const m = hote.lastElementChild, moi = $(".moi", m), por = $(".moi>span", m), nom = $(".nom", m), pseudo = $(".pseudo", m), face = Face(m, tel);
  return ({ o = 1, a = 1e9, t = 0, vie = 0, ok = 0, ko = 0, re = 0, x = 0, qui = "connu", nomme = qui === "connu" ? 1 : 0, visage = 1 } = {}) => {
    const c = tel.c, ka = P(a, 0, 440), kn = Math.min(P(a, 90, 420), P(nomme, .35, .55)), kp = Math.min(P(a, 160, 420), P(nomme, .45, .55));
    m.style.visibility = o > 0 && a > 0 ? "visible" : "hidden"; m.dataset.qui = qui; m.classList.toggle("muet", !(o > 0 && a > 0)); if (!(o > 0)) return;
    pos(moi, P(ka, 0, .6, droit), mele(14 * (1 - ka), -122, c), mele(.9 + .1 * ka, .767, c)); por.style.opacity = P(nomme, .1, .6, droit); por.style.transform = `scale(${1.12 - .12 * cede(nomme)})`;
    pos(nom, kn, mele(10 * (1 - kn), -144, c), mele(1, .875, c)); pos(pseudo, kp, mele(8 * (1 - kp), -147, c));
    face({ o: visage * P(a, 260, 460), t, vie, ok, ko, re, x });
  };
}
// Une ligne monte de derrière son bord (k de 0 à 1).
const ligne = (p, k) => { p.style.visibility = k > 0 ? "visible" : "hidden"; p.firstChild.style.transform = `translateY(${(1 - k) * 112}%)`; p.style.opacity = P(k, 0, .5, droit); };
const secoue = (t) => { const p = P(t, 0, 440, droit); return 9 * Math.sin(p * 9.42) * (1 - p); };
// Le mot s'écrit à la taille où son S, resté seul, est exactement le logo.
const MILIEU = [L / 2, H / 2, .92 / 1.43];

// L'écran de lancement. n : 1 thème clair, 2 thème foncé.
// Sans verrou : le logo se dessine au milieu, puis l'app prend sa place. Avec verrou ou au premier lancement : le logo monte en haut et laisse la place.
function Lancement(tel, n) {
  const r = tel.rideau, mode = 1; r.innerHTML = `<div class="fd"></div>${ETAT}${PAGES}<button class="bt plein commencer" data-a="commencer">Commencer</button><button class="deja" data-a="deja">J'ai déjà un compte</button><button class="visage" data-a="encore" aria-label="Face ID, réessayer"></button>${AUTRE}<p class="lu" role="status"></p>`;
  const med = Accueil(r, tel), logo = Logo(r, mode, n), mot = Mot(r), bouton = $(".commencer", r), deja = $(".deja", r), pgs = $$(".pg", r), face5 = Face($(".s5", r), { c: 0 }), traits = $$(".tr i", r), tr = $(".tr", r), boite = $(".pages", r);
  mot.place(...MILIEU);
  let pg = { de: 0, a: 0, k: 1, t: 0 };
  // Le logo en haut (h de 0 à 1), encore un peu plus haut et plus petit quand la feuille du code est ouverte.
  const haut = (h, f) => ({ y: mele(-314 * h, -326, tel.c), g: mele(mele(1, .5, h), .46, tel.c), f });
  const file = (x) => 1 - (1 - x) ** 2.6, trace = (t, plus) => mode === 1 ? logo(P(t, 20, 400, file), P(t, 330, 170), plus) : logo(P(t, 0, 440, doux), P(t, 320, 160), plus);
  // Le passage vers l'app (q de 0 à 1) : le lancement s'efface, la liste arrive de très près.
  const passe = (q) => { const e = pose(q); r.style.opacity = q > 0 ? 1 - P(q, 0, .8, droit) : ""; tel.liste.style.transform = q > 0 && q < 1 ? `scale(${.965 + .035 * e})` : ""; tel.liste.style.opacity = q > 0 && q < 1 ? P(q, 0, .7, droit) : ""; tel.liste.style.visibility = q > 0 ? "" : "hidden"; };
  // Les pages du premier lancement. t : l'entrée de la première page ; ensuite, de la page « de » à la page « a » (k de 0 à 1).
  const pages = (t) => {
    boite.style.display = ""; const { de, a, k } = pg, sens = a < de ? -1 : 1, change = de !== a && k < 1, e = cede(k), entre = t < 1e6 && !change;
    pgs.forEach((p, i) => {
      const [sc, l1, l2, p1] = p.children; let o = 0, x = 0, k1 = 1, k2 = 1, k3 = 1, os = 1;
      if (i === a && !change) { o = 1; if (entre) { os = P(t, 2700, 300, droit); k1 = P(t, 2780, 560); k2 = P(t, 2880, 560); k3 = P(t, 3060, 480); } }
      else if (i === a) { o = P(k, .3, .36, droit); x = sens * 30 * (1 - P(k, .3, .7)); }
      else if (i === de && change) { o = 1 - P(k, 0, .3, droit); x = -sens * 30 * P(k, 0, .34, (v) => v * v); }
      if (!o) k1 = k2 = k3 = 0;
      p.style.display = o > 0 ? "" : "none"; p.style.opacity = o; sc.style.transform = `translateX(${x * .6}px)`; sc.style.opacity = os;
      if (o > 0) PG[i][4](sc, i === a ? pg.t : PG[i][5], face5);
      for (const [l, kl, d] of [[l1, k1, 1], [l2, k2, 1.25], [p1, k3, 1.5]]) { ligne(l, kl); l.style.transform = `translateX(${x * d}px)`; }
    });
    const ot = t < 1e6 ? P(t, 3150, 400) : 1; pos(tr, ot, 6 * (1 - ot));
    traits.forEach((i, j) => { const w = j === a ? (change ? e : 1) : j === de && change ? 1 - e : 0; i.style.width = `${7 + 15 * w}px`; i.style.opacity = .28 + .72 * w; });
  };
  const sanspages = () => { boite.style.display = "none"; vu(bouton, 0); vu(deja, 0); mot.etat(0, 0, 0, 0); };
  const premier = (t) => {
    passe(0); med({ o: 0 });
    const ecrit = t < 2290; mot.etat(P(t, 80, 1050, droit), P(t, 1190, 400, droit), P(t, 1850, 420, droit), ecrit ? 1 : 0); logo(1, 1, ecrit ? { o: 0 } : haut(P(t, 2290, 600, cede), P(t, 2290, 260, droit)));
    pages(t); const ob = P(t, 3250, 380); vu(bouton, ob, 10 * (1 - ob)); vu(deja, P(t, 3400, 380, droit));
  };
  return {
    durees: { premier: 3700, verrou: 1440, sans: 760, sortie: 1100, attente: 1900 },
    pages: PG.length, repos: PG.map((p) => p[5]), page(p) { pg = p; },
    premier, pret: () => premier(1e9),
    verrou(t) { passe(0); sanspages(); trace(t, haut(P(t, 430, 520, cede))); med({ a: t - 700 }); },
    attente(t, avant) { const ko = avant === "echec" ? 1 - P(t, 0, 320, droit) : 0; passe(0); sanspages(); logo(1, 1, haut(1)); med({ t, vie: P(t, avant === "echec" ? 240 : 0, 420, doux), ko, re: ko > 0 ? 1 : 0 }); },
    echec(t) { passe(0); sanspages(); logo(1, 1, haut(1)); med({ ko: P(t, 0, 460, droit), re: P(t, 950, 520, droit), x: secoue(t - 120) }); },
    sortie(t, de) {
      if (de === "premier") { premier(1e9); return passe(P(t, 60, 300, droit)); }
      sanspages(); logo(1, 1, haut(1)); med({ ok: P(t, 0, 760, droit), ko: de === "echec" ? 1 - P(t, 0, 200, droit) : 0, re: de === "echec" ? 1 - P(t, 0, 120, droit) : 0 }); passe(P(t, 820, 260, droit));
    },
    sans(t) { const q = P(t, 520, 240, droit); sanspages(); med({ o: 0 }); trace(t, { g: 1 + .1 * pose(q) }); passe(q); },
    fin() { passe(1); r.style.opacity = ""; },
  };
}
// La liste des discussions, écran d'arrivée (lagon, à plat).
const ic = (d) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ETAT = `<div class="etat" aria-hidden="true"><span>18:06</span><svg viewBox="0 0 66 14"><rect x="0" y="9" width="3.4" height="5" rx="1"/><rect x="5" y="6.500" width="3.4" height="7.5" rx="1"/><rect x="10" y="3.500" width="3.4" height="10.5" rx="1"/><rect x="15" y="0" width="3.4" height="14" rx="1"/><path d="M33 3.200c3 0 5.600 1.200 7.600 3.100l-1.700 1.800a8.300 8.300 0 0 0-11.800 0l-1.700-1.800a10.800 10.800 0 0 1 7.600-3.100zm0 4.800c1.700 0 3.200.7 4.300 1.800L33 14l-4.300-4.200A6 6 0 0 1 33 8z"/><rect x="46" y="1" width="20" height="12" rx="4"/></svg></div>`;
const RANGS = [["Max", "Le dossier est parti", "16:20", 0, "oklch(52% .13 275)"], ["Lina", "Le code de la porte : 4817", "18:06", 6, "oklch(58% .14 40)"], ["Famille", "Papa : on mange à 20 h", "17:48", 2, "oklch(55% .12 160)"], ["Awa", "Photo à vue unique", "Hier", 1, "oklch(50% .13 10)"], ["Club photo", "Sarah : sortie samedi à 9 h", "Hier", 1, "oklch(54% .13 320)"], ["Week-end au lac", "Noé : je prends la tente", "17:31", 0, "oklch(55% .1 215)"], ["Noé", "On se voit demain ?", "Hier", 0, "oklch(50% .1 190)"]];
const LISTE = `${ETAT}<div class="tete monte"><h3>Discussions</h3></div>
<div class="cherche monte">${ic('<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500 20 20"/>')}Rechercher</div>
<div class="filtres monte"><span>Toutes</span><span>Conversations</span><span>Groupes</span></div>
<div class="rangs">${RANGS.map(([n, m, h, nb, a]) => `<div class="rang monte${nb ? " neuf" : ""}"><span class="av" style="--a:${a}">${n[0]}</span><span class="m"><b>${n}</b><span>${m}</span></span><span class="f">${h}${nb ? `<i>${nb}</i>` : ""}</span></div>`).join("")}</div>
<div class="plus monte">${ic('<path d="M12 5v14M5 12h14"/>')}</div>
<div class="onglets monte"><span>${ic('<path d="M6.500 3.500h3l1.500 4-2 1.500a12 12 0 0 0 6 6l1.500-2 4 1.500v3a2 2 0 0 1-2 2A16 16 0 0 1 4.500 5.500a2 2 0 0 1 2-2z"/>')}Appels</span><span class="ici">${ic('<path d="M4 6.500A2.500 2.500 0 0 1 6.500 4h11A2.500 2.500 0 0 1 20 6.500v8a2.500 2.500 0 0 1-2.500 2.500H10l-4.500 3.500V17A2.500 2.500 0 0 1 4 14.500z"/>')}Discussions</span><span>${ic('<circle cx="9" cy="8.500" r="3.200"/><path d="M3 19.500c.5-3.500 3-5.500 6-5.500s5.500 2 6 5.500"/><circle cx="17" cy="9.500" r="2.600"/><path d="M16.500 14.200c2.500 0 4.200 1.800 4.500 4.800"/>')}Contacts</span><span>${photo()}</span></div>`;
// Changer de compte : une icône seule (une personne et deux flèches) ; la fenêtre qui s'ouvre dit ce que c'est.
const AUTRE = `<button class="autre" data-a="autre" aria-label="Changer de compte">${ic('<circle cx="12" cy="9.300" r="2.700"/><path d="M7.300 16.300c.6-2.300 2.300-3.500 4.700-3.500s4.100 1.200 4.700 3.500"/><path d="M3.200 9.500A9.200 9.200 0 0 1 19 6M19.400 2.600V6.300h-3.700M20.800 14.500A9.200 9.200 0 0 1 5 18M4.600 21.400v-3.700h3.700"/>')}</button>`;
// Un téléphone : la liste, le rideau d'une direction, et le déroulé des moments.
function Tel(el) {
  el.innerHTML = `<div class="liste">${LISTE}</div><div class="rideau"></div><div class="sur" hidden></div><div class="feuille" role="dialog" aria-label="Entre ton code" aria-hidden="true"><h3>Entre ton code</h3><p class="lequel">Celui de ton écran verrouillé</p><div class="pts6">${"<i></i>".repeat(6)}</div><div class="touches">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-n>${n}</button>`).join("")}<span></span><button data-n>0</button><button class="annule" data-a="annule">Annuler</button></div></div><div class="voile" data-a="reste"></div><div class="quitte" role="dialog" aria-label="Se déconnecter" inert><h3>Se déconnecter de @hugom ?</h3><p>Tes discussions restent ici, verrouillées. Tu les retrouves en te reconnectant ; les messages arrivés à leur fin s'effacent quand même.</p><button class="bt plein" data-a="part">Se déconnecter</button><button class="bt gris" data-a="reste">Annuler</button></div>`;
  // amb : le temps écoulé depuis le début du moment, pour ce qui bouge sans s'arrêter d'une phase à l'autre (onde, vagues).
  const tel = { el, liste: $(".liste", el), rideau: $(".rideau", el), amb: 0, c: 0 }, d = Lancement(tel, +el.dataset.d), feuille = $(".feuille", el), sur = $(".sur", el), quitte = $(".quitte", el), autre = $(".autre", tel.rideau), pts6 = $$(".pts6 i", el);
  let moment = "verrou", phase = "attente", avant = "intro", t0 = performance.now(), tJ = t0, tAv = 0, de = "verrou", fige = false, auto = false, tapes = 0, c = 0, cT = 0, tP = t0, rates = 0, page = 0, pageDe = 0, tPage = -1e9, kPage = 1, x0 = null, tSc = 0, tS0 = 0;
  const dessine = (t) => {
    tel.rideau.hidden = phase === "liste"; el.dataset.phase = phase;
    vu(autre, phase === "attente" ? 1 : phase === "intro" && moment === "verrou" ? P(t, 1020, 340) : phase === "echec" ? 1 - tel.c : 0); feuille.style.transform = `translateY(${(1 - tel.c) * 102}%)`; feuille.style.visibility = tel.c > 0 ? "visible" : "hidden"; d.page({ de: pageDe, a: page, k: kPage, t: tSc });
    if (phase === "intro") d[moment](t); else if (phase === "pret") d.pret(); else if (phase === "attente") d.attente(calme() ? 1750 : t, avant); else if (phase === "echec") d.echec(calme() ? 1e9 : t); else if (phase === "sortie") d.sortie(t, de, tAv); else d.fin();
  };
  const demande = (o) => { quitte.inert = !o; el.classList.toggle("quitter", o); auto = !o; };
  const va = (p, t = performance.now()) => { tAv = t - t0; avant = phase; phase = p; t0 = t; if (p === "echec" || p === "sortie") $(".lu", tel.rideau).textContent = p === "echec" ? "Face ID n'a pas reconnu ton visage" : "C'est bon"; };
  // Mouvement réduit : pas de sortie animée, un fondu court.
  const ouvreApp = (t) => { if (!calme()) return va("sortie", t); fige = true; tel.rideau.classList.add("fondu"); setTimeout(() => { tel.rideau.classList.remove("fondu"); fige = false; va("liste"); }, 160); };
  const image = (t) => {
    requestAnimationFrame(image); if (fige || document.hidden) return; const e = t - t0;
    if (phase === "intro" && e >= d.durees[moment]) va(moment === "premier" ? "pret" : moment === "verrou" ? "attente" : "liste", t0 + d.durees[moment]);
    else if (phase === "attente" && auto && e >= d.durees.attente) { if ($("#echoue").getAttribute("aria-pressed") === "true") { va("echec", t); rates++; } else { de = "verrou"; ouvreApp(t); } }
    // Deux échecs : le téléphone demande de lui-même son code (sa fenêtre à lui, imitée ici).
    else if (phase === "echec" && auto && rates > 1 && e >= 950) { rates = 0; code(0); }
    else if (phase === "sortie" && e >= d.durees.sortie) va("liste", t);
    c = calme() ? cT : borne(c + (cT > c ? 1 : -1) * (t - tP) / 360); tP = t; tel.c = cede(c); kPage = calme() ? 1 : borne((t - tPage) / 620); tSc = calme() ? d.repos[page] : Math.max(0, t - tS0);
    tel.amb = t - tJ; dessine(t - t0);
  };
  const code = (n) => { tapes = n; pts6.forEach((p, i) => p.classList.toggle("mis", i < n)); cT = n >= 0 ? 1 : 0; feuille.setAttribute("aria-hidden", n < 0); };
  const tourne = (p) => { p = Math.max(0, Math.min(d.pages - 1, p)); if (p === page || kPage < 1) return; pageDe = page; page = p; tPage = tS0 = performance.now(); kPage = 0; };
  tel.joue = (m) => { demande(false); rates = 0; sur.hidden = true; fige = false; auto = true; code(-1); c = 0; page = pageDe = 0; kPage = 1; tPage = -1e9; tS0 = performance.now() + 2700; d.fin(); moment = m; de = m === "premier" ? "premier" : "verrou"; t0 = tJ = performance.now(); avant = phase = "intro"; if (!calme()) return; if (m === "sans") { dessine(0); return ouvreApp(); } phase = m === "premier" ? "pret" : "attente"; };
  // Pour les captures : pose un instant précis, sans horloge.
  tel.pose = (m, p, t, n = -1, depuis, pg = [0, 0, 1], cc) => { demande(false); sur.hidden = true; fige = true; [pageDe, page, kPage, tSc = d.repos[page]] = pg; d.fin(); moment = m; phase = p; avant = "intro"; de = depuis || (m === "premier" ? "premier" : "verrou"); tAv = 2400; tel.amb = t + (p === "intro" || p === "pret" ? 0 : 2400); code(n); c = cc ?? cT; tel.c = cede(c); dessine(t); };
  // Un toucher saute l'animation : elle ne retient jamais personne.
  tel.rideau.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) return; if (phase === "intro") { tS0 = Math.min(tS0, performance.now()); va(moment === "premier" ? "pret" : moment === "verrou" ? "attente" : "liste"); } else if (phase === "pret") x0 = e.clientX; });
  // Premier lancement : un glissement ou un toucher passe à la page suivante.
  addEventListener("pointerup", (e) => { if (x0 === null) return; const dx = e.clientX - x0; x0 = null; if (phase === "pret") tourne(page + (dx > 28 ? -1 : 1)); });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if ("p" in b.dataset && phase === "pret") tourne(+b.dataset.p);
    if (b.dataset.a === "deja") { $("#connexion").scrollIntoView({ behavior: calme() ? "auto" : "smooth" }); $("#connexion [data-rejoue]").click(); }
    // « Commencer » enchaîne sur la création de compte (parcours.js), dans le même téléphone.
    if (b.dataset.a === "commencer" && phase === "pret") { if (!window.Parcours) { de = "premier"; return ouvreApp(); } sur.hidden = false; (tel.par ||= Parcours(sur, "creation", {})).joue(); }
    if (b.dataset.a === "encore" && phase === "echec") va("attente");
    // Changer de compte : rien ne part sans la confirmation, et Face ID attend la réponse.
    if (b.dataset.a === "autre") demande(true);
    if (b.dataset.a === "reste") { demande(false); if (phase === "attente") va("attente"); }
    if (b.dataset.a === "part") tel.joue("premier");
    if (b.dataset.a === "annule") code(-1);
    if ("n" in b.dataset && tapes >= 0 && tapes < 6) { code(tapes + 1); if (tapes === 6) setTimeout(() => { code(-1); de = "echec"; ouvreApp(); }, 220); }
  });
  dessine(0); requestAnimationFrame(image);
  return tel;
}

const racine = document.documentElement, tels = {};
const echelle = () => { const n = racine.classList.contains("seul") || innerWidth <= 760 ? 1 : 2, pad = racine.classList.contains("seul") ? 0 : innerWidth <= 760 ? 24 : 48; racine.style.setProperty("--k", Math.min(1, (innerWidth - pad) / (n * L + (n - 1) * 45))); };
const seul = new URLSearchParams(location.search).get("d"), parc = new URLSearchParams(location.search).get("p");
if (seul) racine.classList.add("seul");
if (seul && !parc) { $(`.direction[data-d="${seul}"]`)?.classList.add("vue"); }
echelle(); addEventListener("resize", echelle);
$("#sansphoto").onclick = (e) => e.currentTarget.setAttribute("aria-pressed", racine.classList.toggle("sansphoto"));
$("#echoue").onclick = (e) => e.currentTarget.setAttribute("aria-pressed", e.currentTarget.getAttribute("aria-pressed") !== "true");
Promise.all(["600 40px Titre", "700 40px Titre", "400 16px Texte", "600 16px Texte"].map((f) => document.fonts.load(f))).then(() => {
  for (const el of $$(".tel[data-d]")) if (!seul || (!parc && el.dataset.d === seul)) tels[el.dataset.d] = Tel(el);
  $$(".rejoue button").forEach((b) => b.onclick = () => tels[b.closest(".direction").dataset.d]?.joue(b.dataset.m));
  window.poser = (n, ...a) => tels[n].pose(...a); window.joue = (n, m) => tels[n].joue(m);
  racine.classList.add("pret");
});
