// Les thèmes changent les couleurs et le mouvement de la soie, jamais l'écriture, les icônes ni la place des choses.
// h, c : teinte et force de la couleur ; v : teinte des signes vivants (coches lues, réactions, minuteur, compteurs).
const THEMES = {
  encre: { n: "Encre", h: 285, c: .03, v: 300 }, mure: { n: "Mûre", h: 350, c: .13, v: 300 }, cuivre: { n: "Cuivre", h: 42, c: .125, v: 290 }, minuit: { n: "Minuit", h: 277, c: .12, v: 345 }, orchidee: { n: "Orchidée", h: 325, c: .19, v: 268 },
  ocean: { n: "Océan", h: 256, c: .15, v: 330 }, lavande: { n: "Lavande", h: 298, c: .15, v: 350 }, petale: { n: "Pétale", h: 2, c: .16, v: 300 },
  braise: { n: "Braise", h: 36, c: .15, v: 335 }, dune: { n: "Dune", h: 68, c: .075, v: 300 }, foret: { n: "Forêt", h: 162, c: .085, v: 292 }, ardoise: { n: "Ardoise", h: 262, c: .022, v: 292 },
};
const okl = (L, C, h) => { h *= Math.PI / 180; const a = C * Math.cos(h), b = C * Math.sin(h), l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3;
  return "#" + [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map((x) => Math.round(255 * Math.min(1, Math.max(0, x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055))).toString(16).padStart(2, "0")).join(""); };
const doux = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

// La soie d'en-tête, qui sort de l'ombre : pour passer derrière un titre.
const sombre = (t) => { const { h, c, v } = THEMES[t]; return [okl(.27, c * .6, h), okl(.4, c * .9, h), okl(.56, .19, v), "#FFB98A"]; };

// Un grand pan de soie par thème : même matière, un tombé différent.
const TOMBES = {
  commun: [[u => [-1.5 + 3 * u, -.55 - .45 * Math.sin(u * 5 + .4), .2 * Math.sin(u * 6)], .42, 1.1, 5]],
  ocean: [[u => [-1.5 + 3 * u, -.25 - .28 * Math.sin(u * 9), 0], .3, 1, 8], [u => [-1.5 + 3 * u, -1.15 - .3 * Math.sin(u * 8 + 2), 0], .42, .9, 7]],
  lavande: [[u => [1.5 - 2.2 * Math.sin(u * 2.7), 1.5 - 3.6 * u, 0], .5, 1.2, 4.4]],
  petale: [[u => { const a = u * 7.4 - 1; return [.15 + (1.25 - .35 * u) * Math.cos(a), -.7 + (1.15 - .3 * u) * Math.sin(a), .3 * Math.sin(a * 1.5)]; }, .3, 1, 7]],
  braise: [[u => [-1 + .75 * Math.sin(u * 6) + 1.3 * u, -2.2 + 3.4 * u, 0], .42, 1.2, 6]],
  dune: [[u => [-1.5 + 3 * u, -.8 + .55 * u + .16 * Math.sin(u * 5), 0], .5, .8, 3.4], [u => [-1.5 + 3 * u, -1.35 - .35 * u + .2 * Math.sin(u * 4 + 1), 0], .55, .8, 4]],
  foret: [[u => [-.55 + .2 * Math.sin(u * 5), -2.3 + 4.4 * u, 0], .3, 1.2, 6], [u => [.62 + .22 * Math.sin(u * 5 + 2), 2.3 - 4.4 * u, .1], .36, 1.2, 5]],
  ardoise: [[u => [-1.6 + 3.2 * u, -2 + 3 * u, 0], .46, 1, 3]],
};
const pan = ([ligne, larg, tors, tours], pal, x = {}) => ({ ligne, larg: () => larg, tors: (u) => tors * Math.sin(u * tours + .3), galbe: .3, fils: 34, pal, ...x });
const toileNeuve = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const reserve = {};
const memo = (cle, f) => reserve[cle] ??= f();
// Fond d'une conversation : la soie du thème, à peine plus foncée que la page.
const fond = (t, nuit) => memo(`f${t}${nuit}`, () => { const { h, c, v } = THEMES[t], z = toileNeuve(585, 1266);
  if (window.Soie) Soie.peins(z, (TOMBES[t] || TOMBES.commun).map((p) => pan(p, nuit ? [okl(.3, c * .4, h), okl(.27, c * .45, h), okl(.26, .05, v), okl(.3, c * .3, h)] : [okl(.99, c * .1, h), okl(.94, c * .42, h), okl(.945, .04, v), okl(.99, .03, h + 40)], { ombre: nuit ? .45 : .94 })), { ech: 292 });
  return z.toDataURL(); });
// Les dessins du thème, posés sur la soie : un masque, teinté par la couleur du thème.
const motifDe = (t) => memo(`m${t}`, () => { const z = toileNeuve(CARREAU[0] * 2, CARREAU[1] * 2); peinsSemis(z.getContext("2d"), semis(t), 2); return `url(${z.toDataURL()})`; });
// Une personne sans photo a sa propre soie, tirée de son compte : toujours la même, différente des autres.
const graine = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (n) => { const x = Math.sin(h * .0001 + n * 91.7) * 43758.5; return x - Math.floor(x); }; };
const soieDe = (k, teinte, taille = 200) => memo(`s${k}${taille}`, () => { const g = graine(k), h = teinte ?? g(1) * 360, z = toileNeuve(taille, taille), c = z.getContext("2d"), a = g(2) * 6.28;
  c.fillStyle = okl(.42, .1, h); c.fillRect(0, 0, taille, taille);
  if (window.Soie) Soie.peins(z, [[-.62, .1], [.05, 0], [.7, -.1]].map(([d], i) => ({ ligne: (u) => { const x = -1.7 + 3.4 * u, y = d + .22 * Math.sin(u * 5 + g(3 + i) * 6); return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), i * .1]; }, larg: () => .52, tors: (u) => .9 * Math.sin(u * 5 + g(7 + i) * 6), galbe: .34, fils: 40, ombre: .5, pal: [okl(.72, .11, h), okl(.55, .13, h + 14), okl(.5, .14, h + 45), okl(.7, .12, h + 75)] })), { ech: taille / 2, garde: true });
  return z.toDataURL("image/webp", .92); });
