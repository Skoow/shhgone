"use strict";
// Ouverture de l'app : un écran de lancement (le logo au milieu), en trois variantes, et trois moments (sans verrou, avec verrou, premier lancement).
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

// Face ID : les coins respirent pendant l'attente ; réussite, une coche se trace.
function Face(hote) {
  hote.insertAdjacentHTML("afterbegin", `<svg class="face" viewBox="0 0 48 48" aria-hidden="true"><path d="M4 15V10a6 6 0 0 1 6-6h5M33 4h5a6 6 0 0 1 6 6v5M44 33v5a6 6 0 0 1-6 6h-5M15 44h-5a6 6 0 0 1-6-6v-5"/><path d="M17 18v4M31 18v4M24 18v8h-2.500M17 31a10 10 0 0 0 14 0"/><path pathLength="1" d="M14.500 25l6.500 6.500L34 17.500"/></svg>`);
  const [coins, traits, coche] = hote.firstElementChild.children; coche.style.strokeDasharray = "1 1";
  return (t, a, ok = 0) => { coins.style.transform = a ? `scale(${1 + .05 * a * Math.sin(t / 420)})` : ""; traits.style.opacity = 1 - P(ok, 0, .4, droit); coche.style.strokeDashoffset = 1 - P(ok, .2, .8); coche.style.visibility = ok > .2 ? "visible" : "hidden"; };
}

// Le logo, au milieu exact de l'écran : le S (tracé de lagon) et son point. Trois façons de le dessiner :
// 1, le trait part du haut et descend, puis le point se pose ; 2, le S est là, éteint, et une lumière le traverse ; 3, le point se pose, puis le S sort de lui.
function Logo(hote, n) {
  hote.insertAdjacentHTML("beforeend", `<svg class="logo" viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="lg${n}" gradientUnits="userSpaceOnUse" x1="0" x2="34"><stop stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="lm${n}" maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140"><g><rect x="-300" y="-150" width="300" height="400" fill="#fff"/><rect y="-150" width="34" height="400" fill="url(#lg${n})"/></g></mask></defs><path class="base" d="${TRACE}"/><path d="${TRACE}"/><circle class="pt" cx="23.500" cy="78" r="5.600"/></svg>`);
  const s = hote.lastElementChild, [, base, trait, pt] = s.children, lum = $("mask g", s), l = trait.getTotalLength(); if (n === 2) trait.setAttribute("mask", `url(#lm${n})`);
  // k : le trait (0 à 1) ; p : le point (0 à 1) ; x : décalage (secousse) ; a : le point respire (attente) ; g : grandeur (passage).
  return (k, p, { x = 0, a = 0, t = 0, o = 1, g = 1 } = {}) => {
    s.style.opacity = o; s.style.visibility = o > 0 ? "visible" : "hidden"; s.style.transform = x || g !== 1 ? `translateX(${x}px) scale(${g})` : ""; base.style.visibility = n === 2 && k > 0 ? "visible" : "hidden"; trait.style.visibility = k > 0 ? "visible" : "hidden";
    if (n === 2) { base.style.opacity = .14 * P(k, 0, .25, droit); lum.setAttribute("transform", `rotate(-24 50 50) translate(${mele(-34, 132, k)})`); }
    else { trait.style.strokeDasharray = `${l * k} ${l + 30}`; trait.style.strokeDashoffset = n === 3 ? -l * (1 - k) : 0; }
    pt.style.opacity = (n === 3 ? P(p, 0, .5, droit) : P(p, 0, .6, droit)) * (1 - .55 * a * (.5 - .5 * Math.cos(t / 520)));
    pt.style.transform = n === 1 ? `translateY(${-10 * (1 - p)}px)` : `scale(${n === 3 ? .2 + .8 * p : .7 + .3 * p})`;
  };
}

const DIT = `<div class="dit"><p class="l1"><span>Parle librement.</span></p><p class="l2"><span>Puis ça s'efface.</span></p><p class="petit"><span>Sans numéro, sans e-mail.</span></p></div>`;
const ECHEC = `<div class="echec"><p role="status">Pas reconnu</p><div class="choix2"><button class="bt plein" data-a="encore">Réessayer</button><button class="bt" data-a="code">Code du téléphone</button></div></div>`;
// Un portrait très sobre, en deux tons de la couleur du fond ; sans photo, l'initiale.
const COMPTE = `<div class="cpt"><span><span class="pa"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="16" r="7.200" fill="var(--pa2)"/><path d="M5.500 40c.800-9 6.500-13.500 14.500-13.500S33.700 31 34.500 40z" fill="var(--pa1)"/></svg><b>H</b></span><span class="qui"><b>Hugo</b><i>@hugom</i></span></span></div>`;
// Une ligne monte de derrière son bord (k de 0 à 1).
const ligne = (p, k) => { p.style.visibility = k > 0 ? "visible" : "hidden"; p.firstChild.style.transform = `translateY(${(1 - k) * 112}%)`; p.style.opacity = P(k, 0, .5, droit); };
const secoue = (t) => { const p = P(t, 0, 420, droit); return 9 * Math.sin(p * 9.42) * (1 - p); };
// Le mot s'écrit à la taille où son S, resté seul, est exactement le logo.
const MILIEU = [L / 2, H / 2, .92 / 1.43];

// L'écran de lancement, variante n. Sans verrou : le logo se dessine, puis l'app prend sa place (fondu et très léger changement d'échelle).
function Lancement(tel, n) {
  const r = tel.rideau; r.innerHTML = `<div class="fd"></div>${ETAT}${COMPTE}<div class="fid"><span>Face ID</span></div>${DIT}<button class="bt plein commencer" data-a="commencer">Commencer</button>${ECHEC}`;
  const logo = Logo(r, n), mot = Mot(r), cpt = $(".cpt", r), fid = $(".fid", r), face = Face(fid), bouton = $(".commencer", r), [l1, l2, p1] = $$(".dit p", r); mot.place(...MILIEU);
  // Le tracé du logo, selon la variante : fini en 480 ms.
  const file = (x) => 1 - (1 - x) ** 2.6, trace = (t, plus) => n === 1 ? logo(P(t, 20, 400, file), P(t, 330, 170), plus) : n === 2 ? logo(P(t, 0, 440, doux), P(t, 320, 160), plus) : logo(P(t, 130, 360, file), P(t, 0, 190), plus);
  // Le passage vers l'app (q de 0 à 1) : le lancement s'efface, le logo grandit à peine (g), la liste arrive de très près.
  const passe = (q) => { const e = pose(q); r.style.opacity = q > 0 ? 1 - P(q, 0, .8, droit) : ""; tel.liste.style.transform = q > 0 && q < 1 ? `scale(${.965 + .035 * e})` : ""; tel.liste.style.opacity = q > 0 && q < 1 ? P(q, 0, .7, droit) : ""; tel.liste.style.visibility = q > 0 ? "" : "hidden"; };
  const accueil = (k1, k2, k3, ob) => { ligne(l1, k1); ligne(l2, k2); ligne(p1, k3); vu(bouton, ob, 10 * (1 - ob)); };
  const compte = (o, of = o) => { vu(cpt, o, 8 * (1 - o)); vu(fid, of, 6 * (1 - of)); };
  const premier = (t) => { passe(0); compte(0); logo(0, 0, { o: 0 }); mot.etat(P(t, 80, 1050, droit), P(t, 1190, 400, droit), P(t, 1850, 420, droit)); accueil(P(t, 2450, 560), P(t, 2570, 560), P(t, 2950, 480), P(t, 3150, 380)); };
  const verrou = () => { accueil(0, 0, 0, 0); mot.etat(0, 0, 0, 0); };
  return {
    durees: { premier: 3550, verrou: 900, sans: 760, sortie: 500 },
    premier, pret: () => premier(1e9),
    verrou(t) { passe(0); verrou(); trace(t); compte(P(t, 420, 340), P(t, 560, 320)); face(0, 0); },
    attente(t, avant) { const a = P(t, 0, 700, doux); passe(0); verrou(); logo(1, 1, { a, t }); compte(1, avant === "echec" ? P(t, 0, 260) : 1); face(t, a); },
    echec(t) { passe(0); verrou(); logo(1, 1, { x: secoue(t) }); compte(1, 1 - P(t, 0, 140, droit)); face(0, 0); },
    sortie(t, de) {
      if (de === "premier") { premier(1e9); return passe(P(t, 60, 300, droit)); }
      const q = P(t, de === "echec" ? 80 : 230, 260, droit); verrou(); logo(1, 1, { g: 1 + .1 * pose(q) }); compte(1, de === "echec" ? 0 : 1); face(0, 0, P(t, 0, 200, droit)); passe(q);
    },
    sans(t) { const q = P(t, 520, 240, droit); verrou(); compte(0); trace(t, { g: 1 + .1 * pose(q) }); passe(q); },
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
  const tel = { el, liste: $(".liste", el), rideau: $(".rideau", el), amb: 0 }, d = Lancement(tel, +el.dataset.d), echec = $(".echec", tel.rideau), feuille = $(".feuille", el), pts6 = $$(".pts6 i", el);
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
