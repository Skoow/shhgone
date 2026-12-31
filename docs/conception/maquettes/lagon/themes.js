// Les thèmes changent les couleurs et le mouvement de la soie, jamais l'écriture, les icônes ni la place des choses.
// h, c : teinte et force de la couleur ; v : teinte des signes vivants (coches lues, réactions, minuteur, compteurs).
const THEMES = {
  encre: { n: "Encre", h: 285, c: .03, v: 265 }, mure: { n: "Mûre", h: 350, c: .13, v: 330 }, cuivre: { n: "Cuivre", h: 42, c: .125, v: 22 }, minuit: { n: "Minuit", h: 260, c: .15, v: 252 }, orchidee: { n: "Orchidée", h: 325, c: .19, v: 305 },
  ocean: { n: "Océan", h: 228, c: .115, v: 205 }, lavande: { n: "Lavande", h: 298, c: .15, v: 278 }, petale: { n: "Pétale", h: 2, c: .16, v: 342 },
  braise: { n: "Braise", h: 36, c: .15, v: 16 }, dune: { n: "Dune", h: 68, c: .075, v: 48 }, foret: { n: "Forêt", h: 162, c: .085, v: 142 }, ardoise: { n: "Ardoise", h: 262, c: .022, v: 242 },
};
// Gratuits ; les autres sont dans Confort.
const LIBRES = ["minuit", "foret", "petale"];
const okl = (L, C, h) => { h *= Math.PI / 180; const a = C * Math.cos(h), b = C * Math.sin(h), l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3;
  return "#" + [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map((x) => Math.round(255 * Math.min(1, Math.max(0, x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055))).toString(16).padStart(2, "0")).join(""); };
const doux = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

// La soie d'en-tête, qui sort de l'ombre : pour passer derrière un titre.
const sombre = (t) => { const { h, c, v } = THEMES[t]; return [okl(.27, c * .6, h), okl(.4, c * .9, h), okl(.56, .19, v), "#FFB98A"]; };

const pan = ([ligne, larg, tors, tours], pal, x = {}) => ({ ligne, larg: () => larg, tors: (u) => tors * Math.sin(u * tours + .3), galbe: .3, fils: 34, pal, ...x });
const toileNeuve = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const reserve = {};
const memo = (cle, f) => reserve[cle] ??= f();
// Fond de l'app : deux lueurs du thème, larges et douces ; la nuit, un noir profond et une seule lueur en haut. Rien n'y coupe une liste ni une bulle.
const fond = (t, nuit) => memo(`f${t}${nuit}`, () => { const { h, c, v } = THEMES[t], z = toileNeuve(195, 422), x = z.getContext("2d");
  x.fillStyle = nuit ? okl(.095, c * .07, h) : okl(.974, c * .07, h); x.fillRect(0, 0, 195, 422);
  for (const [px, py, r, k] of nuit ? [[20, 0, 260, okl(.165, c * .32, h)]] : [[10, 20, 260, okl(.94, c * .26, h)], [195, 390, 250, okl(.96, .016, v)]]) { const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, k); g.addColorStop(1, k + "00"); x.fillStyle = g; x.fillRect(0, 0, 195, 422); }
  return z.toDataURL(); });
// Les dessins du thème, posés sur la soie : un masque, teinté par la couleur du thème.
const motifDe = (t) => memo(`m${THEMES[t]?.d || t}`, () => { const z = toileNeuve(CARREAU[0] * 2, CARREAU[1] * 2); peinsSemis(z.getContext("2d"), semis(THEMES[t]?.d || t), 2); return `url(${z.toDataURL()})`; });
const graine = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (n) => { const x = Math.sin(h * .0001 + n * 91.7) * 43758.5; return x - Math.floor(x); }; };
// Une personne sans photo a son aplat et ses points, tirés de son compte : la matière du S et du QR code, sans relief. Le sens et le rythme changent d'une personne à l'autre.
const trameDe = (k, teinte) => memo(`p${k}${teinte}`, () => {
  const g = graine(k), h = teinte ?? g(1) * 360, a = g(2) * 6.28, creux = .35 + g(3) * .5, N = 11, P = 200 / N; let o = "";
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + .5) * P, y = (j + .5) * P, d = ((x - 100) * Math.cos(a) + (y - 100) * Math.sin(a)) / 140, r = P * .47 * Math.min(1, Math.max(0, .5 + d * .75 + .16 * Math.sin(d * 7 * creux + g(4) * 6))); if (r > 1) o += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}"/>`; }
  return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><path fill="${okl(.47, .12, h)}" d="M0 0h200v200H0z"/><g fill="${okl(.57, .13, h + 12)}">${o}</g></svg>`);
});
// La soie : un fond de discussion au choix.
const soieDe = (k, teinte, taille = 200) => memo(`s${k}${taille}`, () => { const g = graine(k), h = teinte ?? g(1) * 360, z = toileNeuve(taille, taille), c = z.getContext("2d"), a = g(2) * 6.28;
  c.fillStyle = okl(.42, .1, h); c.fillRect(0, 0, taille, taille);
  if (window.Soie) Soie.peins(z, [[-.62, .1], [.05, 0], [.7, -.1]].map(([d], i) => ({ ligne: (u) => { const x = -1.7 + 3.4 * u, y = d + .22 * Math.sin(u * 5 + g(3 + i) * 6); return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), i * .1]; }, larg: () => .52, tors: (u) => .9 * Math.sin(u * 5 + g(7 + i) * 6), galbe: .34, fils: 40, ombre: .5, pal: [okl(.72, .11, h), okl(.55, .13, h + 14), okl(.5, .14, h + 45), okl(.7, .12, h + 75)] })), { ech: taille / 2, garde: true });
  return z.toDataURL("image/webp", .92); });
