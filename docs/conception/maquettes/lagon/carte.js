// Position : une fois, ou en direct sur une carte. La carte est celle de Google Maps, sur iPhone comme sur Android.
const rueH = ["M-20 96C90 70 180 118 420 84", "M-20 236C120 214 230 262 420 226", "M-20 372C90 356 260 398 420 360", "M-20 520C140 500 240 540 420 498", "M-20 668C120 640 280 690 420 650", "M-20 800C120 790 260 820 420 790"];
const rueV = ["M58-20C74 200 40 480 72 880", "M150-20C166 220 132 520 164 880", "M246-20C262 260 226 500 258 880", "M338-20C352 240 320 560 348 880"];
// Un point du tracé « Mx yCx1 y1 x2 y2 x y » à l'abscisse voulue : de quoi ranger les bâtiments le long des rues.
const surV = (d, Y) => { const [a, b, c, e, f, g, h, k] = d.match(/-?\d+/g).map(Number), t = (Y - b) / (k - b); return (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * c + 3 * (1 - t) * t * t * f + t ** 3 * h; };
const surRue = (d, X) => { const [a, b, c, e, f, g, h, k] = d.match(/-?\d+/g).map(Number); let l = 0, u = 1, t; const p = (m, n, o, q) => (1 - t) ** 3 * m + 3 * (1 - t) ** 2 * t * n + 3 * (1 - t) * t * t * o + t ** 3 * q; for (let i = 0; i < 14; i++) { t = (l + u) / 2; p(a, c, f, h) < X ? (l = t) : (u = t); } return p(b, e, g, k); };
const PETITES = ["M-20 128C100 118 200 150 420 128", "M-20 196C110 190 220 214 420 192", "M-20 268C40 262 90 270 150 268", "M256 270C300 264 360 274 420 266", "M-20 338C60 332 110 340 150 336", "M256 336C320 326 370 334 420 328", "M-20 410C110 398 240 424 420 402", "M-20 484C120 470 240 494 420 470", "M-20 552C80 540 160 566 250 552", "M-20 712C120 700 260 720 420 700", "M-20 766C120 756 260 780 420 760"];
const NOMSRUES = [[rueH[0], "Rue du Moulin", 8], [rueH[1], "Boulevard Nord", 58], [rueH[2], "Rue des Écoles", 8], [rueH[3], "Rue du Pont", 12], [rueH[4], "Quai du Port", 40], [rueH[5], "Rue de la Forge", 30], [rueV[0], "Rue du Lac", 34], [rueV[1], "Rue du Marché", 14], [rueV[2], "Rue des Lilas", 26], [rueV[3], "Rue Pasteur", 48], ["M-20 470C110 440 210 330 420 300", "Avenue de la République", 52, "rg"], ["M250 304H420", "Av. de la Gare", 22], [PETITES[0], "Rue Haute", 60], [PETITES[1], "Rue du Four", 12], [PETITES[5], "Rue Voltaire", 30], [PETITES[6], "Rue des Jardins", 68], [PETITES[7], "Rue Jeanne-d'Arc", 58], [PETITES[8], "Impasse du Puits", 30], [PETITES[9], "Rue Victor-Hugo", 62], [PETITES[10], "Rue des Vignes", 14]];
// La vraie app affiche Google Maps ; ici, un dessin. Un lieu est un point : son nom ne vient qu'au toucher.
const COINS = [[110, 112, "Piscine Jean-Bouin", "#1F7FC4"], [318, 148, "Gare du Nord", "#5B6475"], [112, 214, "Mairie", "#7A5BD0"], [290, 218, "Musée Rodin", "#7A5BD0"], [94, 286, "Pharmacie Lafayette", "#178A5B"], [292, 360, "Boulangerie Paul", "#B4530A"], [116, 428, "Café de la Paix", "#B4530A"], [178, 456, "Intermarché", "#1F7FC4"], [340, 384, "Hôpital Saint-Louis", "#D42C47"], [20, 498, "La Poste", "#C08A00"], [284, 520, "Pathé", "#7A5BD0"], [112, 536, "Collège Victor-Hugo", "#B4530A"], [96, 740, "Le Petit Bistrot", "#B4530A"], [214, 786, "Stade Pasteur", "#178A5B"], [340, 742, "Parking Indigo", "#1F7FC4"], [22, 120, "Norauto", "#5B6475"], [214, 108, "Interflora", "#178A5B"], [218, 176, "Hôtel Ibis", "#7A5BD0"], [20, 224, "Franck Provost", "#B83A80"], [176, 208, "Crédit Agricole", "#5B6475"], [20, 300, "Le Balto", "#C08A00"], [318, 262, "TotalEnergies", "#5B6475"], [98, 326, "Boucherie Martin", "#B4530A"], [338, 312, "Zara", "#1F7FC4"], [306, 398, "Domino's", "#B4530A"], [116, 388, "Fnac", "#7A5BD0"], [18, 432, "Grand Frais", "#178A5B"], [292, 440, "Optic 2000", "#1F7FC4"], [214, 498, "5àsec", "#5B6475"], [344, 468, "Leroy Merlin", "#178A5B"], [110, 486, "Courir", "#B83A80"], [208, 536, "Fromagerie Dubois", "#B4530A"], [322, 540, "Darty", "#1F7FC4"], [112, 712, "Nicolas", "#B83A80"], [214, 746, "Marie Blachère", "#B4530A"], [40, 380, "Carrefour City", "#1F7FC4"], [276, 472, "Picard", "#1F7FC4"], [54, 466, "Action", "#B83A80"], [330, 356, "Monoprix", "#1F7FC4"]];
const PLAN = (() => {
  const vert = (x, y) => (x > 156 && x < 252 && y > 238 && y < 380) || (x < 66 && y > 698 && y < 802) || (x > 344 && y < 228), eau = (y) => y > 556 && y < 684, bat = [], num = [];
  for (const [i, d] of [...rueH, ...PETITES].entries()) for (let x = -8, n = 1; x < 400; x += 13 + (i * 7 + n) % 5, n++) {
    if (rueV.some((v) => Math.abs(surV(v, surRue(d, x)) - x) < 13)) continue; const y = surRue(d, x), h = 9 + (n * 5 + i) % 5;
    if ((x < 0 || x > 150) && [2, 4].includes(i - 6) || (x < 256 && [3, 5].includes(i - 6)) || (x > 250 && i === 14)) continue;
    for (const [s, p] of [[-1, 2 * n], [1, 2 * n - 1]]) { const Y = s < 0 ? y - 8 - h : y + 8; if (vert(x, Y) || eau(Y) || eau(Y + h)) continue; bat.push(`<rect x="${x - 5}" y="${Y.toFixed(1)}" width="10.5" height="${h}" rx="1"/>`); if (i < 6) num.push(`<text class="num" x="${x}" y="${(Y + h / 2 + 2).toFixed(1)}">${p}</text>`); }
  }
  return `<svg class="plan" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect class="sol" width="390" height="844"/><path class="eau" d="M-20 592C90 560 170 640 260 604S380 560 420 574V640C360 628 320 664 250 676S80 640-20 668Z"/><path class="vert" d="M166 244C200 240 226 250 250 246L238 372C214 378 190 368 158 372ZM-10 700H64V800H-10ZM352 96 420 88V216L346 226Z"/><g class="fin">${PETITES.map((d) => `<path d="${d}"/>`).join("")}</g><g class="petite"><path d="M-20 160H420M250 304H420M-20 446H420M-20 734H420M104-20V880M200-20V240M200 380V880M296-20V880"/></g><path class="rail" d="M420 150C340 166 318 210 312 304"/><g class="bat">${bat.join("")}</g><g class="rue">${[...rueH, ...rueV].map((d) => `<path d="${d}"/>`).join("")}</g><path class="grande" d="M-20 470C110 440 210 330 420 300"/>${num.join("")}${NOMSRUES.map(([d, n, o, c = "rn"], i) => `<path id="rue${i}" d="${d}"/><text class="${c}" dy="3"><textPath href="#rue${i}" startOffset="${o}%">${n}</textPath></text>`).join("")}<path id="riv" d="M-20 632C90 600 170 660 260 640S380 600 420 606"/><text class="lac" dy="3"><textPath href="#riv" startOffset="16%">La Vire</textPath></text><text class="lac" dy="3"><textPath href="#riv" startOffset="70%">La Vire</textPath></text><text class="parc" x="203" y="300">Parc des</text><text class="parc" x="203" y="310">Tilleuls</text><text class="parc" x="28" y="752">Square</text><text class="parc" x="28" y="762">Hugo</text><text class="parc" x="376" y="176">Bois Nord</text>${COINS.map(([x, y, n, c]) => `<g class="lieup" data-n="${n}" data-x="${x}" data-y="${y}"><circle cx="${x}" cy="${y}" r="13" fill="transparent"/><circle cx="${x}" cy="${y}" r="4.2" fill="${c}" stroke="#fff" stroke-width="1.3"/></g>`).join("")}</svg>`;
})();
// Itinéraires : toujours sur les rues dessinées. Chaque rue est une suite de points tous les 3 pas ; deux rues qui se croisent se touchent.
const VOIES = (() => {
  const pts = [], voisins = [], cases = new Map(), e = document.createElementNS("http://www.w3.org/2000/svg", "path"), cle = (x, y) => (x / 4 | 0) + "," + (y / 4 | 0);
  const rail = "M420 150C340 166 318 210 312 304", droites = ["M-20 160H420", "M250 304H420", "M-20 446H420", "M-20 734H420", "M104-20V880", "M200-20V240", "M200 380V880", "M296-20V880", "M-20 470C110 440 210 330 420 300"];
  [...rueH, ...PETITES, ...rueV, ...droites, rail].forEach((d, r) => { e.setAttribute("d", d); const l = e.getTotalLength(); for (let i = 0; i <= l; i += 3) { const { x, y } = e.getPointAtLength(i), n = pts.push([x, y, r, d === rail]) - 1; voisins.push([]); if (i) { voisins[n].push(n - 1); voisins[n - 1].push(n); } const c = cle(x, y); cases.has(c) ? cases.get(c).push(n) : cases.set(c, [n]); } });
  pts.forEach(([x, y, r], n) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const m of cases.get((x / 4 | 0) + i + "," + ((y / 4 | 0) + j)) || []) if (pts[m][2] !== r && Math.hypot(pts[m][0] - x, pts[m][1] - y) < 2.6) voisins[n].push(m); });
  const pres = (x, y, train = false) => { let b = 1e9, k = 0; pts.forEach((p, n) => { const d = Math.hypot(p[0] - x, p[1] - y); if (p[3] === train && d < b) { b = d; k = n; } }); return k; };
  const route = (a, b, train = false) => { const avant = new Map([[a, a]]), file = [a]; for (const n of file) { if (n === b) break; for (const m of voisins[n]) if (!avant.has(m) && pts[m][3] === train) { avant.set(m, n); file.push(m); } } const l = [b]; while (l[0] !== a && avant.has(l[0])) l.unshift(avant.get(l[0])); return l.map((n) => pts[n].slice(0, 2)); };
  return { pts, pres, route };
})();
const surPlace = (x, y) => VOIES.pts[VOIES.pres(x, y)].slice(0, 2);
// Le sens du chemin : des petits chevrons blancs dans le trait, et une onde claire qui les parcourt du départ vers l'arrivée.
const cumul = (r) => r.reduce((l, q, i) => (l.push(i ? l[i - 1] + Math.hypot(q[0] - r[i - 1][0], q[1] - r[i - 1][1]) : 0), l), []);
const chevrons = (r, pas, t) => { const L = cumul(r), l = []; for (let s = pas * .7, i = 0; s < L.at(-1) - pas * .4; s += pas) { while (L[i + 1] < s) i++; const f = (s - L[i]) / (L[i + 1] - L[i] || 1), a = r[i], z = r[i + 1]; l.push(`<g class="chev" data-l="${s.toFixed(1)}" transform="translate(${(a[0] + (z[0] - a[0]) * f).toFixed(1)} ${(a[1] + (z[1] - a[1]) * f).toFixed(1)}) rotate(${(Math.atan2(z[1] - a[1], z[0] - a[0]) * 180 / Math.PI).toFixed(0)})"><path d="M${-t * .55} ${-t}L${t * .55} 0L${-t * .55} ${t}"/></g>`); } return l.join(""); };
const trajetD = (r) => "M" + r.map((q) => q.slice(0, 2).map((v) => v.toFixed(1)).join(" ")).join("L");
const ADR = { sarah: "14 rue du Pont", noe: "8 rue des Écoles", lina: "9 rue des Lilas", papa: "27 avenue de la Gare", awa: "3 rue Voltaire" };
// Dernier signe de vie : vers 5 % de batterie, le téléphone envoie seul un dernier point à ceux qui voient ma position ou peuvent me chercher.
const ETEINTS = { awa: ["16:52", 4] };
const pointeur = (k, c = "") => `<span class="pin ${c}" data-k="${k}">${av(k)}</span>`;
// En direct : chacun décide pour soi. Quand la personne partage la sienne, sa photo est cerclée et la carte est dans sa fiche.
// Moi sur la carte : ma photo, cerclée de bleu ; la pointe et le faisceau tournent vers là où je regarde.
const moiIci = `<span class="pin ici" data-k="moi" aria-label="Ma position"><i class="cap"></i>${av("moi")}</span>`;
// Des ondes tant que sa position arrive ; elles s'arrêtent avec elle.
const recu = (k) => (ou(k)[2] === "à l'instant" ? "vivant" : "");
// Partages à deux limités dans le temps (une durée, ou jusqu'à la rencontre) : vus dans la discussion et sur la fiche, jamais dans la Carte. d : mêmes valeurs que directs.
const COURTS = new Map(), vif2 = (q) => (directs.get(q) || 0) | (COURTS.get(q)?.d || 0);
const pins = (q) => pointeur(q, `${recu(q)} autre`) + (vif2(q) & 1 ? pointeur("moi", "vivant") : "");
// Où est chacun, sur le plan (toujours dans une rue), et quand sa position a été reçue.
const MOI = surPlace(296, 470), OU = { sarah: [116, 512, "à l'instant", "1,2 km"], lina: [250, 330, "il y a 1 min", "650 m"], papa: [270, 304, "il y a 2 min", "2,4 km"], awa: [318, 262, "16:52", "900 m"] }, ou = (q) => OU[q] || [152, 440, "il y a 3 min", "2 km"], deMoi = (q) => `${ou(q)[3]} de vous`;
const poseSur = (m, p, [x, y]) => { const e = Math.max(m.offsetWidth / 390, m.offsetHeight / 844); p.style.left = (x - 195) * e + m.offsetWidth / 2 + "px"; p.style.top = (y - 422) * e + m.offsetHeight / 2 + "px"; };
const quiPartage = () => [...directs].filter(([k, d]) => d & 2 && !caches.has(k)).map(([k]) => k);
// Dans l'en-tête de la conversation : le repère et ses ondes, tant que la personne partage sa position. Il ouvre la carte.
const boutonDirect = (q) => (vif2(q) & 2 && !maille && !horsLigne ? `<button class="posdir" data-a="cartedirect" aria-label="${NOMS[q]} partage sa position, à ${deMoi(q)} : voir la carte"><i>${ic("map-pin!")}</i></button>` : "");
const carteFiche = (q) => (vif2(q) & 2 ? `<div class="zvif"><b>En temps réel</b><button class="minicarte" data-a="cartedirect" aria-label="Agrandir la carte"><span class="suitc" data-k="${q}">${PLAN}${pins(q)}</span><span class="ou">${ou(q)[3]}<i>${ou(q)[2]}</i></span></button></div>` : "");
// Dans la fiche, la carte suit la personne : elle reste au milieu, les rues défilent sous elle. Au bord du plan, la carte s'arrête.
const SUITZ = 1.9, suitFiches = () => $$(".suitc").forEach((c) => {
  const q = c.dataset.k, w = c.clientWidth, h = c.clientHeight; if (!w) return;
  const r = c.route ||= fige() ? [ou(q)] : VOIES.route(VOIES.pres(ou(q)[0], ou(q)[1]), VOIES.pres(MOI[0], MOI[1])).slice(0, 26), N = r.length - 1; c.pas = (c.pas ?? -1) + 1;
  const t = N ? c.pas % (2 * N) : 0, [x, y] = r[t > N ? 2 * N - t : t], e = Math.max(w / 390, h / 844) * SUITZ, bx = Math.max(0, (390 * e - w) / 2), X = Math.max(-bx, Math.min(bx, (195 - x) * e)), Y = (422 - y) * e;
  $(".plan", c).style.transform = `translate(${X}px,${Y}px) scale(${SUITZ})`;
  $$(".pin", c).forEach((p) => { const [a, b] = p.dataset.k === "moi" ? MOI : [x, y]; p.style.left = w / 2 + (a - 195) * e + X + "px"; p.style.top = h / 2 + (b - 422) * e + Y + "px"; });
});
setInterval(suitFiches, 600);
const ligneDirect = (q) => `<button class="lignedirect" role="switch" aria-checked="${!!(directs.get(q) & 1)}" data-a="direct" data-q="${q}">${ic("map-pin")}<span>Partager ma position</span><i class="int"></i></button>`;
const montreDirect = (x, q) => { const h = $(".ctete .qui .av", x.el); if (h && x.qui === q) { h.outerHTML = av(q); $(".posdir", x.el)?.remove(); $(".ctete .qui", x.el).insertAdjacentHTML("afterend", boutonDirect(q)); } const l = $(".lignedirect", x.el); if (l?.dataset.q !== q) return; l.setAttribute("aria-checked", !!(directs.get(q) & 1)); $(".ficha .av", x.el).outerHTML = av(q); $(".zcarte", x.el).innerHTML = carteFiche(q); suitFiches(); };
// Pendant un rendez-vous sûr : qui veille sur moi, et ce qu'il voyait avant (remis à la fin).
const VEILLEURS = new Map();
const DUREESP = [["15 min", 15], ["1 h", 60], ["8 h", 480]];
const court = (x, k, l, d, fin) => { COURTS.get(k)?.fin(); COURTS.set(k, { x, l, d, fin }); montreDirect(x, k); };
const finCourt = (l) => COURTS.forEach((c, k) => { if (c.l === l) { COURTS.delete(k); montreDirect(c.x, k); } });
const finDirect = (l) => { if (l.dataset.fini) return; l.dataset.fini = 1; finCourt(l); l.classList.remove("direct1"); $("div>span", l).innerHTML = `<b>Partage terminé</b>à ${heure(Date.now())}`; $("[data-a=stopdirect]", l).remove(); };
setInterval(() => $$(".direct1[data-fin]").forEach((l) => l.dataset.fin < Date.now() && finDirect(l)), 1000);
const bulleR = (q, t, b) => `<div class="lieu rejoint" data-e="attend"><button class="minicarte" data-a="rejointcarte" aria-label="Ouvrir la carte">${PLAN}${pointeur(q, "autre")}${pointeur("moi")}</button><div><span><b>On se rejoint</b>${t}</span></div><button class="dansb" data-a="rejointstop">${b}</button></div>`;
const accordR = (x, l, q) => { court(x, q, l, 3, () => finR(l, "Partage terminé")); const fin = Date.now() + 36e5; l.dataset.e = "vif"; l.dataset.fin = fin; $$(".pin", l).forEach((p) => p.classList.add("vivant")); $("div>span", l).innerHTML = `<b><i></i>On se rejoint</b>à ${deMoi(q)}`; $("[data-a=rejointstop]", l).outerHTML = tempo("Arrêter", "rejointstop", fin, 3600); };
const finR = (l, t) => { if (l.dataset.e === "fini") return; l.dataset.e = "fini"; finCourt(l); $$(".pin", l).forEach((p) => p.classList.remove("vivant")); $("div>span", l).innerHTML = `<b>${t}</b>à ${heure(Date.now())}`; $("[data-a=rejointstop]", l).remove(); $(".minicarte", l).disabled = true; };
setInterval(() => COURTS.forEach((c) => c.l.dataset.fin < Date.now() && c.fin()), 1000);
const partage = (x, q, d) => { d ? directs.set(q, d) : directs.delete(q); montreDirect(x, q); };
Object.assign(ACT, {
  direct(x, b) {
    const q = b.dataset.q; partage(x, q, (directs.get(q) || 0) ^ 1); b.setAttribute("aria-checked", !!(directs.get(q) & 1));
    if (q === "lina" && directs.get(q) === 1) setTimeout(() => { if (directs.get(q) === 1) partage(x, q, 3); }, 2600);
  },
  // Deux envois d'une discussion, sans lien avec le partage permanent de la Carte : ma position suivie pour un temps, ou un point fixe.
  position(x) { x.feuille(`<h2>Position</h2><div class="minicarte">${PLAN}${moiIci}</div>${x.qui === "notes" ? "" : `<div class="posd"><p>${ic("navigation-arrow!")}<span><b>Position en direct</b><small>Suivie pendant la durée choisie</small></span></p>${seg(DUREESP.map(([t]) => t), 1, "segm")}${gros("Partager en direct", "posdirect")}</div>`}${x.qui === "notes" || GROUPES[x.qui] || maille ? "" : `<button class="ligne posf" data-a="rejoint">${ic("handshake")}<span>On se rejoint<small>En direct jusqu'à la rencontre</small></span>${ic("paper-plane-right")}</button>`}<button class="ligne posf" data-a="envoiepos">${ic("map-pin!")}<span>Ma position<small>Un point fixe, sans mise à jour</small></span>${ic("paper-plane-right")}</button>`); },
  // On se rejoint : deux positions en direct, sans lien avec le partage permanent. Rien ne part avant l'accord de l'autre ; tout s'arrête à la rencontre
  // (30 m), au bout d'une heure, ou quand l'un des deux arrête.
  rejoint(x) { x.ferme(); x.ajoute(bulleR(x.qui, "Demande envoyée", "Annuler"), "riche"); const l = $$(".rejoint", x.el).pop(), q = x.qui; setTimeout(() => l.dataset.e === "attend" && accordR(x, l, q), 2600); },
  rejointoui(x, b) { const p = b.closest(".peau"), q = x.qui; grandit(p, () => { b.closest(".rdv").outerHTML = bulleR(q, "", "Arrêter"); accordR(x, $(".rejoint", p), q); }); },
  rejointnon(x, b) { const r = b.closest(".rdv"); $("span", r).textContent = "Demande refusée"; $("div", r).remove(); },
  rejointstop(x, b) { const l = b.closest(".rejoint"); finR(l, l.dataset.e === "attend" ? "Demande annulée" : "Partage terminé"); },
  rejointcarte(x, b) {
    const l = b.closest(".rejoint"), q = x.qui; if (l.dataset.e !== "vif") return; const r = VOIES.route(VOIES.pres(...MOI), VOIES.pres(ou(q)[0], ou(q)[1])), L = parseFloat(ou(q)[3].replace(",", ".")) * (ou(q)[3].includes("km") ? 1000 : 1) / (r.length - 1);
    carte(x, `<svg class="trait" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice"><path class="bord"/><path/></svg>${pointeur(q, "vivant")}${moiIci}`, `<div class="piedtrajet verre prejoint"><div class="qrj">${av(q)}<span role="status"><b></b><small>On se rejoint</small></span></div>${tempo("Arrêter", "rejointfini", +l.dataset.fin, 3600)}</div>`); x.rejoint = l;
    const m = $(".monde", x.el), p = $(".prejoint", x.el), lui = $(`.pin[data-k="${q}"]`, m), moi = $(".pin.ici", m), z = r.length - 1; let i = 0, tour = 0; x.vers((ou(q)[0] + MOI[0]) / 2, (ou(q)[1] + MOI[1]) / 2 + 40);
    const tic = () => { if (!p.isConnected || l.dataset.e !== "vif") return; const j = z - i, d = (j - i) * L, a = r[i], s = r[Math.min(i + 3, z)]; poseSur(m, moi, a); poseSur(m, lui, r[j]); tour += ((Math.atan2(s[0] - a[0], a[1] - s[1]) * 180 / Math.PI - tour + 540) % 360) - 180; moi.style.setProperty("--cap", tour + "deg"); $$(".trait path", m).forEach((e) => e.setAttribute("d", trajetD(r.slice(i, j + 1))));
      if (d <= 30) { finR(l, "Rencontre"); $(".trait", m).remove(); $("[role=status] b", p).textContent = "Ensemble"; $("small", p).textContent = "Partage arrêté"; $("button", p).outerHTML = `<button class="dansb" data-a="rejointfini">Fermer</button>`; return; }
      $("[role=status] b", p).textContent = `${NOMS[q]} à ${d >= 1000 ? (d / 1000).toFixed(1).replace(".", ",") + " km" : Math.round(d / 10) * 10 + " m"}`; i++; setTimeout(tic, 420); }; tic();
  },
  rejointfini(x) { if (x.rejoint?.dataset.e === "vif") finR(x.rejoint, "Partage terminé"); ACT.fermevision(x); },
  envoiepos(x) { x.ferme(); x.ajoute(`<div class="lieu"><button class="minicarte" data-a="ouvrecarte" aria-label="Ouvrir la carte">${PLAN}${pointeur("moi")}</button><div><span><b>Ma position</b>Envoyée à ${heure(Date.now())}</span></div></div>`, "riche"); },
  posdirect(x) { const d = DUREESP[$(".posd [aria-checked=true]", x.el).dataset.i][1], fin = Date.now() + d * 6e4; x.ferme(); x.ajoute(`<div class="lieu direct1" data-fin="${fin}"><button class="minicarte" data-a="madirecte" aria-label="Ouvrir la carte">${PLAN}${moiIci}</button><div><span><b><i></i>Position en direct</b>${NOMS[x.qui]} me voit</span></div>${tempo("Arrêter", "stopdirect", fin, d * 60)}</div>`, "riche"); const l = $$(".direct1", x.el).pop(); if (!GROUPES[x.qui]) court(x, x.qui, l, 1, () => finDirect(l)); },
  stopdirect(x, b) { finDirect(b.closest(".lieu")); },
  ouvrecarte(x) { carte(x, pointeur("moi"), `<div class="piedcercle verre"><p>Point fixe, sans mise à jour</p></div>`); },
  madirecte(x, b) { const vif = b.closest(".direct1,.rdv.vif"); carte(x, moiIci, `<div class="piedcercle verre"><p>${vif ? `${NOMS[x.qui]} voit votre position` : "Partage terminé"}</p></div>`); if (vif) marche(x); },
  // Où elle est par rapport à moi : les deux points sur la carte, sa rue, et la distance. Mon point reste sur mon téléphone.
  cartedirect(x) { const q = x.qui, part = directs.get(q) & 1; carte(x, `${pointeur(q, recu(q))}${moiIci}`, panneau(q, "fixe") + (part ? `<button class="finp verre" data-a="arrete">Ne plus partager ma position</button>` : "")); x.vers((ou(q)[0] + MOI[0]) / 2, (ou(q)[1] + MOI[1]) / 2); },
  // Une seule carte pour tous ceux qui partagent leur position avec moi (ouverte depuis Contacts).
  cartetous(x) { const l = quiPartage(); carte(x, l.map((k) => pointeur(k, recu(k))).join("") + moiIci, `<div class="piedcercle verre">${l.length ? l.map((k) => `<button data-a="centre" data-k="${k}">${av(k)}<b>${NOMS[k]}</b><span class="etatp">à ${deMoi(k)}<i>${ou(k)[2]}</i></span></button>`).join("") : `<p>Aucune position partagée</p>`}</div>`); },
  centre(x, b) { x.vers(ou(b.dataset.k)[0], ou(b.dataset.k)[1]); },
  // Guidage dans l'app, sans jamais en sortir : la route suit les rues, j'avance dessus, le prochain virage et la distance se lisent en bas.
  yaller(x, b) {
    const k = b.dataset.k, m = $(".monde", x.el), c = $(".adresse", x.el);
    if (!$('.pin[data-k="moi"]', m)) { m.insertAdjacentHTML("beforeend", moiIci); poseSur(m, $('.pin[data-k="moi"]', m), MOI); }
    const moi = $('.pin[data-k="moi"]', m), r = VOIES.route(VOIES.pres(...MOI), VOIES.pres(ou(k)[0], ou(k)[1])), n = r.length - 1;
    $(".plan", m).insertAdjacentHTML("afterend", `<svg class="trait" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice"><path class="bord"/><path/><path class="flot"/><g></g></svg>`); const l = [...m.querySelectorAll(".trait>path")], g = $(".trait g", m); g.innerHTML = chevrons(r, 17, 1.9); const lc = [...g.children], lr = cumul(r);
    c.classList.add("guide"); c.innerHTML = `<span class="fleche"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M17 20v-7a4 4 0 0 0-4-4H5m0 0 4-4M5 9l4 4"/></svg></span><span><b></b><small></small></span><button class="sec stop" data-a="finguide">Arrêter</button>`;
    const metres = parseFloat(ou(k)[3].replace(",", ".")) * (ou(k)[3].includes("km") ? 1000 : 1) / n, cap = (i) => { const a = r[Math.min(i, n - 3)] || r[0], z = r[Math.min(i + 3, n)]; return Math.atan2(z[0] - a[0], a[1] - z[1]) * 180 / Math.PI; }, ecart = (i, j) => ((cap(j) - cap(i) + 540) % 360) - 180;
    const dit = (d) => d >= 1000 ? (d / 1000).toFixed(1).replace(".", ",") + " km" : Math.max(10, Math.round(d / 10) * 10) + " m"; let i = 0, tour = cap(0);
    const tic = () => {
      if (!c.isConnected) return; let t = i + 1; while (t < n - 3 && Math.abs(ecart(t, t + 4)) < 45) t++; const vire = t < n - 3, dr = vire && ecart(t, t + 4) > 0, z = r[Math.min(t + 5, n)];
      l.forEach((e) => e.setAttribute("d", trajetD(r.slice(i)))); while (lc.length && +lc[0].dataset.l < lr[i] + 12) lc.shift().remove(); poseSur(m, moi, r[i]); tour += ((cap(i) - tour + 540) % 360) - 180; moi.style.setProperty("--cap", tour + "deg");
      $(".fleche .ic", c).style.transform = vire ? (dr ? "scaleX(-1)" : "none") : "rotate(90deg)"; $("b", c).textContent = i >= n ? "Arrivé" : dit(((vire ? t : n) - i) * metres);
      $("small", c).textContent = i >= n ? ADR[k] || "" : vire ? `${dr ? "À droite" : "À gauche"}, ${rueA(z[0], z[1]).replace(/^\d+ /, "")}` : "Tout droit";
      if (i % 9 === 0) x.vers(r[i][0], r[i][1] - 20); if (i < n) { i++; setTimeout(tic, 420); } else if (x.cherche) setTimeout(() => ACT.toutpres(x, k), 900);
    }; tic();
  },
  finguide(x) { $(".adresse", x.el)?.remove(); $(".trait", x.el)?.remove(); },
  arrete(x) { const q = x.qui; ACT.fermevision(x); partage(x, q, directs.get(q) & 2); },
});
// Ma position en direct bouge avec moi : le point suit la rue, la pointe suit le sens de la marche.
function marche(x) {
  const m = $(".monde", x.el), p = $(".pin.ici", m), r = VOIES.route(VOIES.pres(...MOI), VOIES.pres(296, 304)); if (!p || fige()) return; let i = 0, tour = 0; m.insertAdjacentHTML("beforeend", `<i class="trait" hidden></i>`);
  const tic = () => { if (!p.isConnected) return; const q = r[i], z = r[Math.min(r.length - 1, i + 3)]; poseSur(m, p, q); if (z !== q) tour += ((Math.atan2(z[0] - q[0], q[1] - z[1]) * 180 / Math.PI - tour + 540) % 360) - 180; p.style.setProperty("--cap", tour + "deg"); if (i % 6 === 0) x.vers(q[0], q[1]); if (++i < r.length) setTimeout(tic, 620); }; tic();
}
const panneau = (k, c = "") => `<div class="adresse verre ${c}">${av(k)}<span><b>${NOMS[k]}<em>${ou(k)[2]}</em></b><small>${ADR[k] || "Adresse introuvable"}</small><i>à ${deMoi(k)}</i></span>${aTrajet(k) ? `<button class="sec" data-a="trajet" data-k="${k}" aria-label="Son trajet, 72 heures au plus">Trajet</button>` : ""}<button data-a="yaller" data-k="${k}">Y aller</button></div>`;
function carte(x, reperes, pied = "") {
  vision(x, `<div class="gcarte"><div class="monde">${PLAN}${reperes}</div></div>${pied}`);
  $(".vision", x.el).classList.add("sombre0"); const m = $(".monde", x.el); let X = 0, Y = 0, bouge = 0;
  // Toucher le rond d'une personne : son adresse, et l'itinéraire dans l'app de cartes du téléphone.
  $(".gcarte", x.el).onclick = (e) => { const lp = e.target.closest(".lieup"), nl = $(".noml", m); nl?.remove(); if (lp && bouge <= 6) { if (nl?.textContent !== lp.dataset.n) $(".plan", m).insertAdjacentHTML("beforeend", `<g class="noml"><text x="${lp.dataset.x}" y="${lp.dataset.y - 9}">${lp.dataset.n}</text></g>`); return; } const k = e.target.closest(".pin")?.dataset.k; if ($(".adresse:is(.guide,.fixe)", x.el)) return; $(".adresse", x.el)?.remove(); if (!k || k === "moi" || bouge > 6) return; $(".gcarte", x.el).insertAdjacentHTML("afterend", panneau(k)); }; const borne = () => { X = Math.max(-90, Math.min(90, X)); Y = Math.max(-140, Math.min(140, Y)); m.style.transform = `translate(${X}px,${Y}px)`; };
  // Toucher un proche dans la liste amène son repère au milieu de l'écran.
  $$(".pin[data-k]:not(.suivi)", m).forEach((p) => poseSur(m, p, p.dataset.k === "moi" ? MOI : surPlace(ou(p.dataset.k)[0], ou(p.dataset.k)[1])));
  // À l'arrêt, mon repère tourne avec la boussole du téléphone (imitée ici).
  const ici = $('.pin[data-k="moi"].ici', m); if (ici && !fige()) { const caps = [24, 70, 38, -30, -8]; let i = 0; const tourne = () => { if (!ici.isConnected || $(".trait", m)) return; ici.style.setProperty("--cap", caps[i++ % 5] + "deg"); setTimeout(tourne, 1700); }; tourne(); }
  x.vers = (a, b) => { const e = Math.max(m.offsetWidth / 390, m.offsetHeight / 844); x.centre(((a - 195) * e / m.offsetWidth + .5) * 100, ((b - 422) * e / m.offsetHeight + .5) * 100); };
  x.centre = (l, t) => { X = 195 - (l * m.offsetWidth / 100 - 100); Y = 330 - (t * m.offsetHeight / 100 - 150); m.style.transition = `transform ${T3}ms ${VITE}`; borne(); };
  $(".gcarte", x.el).onpointerdown = (e) => { const g = (v) => { bouge += Math.abs(v.movementX) + Math.abs(v.movementY); m.style.transition = "none"; X += v.movementX; Y += v.movementY; borne(); }, f = () => { removeEventListener("pointermove", g); removeEventListener("pointerup", f); }; e.preventDefault(); bouge = 0; addEventListener("pointermove", g); addEventListener("pointerup", f); };
}
