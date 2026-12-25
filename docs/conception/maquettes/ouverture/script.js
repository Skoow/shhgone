"use strict";
// Ouverture de l'app : trois directions (le pli, l'encre, la marée), trois moments chacune (premier lancement, avec verrou, sans verrou).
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

// Une écriture : des traits tracés l'un après l'autre par la plume, puis effacés en grains (comme le mot).
function Ecriture(g, traits, pasG = 8.5, rG = 4.2) {
  const T = svg("g", {}, g), G = svg("g", {}, g), pas = [], grains = []; let avant, total = 0;
  for (const d of traits) {
    const p = svg("path", { d }, T), l = p.getTotalLength(), en = (v) => { const q = p.getPointAtLength(v * l); return [q.x, q.y]; }, a = en(0);
    pas.push({ p, l, en, de: avant || a, a, t0: total, t1: total += avant ? Math.hypot(a[0] - avant[0], a[1] - avant[1]) * .5 : 0, t2: total += l }); avant = en(1);
    for (let s = 0; s <= l; s += pasG) { const [x, y] = en(s / l), i = grains.length, h = Math.sin(i * 12.9898) * 43758.5453, r = h - Math.floor(h); grains.push({ c: svg("circle", { cx: x, cy: y, r: rG }, G), x, dx: (10 + 22 * r) * rG / 4.2, dy: -(12 + 30 * ((r * 7) % 1)) * rG / 4.2 }); }
  }
  const x0 = Math.min(...grains.map((n) => n.x)), lx = Math.max(...grains.map((n) => n.x)) - x0 || 1;
  return {
    g,
    // u : l'écriture avance ; d : son début s'efface, du même geste ; q : ce qui reste part en grains, de gauche à droite. Rend la place de la plume.
    etat(u, d = 0, q = 0) {
      T.style.display = q > 0 ? "none" : ""; G.style.display = q > 0 && q < 1 ? "" : "none";
      if (q > 0) { if (q < 1) for (const n of grains) { const v = borne(q * 1.6 - (n.x - x0) / lx * .6); n.c.setAttribute("transform", `translate(${n.dx * v * v} ${n.dy * v * v})`); n.c.setAttribute("r", rG * (1 - v)); n.c.setAttribute("opacity", 1 - v); } return avant; }
      const fin = doux(u) * total, deb = d * total; let pos = pas[0].a;
      for (const x of pas) {
        const v = borne((fin - x.t1) / x.l), w = borne((deb - x.t1) / x.l); x.p.style.visibility = v > w ? "visible" : "hidden"; x.p.style.strokeDasharray = `${(v - w) * x.l} ${x.l + 40}`; x.p.style.strokeDashoffset = -w * x.l;
        if (fin >= x.t0) pos = fin < x.t1 ? [0, 1].map((i) => mele(x.de[i], x.a[i], (fin - x.t0) / (x.t1 - x.t0 || 1))) : x.en(v);
      }
      return pos;
    },
  };
}
// Une ligne d'écriture illisible : des mots en boucles, sur la largeur w ; un tracé par mot.
const gribouille = (x, y, w, graine) => {
  const mots = []; let cx = 0, i = 0; const al = () => { const h = Math.sin(++i * 12.9898 + graine * 4.137) * 43758.5453; return h - Math.floor(h); };
  while (cx < w - 14) { let d = `M${(x + cx).toFixed(1)} ${y}`; for (let n = 2 + (al() * 4 | 0); n-- > 0 && cx < w - 8;) { const l = 6 + al() * 4, h = 5 + al() * 7; d += `q${(l / 2).toFixed(1)} ${(-h).toFixed(1)} ${l.toFixed(1)} 0q${(l * .3).toFixed(1)} ${(h * .4).toFixed(1)} ${(l * .6).toFixed(1)} 0`; cx += l * 1.6; } mots.push(d); cx += 9; }
  return mots;
};

// La photo de profil : un portrait dessiné, à plat ; sans photo (.sansphoto), l'initiale sur un aplat rayé.
const PORTRAIT = `<svg viewBox="0 0 100 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="100" height="120" fill="#EBD2A8"/><path d="M0 84c16-9 30-9 46-2s34 6 54-4v42H0z" fill="#DDBB86"/><path d="M6 120c0-24 18-36 44-36s44 12 44 36z" fill="#22356F"/><path d="M39 86l11 12 11-12z" fill="#F3E9D8"/><rect x="42.500" y="62" width="15" height="29" rx="7.500" fill="#C98E68"/><ellipse cx="32.500" cy="52" rx="3.500" ry="5.500" fill="#D5976F"/><ellipse cx="67.500" cy="52" rx="3.500" ry="5.500" fill="#D5976F"/><ellipse cx="50" cy="50" rx="17" ry="20.500" fill="#E2A77F"/><path d="M31.500 51c-4-20 5-33 19-33 15 0 23 11 18 32-2-9-7-15-17-16-9-1-15 6-20 17z" fill="#2A1B14"/></svg>`;
const photo = () => `<span class="photo">${PORTRAIT}<span class="ini"><svg viewBox="0 0 100 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path d="M-10 20 30-20M-10 50 60-20M-10 80 90-20M-10 110 110-10M10 120 110 20M40 120 110 50M70 120 110 80"/></svg><b>H</b></span></span>`;
const lettres = (s) => [...s].map((ch) => `<span class="l"><i>${ch}</i></span>`).join("");

// Face ID : les coins respirent pendant l'attente ; réussite, une coche se trace ; échec, une croix.
function Face(hote) {
  hote.insertAdjacentHTML("beforeend", `<svg class="face" viewBox="0 0 48 48" aria-hidden="true"><path d="M4 15V10a6 6 0 0 1 6-6h5M33 4h5a6 6 0 0 1 6 6v5M44 33v5a6 6 0 0 1-6 6h-5M15 44h-5a6 6 0 0 1-6-6v-5"/><path d="M17 18v4M31 18v4M24 18v8h-2.500M17 31a10 10 0 0 0 14 0"/><path pathLength="1" d="M14.500 25l6.500 6.500L34 17.500"/><path d="M17.500 17.500l13 13M30.500 17.500l-13 13"/></svg>`);
  const s = hote.lastElementChild, [coins, traits, coche, croix] = s.children; coche.style.strokeDasharray = "1 1";
  return (o, { t = 0, a = 0, ok = 0, non = 0, x = 0 } = {}) => {
    s.style.opacity = o; s.style.visibility = o > 0 ? "visible" : "hidden"; s.style.transform = x ? `translateX(${x}px)` : "";
    coins.style.transform = a ? `scale(${1 + .05 * a * Math.sin(t / 420)})` : ""; traits.style.opacity = 1 - Math.max(P(ok, 0, .4, droit), non);
    coche.style.strokeDashoffset = 1 - P(ok, .2, .8); coche.style.visibility = ok > .2 ? "visible" : "hidden"; croix.style.opacity = non;
  };
}
// Trois messages : chacun arrive, se tape, puis ses lettres deviennent des points qui s'éteignent et la bulle se referme.
function Bulles(hote) {
  hote.innerHTML = [["g", "Tu passes ce soir ?"], ["d", "Oui, vers 20 h."], ["g", "Le code : 4817"]].map(([c, s]) => `<p class="bulle ${c}"><span>${[...s].map((ch) => ch === " " ? " " : `<span class="c"><i>${ch}</i><b></b></span>`).join("")}</span></p>`).join("");
  const bs = $$(".bulle", hote).map((el) => ({ el, cs: $$(".c", el) }));
  return (i, v, e = 0) => {
    const { el, cs } = bs[i], n = cs.length, a = P(v, 0, .35), f = P(e, .72, .28, doux);
    el.style.visibility = v > 0 && e < 1 ? "visible" : "hidden"; el.style.opacity = P(v, 0, .2, droit); el.style.transform = `translateY(${10 * (1 - a)}px) scaleY(${1 - f})`;
    cs.forEach((c, k) => { const pe = borne(e / .72 * 1.6 - k / n * .6); c.firstChild.style.opacity = v >= .3 + .7 * (k + 1) / n ? 1 - borne(pe / .3) : 0; c.lastChild.style.transform = `scale(${pe <= 0 ? 0 : pe < .3 ? pe / .3 : 1 - (pe - .3) / .7})`; });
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
const DIT = `<div class="dit"><p class="l1"><span>Parle librement.</span></p><p class="l2"><span>Puis ça s'efface.</span></p><p class="petit p1"><span>Sans numéro, sans e-mail.</span></p><p class="petit p2"><span>Même nous, on ne lit rien.</span></p></div>`;
const ECHEC = `<div class="echec"><p role="status">Pas reconnu</p><div class="choix2"><button class="bt" data-a="encore">Réessayer</button><button class="bt gris" data-a="code">Code du téléphone</button></div></div>`;
// Les deux grandes lignes tiennent dans la largeur, quelle que soit la police chargée ; les deux petites se posent dessous.
const ajuste = (r, haut, max = 42) => { const [l1, l2, p1, p2] = $$(".dit p", r), fs = Math.min(max, 40 * 334 / Math.max(l1.firstChild.offsetWidth, l2.firstChild.offsetWidth)); [l1, l2].forEach((p, i) => { p.style.fontSize = fs + "px"; p.style.top = haut + i * fs * 1.2 + "px"; }); const bas = haut + 2 * fs * 1.2 + 16; p1.style.top = bas + "px"; p2.style.top = bas + 26 + "px"; };
// Une ligne monte de derrière son bord (k de 0 à 1).
const ligne = (p, k) => { p.style.visibility = k > 0 ? "visible" : "hidden"; p.firstChild.style.transform = `translateY(${(1 - k) * 112}%)`; };
const secoue = (t) => { const p = P(t, 0, 420, droit); return 10 * Math.sin(p * 9.42) * (1 - p); };
const SIGNE = [45, 83, .24], M1 = [195, 318, .74];

// 1. Le pli. Une affiche de couleur à ton nom, pliée en quatre (un volet sur deux un ton plus bas) : grande photo, prénom en très grand, une trame de points qui s'éteint.
// Pour ouvrir, elle se replie en accordéon vers le haut, les deux volets du bas d'abord, et la liste monte derrière.
function D1(tel) {
  const r = tel.rideau, HP = H / 4;
  r.innerHTML = `<div class="affiche clair"><i class="creux"></i><i class="creux"></i>${ETAT}${photo()}<h4 class="nom">${lettres("Hugo")}</h4><p class="arobase">@hugom</p><svg class="semis" viewBox="0 0 334 124" aria-hidden="true"></svg><div class="bulles"></div>${DIT}<button class="bt commencer" data-a="commencer">Commencer</button>${ECHEC}</div><div class="plis" aria-hidden="true">${"<div class=\"pli\"><i></i></div>".repeat(4)}</div>`;
  const aff = $(".affiche", r), plis = $(".plis", r), pl = $$(".pli", r), ph = $(".photo", r), nom = $(".nom", r), ls = $$(".nom i", r), aro = $(".arobase", r), bouton = $(".commencer", r), [l1, l2, p1, p2] = $$(".dit p", r), monte = $$(".monte", tel.liste);
  const mot = Mot(aff), face = Face(aff), bulle = Bulles($(".bulles", r)), semis = $(".semis", r), pts = []; ajuste(r, 314, 44);
  for (let j = 0; j < 8; j++) for (let i = 0; i < 20; i++) { const r0 = 6.2 * (1 - (i + (7 - j) * .7) / 23.9) ** 1.35; if (r0 > .5) pts.push({ c: svg("circle", { cx: 6 + i * 16.95, cy: 4 + j * 16.6 }, semis), r0, i }); }
  // La trame : k, les points grossissent de gauche à droite ; a, l'ampleur de l'onde qui la traverse pendant l'attente.
  const trame = (k, a = 0, o = 1, y = 676) => { semis.style.opacity = o; semis.style.visibility = o > 0 && k > 0 ? "visible" : "hidden"; semis.style.top = y + "px"; for (const p of pts) p.c.setAttribute("r", (p.r0 * pose(borne(k * 1.5 - p.i / 19 * .5)) * (1 + .24 * a * Math.sin(tel.amb / 760 - p.i * .42))).toFixed(2)); };
  // Le compte : la photo descend dans son cadre (k), les lettres du prénom montent une à une (n, de 0 à 1 chacune), puis le pseudo (o).
  const compte = (k, n, o, x = 0) => { ph.style.visibility = k > 0 ? "visible" : "hidden"; ph.style.clipPath = k < 1 ? `inset(0 0 ${(1 - k) * 100}% 0 round 30px)` : ""; ph.style.transform = nom.style.transform = x ? `translateX(${x}px)` : ""; nom.style.visibility = n ? "visible" : "hidden"; if (n) ls.forEach((e, i) => { e.style.transform = `translateY(${(1 - n(i)) * 112}%)`; }); vu(aro, o, 6 * (1 - o)); };
  const accueil = (k1, k2, o3, ob) => { ligne(l1, k1); ligne(l2, k2); vu(p1, o3, 6 * (1 - o3)); vu(p2, o3, 6 * (1 - o3)); vu(bouton, ob, 8 * (1 - ob)); };
  // La démonstration, en boucle de 7 s : trois messages se tapent, puis s'effacent l'un après l'autre.
  const demo = (t) => { for (let i = 0; i < 3; i++) { const u = t - i * 800, v = u < 0 ? -1 : u % 6800; bulle(i, v / 900, (v - 4100 - i * 350) / 900); } };
  const rangs = (t, pas = 30, d = 400) => monte.forEach((e, i) => { const p = P(t, i * pas, d); e.style.transform = p < 1 ? `translateY(${46 * (1 - p)}px)` : ""; e.style.opacity = P(t, i * pas, d * .6, droit); });
  // Le pliage : q1 pour les deux volets du bas, q2 pour ceux du haut (0 à plat, 1 replié). Les volets sont une copie de l'affiche, prise au moment de plier.
  let copie;
  const plie = (q1, q2, cle) => {
    if (q1 <= 0 && q2 <= 0) { plis.style.display = aff.style.display = ""; return; }
    if (copie !== cle) { copie = cle; pl.forEach((p, i) => { const c = aff.cloneNode(true); c.style.cssText = `top:${-i * HP}px`; p.firstChild.replaceWith(c); }); }
    plis.style.display = "block"; aff.style.display = "none"; let y = 0;
    pl.forEach((p, i) => { const a = cede(i < 2 ? q2 : q1) * Math.PI / 2, pair = i % 2 === 0; p.style.visibility = a < 1.57 ? "visible" : "hidden"; p.style.transform = `translate3d(0,${y - i * HP}px,${pair ? 0 : -HP * Math.sin(a)}px) rotateX(${pair ? -a : a}rad)`; p.style.setProperty("--n", (pair ? .3 : .1) * Math.sin(a)); y += HP * Math.cos(a); });
  };
  const premier = (t, td = t - 3700) => {
    plie(0, 0); compte(0, null, 0); face(0); const k = P(t, 2300, 520, cede); mot.place(...M1.map((v, i) => mele(v, SIGNE[i], k))); mot.etat(P(t, 80, 1050, droit), P(t, 1190, 400, droit), P(t, 1850, 420, droit));
    accueil(P(t, 2750, 560), P(t, 2880, 560), P(t, 3300, 320), P(t, 3650, 380)); trame(P(t, 3450, 800, droit), 0, 1, 574); demo(td);
  };
  const repos = () => { accueil(0, 0, 0, 0); demo(-1); mot.place(...SIGNE); mot.etat(1, 1, 1); };
  return {
    durees: { premier: 4300, verrou: 1000, sans: 900, sortie: 820 },
    premier, pret: (t) => premier(1e9, t + 600),
    verrou(t) { plie(0, 0); repos(); compte(P(t, 60, 540, cede), (i) => P(t, 200 + i * 70, 420), P(t, 600, 300)); face(P(t, 680, 260, droit)); trame(P(t, 320, 680, droit)); },
    attente(t, avant) { const o = avant === "echec" ? P(t, 0, 300) : 1; plie(0, 0); repos(); compte(1, () => 1, o); face(1, { t, a: P(t, 0, 600, doux) }); trame(1, P(t, 0, 800, doux), o); },
    echec(t) { const x = secoue(t), o = 1 - P(t, 0, 160, droit); plie(0, 0); repos(); compte(1, () => 1, o, x); face(1, { non: P(t, 0, 200), x }); trame(1, 0, o); },
    sortie(t, de, tAv) {
      if (de === "premier") { premier(1e9, tAv + 600); plie(P(t, 40, 460, droit), P(t, 190, 480, droit), de + tAv); return rangs(t - 130); }
      repos(); compte(1, () => 1, de === "echec" ? 0 : 1); face(1, { ok: P(t, 0, 200, droit) }); trame(1, de === "echec" ? 0 : 1 - P(t, 0, 180, droit), de === "echec" ? 0 : 1);
      plie(P(t, 190, 450, droit), P(t, 330, 480, droit), de); rangs(t - 300);
    },
    sans(t) { repos(); compte(P(t, 0, 300, cede), (i) => P(t, i * 30, 260), P(t, 140, 190)); face(0); trame(P(t, 0, 330, droit)); plie(P(t, 350, 400, droit), P(t, 450, 440, droit), "sans"); rangs(t - 440, 20, 300); },
    fin() { rangs(1e9); plie(0, 0); },
  };
}

// 2. L'encre. Une page claire où tout s'écrit à la plume : ton prénom, de la même main que le mot, suivi du point bleu ;
// dessous, tes discussions, illisibles tant que c'est verrouillé. Pour ouvrir, l'écriture part en grains, la photo rejoint la barre du bas,
// et la liste s'écrit de gauche à droite : les gribouillis deviennent du texte.
function D2(tel) {
  const r = tel.rideau, X = 28, Y = 392, S = 1.32, FAUX = [625, 704, 783], GB = [[28, 338, 240, 78, "g"], [176, 430, 186, 52, "d"], [28, 496, 268, 78, "g"], [152, 588, 210, 52, "d"]], PH = [100, 106, 262, 296];
  r.innerHTML = `${ETAT}<i class="dos"></i>${photo()}<p class="arobase">@hugom</p>${FAUX.map((y) => `<div class="rang faux" style="top:${y}px"><span class="av"></span></div>`).join("")}${GB.map(([x, y, w, h, c]) => `<i class="gb ${c}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"></i>`).join("")}<svg class="page" viewBox="0 0 ${L} ${H}" aria-hidden="true"></svg>${DIT}<button class="bt commencer" data-a="commencer">Commencer</button>${ECHEC}`;
  const page = $(".page", r), ph = $(".photo", r), dos = $(".dos", r), aro = $(".arobase", r), bouton = $(".commencer", r), [l1, l2, p1, p2] = $$(".dit p", r), faux = $$(".faux", r), gb = $$(".gb", r), monte = $$(".monte", tel.liste), cible = $(".onglets .photo", tel.liste);
  const mot = Mot(r), face = Face(r); ajuste(r, 124);
  // Le prénom, dans l'écriture du mot : H, u, g, o.
  const nom = Ecriture(svg("g", { class: "n", transform: `translate(${X} ${Y}) scale(${S})` }, page), ["M0 20V78", "M34 20V78", "M0 49H34", "M57 43V61a17 17 0 0 0 34 0V43", "M91 43V78", "M148 60a17 17 0 1 1-34 0a17 17 0 1 1 34 0", "M148 43V84a16 13 0 0 1-16 13", "M205 60a17 17 0 1 1-34 0a17 17 0 1 1 34 0"]);
  const trait = (fort, ...ls) => Ecriture(svg("g", { class: "g" + (fort ? " fort" : "") }, page), ls.flatMap(([x, y, w], i) => gribouille(x, y, w, y % 97 + i)), 7, fort ? 2.2 : 1.7);
  const LARG = FAUX.map((_, i) => [70 + 22 * i, 214 - 30 * i]), rangs = FAUX.map((y, i) => [trait(1, [90, y + 29, LARG[i][0]]), trait(0, [90, y + 52, LARG[i][1]])]), dits = GB.map(([x, y, w, h]) => trait(0, ...(h > 60 ? [[x + 20, y + 31, w - 44], [x + 20, y + 55, (w - 44) * .62]] : [[x + 20, y + 31, w - 44]])));
  const plume = svg("circle", { class: "pointe", r: 7.4 }, page), POINT = [X + 224 * S, Y + 72.4 * S], but = [cible.offsetParent.offsetLeft + cible.offsetLeft + 20, cible.offsetParent.offsetTop + cible.offsetTop + 20];
  const pointe = (x, y, o = 1) => { plume.setAttribute("transform", `translate(${x} ${y})`); plume.style.opacity = o; };
  // La photo : un tirage posé de travers sur une feuille bleu pâle. k : elle arrive ; f : elle s'envole vers sa place dans la barre d'onglets ; a : degrés en plus.
  const tirage = (k, f = 0, a = 0) => {
    const e = cede(f), w = mele(PH[2], 40, e), h = mele(PH[3], 40, e);
    ph.style.cssText = `visibility:${k > 0 ? "visible" : "hidden"};opacity:${P(k, 0, .4, droit)};width:${w}px;height:${h}px;left:${mele(PH[0] + PH[2] / 2, but[0], e) - w / 2}px;top:${mele(PH[1] + PH[3] / 2, but[1], e) - h / 2 - 26 * (1 - k)}px;border-radius:${mele(30, 14.4, e)}px;transform:rotate(${(mele(-5, 3, k) + a) * (1 - e)}deg)`;
    dos.style.cssText = `visibility:${k > 0 && f < .5 ? "visible" : "hidden"};opacity:${P(k, .2, .5, droit) * (1 - P(f, 0, .3, droit))};left:${PH[0]}px;top:${PH[1]}px;width:${PH[2]}px;height:${PH[3]}px;transform:rotate(${mele(2, -4, k) - a * .4}deg) translate(-10px,8px)`;
  };
  // Les rangées illisibles : o leur présence, u ce qui est écrit, d ce qui est déjà effacé depuis la gauche.
  const illisible = (i, o, u, d = 0, c = 0) => { vu(faux[i], o, 10 * (1 - o)); faux[i].style.clipPath = c > 0 ? `inset(0 0 0 ${c * 100}%)` : ""; rangs[i].forEach((l, j) => l.etat(o < 1 ? 0 : u, Math.max(d, borne((c * 362 - 76) / LARG[i][j])))); };
  const boucle = (t, i) => { const u = t - i * 420, v = u < 0 ? -1 : u % 5600; return [P(v, 0, 1300, droit), P(v, 3600, 1300, doux)]; };
  // La démonstration : trois messages s'écrivent à la main, puis partent en grains. Boucle de 8 s.
  const demo = (t, o = 1) => GB.forEach((_, i) => { const u = t - i * 1000, v = u < 0 ? -1 : u % 8000, a = P(v, 0, 300) * (1 - P(v, 5300 + i * 350, 250, droit)) * o; vu(gb[i], a, 8 * (1 - P(v, 0, 300))); dits[i].g.style.opacity = o; dits[i].etat(P(v, 150, 1000, droit), 0, P(v, 4600 + i * 350, 650, droit)); });
  const accueil = (e1, e2, o3, ob, o = 1) => { [[l1, e1], [l2, e2]].forEach(([p, e]) => { p.style.visibility = e > 0 ? "visible" : "hidden"; p.style.clipPath = `inset(-6px ${(1 - e) * 100}% -6px -6px)`; p.style.opacity = o; }); vu(p1, o3 * o, 6 * (1 - o3)); vu(p2, o3 * o, 6 * (1 - o3)); vu(bouton, ob * o, 8 * (1 - ob)); };
  // La liste s'écrit : chaque élément se découvre de gauche à droite, l'un après l'autre ; la barre d'onglets et le bouton montent.
  const av = (t, k, t0, pas, d) => P(t, t0 + k * pas, d);
  const ecritListe = (t, t0, pas = 30, d = 380) => monte.forEach((e, k) => { if (k > 9) { const p = P(t, t0 + 200, d); e.style.transform = `translateY(${36 * (1 - p)}px)`; e.style.opacity = P(t, t0 + 200, d * .6, droit); } else e.style.clipPath = `inset(-2px ${(1 - av(t, k, t0, pas, d)) * 102}% -2px -2px)`; });
  const sign = (o) => { mot.place(...SIGNE); mot.etat(1, 1, 1, o); };
  const premier = (t, td = t - 3750, o = 1) => {
    r.style.background = o < 1 ? "none" : ""; FAUX.forEach((_, i) => illisible(i, 0, 0)); tirage(0); nom.etat(0); vu(aro, 0); face(0);
    const k = P(t, 2300, 520, cede); mot.place(...M1.map((v, i) => mele(v, SIGNE[i], k))); mot.etat(P(t, 80, 1050, droit), P(t, 1190, 400, droit), P(t, 1850, 420, droit), o);
    // Le point écrit les deux grandes lignes.
    const e1 = P(t, 2820, 400, doux), e2 = P(t, 3300, 400, doux), s = P(t, 3220, 80, doux), y1 = l1.offsetTop + l1.offsetHeight * .62, y2 = l2.offsetTop + l2.offsetHeight * .62;
    pointe(mele(X + e1 * l1.firstChild.offsetWidth, X + e2 * l2.firstChild.offsetWidth, s), mele(y1, y2, s), P(t, 2760, 60, droit) - P(t, 3700, 100, droit));
    accueil(e1, e2, P(t, 3700, 320), P(t, 3950, 380), o); demo(td, o);
  };
  // Le compte au repos ; u, le prénom écrit ; q, il part en grains.
  const compte = (k, u, o, q = 0, f = 0, a = 0, so = 1) => { r.style.background = so < 1 ? "none" : ""; accueil(0, 0, 0, 0); demo(-1); sign(so); tirage(k, f, a); const [x, y] = nom.etat(u, 0, q); vu(aro, o, 6 * (1 - o)); return [X + x * S, Y + y * S]; };
  return {
    durees: { premier: 4350, verrou: 1050, sans: 900, sortie: 920 },
    premier, pret: (t) => premier(1e9, t + 600),
    verrou(t) {
      const [x, y] = compte(P(t, 0, 480), P(t, 180, 640, droit), P(t, 700, 300)), s = P(t, 830, 190, doux); pointe(mele(x, POINT[0], s), mele(y, POINT[1], s) - 14 * Math.sin(Math.PI * s), P(t, 150, 60, droit));
      face(P(t, 780, 260, droit)); FAUX.forEach((_, i) => illisible(i, P(t, 320 + i * 90, 340), 0));
    },
    attente(t, avant) { const o = avant === "echec" ? P(t, 0, 300) : 1; compte(1, 1, o); pointe(...POINT, .62 + .38 * Math.cos(t / 520)); face(1, { t, a: P(t, 0, 600, doux) }); FAUX.forEach((_, i) => illisible(i, o, ...boucle(t, i))); },
    echec(t) { const x = secoue(t), o = 1 - P(t, 0, 160, droit); compte(1, 1, o, 0, 0, x * .5); pointe(...POINT); face(1, { non: P(t, 0, 200), x }); FAUX.forEach((_, i) => illisible(i, o, 0)); },
    sortie(t, de, tAv) {
      if (de === "premier") { premier(1e9, tAv + 600, 1 - P(t, 0, 200, droit)); cible.style.visibility = ""; return ecritListe(t, 120); }
      compte(1, 1, de === "echec" ? 0 : 1 - P(t, 160, 180, droit), P(t, 190, 460, droit), P(t, 220, 600, droit), 0, 1 - P(t, 120, 180, droit)); pointe(...POINT, 1 - P(t, 150, 150, droit)); face(1 - P(t, 330, 160, droit), { ok: P(t, 0, 200, droit) }); cible.style.visibility = "hidden";
      ecritListe(t, 260); FAUX.forEach((_, i) => { const [u, d] = de === "echec" ? [0, 0] : boucle(tAv, i); illisible(i, de === "echec" ? 0 : i > 1 ? 1 - P(t, 300, 220, droit) : 1, u, d, i > 1 ? 0 : av(t, 8 + i, 260, 30, 380)); });
    },
    sans(t) {
      compte(P(t, 0, 320), P(t, 0, 300, droit), Math.min(P(t, 120, 180), 1 - P(t, 320, 160, droit)), P(t, 330, 400, droit), P(t, 330, 540, droit), 0, Math.min(.999, 1 - P(t, 300, 160, droit))); pointe(...POINT, P(t, 280, 40, droit) - P(t, 330, 120, droit)); face(0); cible.style.visibility = "hidden";
      ecritListe(t, 350, 24, 330); FAUX.forEach((_, i) => illisible(i, i > 1 ? Math.min(P(t, 0, 200), 1 - P(t, 350, 200, droit)) : P(t, i * 50, 220), P(t, 0, 320, droit), 0, i > 1 ? 0 : av(t, 8 + i, 350, 24, 330)));
    },
    fin() { for (const e of monte) e.style.clipPath = e.style.transform = e.style.opacity = ""; cible.style.visibility = ""; },
  };
}

// 3. La marée. Ce qu'on écrit sur le sable, la mer l'efface. Trois vagues à plat dorment en bas de l'écran ; ton prénom et ta photo au-dessus.
// Pour ouvrir, elles montent l'une derrière l'autre et la dernière dépose la liste.
function D3(tel) {
  const r = tel.rideau, mot = Mot(r), REPOS = [600, 656, 712], SERRE = [618, 640, 662], PIC = [180, 240, 304], HOULE = [272, 264, 252];
  r.insertAdjacentHTML("afterbegin", ETAT);
  r.insertAdjacentHTML("beforeend", `<h4 class="nom">${lettres("Hugo")}</h4><p class="arobase">@hugom</p>${photo()}${DIT}<div class="bulles"></div><svg class="mer" viewBox="0 0 ${L} ${H}" aria-hidden="true"><path/><path/><path/></svg><button class="bt clair commencer" data-a="commencer">Commencer</button>${ECHEC}`);
  const ph = $(".photo", r), nom = $(".nom", r), ls = $$(".nom i", r), aro = $(".arobase", r), bouton = $(".commencer", r), [l1, l2, p1, p2] = $$(".dit p", r), vg = $$(".mer path", r), monte = $$(".monte", tel.liste);
  const face = Face(r); r.insertBefore(r.lastElementChild, $(".mer", r)); const bulle = Bulles($(".bulles", r)); ajuste(r, 124); $(".choix2", r).classList.add("clair");
  // Le bord d'une vague : deux ondes qui glissent l'une sur l'autre.
  const bord = (y, ph, amp) => { const p = []; for (let x = 0; x <= L; x += 15) p.push([x, y + amp * Math.sin(x / 62 + ph) + amp * .4 * Math.sin(x / 27 - ph * 1.6)]); return p; };
  const mer = (ys, amp = 7) => ys.forEach((y, i) => vg[i].setAttribute("d", `M0 ${H}` + bord(y, tel.amb / (2300 - 400 * i) + i * 2.1, amp + 1.5 * i).map(([x, v]) => `L${x} ${v.toFixed(1)}`).join("") + `V${H}z`));
  // La liste arrive sous la dernière vague : y est la hauteur de son bord (null : pas encore là).
  const plage = (y, q = 1) => {
    tel.liste.style.clipPath = y === null ? "inset(100% 0 0 0)" : y < -30 ? "" : `polygon(0 ${H}px,${bord(y, tel.amb / 1500 + 5, 9).map(([x, v]) => `${x}px ${v.toFixed(1)}px`).join(",")},${L}px ${H}px)`;
    for (const e of monte) e.style.transform = q < 1 ? `translateY(${34 * (1 - q)}px)` : "";
  };
  const compte = (k, n, o, x = 0, dy = 0) => { ph.style.visibility = k > 0 ? "visible" : "hidden"; ph.style.opacity = P(k, 0, .5, droit); ph.style.transform = `translate(${x}px,${dy}px) scale(${.86 + .14 * k})`; nom.style.transform = x ? `translateX(${x}px)` : ""; nom.style.visibility = n ? "visible" : "hidden"; if (n) ls.forEach((e, i) => { e.style.transform = `translateY(${(1 - n(i)) * 112}%)`; }); vu(aro, o, 6 * (1 - o)); };
  const accueil = (k1, k2, o3, ob) => { ligne(l1, k1); ligne(l2, k2); vu(p1, o3, 6 * (1 - o3)); vu(p2, o3, 6 * (1 - o3)); vu(bouton, ob, 8 * (1 - ob)); };
  // La démonstration, en boucle de 7,4 s : trois messages se tapent, la houle monte, passe dessus, se retire : plus rien.
  const houle = (u) => u < 0 ? 0 : P(u % 7400, 5200, 700) - P(u % 7400, 6000, 900, doux);
  const demo = (t) => { for (let i = 0; i < 3; i++) { const u = t < 0 ? -1 : t % 7400; bulle(i, u < 5880 ? (u - 300 - i * 800) / 700 : 0); } };
  // La marée : les vagues partent de leurs hauteurs ys et montent l'une derrière l'autre, la liste derrière la dernière.
  const monteMer = (t, t0, ys, pas = 60, d = 520) => { const q = (i) => P(t, t0 + i * pas, d, cede); mer(ys.map((y, i) => mele(y, -70, q(i))), 7 + 15 * Math.sin(Math.PI * q(1))); const l = P(t, t0 + 3 * pas + 20, d, droit); plage(mele(H + 50, -50, cede(l)), pose(l)); };
  const premier = (t, td = t - 3850) => {
    compte(0, null, 0); face(0); plage(null); const k = P(t, 3000, 480, cede), up = P(t, 1750, 760), bas = P(t, 2580, 760, doux), h = houle(td);
    mot.place(...M1.map((v, i) => mele(v, SIGNE[i], k))); if (t < 2500) mot.etat(P(t, 80, 1050, droit), P(t, 1190, 400, droit), 0); else mot.etat(1, 1, 1);
    mer(REPOS.map((y, i) => mele(mele(H + 30 + i * 40, PIC[i], up), y, bas) - HOULE[i] * h)); accueil(P(t, 3400, 560), P(t, 3520, 560), P(t, 3880, 320), P(t, 4060, 380)); demo(td);
  };
  const repos = () => { accueil(0, 0, 0, 0); demo(-1); mot.place(...SIGNE); mot.etat(1, 1, 1); };
  const flot = (t, a) => REPOS.map((y, i) => y + 5 * a * Math.sin(tel.amb / 1700 + i * 1.3));
  return {
    durees: { premier: 4450, verrou: 950, sans: 920, sortie: 900 },
    premier, pret: (t) => premier(1e9, t + 600),
    verrou(t) { repos(); plage(null); mer(REPOS.map((y, i) => mele(H + 20 + i * 30, y, P(t, i * 70, 620)))); compte(P(t, 200, 480), (i) => P(t, 100 + i * 60, 420), P(t, 480, 300)); face(P(t, 640, 260, droit)); },
    attente(t, avant) {
      const a = P(t, 0, 900, doux), s = avant === "echec" ? P(t, 0, 420) : 1; repos(); plage(null); mer(flot(t, a).map((y, i) => mele(SERRE[i], y, s))); compte(1, () => 1, s, 0, 2.500 * a * Math.sin(tel.amb / 1700)); face(1, { t, a: P(t, 0, 600, doux) });
    },
    echec(t) { const x = secoue(t), s = P(t, 0, 420); repos(); plage(null); mer(REPOS.map((y, i) => mele(y, SERRE[i], s))); compte(1, () => 1, 1 - P(t, 0, 160, droit), x); face(1, { non: P(t, 0, 200), x }); },
    sortie(t, de, tAv) {
      if (de === "premier") { premier(1e9, tAv + 600); const h = houle(tAv + 600); return monteMer(t, 40, REPOS.map((y, i) => y - HOULE[i] * h)); }
      repos(); compte(1, () => 1, de === "echec" ? 0 : 1); face(1, { ok: P(t, 0, 200, droit) }); monteMer(t, 170, de === "echec" ? SERRE : flot(tAv, 1 - P(t, 0, 170, droit)));
    },
    sans(t) { repos(); compte(P(t, 0, 300), (i) => P(t, i * 30, 260), P(t, 140, 190)); face(0); monteMer(t, 170, REPOS.map((y, i) => H + 30 + i * 40), 55, 540); },
    fin() { plage(-99); },
  };
}

// Un téléphone : la liste, le rideau d'une direction, et le déroulé des moments.
function Tel(el) {
  el.innerHTML = `<div class="liste">${LISTE}</div><div class="rideau"></div><div class="feuille" role="dialog" aria-label="Code du téléphone" aria-hidden="true"><h3>Code du téléphone</h3><div class="pts6">${"<i></i>".repeat(6)}</div><div class="touches">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-n>${n}</button>`).join("")}<span></span><button data-n>0</button><button class="annule" data-a="annule">Annuler</button></div></div>`;
  // amb : le temps écoulé depuis le début du moment, pour ce qui bouge sans s'arrêter d'une phase à l'autre (onde, vagues).
  const tel = { el, liste: $(".liste", el), rideau: $(".rideau", el), amb: 0 }, d = [D1, D2, D3][el.dataset.d - 1](tel), echec = $(".echec", tel.rideau), feuille = $(".feuille", el), pts6 = $$(".pts6 i", el);
  let moment = "verrou", phase = "attente", avant = "intro", t0 = performance.now(), tJ = t0, tAv = 0, de = "verrou", fige = false, auto = false, tapes = 0;
  const dessine = (t) => {
    tel.rideau.hidden = phase === "liste"; el.dataset.phase = phase;
    const o = phase === "echec" ? P(t, 180, 320) : phase === "sortie" && de === "echec" ? 1 - P(t, 0, 140, droit) : 0; vu(echec, o, phase === "echec" ? 8 * (1 - o) : 0);
    if (phase === "intro") d[moment](t); else if (phase === "pret") d.pret(calme() ? 3400 : t); else if (phase === "attente") d.attente(calme() ? 1600 : t, avant); else if (phase === "echec") d.echec(calme() ? 1e9 : t); else if (phase === "sortie") d.sortie(t, de, tAv); else d.fin();
  };
  const va = (p, t = performance.now()) => { tAv = t - t0; avant = phase; phase = p; t0 = t; };
  // Mouvement réduit : pas de sortie animée, un fondu court.
  const ouvreApp = (t) => { if (!calme()) return va("sortie", t); fige = true; tel.rideau.classList.add("fondu"); setTimeout(() => { tel.rideau.classList.remove("fondu"); fige = false; va("liste"); }, 160); };
  const image = (t) => {
    requestAnimationFrame(image); if (fige || document.hidden) return; const e = t - t0;
    if (phase === "intro" && e >= d.durees[moment]) va(moment === "premier" ? "pret" : moment === "verrou" ? "attente" : "liste", t0 + d.durees[moment]);
    else if (phase === "attente" && auto && e >= 2400) { if ($("#echoue").getAttribute("aria-pressed") === "true") va("echec", t); else { de = "verrou"; ouvreApp(t); } }
    else if (phase === "sortie" && e >= d.durees.sortie) va("liste", t);
    tel.amb = t - tJ; dessine(t - t0);
  };
  const code = (n) => { tapes = n; pts6.forEach((p, i) => p.classList.toggle("mis", i < n)); feuille.classList.toggle("ouverte", n >= 0); feuille.setAttribute("aria-hidden", n < 0); };
  tel.joue = (m) => { fige = false; auto = true; code(-1); d.fin(); moment = m; de = m === "premier" ? "premier" : "verrou"; t0 = tJ = performance.now(); avant = phase = "intro"; if (!calme()) return; if (m === "sans") { dessine(0); return ouvreApp(); } phase = m === "premier" ? "pret" : "attente"; };
  // Pour les captures : pose un instant précis, sans horloge.
  tel.pose = (m, p, t, n = -1, depuis) => { fige = true; d.fin(); moment = m; phase = p; avant = "intro"; de = depuis || (m === "premier" ? "premier" : "verrou"); tAv = 2400; tel.amb = t + (p === "intro" || p === "pret" ? 0 : 2400); code(n); dessine(t); };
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
echelle(); addEventListener("resize", echelle);
$("#nuit").onclick = (e) => { const n = racine.classList.toggle("nuit"); e.currentTarget.setAttribute("aria-pressed", n); e.currentTarget.textContent = n ? "Jour" : "Nuit"; };
$("#sansphoto").onclick = (e) => e.currentTarget.setAttribute("aria-pressed", racine.classList.toggle("sansphoto"));
$("#echoue").onclick = (e) => e.currentTarget.setAttribute("aria-pressed", e.currentTarget.getAttribute("aria-pressed") !== "true");
Promise.all(["600 40px Titre", "700 40px Titre", "400 16px Texte", "600 16px Texte"].map((f) => document.fonts.load(f))).then(() => {
  for (const el of $$(".tel")) if (!seul || el.dataset.d === seul) tels[el.dataset.d] = Tel(el);
  $$(".rejoue button").forEach((b) => b.onclick = () => tels[b.closest(".direction").dataset.d].joue(b.dataset.m));
  window.poser = (n, ...a) => tels[n].pose(...a); window.joue = (n, m) => tels[n].joue(m);
  racine.classList.add("pret");
});
