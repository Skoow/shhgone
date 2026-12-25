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

// Face ID. Le cadre : quatre coins qui glissent d'un quart de tour pendant la reconnaissance, une ligne qui balaie le visage.
// Réussite : les coins se rejoignent et la bouche devient la coche. Échec : la bouche et le nez deviennent la croix.
const SOURIRE = [20, 36, 22.2, 38.4, 24.9, 39.6, 28, 39.6, 31.1, 39.6, 33.8, 38.4, 36, 36], COCHE = pt3([17.5, 28.5], [24.5, 35.5], [39, 20.5]), X1 = pt3([19.5, 19.5], [28, 28], [36.5, 36.5]), NEZ = pt3([28, 21], [28, 31], [25.5, 31]), X2 = pt3([36.5, 19.5], [28, 28], [19.5, 36.5]);
const tour = (t) => { const i = Math.min(3, Math.floor(t / 600)); return i + (i < 3 ? cede(borne((t - i * 600) / 460)) : 0); };
function Face(hote, tel) {
  hote.insertAdjacentHTML("beforeend", `<svg class="face" viewBox="0 0 56 56" aria-hidden="true"><rect class="fc" x="5" y="5" width="46" height="46" rx="13"/><path class="fo" d="M20 21v5M36 21v5"/><path class="fn"/><path class="fb"/><path class="fs" d="M16 0H40"/></svg>`);
  const s = hote.lastElementChild, [fc, fo, fn, fb, fs] = s.children;
  return ({ o = 1, t = 0, vie = 0, ok = 0, ko = 0, x = 0 } = {}) => {
    const eo = cede(P(ok, .05, .75, droit)), ek = cede(ko), k = cede(P(ok, 0, .7, droit)), c = tel.c;
    pos(s, o, mele(8 * (1 - o), -304, c), mele(1, .5, c) * (1 + .09 * Math.sin(Math.PI * P(ok, .25, .75, droit))), x);
    s.style.color = `color-mix(in oklch,color-mix(in oklch,var(--txt),var(--pt) ${100 * P(ok, 0, .5, droit)}%),var(--err) ${100 * P(ko, 0, .5, droit)}%)`;
    fc.style.strokeDasharray = `${30.42 + 10 * k} ${10 - 10 * k}`; fc.style.strokeDashoffset = 25.42 + 5 * k - 40.42 * tour(t) * vie;
    fo.style.opacity = 1 - Math.max(P(ok, 0, .35, droit), P(ko, 0, .35, droit));
    fn.setAttribute("d", chemin(NEZ.map((v, i) => mele(v, X2[i], ek)))); fn.style.opacity = 1 - P(ok, 0, .35, droit);
    fb.setAttribute("d", chemin(SOURIRE.map((v, i) => v + (COCHE[i] - v) * eo + (X1[i] - v) * ek * (1 - eo))));
    fs.setAttribute("transform", `translate(0 ${28 - 12.5 * Math.cos(t / 290)})`); fs.style.opacity = .9 * vie * (1 - P(ok, 0, .2, droit)) * (1 - P(ko, 0, .2, droit));
  };
}

// Le logo : le S (tracé de lagon) et son point. Deux façons de le dessiner :
// 1, le trait part du haut et descend, puis le point se pose ; 2, le S est là, éteint, et une lumière le traverse.
function Logo(hote, n, id) {
  hote.insertAdjacentHTML("beforeend", `<svg class="logo" viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="lg${id}" gradientUnits="userSpaceOnUse" x1="0" x2="34"><stop stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="lm${id}" maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140"><g><rect x="-300" y="-150" width="300" height="400" fill="#fff"/><rect y="-150" width="34" height="400" fill="url(#lg${id})"/></g></mask></defs><path class="base" d="${TRACE}"/><path d="${TRACE}"/><circle class="pt" cx="23.500" cy="78" r="5.600"/></svg>`);
  const s = hote.lastElementChild, [, base, trait, pt] = s.children, lum = $("mask g", s), l = trait.getTotalLength(); if (n === 2) trait.setAttribute("mask", `url(#lm${id})`);
  // k : le trait (0 à 1) ; p : le point (0 à 1) ; y, g : place et grandeur ; o : opacité.
  return (k, p, { y = 0, o = 1, g = 1 } = {}) => {
    s.style.opacity = o; s.style.visibility = o > 0 ? "visible" : "hidden"; s.style.transform = `translateY(${y}px) scale(${g})`; base.style.visibility = n === 2 && k > 0 ? "visible" : "hidden"; trait.style.visibility = k > 0 ? "visible" : "hidden";
    if (n === 2) { base.style.opacity = .14 * P(k, 0, .25, droit); lum.setAttribute("transform", `rotate(-24 50 50) translate(${mele(-34, 132, k)})`); }
    else trait.style.strokeDasharray = `${l * k} ${l + 30}`;
    pt.style.opacity = P(p, 0, .6, droit); pt.style.transform = n === 1 ? `translateY(${-10 * (1 - p)}px)` : `scale(${.7 + .3 * p})`;
  };
}

// Premier lancement : quatre pages. Chacune a deux lignes, une précision, une figure au trait du logo et la place du point bleu.
const PG = [
  ["Parle librement.", "Puis ça s'efface.", "Tes messages ne restent pas.", `<path pathLength="1" d="M30 20H70a14 14 0 0 1 14 14V50a14 14 0 0 1-14 14H46L28 79V64a14 14 0 0 1-12-14V34a14 14 0 0 1 14-14z"/><path pathLength="1" d="M33 36H55"/><g class="fin plein"><circle cx="34" cy="49" r="3.300"/><circle cx="46" cy="49" r="3.300" opacity=".5"/><circle cx="58" cy="49" r="3.300" opacity=".22"/></g>`, [68, 36]],
  ["Sans numéro,", "sans e-mail.", "Juste un nom de compte.", `<path pathLength="1" d="M63 50a13 13 0 1 1-26 0a13 13 0 1 1 26 0"/><path pathLength="1" d="M63 37V54a9 9 0 0 0 18 0V50A31 31 0 1 0 66 76.500"/>`, [84, 79]],
  ["Même nous,", "on ne peut rien lire.", "Tout est chiffré sur ton téléphone.", `<path pathLength="1" d="M35 44V33a15 15 0 0 1 30 0V44"/><rect pathLength="1" x="24" y="44" width="52" height="40" rx="12"/>`, [50, 64]],
  ["Ton visage", "ouvre l'app.", "Face ID ou le code de ton téléphone.", `<rect class="fin" x="14" y="14" width="72" height="72" rx="20" stroke-dasharray="49.420 14" stroke-dashoffset="40.420"/><path pathLength="1" d="M36 37v8M64 37v8"/><path pathLength="1" d="M50 37v15h-5"/><path pathLength="1" d="M36 64c8 7 20 7 28 0"/>`, [86, 50]],
];
const PAGES = `<div class="pages">${PG.map((p) => `<div class="pg"><svg class="fg" viewBox="0 0 100 100" aria-hidden="true">${p[3]}</svg><p class="l1"><span>${p[0]}</span></p><p class="l2"><span>${p[1]}</span></p><p class="petit"><span>${p[2]}</span></p></div>`).join("")}<svg class="fg fgp" viewBox="0 0 100 100" aria-hidden="true"><circle r="5.400"/></svg><div class="tr">${PG.map((p, i) => `<button data-p="${i}" aria-label="Page ${i + 1} sur ${PG.length}"><i></i></button>`).join("")}</div></div>`;
const ECHEC = `<div class="echec"><div class="choix2"><button class="bt plein" data-a="encore">Réessayer</button><button class="bt" data-a="code">Code du téléphone</button></div></div>`;
// Le compte : un portrait sobre, en tons du fond ; sans photo, l'initiale.
const COMPTE = `<div class="moi"><svg viewBox="0 0 120 120" aria-hidden="true"><path d="M12 120c2-23 21-34 48-34s46 11 48 34z" fill="var(--pa1)"/><rect x="50.500" y="64" width="19" height="28" rx="9.500" fill="var(--pa3)"/><ellipse cx="60" cy="52" rx="19" ry="22" fill="var(--pa2)"/><path d="M40 53c-4-21 7-33 21-33 16 0 25 12 19 32-3-10-9-15-19-16-10 0-16 6-21 17z" fill="var(--pa1)"/></svg><b>H</b></div><p class="nom">Hugo</p><p class="pseudo">@hugom</p>`;
// Une ligne monte de derrière son bord (k de 0 à 1).
const ligne = (p, k) => { p.style.visibility = k > 0 ? "visible" : "hidden"; p.firstChild.style.transform = `translateY(${(1 - k) * 112}%)`; p.style.opacity = P(k, 0, .5, droit); };
const secoue = (t) => { const p = P(t, 0, 440, droit); return 9 * Math.sin(p * 9.42) * (1 - p); };
// Le mot s'écrit à la taille où son S, resté seul, est exactement le logo.
const MILIEU = [L / 2, H / 2, .92 / 1.43];

// L'écran de lancement. n : 1 thème clair, 2 thème foncé (même trait), 3 thème foncé (la lumière allume le S).
// Sans verrou : le logo se dessine au milieu, puis l'app prend sa place. Avec verrou ou au premier lancement : le logo monte en haut et laisse la place.
function Lancement(tel, n) {
  const r = tel.rideau, mode = n === 3 ? 2 : 1; r.innerHTML = `<div class="fd"></div>${ETAT}${COMPTE}<p class="lib" role="status"><span>Face ID</span><span>Pas reconnu</span></p>${PAGES}<button class="bt plein commencer" data-a="commencer">Commencer</button>${ECHEC}`;
  const logo = Logo(r, mode, n), mot = Mot(r), face = Face(r, tel), moi = $(".moi", r), nom = $(".nom", r), pseudo = $(".pseudo", r), lib = $(".lib", r), bouton = $(".commencer", r), pgs = $$(".pg", r), point = $(".fgp", r), pc = point.firstElementChild, traits = $$(".tr i", r), tr = $(".tr", r), boite = $(".pages", r);
  mot.place(...MILIEU);
  let pg = { de: 0, a: 0, k: 1 };
  // Le logo en haut (h de 0 à 1), encore un peu plus haut et plus petit quand la feuille du code est ouverte.
  const haut = (h) => ({ y: mele(-314 * h, -340, tel.c), g: mele(mele(1, .5, h), .4, tel.c) });
  const file = (x) => 1 - (1 - x) ** 2.6, trace = (t, plus) => mode === 1 ? logo(P(t, 20, 400, file), P(t, 330, 170), plus) : logo(P(t, 0, 440, doux), P(t, 320, 160), plus);
  // Le passage vers l'app (q de 0 à 1) : le lancement s'efface, la liste arrive de très près.
  const passe = (q) => { const e = pose(q); r.style.opacity = q > 0 ? 1 - P(q, 0, .8, droit) : ""; tel.liste.style.transform = q > 0 && q < 1 ? `scale(${.965 + .035 * e})` : ""; tel.liste.style.opacity = q > 0 && q < 1 ? P(q, 0, .7, droit) : ""; tel.liste.style.visibility = q > 0 ? "" : "hidden"; };
  // Le compte : la photo, le nom, le nom de compte ; ils se resserrent sous le logo quand la feuille du code est ouverte.
  const compte = (ka, kn = ka, kp = ka) => { const c = tel.c; pos(moi, P(ka, 0, .6, droit), mele(14 * (1 - ka), -166, c), mele(.9 + .1 * ka, .633, c)); pos(nom, P(kn, 0, .7, droit), mele(10 * (1 - kn), -206, c), mele(1, .8, c)); pos(pseudo, P(kp, 0, .7, droit), mele(8 * (1 - kp), -211, c), mele(1, .92, c)); };
  const libelle = (o, ko = 0, x = 0) => { pos(lib, o, mele(6 * (1 - o), -326, tel.c), 1, x); lib.firstChild.style.opacity = 1 - P(ko, 0, .5, droit); lib.lastChild.style.opacity = P(ko, .4, .6, droit); };
  // Les pages du premier lancement. t : l'entrée de la première page ; ensuite, de la page « de » à la page « a » (k de 0 à 1).
  const pages = (t) => {
    boite.style.display = ""; const { de, a, k } = pg, sens = a < de ? -1 : 1, change = de !== a && k < 1, e = cede(k);
    pgs.forEach((p, i) => {
      const [fg, l1, l2, p1] = p.children; let o = 0, x = 0, kf = 1, k1 = 1, k2 = 1, k3 = 1;
      if (i === a && !change) { o = 1; if (t < 1e6) { kf = P(t, 2700, 640, cede); k1 = P(t, 2780, 560); k2 = P(t, 2880, 560); k3 = P(t, 3060, 480); } }
      else if (i === a) { o = P(k, .3, .36, droit); x = sens * 30 * (1 - P(k, .3, .7)); kf = P(k, .36, .64, cede); }
      else if (i === de && change) { o = 1 - P(k, 0, .3, droit); x = -sens * 30 * P(k, 0, .34, (v) => v * v); }
      if (!o) k1 = k2 = k3 = 0;
      p.style.visibility = o > 0 ? "visible" : "hidden"; p.style.opacity = o; fg.style.transform = `translateX(${x * .6}px)`; fg.style.opacity = P(kf, 0, .08, droit);
      for (const c of fg.children) if (c.hasAttribute("pathLength")) c.style.strokeDashoffset = 1 - kf; else c.style.opacity = P(kf, .55, .45, droit);
      for (const [l, kl, d] of [[l1, k1, 1], [l2, k2, 1.25], [p1, k3, 1.5]]) { ligne(l, kl); l.style.transform = `translateX(${x * d}px)`; }
    });
    const d = PG[de][4], f = PG[a][4], op = t < 1e6 && !change ? P(t, 3140, 300) : 1;
    pos(point, op); pc.setAttribute("cx", mele(d[0], f[0], change ? e : 1)); pc.setAttribute("cy", mele(d[1], f[1], change ? e : 1)); pc.setAttribute("r", 5.4 * (.6 + .4 * op) * (1 + (change ? .22 * Math.sin(Math.PI * k) : 0)));
    const ot = t < 1e6 ? P(t, 3150, 400) : 1; pos(tr, ot, 6 * (1 - ot));
    traits.forEach((i, j) => { const w = j === a ? (change ? e : 1) : j === de && change ? 1 - e : 0; i.style.width = `${7 + 15 * w}px`; i.style.opacity = .28 + .72 * w; });
  };
  const sanspages = () => { boite.style.display = "none"; vu(bouton, 0); mot.etat(0, 0, 0, 0); };
  const premier = (t) => {
    passe(0); compte(0); face({ o: 0 }); libelle(0);
    const ecrit = t < 2290; mot.etat(P(t, 80, 1050, droit), P(t, 1190, 400, droit), P(t, 1850, 420, droit), ecrit ? 1 : 0); logo(1, 1, ecrit ? { o: 0 } : haut(P(t, 2290, 600, cede)));
    pages(t); const ob = P(t, 3250, 380); vu(bouton, ob, 10 * (1 - ob));
  };
  return {
    durees: { premier: 3700, verrou: 1400, sans: 760, sortie: 820, attente: 1900 },
    pages: PG.length, page(p) { pg = p; },
    premier, pret: () => premier(1e9),
    verrou(t) { passe(0); sanspages(); trace(t, haut(P(t, 430, 520, cede))); compte(P(t, 700, 440), P(t, 790, 420), P(t, 860, 420)); face({ o: P(t, 960, 380) }); libelle(P(t, 1020, 340)); },
    attente(t, avant) { const ko = avant === "echec" ? 1 - P(t, 0, 320, droit) : 0; passe(0); sanspages(); logo(1, 1, haut(1)); compte(1); face({ t, vie: P(t, avant === "echec" ? 240 : 0, 420, doux), ko }); libelle(1, ko); },
    echec(t) { const x = secoue(t - 70); passe(0); sanspages(); logo(1, 1, haut(1)); compte(1); face({ ko: P(t, 0, 380, droit), x }); libelle(1, P(t, 40, 300, droit), x); },
    sortie(t, de) {
      if (de === "premier") { premier(1e9); return passe(P(t, 60, 300, droit)); }
      const ko = de === "echec" ? 1 - P(t, 0, 300, droit) : 0; sanspages(); logo(1, 1, haut(1)); compte(1); face({ ok: P(t, 0, 440, droit), ko }); libelle(1, ko); passe(P(t, 540, 260, droit));
    },
    sans(t) { const q = P(t, 520, 240, droit); sanspages(); compte(0); face({ o: 0 }); libelle(0); trace(t, { g: 1 + .1 * pose(q) }); passe(q); },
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
// Un téléphone : la liste, le rideau d'une direction, et le déroulé des moments.
function Tel(el) {
  el.innerHTML = `<div class="liste">${LISTE}</div><div class="rideau"></div><div class="feuille" role="dialog" aria-label="Code du téléphone" aria-hidden="true"><h3>Code du téléphone</h3><div class="pts6">${"<i></i>".repeat(6)}</div><div class="touches">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-n>${n}</button>`).join("")}<span></span><button data-n>0</button><button class="annule" data-a="annule">Annuler</button></div></div>`;
  // amb : le temps écoulé depuis le début du moment, pour ce qui bouge sans s'arrêter d'une phase à l'autre (onde, vagues).
  const tel = { el, liste: $(".liste", el), rideau: $(".rideau", el), amb: 0, c: 0 }, d = Lancement(tel, +el.dataset.d), echec = $(".echec", tel.rideau), feuille = $(".feuille", el), pts6 = $$(".pts6 i", el);
  let moment = "verrou", phase = "attente", avant = "intro", t0 = performance.now(), tJ = t0, tAv = 0, de = "verrou", fige = false, auto = false, tapes = 0, c = 0, cT = 0, tP = t0, page = 0, pageDe = 0, tPage = -1e9, kPage = 1, x0 = null;
  const dessine = (t) => {
    tel.rideau.hidden = phase === "liste"; el.dataset.phase = phase;
    const o = phase === "echec" ? P(t, 180, 320) : phase === "sortie" && de === "echec" ? 1 - P(t, 0, 140, droit) : 0; vu(echec, o * (1 - tel.c), phase === "echec" ? 8 * (1 - o) : 0);
    feuille.style.transform = `translateY(${(1 - tel.c) * 102}%)`; feuille.style.visibility = tel.c > 0 ? "visible" : "hidden"; d.page({ de: pageDe, a: page, k: kPage });
    if (phase === "intro") d[moment](t); else if (phase === "pret") d.pret(); else if (phase === "attente") d.attente(calme() ? 1750 : t, avant); else if (phase === "echec") d.echec(calme() ? 1e9 : t); else if (phase === "sortie") d.sortie(t, de, tAv); else d.fin();
  };
  const va = (p, t = performance.now()) => { tAv = t - t0; avant = phase; phase = p; t0 = t; };
  // Mouvement réduit : pas de sortie animée, un fondu court.
  const ouvreApp = (t) => { if (!calme()) return va("sortie", t); fige = true; tel.rideau.classList.add("fondu"); setTimeout(() => { tel.rideau.classList.remove("fondu"); fige = false; va("liste"); }, 160); };
  const image = (t) => {
    requestAnimationFrame(image); if (fige || document.hidden) return; const e = t - t0;
    if (phase === "intro" && e >= d.durees[moment]) va(moment === "premier" ? "pret" : moment === "verrou" ? "attente" : "liste", t0 + d.durees[moment]);
    else if (phase === "attente" && auto && e >= d.durees.attente) { if ($("#echoue").getAttribute("aria-pressed") === "true") va("echec", t); else { de = "verrou"; ouvreApp(t); } }
    else if (phase === "sortie" && e >= d.durees.sortie) va("liste", t);
    c = calme() ? cT : borne(c + (cT > c ? 1 : -1) * (t - tP) / 360); tP = t; tel.c = cede(c); kPage = calme() ? 1 : borne((t - tPage) / 620);
    tel.amb = t - tJ; dessine(t - t0);
  };
  const code = (n) => { tapes = n; pts6.forEach((p, i) => p.classList.toggle("mis", i < n)); cT = n >= 0 ? 1 : 0; feuille.setAttribute("aria-hidden", n < 0); };
  const tourne = (p) => { p = Math.max(0, Math.min(d.pages - 1, p)); if (p === page || kPage < 1) return; pageDe = page; page = p; tPage = performance.now(); kPage = 0; };
  tel.joue = (m) => { fige = false; auto = true; code(-1); c = 0; page = pageDe = 0; kPage = 1; tPage = -1e9; d.fin(); moment = m; de = m === "premier" ? "premier" : "verrou"; t0 = tJ = performance.now(); avant = phase = "intro"; if (!calme()) return; if (m === "sans") { dessine(0); return ouvreApp(); } phase = m === "premier" ? "pret" : "attente"; };
  // Pour les captures : pose un instant précis, sans horloge.
  tel.pose = (m, p, t, n = -1, depuis, pg = [0, 0, 1], cc) => { fige = true; [pageDe, page, kPage] = pg; d.fin(); moment = m; phase = p; avant = "intro"; de = depuis || (m === "premier" ? "premier" : "verrou"); tAv = 2400; tel.amb = t + (p === "intro" || p === "pret" ? 0 : 2400); code(n); c = cc ?? cT; tel.c = cede(c); dessine(t); };
  // Un toucher saute l'animation : elle ne retient jamais personne.
  tel.rideau.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) return; if (phase === "intro") va(moment === "premier" ? "pret" : moment === "verrou" ? "attente" : "liste"); else if (phase === "pret") x0 = e.clientX; });
  // Premier lancement : un glissement ou un toucher passe à la page suivante.
  addEventListener("pointerup", (e) => { if (x0 === null) return; const dx = e.clientX - x0; x0 = null; if (phase === "pret") tourne(page + (dx > 28 ? -1 : 1)); });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if ("p" in b.dataset && phase === "pret") tourne(+b.dataset.p);
    if (b.dataset.a === "commencer" && phase === "pret") { de = "premier"; ouvreApp(); }
    if (b.dataset.a === "encore" && phase === "echec") va("attente");
    if (b.dataset.a === "code" && phase === "echec") code(0);
    if (b.dataset.a === "annule") code(-1);
    if ("n" in b.dataset && tapes >= 0 && tapes < 6) { code(tapes + 1); if (tapes === 6) setTimeout(() => { code(-1); de = "echec"; ouvreApp(); }, 220); }
  });
  dessine(0); requestAnimationFrame(image);
  return tel;
}

const racine = document.documentElement, tels = {};
const echelle = () => { const n = racine.classList.contains("seul") || innerWidth <= 760 ? 1 : 3, pad = racine.classList.contains("seul") ? 0 : innerWidth <= 760 ? 24 : 48; racine.style.setProperty("--k", Math.min(1, (innerWidth - pad) / (n * L + (n - 1) * 45))); };
const seul = new URLSearchParams(location.search).get("d");
if (seul) { racine.classList.add("seul"); $(`.direction[data-d="${seul}"]`)?.classList.add("vue"); }
echelle(); addEventListener("resize", echelle);
$("#sansphoto").onclick = (e) => e.currentTarget.setAttribute("aria-pressed", racine.classList.toggle("sansphoto"));
$("#echoue").onclick = (e) => e.currentTarget.setAttribute("aria-pressed", e.currentTarget.getAttribute("aria-pressed") !== "true");
Promise.all(["600 40px Titre", "700 40px Titre", "400 16px Texte", "600 16px Texte"].map((f) => document.fonts.load(f))).then(() => {
  for (const el of $$(".tel")) if (!seul || el.dataset.d === seul) tels[el.dataset.d] = Tel(el);
  $$(".rejoue button").forEach((b) => b.onclick = () => tels[b.closest(".direction").dataset.d].joue(b.dataset.m));
  window.poser = (n, ...a) => tels[n].pose(...a); window.joue = (n, m) => tels[n].joue(m);
  racine.classList.add("pret");
});
