"use strict";
// Ouverture de l'app : trois directions, trois moments chacune (premier lancement, avec verrou, sans verrou).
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
let C = {};
const couleurs = () => { const s = getComputedStyle(document.documentElement); for (const n of ["fond", "grain", "encre"]) C[n] = s.getPropertyValue("--" + n).trim(); };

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
    // Où se trouve le point du S seul, à l'écran.
    point: (cx, cy, T) => [cx - 37.9 * T, cy + 40 * T],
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
    // Le trait du S rentre dans son point (k de 0 à 1) ; point(o) règle l'opacité du point.
    rentre(k) { const x = pas[0]; x.p.style.strokeDashoffset = -x.l * k; x.p.style.visibility = k < 1 ? "visible" : "hidden"; },
    encre(o) { plume.style.opacity = o; },
  };
}

// La photo de profil : un portrait dessiné, à plat ; sans photo (.sansphoto), l'initiale sur un aplat.
const PORTRAIT = `<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" fill="#EBD2A8"/><path d="M12 100c0-19 15-29 38-29s38 10 38 29z" fill="#22356F"/><rect x="42.500" y="55" width="15" height="21" rx="7" fill="#C98E68"/><ellipse cx="50" cy="45" rx="15.500" ry="17.500" fill="#E2A77F"/><path d="M33.500 46c-3-17 5-27 17-27 13 0 20 9 16 26-2-8-7-13-16-14-8 0-13 5-17 15z" fill="#2A1B14"/></svg>`;
const photo = (c = "") => `<span class="photo ${c}">${PORTRAIT}<b>H</b></span>`;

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
const QUI = `<div class="qui"><b>Hugo</b><span>@hugom</span></div>`;
const DIT = `<div class="dit"><p class="l1"><span>Parle librement.</span></p><p class="l2"><span>Puis ça s'efface.</span></p><p class="petit p1"><span>Sans numéro, sans e-mail.</span></p><p class="petit p2"><span>Même nous, on ne lit rien.</span></p></div>`;
const ECHEC = `<div class="echec"><p role="status">Pas reconnu</p><div class="choix2"><button class="bt" data-a="encore">Réessayer</button><button class="bt gris" data-a="code">Code du téléphone</button></div></div>`;
// Les deux grandes lignes tiennent dans la largeur, quelle que soit la police chargée.
const ajuste = (r, haut) => { const ls = $$(".l1,.l2", r), w = Math.max(...ls.map((p) => p.firstChild.offsetWidth)), fs = Math.min(40, 40 * 322 / w); ls.forEach((p, i) => { p.style.fontSize = fs + "px"; p.style.top = haut + i * fs * 1.2 + "px"; }); return haut + 2 * fs * 1.2; };

// 1. Rideau de points. Un tissu de points couvre l'app ; la photo et les phrases y viennent en points ; pour ouvrir, chaque point devient un trou, depuis la photo.
function D1(tel) {
  const r = tel.rideau; r.innerHTML = `<canvas></canvas>${ETAT}${photo()}${QUI}${DIT}<button class="bt commencer" data-a="commencer">Commencer</button>${ECHEC}`;
  const cv = $("canvas", r), c = cv.getContext("2d"), dpr = Math.min(2, devicePixelRatio || 1); cv.width = L * dpr; cv.height = H * dpr;
  const mot = Mot(r), qui = $(".qui", r), etat = $(".etat", r), bouton = $(".commencer", r), [l1, l2, p1, p2] = $$(".dit p", r);
  const bas = ajuste(r, 336); p1.style.top = bas + 18 + "px"; p2.style.top = bas + 18 + 25 + "px";
  const PAS = 26, pts = []; for (let j = 0; j < 33; j++) for (let i = 0; i < 15; i++) pts.push([13 + PAS * i, 6 + PAS * j]);
  // Une ligne de texte, échantillonnée en points.
  const semis = (p) => {
    const cs = getComputedStyle(p), w = p.firstChild.offsetWidth + 6, h = p.offsetHeight, o = document.createElement("canvas"); o.width = w; o.height = h;
    const k = o.getContext("2d", { willReadFrequently: true }); k.font = `${cs.fontWeight} ${cs.fontSize} Titre`; k.letterSpacing = cs.letterSpacing;
    const m = k.measureText(p.textContent); k.fillText(p.textContent, 0, (h - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent);
    const d = k.getImageData(0, 0, w, h).data, g = []; for (let y = 1.5; y < h; y += 3.6) for (let x = 1.5; x < w; x += 3.6) if (d[((y | 0) * w + (x | 0)) * 4 + 3] > 120) g.push([x, y]);
    return { g, x: p.offsetLeft, y: p.offsetTop, w };
  };
  const lignes = [semis(l1), semis(l2)];
  // onde : la respiration du tissu (0 à 1) ; q1, q2 : les deux lignes s'écrivent ; trou : [x, y, avancée], l'ouverture.
  const tissu = (t, onde, q1 = 0, q2 = 0, trou) => {
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = "source-over"; c.globalAlpha = 1; c.clearRect(0, 0, L, H);
    if (trou && trou[2] >= 1) return;
    c.fillStyle = C.fond; c.fillRect(0, 0, L, H); c.fillStyle = C.grain; c.beginPath();
    for (const [x, y] of pts) { const a = 1.2 + 1.5 * onde * Math.max(0, Math.sin(t / 3600 * 6.2832 - (x + y * .8) / 95)) ** 2; c.moveTo(x + a, y); c.arc(x, y, a, 0, 6.2832); }
    c.fill(); c.fillStyle = C.encre;
    [q1, q2].forEach((q, n) => { if (q <= 0 || q >= 1) return; const l = lignes[n]; c.globalAlpha = 1 - P(q, .84, .16, droit); c.beginPath();
      for (const [x, y] of l.g) { const a = 1.7 * pose(borne((q - x / l.w * .5) / .32)); if (a > .05) { c.moveTo(l.x + x + a, l.y + y); c.arc(l.x + x, l.y + y, a, 0, 6.2832); } } c.fill(); });
    c.globalAlpha = 1;
    if (trou && trou[2] > 0) { c.globalCompositeOperation = "destination-out"; c.beginPath();
      for (const [x, y] of pts) { const a = PAS * .74 * doux(borne((trou[2] - Math.hypot(x - trou[0], y - trou[1]) / 900 * .62) / .38)); if (a > .05) { c.moveTo(x + a, y); c.arc(x, y, a, 0, 6.2832); } } c.fill(); }
  };
  const V = [195, 112, .47], PH = [195, 330], M1 = [195, 300, .72], M2 = [62, 286, .42], ph = $(".photo", r);
  const textes = (q1, q2, o3, ob) => { vu(l1, P(q1, .8, .16, droit)); vu(l2, P(q2, .8, .16, droit)); vu(p1, o3, 6 * (1 - o3)); vu(p2, o3, 6 * (1 - o3)); vu(bouton, ob, 8 * (1 - ob)); };
  // La photo vient en trame : des points qui grossissent jusqu'à se toucher (k de 0 à 1), et repart de même.
  const trame = (k, x = 0) => { const a = 6.7 * k; ph.style.visibility = k > 0 ? "visible" : "hidden"; ph.style.transform = x ? `translateX(${x}px)` : ""; ph.style.webkitMaskImage = ph.style.maskImage = k < 1 ? `radial-gradient(circle,#000 ${a}px,#0000 ${a + .7}px)` : "none"; };
  return {
    durees: { premier: 4500, verrou: 2000, sans: 900, sortie: 720 },
    premier(t) {
      vu(qui, 0); vu(etat, 1); trame(0); const k = P(t, 2250, 520, cede);
      mot.place(mele(M1[0], M2[0], k), mele(M1[1], M2[1], k), mele(M1[2], M2[2], k)); mot.etat(P(t, 80, 1050, droit), P(t, 1190, 400, droit), P(t, 1850, 420, droit));
      const q1 = P(t, 2650, 760, droit), q2 = P(t, 3120, 760, droit); textes(q1, q2, P(t, 3800, 320), P(t, 4050, 380)); tissu(0, 0, q1, q2);
    },
    // Le nom s'écrit en haut (geste validé) pendant que la photo et le nom du compte arrivent : rien n'attend la fin de l'écriture.
    verrou(t) { textes(0, 0, 0, 0); vu(etat, 1); mot.place(...V); mot.etat(P(t, 80, 850, droit), P(t, 980, 320, droit), P(t, 1500, 420, droit)); trame(P(t, 200, 620, doux)); const o = P(t, 620, 320); vu(qui, o, 8 * (1 - o)); tissu(0, 0); },
    attente(t) { textes(0, 0, 0, 0); vu(etat, 1); mot.place(...V); mot.etat(1, 1, 1); trame(1); vu(qui, 1); tissu(t, P(t, 0, 900, doux)); },
    echec(t) { textes(0, 0, 0, 0); vu(etat, 1); const p = P(t, 0, 420, droit); mot.place(...V); mot.etat(1, 1, 1); trame(1, 9 * Math.sin(p * 9.42) * (1 - p)); vu(qui, 1); tissu(0, 0); },
    sortie(t, de, tAv) {
      const o = 1 - P(t, 0, 160, droit); vu(etat, o);
      if (de === "premier") { trame(0); mot.place(...M2); mot.etat(1, 1, 1, o); vu(qui, 0); textes(1, 1, o, o); l1.style.opacity = l2.style.opacity = o; return tissu(0, 0, 0, 0, [195, 743, P(t, 80, 700, droit)]); }
      textes(0, 0, 0, 0); mot.place(...V); mot.etat(1, 1, 1, o); trame(1 - P(t, 60, 340, doux)); vu(qui, o);
      tissu(tAv + t, de === "echec" ? 0 : 1 - P(t, 0, 220, droit), 0, 0, [...PH, P(t, 40, 660, droit)]);
    },
    sans(t) { textes(0, 0, 0, 0); const o = 1 - P(t, 400, 160, droit); vu(etat, o); mot.place(...V); mot.etat(1, 1, 1, o); trame(t < 420 ? P(t, 0, 260) : 1 - P(t, 420, 300, doux)); vu(qui, Math.min(P(t, 40, 180), o)); tissu(0, 0, 0, 0, [...PH, P(t, 380, 500, droit)]); },
    fin() {},
  };
}

// 2. Le point. Écran vide ; le point bleu fait tout : il écrit, il devient la photo, un trait fin en fait le tour pendant Face ID,
// puis la photo rejoint sa place dans la barre d'onglets pendant que l'app s'ouvre en iris derrière elle.
function D2(tel) {
  const r = tel.rideau; r.innerHTML = `${ETAT}<svg class="arc" viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="72" pathLength="100"/></svg>${QUI}${DIT}<button class="bt commencer" data-a="commencer"><svg aria-hidden="true"><rect pathLength="1" x=".75" y=".75" width="324.500" height="52.500" rx="15.250"/></svg><span>Commencer</span></button><i class="stylo"></i>${ECHEC}`;
  const iris = document.createElement("i"); iris.className = "iris"; tel.el.append(iris); tel.el.insertAdjacentHTML("beforeend", photo("vol"));
  const vol = $(".vol", tel.el), cible = $(".onglets .photo", tel.liste), arc = $(".arc", r), tour = $("circle", arc);
  const mot = Mot(r), qui = $(".qui", r), etat = $(".etat", r), stylo = $(".stylo", r), bouton = $(".commencer", r), cadre = $("rect", bouton), mention = $("span", bouton), lignes = $$(".dit p", r);
  const bas = ajuste(r, 336); lignes[2].style.top = bas + 18 + "px"; lignes[3].style.top = bas + 18 + 25 + "px"; cadre.style.strokeDasharray = "1 1";
  const met = (x, y, d = 16, o = 1) => { stylo.style.transform = `translate(${x}px,${y}px) scale(${d / 16})`; stylo.style.opacity = o; };
  // L'iris : la liste, posée devant, se découvre dans un rond qui grandit depuis (x, y) ; un trait bleu borde l'ouverture.
  const ouvre = (x, y, q, d0 = 16, R0 = 0) => {
    if (q <= 0) { tel.liste.style.clipPath = "circle(0px at 0 0)"; iris.style.display = "none"; return; }
    const R = mele(R0, Math.max(Math.hypot(x, y), Math.hypot(L - x, y), Math.hypot(x, H - y), Math.hypot(L - x, H - y)) + 8, doux(q)), w = R0 ? 2 : mele(d0 / 2, 1.5, P(q, 0, .3));
    tel.liste.style.clipPath = `circle(${R}px at ${x}px ${y}px)`; tel.liste.style.transformOrigin = `${x}px ${y}px`; tel.liste.style.transform = `scale(${1.05 - .05 * doux(q)})`;
    iris.style.cssText = `display:block;width:${2 * (R + w)}px;height:${2 * (R + w)}px;transform:translate(${x - R - w}px,${y - R - w}px);border-width:${w}px;opacity:${1 - P(q, .7, .3, droit)}`;
  };
  const PH = [195, 318], V = [195, 318, .6], M1 = [195, 318, .7], M2 = [62, 286, .42], but = [cible.offsetParent.offsetLeft + cible.offsetLeft + 20, cible.offsetParent.offsetTop + cible.offsetTop + 20];
  // La photo : d'abord le point bleu (o = 0), puis le disque où elle se révèle (o = 1) ; f, son vol vers sa place dans la barre d'onglets.
  const porte = (x, y, d, o, f = 0) => { const k = cede(f), t = mele(d, 40, k); vol.style.cssText = `visibility:visible;--t:${t}px;--o:${o};border-radius:${mele(50, 36, k)}%;transform:translate(${mele(x, but[0], k) - t / 2}px,${mele(y, but[1], k) - t / 2}px)`; };
  // Le trait qui fait le tour de la photo : len sur 100, rot en degrés. Jamais un anneau qui reste.
  const trace = (len, rot = 0) => { arc.style.visibility = len > 0 ? "visible" : "hidden"; arc.style.transform = `rotate(${rot}deg)`; tour.style.strokeDasharray = `${len} 100`; };
  const tourne = (t) => [22 + 8 * Math.sin(t / 1700), t / 2600 * 360 - 90];
  // Premier lancement : le chemin du point, d'une ligne à l'autre, puis autour du bouton.
  const pt2 = mot.point(...M2), B = [32, bouton.offsetTop], lc = cadre.getTotalLength(), etapes = []; let h = 2700;
  for (const [i, p] of lignes.entries()) { const d = i < 2 ? 380 : 230; etapes.push({ p, t0: h + 110, d, x: p.offsetLeft, y: p.offsetTop + p.offsetHeight * .58, w: p.firstChild.offsetWidth }); h += 110 + d; }
  const tb = h + 150, DB = 520, fin1 = tb + DB + 340;
  const ecrit = (t) => {
    let pos = pt2, o = P(t, 2620, 100, droit);
    for (const e of etapes) {
      const p = P(t, e.t0, e.d, doux); e.p.style.clipPath = `inset(-6px ${(1 - p) * 100}% -6px -6px)`; e.p.style.visibility = p > 0 ? "visible" : "hidden"; e.p.style.opacity = 1; e.p.style.transform = "";
      if (t >= e.t0 - 110) { const s = P(t, e.t0 - 110, 110, doux); pos = t < e.t0 ? [mele(pos[0], e.x, s), mele(pos[1], e.y, s) - 9 * Math.sin(Math.PI * s)] : [e.x + p * e.w, e.y + 2.2 * Math.sin(p * e.w / 7)]; }
    }
    const pb = P(t, tb, DB, doux); cadre.style.strokeDashoffset = 1 - pb; cadre.style.fillOpacity = P(t, tb + 380, 260, droit); vu(bouton, t >= tb ? 1 : 0); mention.style.opacity = P(t, tb + 330, 260, droit);
    if (t >= tb - 150) { const s = P(t, tb - 150, 150, doux), q = cadre.getPointAtLength(pb * lc), a = [B[0] + q.x - .75, B[1] + q.y - .75]; pos = t < tb ? [mele(pos[0], a[0], s), mele(pos[1], a[1], s)] : a; }
    if (t >= tb + DB) { const s = P(t, tb + DB, 300, doux); pos = [mele(pos[0], pt2[0], s), mele(pos[1], pt2[1], s) - 26 * Math.sin(Math.PI * s)]; o = 1 - P(t, tb + DB + 280, 60, droit); }
    met(pos[0], pos[1], mele(5.6 * 2 * 1.43 * M2[2], 11, P(t, 2620, 120) - P(t, tb + DB, 300)), o);
  };
  // Hors premier lancement : ni phrases, ni bouton, ni point d'écriture, ni logo.
  const vide = () => { lignes.forEach((p) => vu(p, 0)); vu(bouton, 0); met(0, 0, 16, 0); };
  return {
    durees: { premier: fin1, verrou: 1080, sans: 900, sortie: 800 },
    premier(t) {
      vu(qui, 0); vu(etat, 1); trace(0); vol.style.visibility = "hidden"; ouvre(0, 0, 0); const k = P(t, 2260, 480, cede);
      mot.place(mele(M1[0], M2[0], k), mele(M1[1], M2[1], k), mele(M1[2], M2[2], k)); mot.etat(P(t, 80, 1050, droit), P(t, 1190, 400, droit), P(t, 1850, 420, droit)); ecrit(t);
    },
    // Le S rentre dans son point ; le point vient au milieu, grandit en disque, et la photo s'y révèle ; le nom se pose dessous.
    verrou(t) {
      vide(); vu(etat, 1); ouvre(0, 0, 0); trace(0); mot.place(...V); mot.etat(1, 1, 1, 1 - P(t, 300, 60, droit)); mot.rentre(P(t, 60, 260)); mot.encre(0);
      const a = mot.point(...V), k = P(t, 240, 300, cede); porte(mele(a[0], PH[0], k), mele(a[1], PH[1], k), mele(mele(9.6, 16, k), 132, P(t, 500, 440)), P(t, 640, 280, droit)); const o = P(t, 760, 300); vu(qui, o, 8 * (1 - o));
    },
    attente(t) { vide(); vu(etat, 1); ouvre(0, 0, 0); mot.etat(1, 1, 1, 0); porte(...PH, 132, 1); const [l, a] = tourne(t); trace(l * P(t, 0, 500, doux), a); vu(qui, 1); },
    echec(t) { vide(); vu(etat, 1); ouvre(0, 0, 0); mot.etat(1, 1, 1, 0); const p = P(t, 0, 420, droit); porte(PH[0] + 10 * Math.sin(p * 9.42) * (1 - p), PH[1], 132, 1); trace(0); vu(qui, 1); },
    sortie(t, de, tAv) {
      vu(etat, 1 - P(t, 0, 160, droit)); mot.etat(1, 1, 1, 0);
      if (de === "premier") { const o = 1 - P(t, 0, 160, droit); mot.place(...M2); mot.etat(1, 1, 1, o); trace(0); vol.style.visibility = "hidden"; lignes.forEach((p) => vu(p, o)); vu(bouton, o); met(0, 0, 16, 0); return ouvre(195, B[1] + 27, P(t, 40, 640, droit), 10); }
      // Le trait finit son tour, puis devient le bord de l'iris ; la photo s'envole vers la barre d'onglets.
      vide(); vu(qui, 1 - P(t, 120, 160, droit)); cible.style.visibility = "hidden"; const [l, a] = de === "echec" ? [0, -90] : tourne(tAv), q = P(t, 220, 560, droit);
      trace(q > 0 ? 0 : mele(l, 100, P(t, 0, 220)), a + t / 2600 * 360); porte(...PH, 132, 1, P(t, 220, 540, droit)); ouvre(...PH, q, 16, 72);
    },
    sans(t) {
      vide(); trace(0); mot.etat(1, 1, 1, 0); vu(etat, 1 - P(t, 430, 160, droit)); cible.style.visibility = "hidden"; const f = P(t, 430, 470, droit);
      porte(...PH, mele(16, 132, P(t, 0, 300)), P(t, 110, 200, droit), f); vu(qui, Math.min(P(t, 150, 200), 1 - P(t, 430, 140, droit))); ouvre(...PH, f, 16, 60);
    },
    fin() { tel.liste.style.clipPath = tel.liste.style.transform = ""; iris.style.display = "none"; vol.style.visibility = "hidden"; cible.style.visibility = ""; },
  };
}

// 3. Le prénom. Une affiche de couleur ; la photo et le prénom, au trait puis pleins, en très grand ; puis l'affiche se lève.
function D3(tel) {
  const r = tel.rideau; r.innerHTML = `${ETAT}<svg class="signe" viewBox="0 0 100 100" aria-hidden="true"><path d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500"/></svg><svg class="grand" viewBox="0 0 ${L} ${H}" aria-hidden="true"></svg>${photo()}${QUI}${DIT}<button class="bt commencer" data-a="commencer">Commencer</button>${ECHEC}`;
  const grand = $(".grand", r), signe = $(".signe", r), qui = $(".qui", r), bouton = $(".commencer", r), [l1, l2, p1, p2] = $$(".dit p", r), monte = $$(".monte", tel.liste);
  $("b", qui).remove(); l1.remove(); l2.remove();
  const k = document.createElement("canvas").getContext("2d"), large = (s, fs) => { k.font = `700 ${fs}px Titre`; return k.measureText(s).width; };
  // Un groupe de lignes en grandes lettres : chaque lettre a son trait (0 à 1) et son plein (0 à 1).
  const lettres = (txt, y, max) => {
    const fs = Math.min(max, 100 * 330 / Math.max(...txt.map((s) => large(s, 100)))), g = svg("g", {}, grand), ls = [];
    txt.forEach((s, n) => { let x = 28; for (const ch of s) { if (ch.trim()) { const e = svg("text", { x, y: y + n * fs * 1.06, "font-size": fs }, g); e.textContent = ch; e.style.strokeDasharray = `${fs * 5} ${fs * 5}`; ls.push(e); } x += large(ch, fs) - fs * .014; } });
    return { g, ls, fs, n: ls.length, met(i, trait, plein) { const e = ls[i]; e.style.strokeDashoffset = fs * 5 * (1 - trait); e.style.fillOpacity = plein; e.style.visibility = trait > 0 ? "visible" : "hidden"; }, tous(trait, plein) { for (let i = 0; i < ls.length; i++) this.met(i, trait, plein); }, bouge(y, o = 1) { g.setAttribute("transform", `translate(0 ${y})`); g.style.opacity = o; } };
  };
  const nom = lettres(["Hugo"], 508, 150), A = lettres(["Parle", "librement."], 400, 68), B = lettres(["Puis ça", "s'efface."], 400, 68), mot = Mot(r), MQ = [188, 404, .72];
  mot.place(...MQ); p1.style.top = "468px"; p2.style.top = "494px";
  // La photo arrive comme une lettre : son contour se trace, puis elle le remplit depuis le centre. Le contour ne reste pas.
  const ph = $(".photo", r), rond = svg("circle", { cx: 88, cy: 306, r: 59.2, pathLength: 1, fill: "none", transform: "rotate(-90 88 306)" }, grand); rond.style.strokeDasharray = "1 1";
  const portrait = (trait, plein, x = 0) => { rond.style.strokeDashoffset = 1 - trait; rond.style.visibility = trait > 0 && plein < 1 ? "visible" : "hidden"; ph.style.visibility = plein > 0 ? "visible" : "hidden"; ph.style.clipPath = plein < 1 ? `circle(${plein * 61}px)` : ""; ph.style.transform = x ? `translateX(${x}px)` : ""; };
  const leve = (q) => { r.style.transform = q > 0 ? `translateY(${-H * cede(q)}px)` : ""; };
  // Derrière l'affiche qui se lève, la liste monte, rang après rang.
  const rangs = (t, pas = 30, d = 400) => monte.forEach((e, i) => { const p = P(t, i * pas, d); e.style.transform = p < 1 ? `translateY(${46 * (1 - p)}px)` : ""; e.style.opacity = P(t, i * pas, d * .6, droit); });
  const entre = (G, t, t0) => { for (let i = 0; i < G.n; i++) G.met(i, P(t, t0 + i * 30, 360, doux), P(t, t0 + i * 30 + 230, 220, droit)); };
  const rien = () => { A.tous(0, 0); B.tous(0, 0); mot.etat(0, 0, 0, 0); vu(p1, 0); vu(p2, 0); vu(bouton, 0); };
  const souffle = (t, i) => .32 * Math.max(0, Math.sin(t / 3400 * 6.2832 - i * .8)) ** 2;
  return {
    durees: { premier: 4900, verrou: 950, sans: 840, sortie: 1080 },
    premier(t) {
      leve(0); nom.tous(0, 0); portrait(0, 0); vu(qui, 0); vu(signe, 0); A.bouge(-80 * P(t, 1500, 380, cede), 1 - P(t, 1500, 300, droit)); entre(A, t, 60); B.bouge(0);
      // « Puis ça s'efface. » : la phrase fait ce qu'elle dit, de la dernière lettre à la première.
      for (let i = 0; i < B.n; i++) { const j = B.n - 1 - i, e = 3000 + j * 24; B.met(i, P(t, 1700 + i * 30, 360, doux) - P(t, e + 110, 280, doux), P(t, 1700 + i * 30 + 230, 220, droit) - P(t, e, 150, droit)); }
      // Puis le nom s'écrit, du geste déjà validé.
      mot.etat(P(t, 3600, 800, droit), P(t, 4440, 300, droit), 0, t >= 3600 ? 1 : 0); const o = P(t, 4300, 320), ob = P(t, 4480, 380); vu(p1, o, 6 * (1 - o)); vu(p2, o, 6 * (1 - o)); vu(bouton, ob, 8 * (1 - ob));
    },
    verrou(t) { leve(0); rien(); nom.bouge(0); vu(signe, 1); portrait(P(t, 0, 520, doux), P(t, 380, 440)); for (let i = 0; i < nom.n; i++) nom.met(i, P(t, i * 80, 600, doux), 0); const o = P(t, 420, 320); vu(qui, o, 6 * (1 - o)); },
    attente(t) { leve(0); rien(); nom.bouge(0); vu(signe, 1); portrait(1, 1); for (let i = 0; i < nom.n; i++) nom.met(i, 1, souffle(t, i)); vu(qui, 1); },
    echec(t) { leve(0); rien(); vu(signe, 1); const p = P(t, 0, 420, droit); const x = 10 * Math.sin(p * 9.42) * (1 - p); nom.g.setAttribute("transform", `translate(${x} 0)`); portrait(1, 1, x); nom.tous(1, 0); vu(qui, 1); },
    sortie(t, de, tAv) {
      if (de === "premier") { nom.tous(0, 0); portrait(0, 0); A.tous(0, 0); B.tous(0, 0); vu(qui, 0); vu(signe, 0); mot.etat(1, 1); vu(p1, 1); vu(p2, 1); vu(bouton, 1); leve(P(t, 100, 540, droit)); return rangs(t - 150); }
      rien(); nom.bouge(0); portrait(1, 1); for (let i = 0; i < nom.n; i++) nom.met(i, 1, Math.max(de === "echec" ? 0 : souffle(tAv, i) * (1 - P(t, 0, 200, droit)), P(t, i * 55, 200, droit))); vu(qui, 1); leve(P(t, 350, 540, droit)); rangs(t - 390);
    },
    sans(t) { rien(); nom.bouge(0); vu(signe, 1); vu(qui, 1); portrait(1, 1); for (let i = 0; i < nom.n; i++) nom.met(i, 1, P(t, i * 45, 160, droit)); leve(P(t, 300, 500, droit)); rangs(t - 330, 20, 300); },
    fin() { rangs(1e9); },
  };
}

// Un téléphone : la liste, le rideau d'une direction, et le déroulé des moments.
function Tel(el) {
  el.innerHTML = `<div class="liste">${LISTE}</div><div class="rideau"></div><div class="feuille" role="dialog" aria-label="Code du téléphone" aria-hidden="true"><h3>Code du téléphone</h3><div class="pts6">${"<i></i>".repeat(6)}</div><div class="touches">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-n>${n}</button>`).join("")}<span></span><button data-n>0</button><button class="annule" data-a="annule">Annuler</button></div></div>`;
  const tel = { el, liste: $(".liste", el), rideau: $(".rideau", el) }, d = [D1, D2, D3][el.dataset.d - 1](tel), echec = $(".echec", tel.rideau), feuille = $(".feuille", el), pts6 = $$(".pts6 i", el);
  let moment = "verrou", phase = "attente", t0 = performance.now(), tAv = 0, de = "verrou", fige = false, auto = false, tapes = 0;
  const dessine = (t) => {
    tel.rideau.hidden = phase === "liste"; el.dataset.phase = phase;
    const o = phase === "echec" ? P(t, 180, 320) : phase === "sortie" && de === "echec" ? 1 - P(t, 0, 140, droit) : 0; vu(echec, o, phase === "echec" ? 8 * (1 - o) : 0);
    if (phase === "intro") d[moment](t); else if (phase === "pret") d.premier(1e9); else if (phase === "attente") d.attente(calme() ? 0 : t); else if (phase === "echec") d.echec(calme() ? 1e9 : t); else if (phase === "sortie") d.sortie(t, de, tAv); else d.fin();
  };
  const va = (p, t = performance.now()) => { tAv = t - t0; phase = p; t0 = t; };
  // Mouvement réduit : pas de sortie animée, un fondu court.
  const ouvreApp = (t) => { if (!calme()) return va("sortie", t); fige = true; tel.rideau.classList.add("fondu"); setTimeout(() => { tel.rideau.classList.remove("fondu"); fige = false; va("liste"); }, 160); };
  const image = (t) => {
    requestAnimationFrame(image); if (fige || document.hidden) return; let e = t - t0;
    if (phase === "intro" && e >= d.durees[moment]) va(moment === "premier" ? "pret" : moment === "verrou" ? "attente" : "liste", t0 + d.durees[moment]);
    else if (phase === "attente" && auto && e >= 2400) { if ($("#echoue").getAttribute("aria-pressed") === "true") va("echec", t); else { de = "verrou"; ouvreApp(t); } }
    else if (phase === "sortie" && e >= d.durees.sortie) va("liste", t);
    dessine(t - t0);
  };
  const code = (n) => { tapes = n; pts6.forEach((p, i) => p.classList.toggle("mis", i < n)); feuille.classList.toggle("ouverte", n >= 0); feuille.setAttribute("aria-hidden", n < 0); };
  tel.joue = (m) => { fige = false; auto = true; code(-1); d.fin(); moment = m; de = m === "premier" ? "premier" : "verrou"; t0 = performance.now(); phase = "intro"; if (!calme()) return; if (m === "sans") { dessine(0); return ouvreApp(); } phase = m === "premier" ? "pret" : "attente"; };
  // Pour les captures : pose un instant précis, sans horloge.
  tel.pose = (m, p, t, n = -1, depuis) => { fige = true; d.fin(); moment = m; phase = p; de = depuis || (m === "premier" ? "premier" : "verrou"); tAv = 2400; code(n); dessine(t); };
  // Un toucher saute l'animation : elle ne retient jamais personne.
  tel.rideau.addEventListener("pointerdown", (e) => { if (phase === "intro" && !e.target.closest("button")) va(moment === "premier" ? "pret" : moment === "verrou" ? "attente" : "liste"); });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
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
echelle(); addEventListener("resize", echelle); couleurs();
$("#nuit").onclick = (e) => { const n = racine.classList.toggle("nuit"); e.currentTarget.setAttribute("aria-pressed", n); e.currentTarget.textContent = n ? "Jour" : "Nuit"; couleurs(); };
$("#sansphoto").onclick = (e) => e.currentTarget.setAttribute("aria-pressed", racine.classList.toggle("sansphoto"));
$("#echoue").onclick = (e) => e.currentTarget.setAttribute("aria-pressed", e.currentTarget.getAttribute("aria-pressed") !== "true");
Promise.all(["600 40px Titre", "700 40px Titre", "400 16px Texte", "600 16px Texte"].map((f) => document.fonts.load(f))).then(() => {
  for (const el of $$(".tel")) if (!seul || el.dataset.d === seul) tels[el.dataset.d] = Tel(el);
  $$(".rejoue button").forEach((b) => b.onclick = () => tels[b.closest(".direction").dataset.d].joue(b.dataset.m));
  window.poser = (n, ...a) => tels[n].pose(...a); window.joue = (n, m) => tels[n].joue(m);
  racine.classList.add("pret");
});
